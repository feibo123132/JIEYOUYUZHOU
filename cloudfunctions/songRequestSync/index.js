const crypto = require('node:crypto');
const { validateRequest, AUDIENCE_SONG_LIMIT } = require('./validation');
const { legacyNotebook, saveNotebookAtomically } = require('./feelingsNotebook');
const { saveSongGroupsAtomically } = require('./songGroups');
const { saveJournal } = require('./enoughJournal');
const { ownerStars } = require('./ownerStars');
const { invitationId, registerWithInvitation, revokeInvitation } = require('./invitations');
const { selectGameOptions, readListeningGame, readCurrentListeningGame, mutateListeningGame } = require('./listeningGame');

const PUBLIC_ERRORS = new Set([
  'INVALID_GAME', 'GAME_NOT_FOUND', 'STALE_GAME_ROUND', 'INVALID_GAME_PHASE',
  'INVALID_QUIZ_SONG', 'INSUFFICIENT_QUIZ_SONGS', 'SUBMISSIONS_CLOSED',
  'INVALID_STAR',
  'INVALID_JOURNAL',
  'INVALID_INVITATION',
  'INVALID_ACTION', 'PAYLOAD_TOO_LARGE', 'INVALID_SONG_ID', 'INVALID_ALIAS', 'INVALID_PASSWORD',
  'INVALID_SONG', 'INVALID_SONG_LIST', 'INVALID_RECORD', 'ALREADY_REGISTERED', 'NOT_REGISTERED',
  'INVALID_SONG_RECORD', 'INVALID_ARTIST_SETTINGS', 'AUTH_FAILED', 'CONFLICT', 'NOT_FOUND',
  'INVALID_FEATURED_SONGS', 'INVALID_AUDIENCE_SONGS',
  'INVALID_AUDIENCE_SONG_TAGS',
  'INVALID_QUIZ_LIBRARY',
  'INVALID_SONG_SCORE',
  'SCORE_UPLOAD_FAILED', 'SCORE_NOT_FOUND', 'SCORE_ALREADY_EXISTS',
  'SCORE_DOWNLOAD_FAILED', 'SCORE_PAGE_TOO_LARGE',
  'INVALID_LOCATION', 'NO_LATEST_ROADSHOW',
  'INVALID_NOTEBOOK',
  'INVALID_SONG_GROUPS',
  'INVALID_RECORDING',
  'RECORDING_LIMIT_REACHED',
  'RECORDING_STORAGE_FULL',
]);

const FEATURED_SONGS_OWNER_ALIAS = '2421415030@qq.com';
// 云函数单次返回上限约 6MB，base64 会把体积放大三分之一；
// 谱页上传时已经限到 3.5MB，这里保持同一上限，超出就明确告知前端换压缩重传。
const SCORE_PAGE_PROXY_MAX_BYTES = 3_500_000;
// 录音合并的内存上限：云函数默认 256MB，留足 Buffer + 临时副本余量。
const SONG_RECORDING_MERGE_MAX_BYTES = 40 * 1024 * 1024;
// 一个工作台最多存多少段录音（只算未删除的）。原先卡在 30，站主练到第 31 段就传不上去，
// 而且 INVALID_RECORDING 没进白名单，前端只会看到「云端暂时没有回应」——放宽到 2000 并显式报错。
const SONG_RECORDING_LIMIT = 2000;
// 录音元数据（不含音频本身，音频在云存储）的体积上限：recordings:pull 会把这批元数据整个吐回前端，
// 一旦逼近云函数 6MB 返回上限，所有设备都会拉不到录音列表。留 4MB 余量，超了就让站主先清理旧录音。
const SONG_RECORDING_META_MAX_BYTES = 4_000_000;
const OWNER_SONG_SCORE_SEED_VERSION = 1;
const quizSongPlaysId = (ownerId) => `quiz-song-plays-${ownerId}`;
const quizRankingResetId = (ownerId) => `quiz-ranking-reset-${ownerId}`;
const audienceSongsId = (ownerId) => `audience-songs-${ownerId}`;
const audienceSongTagsId = (id) => `audience-song-tags-${id}`;
const readAudienceSongTags = (value) => ({ practice: value?.practice ?? [], featured: value?.featured ?? [] });

const syncAudienceSongTagsAtomically = (db, id, { changes, legacy }) => db.runTransaction(async transaction => {
  const ref = transaction.collection('song_request_workspaces').doc(audienceSongTagsId(id));
  let result;
  try { result = await ref.get(); }
  catch (error) {
    if (!/not found|does not exist/i.test(String(error?.message))) throw error;
  }
  const current = Array.isArray(result?.data) ? result.data[0] : result?.data;
  const tags = readAudienceSongTags(current);
  const marked = { practice: new Set(tags.practice), featured: new Set(tags.featured) };
  const removed = { practice: new Set(current?.removed?.practice), featured: new Set(current?.removed?.featured) };
  const receipts = new Set(current?.receipts);
  for (const tag of ['practice', 'featured']) {
    for (const songId of legacy?.[tag] ?? []) {
      if (!removed[tag].has(songId)) marked[tag].add(songId);
    }
  }
  for (const { operationId, tag, songId, marked: enabled } of changes) {
    if (receipts.has(operationId)) continue;
    receipts.add(operationId);
    if (enabled) {
      marked[tag].add(songId);
      removed[tag].delete(songId);
    } else {
      marked[tag].delete(songId);
      removed[tag].add(songId);
    }
  }
  if (['practice', 'featured'].some(tag => marked[tag].size + removed[tag].size > AUDIENCE_SONG_LIMIT * 5)) {
    throw new Error('INVALID_AUDIENCE_SONG_TAGS');
  }
  const snapshot = { practice: [...marked.practice], featured: [...marked.featured] };
  await ref.set({
    ...snapshot,
    removed: { practice: [...removed.practice], featured: [...removed.featured] },
    receipts: [...receipts].slice(-1000),
  });
  return snapshot;
});

const updateAudienceSongsAtomically = (db, ownerId, { add, remove }) => db.runTransaction(async (transaction) => {
  const ref = transaction.collection('song_request_workspaces').doc(audienceSongsId(ownerId));
  let result;
  try { result = await ref.get(); }
  catch (error) {
    if (!/not found|does not exist/i.test(String(error?.message))) throw error;
  }
  const current = Array.isArray(result?.data) ? result.data[0] : result?.data;
  const removed = new Set(remove);
  const kept = (current?.songIds ?? []).filter(id => !removed.has(id));
  const songIds = [...new Set([...kept, ...add])];
  if (songIds.length > AUDIENCE_SONG_LIMIT) throw new Error('INVALID_AUDIENCE_SONGS');
  await ref.set({ songIds });
  return songIds;
});
const latestClearTime = (current, incoming) => Date.parse(current) > Date.parse(incoming) ? current : incoming;
const clearQuizRankingAtomically = (db, ownerId, location, clearedAt) => db.runTransaction(async (transaction) => {
  // 独立保存清空标记，避免其他设备保存旧路演时覆盖标记。
  const ref = transaction.collection('song_request_workspaces').doc(quizRankingResetId(ownerId));
  let result;
  try { result = await ref.get(); }
  catch (error) {
    if (!/not found|does not exist/i.test(String(error?.message))) throw error;
  }
  const current = (Array.isArray(result?.data) ? result.data[0] : result?.data) || {};
  const next = buildWritableWorkspace({ ...current, updatedAt: clearedAt });
  if (location) {
    next.clearedAtByLocation = {
      ...(current.clearedAtByLocation || {}),
      [location]: latestClearTime(current.clearedAtByLocation?.[location], clearedAt),
    };
  } else next.clearedAt = latestClearTime(current.clearedAt, clearedAt);
  await ref.set(next);
  return next;
});
const filterQuizRankingRoadshows = (roadshows, reset) => roadshows.map((record) => {
  const clearedAt = Math.max(Date.parse(reset?.clearedAt) || 0, Date.parse(reset?.clearedAtByLocation?.[record.location]) || 0);
  if (!clearedAt) return record;
  return { ...record, recognitionAttempts: (record.recognitionAttempts || []).filter((attempt) => Date.parse(attempt?.answeredAt) > clearedAt) };
});
const incrementVoteAtomically = (db, songId, location, requesterName) => db.runTransaction(async (transaction) => {
  const ref = transaction.collection('song_request_votes').doc(songId);
  let data;
  try {
    const result = await ref.get();
    data = Array.isArray(result.data) ? result.data[0] : result.data;
  } catch (error) {
    if (!/not found|does not exist/i.test(String(error?.message))) throw error;
  }
  const count = (Number(data?.count) || 0) + 1;
  const locationCounts = { ...(data?.locationCounts || {}) };
  const key = ROADSHOW_LOCATION_KEYS[location];
  if (key) locationCounts[key] = (Number(locationCounts[key]) || 0) + 1;
  const requesterNames = mergeRequesterNames(data?.requesterNames, requesterName);
  const locationRequesterNames = { ...(data?.locationRequesterNames || {}) };
  if (key) locationRequesterNames[key] = mergeRequesterNames(locationRequesterNames[key], requesterName);
  const next = { count, locationCounts, updatedAt: new Date().toISOString() };
  if (requesterNames.length) next.requesterNames = requesterNames;
  if (Object.keys(locationRequesterNames).length) next.locationRequesterNames = locationRequesterNames;
  await ref.set(next);
  return count;
});
const clearVoteStateAtomically = (db, ownerWorkspaceId, kind, songIds) => db.runTransaction(async (transaction) => {
  const workspaceRef = transaction.collection('song_request_workspaces').doc(ownerWorkspaceId);
  const result = await workspaceRef.get();
  const workspace = Array.isArray(result.data) ? result.data[0] : result.data;
  if (!workspace) throw new Error('AUTH_FAILED');
  if (kind === 'sung') {
    await workspaceRef.set(buildWritableWorkspace({
      ...workspace, sungVoteCounts: {}, sungVoteCountsByLocation: {}, updatedAt: new Date().toISOString(),
    }));
    return {};
  }
  for (const songId of songIds) {
    const ref = transaction.collection('song_request_votes').doc(songId);
    // 读取后写入，使并发点歌或唱完触发事务冲突重试。
    await ref.get();
    await ref.set({ count: 0, locationCounts: {}, updatedAt: new Date().toISOString() });
  }
  return cleanVoteCounts(workspace.sungVoteCounts);
});
const adjustSungVoteAtomically = (db, ownerWorkspaceId, songId, delta, location) => db.runTransaction(async (transaction) => {
  const workspaceRef = transaction.collection('song_request_workspaces').doc(ownerWorkspaceId);
  const result = await workspaceRef.get();
  const workspace = Array.isArray(result.data) ? result.data[0] : result.data;
  if (!workspace) throw new Error('AUTH_FAILED');
  const sungVoteCounts = cleanVoteCounts(workspace.sungVoteCounts);
  const current = sungVoteCounts[songId] || 0;
  const next = Math.max(0, current + delta);
  if (next) sungVoteCounts[songId] = next;
  else delete sungVoteCounts[songId];
  const sungVoteCountsByLocation = cleanLocationVoteCounts(workspace.sungVoteCountsByLocation);
  const locationKey = ROADSHOW_LOCATION_KEYS[location];
  if (locationKey) {
    const localCurrent = sungVoteCountsByLocation[locationKey][songId] || 0;
    const localNext = Math.max(0, localCurrent + delta);
    if (localNext) sungVoteCountsByLocation[locationKey][songId] = localNext;
    else delete sungVoteCountsByLocation[locationKey][songId];
  }
  await workspaceRef.set(buildWritableWorkspace({ ...workspace, sungVoteCounts, sungVoteCountsByLocation, updatedAt: new Date().toISOString() }));
  return sungVoteCounts;
});
const roadshowSingState = (workspace) => ({
  roadshowSingCounts: cleanVoteCounts(workspace.roadshowSingCounts),
  ...(workspace.roadshowSingCountsByLocation ? {
    roadshowSingCountsByLocation: Object.fromEntries(Object.entries(ROADSHOW_LOCATION_KEYS).map(([location, key]) => [location, cleanVoteCounts(workspace.roadshowSingCountsByLocation[key])])),
  } : {}),
  ...(workspace.roadshowSingCountsClearedAt ? { roadshowSingCountsClearedAt: workspace.roadshowSingCountsClearedAt } : {}),
});
const adjustRoadshowSingCountAtomically = (db, ownerWorkspaceId, songId, delta, location, legacy = false, latest = false, eventId) => db.runTransaction(async (transaction) => {
  const workspaceRef = transaction.collection('song_request_workspaces').doc(ownerWorkspaceId);
  const result = await workspaceRef.get();
  const workspace = Array.isArray(result.data) ? result.data[0] : result.data;
  if (!workspace) throw new Error('AUTH_FAILED');
  if (legacy && workspace.roadshowSingCountsClearedAt) return roadshowSingState(workspace);
  const events = { ...(workspace.roadshowSingEvents || {}) };
  if (latest && eventId && events[eventId]) {
    if (events[eventId].songId !== songId || (events[eventId].delta ?? 1) !== delta) throw new Error('INVALID_RECORD');
    return { ...roadshowSingState(workspace), location: events[eventId].location };
  }
  if (latest) location = requireLatestRoadshow(workspace).location;
  const roadshowSingCounts = cleanVoteCounts(workspace.roadshowSingCounts);
  const roadshowSingCountsByLocation = cleanLocationVoteCounts(workspace.roadshowSingCountsByLocation);
  const locationKey = ROADSHOW_LOCATION_KEYS[location];
  const current = roadshowSingCounts[songId] || 0;
  const localCurrent = locationKey ? roadshowSingCountsByLocation[locationKey][songId] || 0 : current;
  // 一个地点减到零之后，不能继续扣掉别的地点的演唱次数。
  const change = delta < 0 ? -Math.min(current, localCurrent, 1) : 1;
  const next = current + change;
  if (next) roadshowSingCounts[songId] = next;
  else delete roadshowSingCounts[songId];
  if (locationKey) {
    const localNext = localCurrent + change;
    if (localNext) roadshowSingCountsByLocation[locationKey][songId] = localNext;
    else delete roadshowSingCountsByLocation[locationKey][songId];
  }
  if (latest && eventId) {
    if (Object.keys(events).length >= 10000) throw new Error('INVALID_RECORD');
    events[eventId] = { songId, location, delta };
  }
  const saved = { ...workspace, roadshowSingCounts, roadshowSingCountsByLocation, ...(latest && eventId ? { roadshowSingEvents: events } : {}), updatedAt: new Date().toISOString() };
  await workspaceRef.set(buildWritableWorkspace(saved));
  return { ...roadshowSingState(saved), ...(latest ? { location } : {}) };
});
// 单独保存详情页的识曲演唱，避免保存路演档案时覆盖现场记录。
const recordRoadshowQuizAtomically = (db, ownerId, request, now) => db.runTransaction(async transaction => {
  const ref = transaction.collection('song_request_workspaces').doc(quizSongPlaysId(ownerId));
  let result;
  try { result = await ref.get(); }
  catch (error) { if (!/not found|does not exist/i.test(String(error?.message))) throw error; }
  const current = (Array.isArray(result?.data) ? result.data[0] : result?.data) || {};
  const events = [...(current.events || [])];
  const index = events.findIndex(event => event.id === request.eventId);
  let event;
  if (request.action === 'roadshowQuiz:start') {
    if (index >= 0) {
      if (events[index].catalogId !== request.songId) throw new Error('INVALID_RECORD');
      if (events[index].deletedAt) throw new Error('NOT_FOUND');
      return events[index];
    }
    const account = await transaction.collection('song_request_workspaces').doc(ownerId).get();
    const roadshow = requireLatestRoadshow(Array.isArray(account.data) ? account.data[0] : account.data);
    if (events.length >= 10000) throw new Error('INVALID_RECORD');
    event = { id: request.eventId, catalogId: request.songId, title: request.title, artist: request.artist,
      roadshowId: roadshow.id, location: roadshow.location, playedAt: now };
    events.push(event);
  } else {
    if (index < 0) throw new Error('NOT_FOUND');
    if (request.action === 'roadshowQuiz:undo') {
      if (events[index].deletedAt) return events[index];
      event = { ...events[index], deletedAt: now };
    } else {
      if (events[index].deletedAt) throw new Error('NOT_FOUND');
      event = { ...events[index], correct: request.correct, answeredAt: now };
    }
    events[index] = event;
  }
  await ref.set(buildWritableWorkspace({ ...current, events, updatedAt: now }));
  return event;
});
const quizPlayRoadshows = (saved, location) => (saved?.events || [])
  .filter(event => !event.deletedAt && (!location || event.location === location))
  .map(event => ({ location: event.location, recognitionAttempts: [{ ...event, answeredAt: event.playedAt }] }));
const songQuizState = async (store, ownerId, songId) => {
  const [saved, reset, roadshows] = await Promise.all([
    store.getWorkspace(quizSongPlaysId(ownerId)),
    store.getWorkspace(quizRankingResetId(ownerId)),
    store.getAllRoadshows(),
  ]);
  const plays = filterQuizRankingRoadshows(quizPlayRoadshows(saved), reset);
  const visible = filterQuizRankingRoadshows([...roadshows, ...quizPlayRoadshows(saved)], reset)
    .map(record => ({ ...record, recognitionAttempts: (record.recognitionAttempts || []).filter(attempt => attempt?.catalogId === songId) }));
  const statistics = (records) => {
    const entry = buildPublicQuizRanking(records)[0];
    return {
      playCount: entry?.playCount ?? entry?.answerCount ?? 0,
      answerCount: entry?.answerCount ?? 0,
      correctCount: entry?.correctCount ?? 0,
      accuracy: entry?.answerCount ? entry.accuracy : null,
    };
  };
  return {
    event: plays.flatMap(record => record.recognitionAttempts).filter(event => event.catalogId === songId).at(-1) || null,
    stats: statistics(visible),
    statsByLocation: Object.fromEntries(Object.keys(ROADSHOW_LOCATION_KEYS).map(location => [location, statistics(visible.filter(record => record.location === location))])),
  };
};
const clearRoadshowSingCountsAtomically = (db, ownerWorkspaceId, location, clearedAt) => db.runTransaction(async (transaction) => {
  const ref = transaction.collection('song_request_workspaces').doc(ownerWorkspaceId);
  const result = await ref.get();
  const workspace = Array.isArray(result.data) ? result.data[0] : result.data;
  if (!workspace) throw new Error('AUTH_FAILED');
  const counts = cleanVoteCounts(workspace.roadshowSingCounts);
  const byLocation = cleanLocationVoteCounts(workspace.roadshowSingCountsByLocation);
  const key = ROADSHOW_LOCATION_KEYS[location];
  if (key) {
    for (const [songId, count] of Object.entries(byLocation[key])) {
      const remaining = Math.max(0, (counts[songId] || 0) - count);
      if (remaining) counts[songId] = remaining;
      else delete counts[songId];
    }
    byLocation[key] = {};
  }
  const saved = {
    ...workspace,
    roadshowSingCounts: key ? counts : {},
    roadshowSingCountsByLocation: key ? byLocation : {},
    roadshowSingCountsClearedAt: clearedAt,
    updatedAt: clearedAt,
  };
  await ref.set(buildWritableWorkspace(saved));
  return roadshowSingState(saved);
});
const migrateLegacyRoadshowSingCountsAtomically = (db, ownerWorkspaceId) => db.runTransaction(async (transaction) => {
  const workspaceRef = transaction.collection('song_request_workspaces').doc(ownerWorkspaceId);
  const result = await workspaceRef.get();
  const workspace = Array.isArray(result.data) ? result.data[0] : result.data;
  if (!workspace) throw new Error('AUTH_FAILED');
  const roadshowSingCounts = cleanVoteCounts(workspace.roadshowSingCounts);
  const legacySungCounts = cleanVoteCounts(workspace.sungVoteCounts);
  if (workspace.roadshowSingCountsClearedAt || Object.keys(roadshowSingCounts).length || !Object.keys(legacySungCounts).length) {
    return { roadshowSingCounts, sungCounts: legacySungCounts, migrated: false };
  }
  await workspaceRef.set(buildWritableWorkspace({
    ...workspace,
    roadshowSingCounts: legacySungCounts,
    sungVoteCounts: {},
    sungVoteCountsByLocation: {},
    updatedAt: new Date().toISOString(),
  }));
  return { roadshowSingCounts: legacySungCounts, sungCounts: {}, migrated: true };
});
const ROADSHOW_LOCATION_KEYS = Object.freeze({
  '医大（武鸣）': 'medicalWuming',
  '医大（本部）': 'medicalMain',
  '南湖': 'nanhu',
});
const cleanVoteCounts = (value) => value && typeof value === 'object' && !Array.isArray(value)
  ? Object.fromEntries(Object.entries(value).filter(([, count]) => Number.isInteger(count) && count > 0))
  : {};
const cleanLocationVoteCounts = (value) => Object.fromEntries(Object.values(ROADSHOW_LOCATION_KEYS).map((key) => [
  key, cleanVoteCounts(value?.[key]),
]));
const cleanRequesterNames = (value) => Array.isArray(value)
  ? [...new Set(value.filter((item) => typeof item === 'string').map((item) => item.trim()).filter(Boolean))].slice(0, 8)
  : [];
const mergeRequesterNames = (value, requesterName) => {
  const current = cleanRequesterNames(value);
  const name = typeof requesterName === 'string' ? requesterName.trim().replace(/\s+/g, ' ').slice(0, 24) : '';
  return name ? [name, ...current.filter((item) => item !== name)].slice(0, 8) : current;
};
const latestRoadshowLocation = (workspace) => {
  const records = Array.isArray(workspace?.roadshows) ? workspace.roadshows.filter((record) => !record.deletedAt && ROADSHOW_LOCATION_KEYS[record.location]) : [];
  records.sort((left, right) => String(right.date || '').localeCompare(String(left.date || '')) || String(right.updatedAt || '').localeCompare(String(left.updatedAt || '')));
  return records[0]?.location;
};
const requireLatestRoadshow = (workspace) => {
  const records = (workspace?.roadshows || []).filter(record => !record.deletedAt);
  records.sort((left, right) => String(right.date || '').localeCompare(String(left.date || '')) || String(right.updatedAt || '').localeCompare(String(left.updatedAt || '')));
  const latest = records[0];
  if (!latest || !ROADSHOW_LOCATION_KEYS[latest.location]) throw new Error('NO_LATEST_ROADSHOW');
  return latest;
};
const workspaceId = (alias) => crypto.createHash('sha256').update(alias.trim().toLocaleLowerCase()).digest('hex');
const passwordHash = (password, salt) => crypto.scryptSync(password, salt, 32).toString('hex');
const songRecordDocumentId = (workspace, record) => crypto.createHash('sha256').update(`${workspace}:${record}`).digest('hex');
const songScoreDocumentId = (workspace, songId) => crypto.createHash('sha256').update(`${workspace}:score:${songId}`).digest('hex');
const publicSongRecord = ({ workspaceId: _workspaceId, deletedAt: _deletedAt, _id: _documentId, ...record }) => record;
const publicSongScore = ({ workspaceId: _workspaceId, deletedAt: _deletedAt, _id: _documentId, ...score }) => score;
const publicArtistSettings = (settings) => {
  if (!settings) return null;
  const { ownerWorkspaceId: _ownerWorkspaceId, _id: _documentId, ...snapshot } = settings;
  return snapshot;
};
const buildWritableWorkspace = ({ _id: _documentId, ...workspace }) => workspace;

const applyWorkspaceRecordingUpdate = async (workspace, update, write) => {
  const { recordings, updatedAt, result } = update(workspace.recordings ?? []);
  await write(buildWritableWorkspace({ ...workspace, recordings, updatedAt }));
  return result;
};

const updateWorkspaceRecordingsAtomically = (db, id, update) => db.runTransaction(async (transaction) => {
  const ref = transaction.collection('song_request_workspaces').doc(id);
  const { data } = await ref.get();
  const workspace = Array.isArray(data) ? data[0] : data;
  if (!workspace) throw new Error('AUTH_FAILED');
  return applyWorkspaceRecordingUpdate(workspace, update, value => ref.set(value));
});

const updateRecordingWorkspace = (store, id, workspace, update) => (
  store.updateWorkspaceRecordings
    ? store.updateWorkspaceRecordings(id, update)
    : applyWorkspaceRecordingUpdate(workspace, update, value => store.setWorkspace(id, value))
);

const RECORDING_RERATE_WINDOW_MS = 60 * 60 * 1000;
const ratingStart = rating => rating.firstRatedAt ?? rating.ratedAt ?? '';
const compareRatings = (left, right) =>
  (left.ratedAt ?? '').localeCompare(right.ratedAt ?? '') || left.id.localeCompare(right.id);

const mergeStoredRecordingRatings = (existing, incoming) => {
  const oldRatings = existing?.scoreHistory ?? [];
  if (!oldRatings.length && !incoming?.length) return undefined;
  const byId = new Map();
  for (const rating of [...(incoming ?? []), ...oldRatings]) {
    const previous = byId.get(rating.id);
    byId.set(rating.id, previous && previous.ratedAt === rating.ratedAt && ratingStart(previous) < ratingStart(rating)
      ? { ...rating, firstRatedAt: previous.firstRatedAt }
      : rating);
  }
  const legacyScore = existing?.score;
  if (!oldRatings.length && Number.isInteger(legacyScore) && legacyScore >= 70 && legacyScore <= 100
    && ![...byId.values()].some(rating => rating.score === legacyScore)) {
    const id = `legacy-${legacyScore}`;
    byId.set(id, { id, score: legacyScore });
  }
  const ordered = [...byId.values()].sort((left, right) =>
    ratingStart(left).localeCompare(ratingStart(right)) || compareRatings(left, right));
  const merged = [];
  for (const rating of ordered) {
    const previous = merged.at(-1);
    if (!rating.ratedAt || !previous?.ratedAt
      || Date.parse(ratingStart(rating)) - Date.parse(previous.ratedAt) > RECORDING_RERATE_WINDOW_MS) {
      merged.push(rating);
      continue;
    }
    const latest = compareRatings(previous, rating) > 0 ? previous : rating;
    const firstRatedAt = ratingStart(previous);
    merged[merged.length - 1] = firstRatedAt === latest.ratedAt ? latest : { ...latest, firstRatedAt };
  }
  return merged;
};
const ownerSongScoreSeedPending = () => ({ version: OWNER_SONG_SCORE_SEED_VERSION, status: 'pending' });
const ownerSongScoreSeedDone = (seededAt) => ({ version: OWNER_SONG_SCORE_SEED_VERSION, status: 'done', seededAt });
const shouldSeedOwnerSongScores = (workspace) => (
  workspace?.songScoreSeedFromOwner?.version === OWNER_SONG_SCORE_SEED_VERSION
  && workspace.songScoreSeedFromOwner.status === 'pending'
);
const buildSeededSongScore = (source, workspaceId, pages, updatedAt) => {
  const {
    _id: _documentId,
    workspaceId: _sourceWorkspaceId,
    deletedAt: _deletedAt,
    pageUrls: _pageUrls,
    scoreNote: _scoreNote,
    ...score
  } = source;
  return {
    ...score,
    id: score.id || `score-${score.songId}`,
    pages,
    workspaceId,
    updatedAt,
  };
};
const ensureOwnerSongScoresSeeded = async (store, workspaceIdValue, workspace) => {
  if (workspaceIdValue === workspaceId(FEATURED_SONGS_OWNER_ALIAS) || !shouldSeedOwnerSongScores(workspace)) return workspace;
  if (!store.seedSongScoresFromOwner) return workspace;
  const seededAt = store.now();
  await store.seedSongScoresFromOwner(workspaceIdValue, workspaceId(FEATURED_SONGS_OWNER_ALIAS), seededAt);
  const saved = { ...workspace, songScoreSeedFromOwner: ownerSongScoreSeedDone(seededAt), updatedAt: seededAt };
  await store.setWorkspace(workspaceIdValue, saved);
  return saved;
};
const buildSoftDeletedSongRecord = (current, workspaceId, deletedAt) => {
  if (!current || current.workspaceId !== workspaceId || current.deletedAt) throw new Error('NOT_FOUND');
  const { _id: _documentId, ...writableRecord } = current;
  return { ...writableRecord, deletedAt, updatedAt: deletedAt };
};

// 旧版「合唱星级」(1–5) 等分映射到合唱指数 70–100，与前端 chorusStarsToScore 保持一致。
const legacyChorusStarsToScore = (stars) => (
  Number.isInteger(stars) && stars >= 1 && stars <= 5 ? 70 + Math.round((stars / 5) * 30) : 0
);

const recordChorusScore = (record) => (
  Number.isInteger(record.chorusScore) && record.chorusScore >= 70 && record.chorusScore <= 100
    ? record.chorusScore
    : legacyChorusStarsToScore(record.chorusStars)
);

const buildPublicPracticeRanking = (records) => {
  const groups = new Map();
  for (const record of records) {
    if (record.kind !== 'practice' || record.deletedAt) continue;
    // 四大指数都不必填：只要有一项评分就收进榜单，否则整条记录忽略。
    const hasAnyScore = [record.matchScore, record.chorusScore, record.strumScore, record.stoolScore]
      .some((score) => Number.isInteger(score) && score >= 70 && score <= 100);
    if (!hasAnyScore) continue;
    const current = groups.get(record.songId) || {
      songId: record.songId,
      songTitle: record.songTitle,
      songArtist: record.songArtist,
      total: 0,
      count: 0,
      chorusScore: 0,
      strumScore: 0,
      strumBpm: 0,
      strumBpmScore: 0,
      strumBpmAt: '',
      stoolScore: 0,
    };
    // 匹配指数可以没评；没评就不参与平均分，score 记为 0（前端理解为「暂无匹配分」）。
    if (Number.isInteger(record.matchScore) && record.matchScore >= 70 && record.matchScore <= 100) {
      current.total += record.matchScore;
      current.count += 1;
    }
    const chorusScore = recordChorusScore(record);
    if (chorusScore > current.chorusScore) current.chorusScore = chorusScore;
    const strumScore = Number.isInteger(record.strumScore) && record.strumScore >= 70 && record.strumScore <= 100 ? record.strumScore : 0;
    if (strumScore > current.strumScore) current.strumScore = strumScore;
    const stoolScore = Number.isInteger(record.stoolScore) && record.stoolScore >= 70 && record.stoolScore <= 100 ? record.stoolScore : 0;
    if (stoolScore > current.stoolScore) current.stoolScore = stoolScore;
    // 狂扫速度跟着最高分那次走，与前端 bestStrumBpm 一致：同分取更晚的一次。
    if (strumScore > 0 && Number.isInteger(record.strumBpm) && record.strumBpm >= 20 && record.strumBpm <= 300) {
      const occurredAt = String(record.occurredAt || '');
      if (!current.strumBpm || strumScore > current.strumBpmScore
        || (strumScore === current.strumBpmScore && occurredAt > current.strumBpmAt)) {
        current.strumBpm = record.strumBpm;
        current.strumBpmScore = strumScore;
        current.strumBpmAt = occurredAt;
      }
    }
    groups.set(record.songId, current);
  }
  return [...groups.values()].map(({ songId, songTitle, songArtist, total, count, chorusScore, strumScore, strumBpm, stoolScore }) => ({
    songId,
    songTitle,
    songArtist,
    score: count ? Math.round((total / count) * 10) / 10 : 0,
    chorusScore,
    strumScore,
    strumBpm,
    stoolScore,
  })).sort((left, right) => right.score - left.score || left.songTitle.localeCompare(right.songTitle, 'zh-CN')).slice(0, 500);
};

const buildPublicQuizRanking = (roadshows) => {
  const groups = new Map();
  for (const roadshow of roadshows) {
    for (const attempt of roadshow.recognitionAttempts || []) {
      if (!attempt || !attempt.title || (typeof attempt.correct !== 'boolean' && !attempt.playedAt)) continue;
      const songId = attempt.catalogId || `manual:${String(attempt.title).trim().toLocaleLowerCase()}:${String(attempt.artist || '').trim().toLocaleLowerCase()}`;
      const current = groups.get(songId) || {
        songId,
        songTitle: attempt.title,
        songArtist: attempt.artist || '',
        answerCount: 0,
        correctCount: 0,
      };
      if (attempt.playedAt || current.playCount !== undefined) current.playCount = (current.playCount ?? current.answerCount) + 1;
      if (typeof attempt.correct === 'boolean') {
        current.answerCount += 1;
        if (attempt.correct) current.correctCount += 1;
      }
      groups.set(songId, current);
    }
  }
  return [...groups.values()].map((entry) => ({
    ...entry,
    accuracy: entry.answerCount ? Math.round((entry.correctCount / entry.answerCount) * 1000) / 10 : 0,
  })).sort((left, right) => (
    right.accuracy - left.accuracy
    || right.answerCount - left.answerCount
    || left.songTitle.localeCompare(right.songTitle, 'zh-CN')
  )).slice(0, 500);
};

const buildPublicQuizParticipantRanking = (roadshows) => {
  const attempts = roadshows.flatMap((roadshow) => roadshow.recognitionAttempts || [])
    .filter((attempt) => attempt && typeof attempt.correct === 'boolean' && typeof attempt.participantName === 'string' && attempt.participantName.trim())
    .sort((left, right) => String(left.answeredAt || '').localeCompare(String(right.answeredAt || '')) || String(left.id || '').localeCompare(String(right.id || '')));
  const groups = new Map();
  for (const attempt of attempts) {
    const participantName = attempt.participantName.trim();
    const key = participantName.toLocaleLowerCase();
    const current = groups.get(key) || { participantName, score: 0, answerCount: 0, correctCount: 0 };
    current.answerCount += 1;
    if (attempt.correct) {
      current.correctCount += 1;
      current.score += 1;
    }
    groups.set(key, current);
  }
  return [...groups.values()].map((entry) => ({
    ...entry,
    accuracy: Math.round((entry.correctCount / entry.answerCount) * 1000) / 10,
  })).sort((left, right) => (
    right.score - left.score
    || right.accuracy - left.accuracy
    || right.answerCount - left.answerCount
    || left.participantName.localeCompare(right.participantName, 'zh-CN', { sensitivity: 'base' })
    || left.participantName.localeCompare(right.participantName, 'zh-CN')
  )).slice(0, 500);
};

const authenticate = async (store, alias, password) => {
  const id = workspaceId(alias);
  const workspace = await store.getWorkspace(id);
  if (!workspace) throw new Error('NOT_REGISTERED');
  const actual = Buffer.from(passwordHash(password, workspace.passwordSalt), 'hex');
  const expected = Buffer.from(workspace.passwordHash, 'hex');
  if (actual.length !== expected.length || !crypto.timingSafeEqual(actual, expected)) throw new Error('AUTH_FAILED');
  return { id, workspace };
};

function createHandler(store) {
  return async (event) => {
    try {
      const request = validateRequest(event);
      if (request.action.startsWith('listeningGame:')) {
        const uid = store.getGameCallerId?.() || '';
        if (request.action === 'listeningGame:submit') {
          if (!uid) throw new Error('AUTH_FAILED');
          return { ok: true, room: await store.mutateListeningGame(request, uid) };
        }
        let owner = false;
        if (request.alias) {
          const account = await authenticate(store, request.alias, request.password);
          owner = account.id === workspaceId(FEATURED_SONGS_OWNER_ALIAS);
        }
        if (request.action === 'listeningGame:pull') {
          return { ok: true, room: await readListeningGame(store, request.roomId, uid, owner) };
        }
        if (request.action === 'listeningGame:current') {
          return { ok: true, room: await readCurrentListeningGame(store, uid, owner) };
        }
        if (!owner) throw new Error('AUTH_FAILED');
        if (request.action === 'listeningGame:start') {
          const workspace = await store.getWorkspace(workspaceId(FEATURED_SONGS_OWNER_ALIAS));
          const settings = await store.getArtistSettings();
          const catalog = settings?.catalog?.songs ?? require('./quizCatalog.json');
          const levels = new Set(['warmup', 'standard', 'hard', 'hell']);
          const songs = catalog.filter(song => levels.has(workspace?.quizLibraryAssignments?.[song.id]));
          request.options = selectGameOptions(songs, request.songId);
        }
        return { ok: true, room: await store.mutateListeningGame(request, uid) };
      }
      if (request.action === 'votes:pull') {
        const owner = await store.getWorkspace(workspaceId(FEATURED_SONGS_OWNER_ALIAS));
        const locationKey = request.location ? ROADSHOW_LOCATION_KEYS[request.location] : null;
        const response = {
          ok: true,
          counts: await store.getVotes(request.location),
          sungCounts: cleanVoteCounts(locationKey ? owner?.sungVoteCountsByLocation?.[locationKey] : owner?.sungVoteCounts),
        };
        const requesterNames = store.getVoteRequesters ? await store.getVoteRequesters(request.location) : {};
        if (Object.keys(requesterNames).length) response.requesterNames = requesterNames;
        return response;
      }
      if (request.action === 'songRecords:publicRanking') {
        return { ok: true, ranking: buildPublicPracticeRanking(await store.getAllSongRecords()) };
      }
      if (request.action === 'roadshows:publicQuizRanking') {
        const roadshows = (await store.getAllRoadshows()).filter((record) => !request.location || record.location === request.location);
        const plays = await store.getWorkspace(quizSongPlaysId(workspaceId(FEATURED_SONGS_OWNER_ALIAS)));
        const reset = await store.getWorkspace(quizRankingResetId(workspaceId(FEATURED_SONGS_OWNER_ALIAS)));
        const rankedRoadshows = filterQuizRankingRoadshows([...roadshows, ...quizPlayRoadshows(plays, request.location)], reset);
        return { ok: true, ranking: buildPublicQuizRanking(rankedRoadshows), participantRanking: buildPublicQuizParticipantRanking(rankedRoadshows) };
      }
      if (request.action === 'artistSettings:pull') {
        return { ok: true, snapshot: publicArtistSettings(await store.getArtistSettings()) };
      }
      if (request.action === 'featuredSongs:pull') {
        const owner = await store.getWorkspace(workspaceId(FEATURED_SONGS_OWNER_ALIAS));
        return { ok: true, songIds: Array.isArray(owner?.featuredSongIds) ? owner.featuredSongIds : null };
      }
      if (request.action === 'audienceSongs:pull') {
        const saved = await store.getWorkspace(audienceSongsId(workspaceId(FEATURED_SONGS_OWNER_ALIAS)));
        return { ok: true, songIds: saved?.songIds ?? [] };
      }
      if (request.action === 'artistTags:pull') {
        const saved = await store.getWorkspace(`artist-tags-${workspaceId(request.artist)}`);
        return { ok: true, tags: saved?.tags ?? [] };
      }
      if (request.action === 'tags:list') {
        const entries = (await store.getTagEntries()).filter((entry) => Array.isArray(entry.tags) && entry.tags.length > 0);
        const settings = await store.getArtistSettings();
        const titles = new Map((settings?.catalog?.songs ?? []).map((song) => [song.id, song.title]));
        return { ok: true, entries: entries.flatMap((entry) => typeof entry.songId === 'string'
          ? [{ kind: 'song', id: entry.songId, ...(titles.has(entry.songId) ? { title: titles.get(entry.songId) } : {}), tags: entry.tags }]
          : typeof entry.artist === 'string' ? [{ kind: 'artist', id: entry.artist, tags: entry.tags }] : []) };
      }
      if (request.action === 'songTags:pull') {
        const saved = await store.getWorkspace(`song-tags-${crypto.createHash('sha256').update(request.songId).digest('hex')}`);
        return { ok: true, tags: saved?.tags ?? [] };
      }
      if (request.action === 'quizLibrary:pull') {
        const owner = await store.getWorkspace(workspaceId(FEATURED_SONGS_OWNER_ALIAS));
        const assignments = owner?.quizLibraryAssignments;
        return { ok: true, assignments: assignments && typeof assignments === 'object' && !Array.isArray(assignments) ? assignments : null };
      }
      if (request.action === 'songGroups:pull') {
        const saved = await store.getWorkspace('shared-song-groups');
        return { ok: true, snapshot: saved ? { revision: saved.revision, groups: saved.groups } : { revision: 0, groups: [] } };
      }
      if (request.action === 'votes:increment') {
        const owner = await store.getWorkspace(workspaceId(FEATURED_SONGS_OWNER_ALIAS));
        const location = ROADSHOW_LOCATION_KEYS[request.location] ? request.location : latestRoadshowLocation(owner);
        return { ok: true, count: await store.incrementVote(request.songId, location, request.requesterName), location: location || null };
      }

      if (request.action === 'roadshows:register') {
        const id = workspaceId(request.alias);
        if (await store.getWorkspace(id)) throw new Error('ALREADY_REGISTERED');
        // The existing owner logs in normally; public signup must never recreate the privileged account.
        if (id === workspaceId(FEATURED_SONGS_OWNER_ALIAS)) throw new Error('AUTH_FAILED');
        if (!request.invitationCode) throw new Error('INVALID_INVITATION');
        const salt = crypto.randomBytes(16).toString('hex');
        await store.registerWithInvitation(id, {
          version: 1,
          alias: request.alias,
          passwordSalt: salt,
          passwordHash: passwordHash(request.password, salt),
          roadshows: [],
          songScoreSeedFromOwner: ownerSongScoreSeedPending(),
          updatedAt: store.now(),
        }, request.invitationCode, store.now());
        return { ok: true, records: [] };
      }

      if (request.action === 'songScores:publicPull') {
        const scores = await store.getSongScores(workspaceId(FEATURED_SONGS_OWNER_ALIAS));
        const visible = scores.filter((score) => !score.deletedAt).map(({ id, songId, songTitle, songArtist, pages, updatedAt }) => ({ id, songId, songTitle, songArtist, pages, updatedAt }));
        return { ok: true, scores: store.resolveSongScores ? await store.resolveSongScores(visible) : visible };
      }

      let authenticated;
      try {
        authenticated = await authenticate(store, request.alias, request.password);
      } catch (error) {
        if ((request.action === 'artistSettings:push' || request.action === 'featuredSongs:set' || request.action === 'audienceSongs:update' || request.action === 'quizLibrary:set' || request.action === 'votes:finishAll' || request.action === 'votes:clearPending' || request.action === 'votes:clearSung' || request.action === 'roadshows:clearQuizRanking')
          && error?.message === 'NOT_REGISTERED') throw new Error('AUTH_FAILED');
        throw error;
      }
      const { id, workspace } = authenticated;
      if (request.action === 'roadshows:clearQuizRanking') {
        if (id !== workspaceId(FEATURED_SONGS_OWNER_ALIAS)) throw new Error('AUTH_FAILED');
        await store.clearQuizRankingAtomically(id, request.location, store.now());
        return { ok: true };
      }
      if (request.action === 'inquiries:pull' || request.action === 'inquiries:save') {
        if (id !== workspaceId(FEATURED_SONGS_OWNER_ALIAS)) throw new Error('AUTH_FAILED');
        if (request.action === 'inquiries:save') return { ok: true, snapshot: await store.saveInquiries(id, request.expectedRevision, request.entries) };
        const saved = await store.getWorkspace(`inquiries-${id}`);
        return { ok: true, snapshot: { revision: saved?.revision ?? 0, entries: saved?.entries ?? [] } };
      }
      if (request.action === 'songTags:save') {
        if (id !== workspaceId(FEATURED_SONGS_OWNER_ALIAS)) throw new Error('AUTH_FAILED');
        await store.setWorkspace(`song-tags-${crypto.createHash('sha256').update(request.songId).digest('hex')}`, { songId: request.songId, tags: request.tags, updatedAt: store.now() });
        return { ok: true, tags: request.tags };
      }
      if (request.action === 'artistTags:save') {
        if (id !== workspaceId(FEATURED_SONGS_OWNER_ALIAS)) throw new Error('AUTH_FAILED');
        await store.setWorkspace(`artist-tags-${workspaceId(request.artist)}`, { artist: request.artist, tags: request.tags, updatedAt: store.now() });
        return { ok: true, tags: request.tags };
      }
      if (request.action.startsWith('stars:owner')) {
        if (id !== workspaceId(FEATURED_SONGS_OWNER_ALIAS)) throw new Error('AUTH_FAILED');
        return { ok: true, ...await store.ownerStars(request) };
      }
      if (request.action === 'stars:verifyOwner') {
        if (id !== workspaceId(FEATURED_SONGS_OWNER_ALIAS)) throw new Error('AUTH_FAILED');
        return { ok: true, owner: true };
      }
      if (request.action === 'enough:pull') {
        const journal = await store.getWorkspace(`enough-${id}`);
        return { ok: true, journal: journal ? { revision: journal.revision, entries: journal.entries } : { revision: 0, entries: [] } };
      }
      if (request.action === 'enough:save') return { ok: true, journal: await store.saveJournal(id, request.expectedRevision, request.entries) };
      if (request.action === 'invitations:create' || request.action === 'invitations:revoke') {
        if (id !== workspaceId(FEATURED_SONGS_OWNER_ALIAS)) throw new Error('AUTH_FAILED');
        if (request.action === 'invitations:revoke') {
          if (!request.invitationCode) throw new Error('INVALID_INVITATION');
          await store.revokeInvitation(request.invitationCode, store.now());
          return { ok: true };
        }
        const code = crypto.randomBytes(16).toString('hex').toUpperCase();
        const createdAt = store.now();
        const expiresAt = new Date(Date.parse(createdAt) + 7 * 86400000).toISOString();
        await store.setWorkspace(invitationId(code), { kind: 'invitation', boundAlias: request.boundAlias, createdAt, expiresAt });
        return { ok: true, code, expiresAt };
      }
      if (request.action === 'songGroups:save') {
        if (id !== workspaceId(FEATURED_SONGS_OWNER_ALIAS)) throw new Error('AUTH_FAILED');
        return { ok: true, snapshot: await store.saveSongGroupsAtomically('shared-song-groups', request.expectedRevision, request.groups) };
      }
      if (request.action === 'feelingsNotebook:pull') {
        const saved = await store.getWorkspace(`feelings:${id}`);
        return { ok: true, notebook: saved ? { version: 1, revision: saved.revision, pages: saved.pages, updatedAt: saved.updatedAt } : legacyNotebook(workspace.roadshows) };
      }
      if (request.action === 'feelingsNotebook:save') {
        return { ok: true, notebook: await store.saveNotebookAtomically(`feelings:${id}`, request.expectedRevision, request.pages) };
      }
      if (request.action === 'votes:clearPending' || request.action === 'votes:clearSung') {
        if (id !== workspaceId(FEATURED_SONGS_OWNER_ALIAS)) throw new Error('AUTH_FAILED');
        return { ok: true, ...await store.clearVotesAtomically(id, request.action === 'votes:clearPending' ? 'pending' : 'sung') };
      }
      if (request.action === 'votes:finishAll') {
        if (id !== workspaceId(FEATURED_SONGS_OWNER_ALIAS)) throw new Error('AUTH_FAILED');
        return { ok: true, ...await store.finishVotesAtomically(id) };
      }
      if (request.action === 'votes:adjustSung') {
        if (id !== workspaceId(FEATURED_SONGS_OWNER_ALIAS)) throw new Error('AUTH_FAILED');
        const location = ROADSHOW_LOCATION_KEYS[request.location] ? request.location : latestRoadshowLocation(workspace);
        return { ok: true, sungCounts: await store.adjustSungVoteAtomically(id, request.songId, request.delta, location) };
      }
      if (request.action === 'roadshowSings:pull') {
        if (id !== workspaceId(FEATURED_SONGS_OWNER_ALIAS)) throw new Error('AUTH_FAILED');
        return { ok: true, ...roadshowSingState(workspace) };
      }
      if (request.action === 'roadshowSings:adjust') {
        if (id !== workspaceId(FEATURED_SONGS_OWNER_ALIAS)) throw new Error('AUTH_FAILED');
        const location = request.location || latestRoadshowLocation(workspace);
        const state = await store.adjustRoadshowSingCountAtomically(id, request.songId, request.delta, location, request.legacy, request.latest, request.eventId);
        // 兼容只返回总次数的已有存储适配器。
        return { ok: true, ...(state.roadshowSingCounts ? state : { roadshowSingCounts: state }) };
      }
      if (request.action === 'roadshowSings:clear') {
        if (id !== workspaceId(FEATURED_SONGS_OWNER_ALIAS)) throw new Error('AUTH_FAILED');
        return { ok: true, ...await store.clearRoadshowSingCountsAtomically(id, request.location, store.now()) };
      }
      if (request.action === 'roadshowSings:migrateLegacy') {
        if (id !== workspaceId(FEATURED_SONGS_OWNER_ALIAS)) throw new Error('AUTH_FAILED');
        return { ok: true, ...await store.migrateLegacyRoadshowSingCountsAtomically(id) };
      }
      if (request.action.startsWith('roadshowQuiz:')) {
        if (id !== workspaceId(FEATURED_SONGS_OWNER_ALIAS)) throw new Error('AUTH_FAILED');
        if (request.action === 'roadshowQuiz:pull') {
          return { ok: true, ...await songQuizState(store, id, request.songId) };
        }
        const event = await store.recordRoadshowQuizAtomically(id, request, store.now());
        return { ok: true, ...await songQuizState(store, id, event.catalogId), ...(request.action === 'roadshowQuiz:undo' ? { location: event.location } : {}) };
      }
      if (request.action === 'featuredSongs:set') {
        if (id !== workspaceId(FEATURED_SONGS_OWNER_ALIAS)) throw new Error('AUTH_FAILED');
        await store.setFeaturedSongIds(id, request.songIds, store.now());
        return { ok: true, songIds: request.songIds };
      }
      if (request.action === 'audienceSongs:update') {
        if (id !== workspaceId(FEATURED_SONGS_OWNER_ALIAS)) throw new Error('AUTH_FAILED');
        return { ok: true, songIds: await store.updateAudienceSongsAtomically(id, request) };
      }
      if (request.action === 'audienceSongTags:sync') {
        const tags = request.changes.length || request.legacy
          ? await store.syncAudienceSongTagsAtomically(id, request)
          : readAudienceSongTags(await store.getWorkspace(audienceSongTagsId(id)));
        return { ok: true, tags };
      }
      if (request.action === 'quizLibrary:set') {
        if (id !== workspaceId(FEATURED_SONGS_OWNER_ALIAS)) throw new Error('AUTH_FAILED');
        await store.setQuizLibraryAssignments(id, request.assignments, store.now());
        return { ok: true, assignments: request.assignments };
      }
      if (request.action === 'artistSettings:privatePull') {
        let saved = await store.getArtistSettings(id);
        if (!saved) {
          const owner = await store.getArtistSettings();
          const seed = owner ? { ...publicArtistSettings(owner), catalog: owner.catalog || request.seed.catalog } : request.seed;
          try { saved = await store.saveArtistSettingsAtomically(id, null, seed); }
          catch (error) { if (error.message !== 'CONFLICT') throw error; saved = await store.getArtistSettings(id); }
        }
        return { ok: true, snapshot: publicArtistSettings(saved) };
      }
      if (request.action === 'artistSettings:push') {
        const saved = await store.saveArtistSettingsAtomically(id, request.expectedRevision, request.snapshot);
        return { ok: true, snapshot: publicArtistSettings(saved) };
      }
      if (request.action === 'songRecords:pull') {
        const records = await store.getSongRecords(id);
        return { ok: true, records: records.filter((record) => !record.deletedAt && (id === workspaceId(FEATURED_SONGS_OWNER_ALIAS) || record.kind === 'practice')).map(publicSongRecord) };
      }

      if (id !== workspaceId(FEATURED_SONGS_OWNER_ALIAS) && ((request.action === 'songRecords:save' && request.record.kind === 'roadshow') || (request.action === 'songRecords:saveBatch' && request.records.some(record => record.kind === 'roadshow')) || request.action === 'roadshows:save' || request.action === 'roadshows:delete')) throw new Error('AUTH_FAILED');

      if (request.action === 'songRecords:save') {
        const saved = { ...request.record, workspaceId: id, updatedAt: store.now() };
        await store.saveSongRecordAtomically(songRecordDocumentId(id, saved.id), saved);
        return { ok: true, record: publicSongRecord(saved) };
      }

      if (request.action === 'songRecords:addPracticeDay') {
        const { occurredAt, timeZone, songId, songTitle, songArtist, calendarSource } = request;
        const formatter = new Intl.DateTimeFormat('sv-SE', { timeZone });
        const day = formatter.format(new Date(occurredAt));
        const isSameDay = record =>
          !record.deletedAt && record.kind === 'practice' && record.songId === songId
          && Number.isFinite(Date.parse(record.occurredAt)) && formatter.format(new Date(record.occurredAt)) === day;
        const existing = (await store.getSongRecords(id)).find(isSameDay);
        if (existing) return { ok: true, added: false, record: publicSongRecord(existing) };
        for (let slot = 0; ; slot += 1) {
          const recordId = 'practice-day-' + crypto.createHash('sha256').update(JSON.stringify([day, songId, slot])).digest('hex');
          const record = {
            id: recordId, workspaceId: id, kind: 'practice', songId, songTitle, songArtist,
            occurredAt, updatedAt: store.now(), calendarSource,
            feelings: '', problems: '', improvements: '', needsMorePractice: false, needsImprovement: false,
          };
          const result = await store.saveSongRecordAtomically(songRecordDocumentId(id, recordId), record, true);
          // 保留已移到另一天的记录和删除标记，给原日期使用下一个固定 ID。
          if (result.added || isSameDay(result.record)) {
            return { ok: true, added: result.added, record: publicSongRecord(result.record) };
          }
        }
      }

      if (request.action === 'songRecords:saveBatch') {
        const updatedAt = store.now();
        const saved = request.records.map((record) => ({ ...record, workspaceId: id, updatedAt }));
        await store.saveSongRecordsAtomically(saved.map((value) => ({ documentId: songRecordDocumentId(id, value.id), value })));
        return { ok: true, records: saved.map(publicSongRecord) };
      }

      if (request.action === 'songRecords:delete') {
        await store.softDeleteSongRecordAtomically(songRecordDocumentId(id, request.id), id, store.now());
        return { ok: true };
      }

      if (request.action === 'songScores:copyOwner') {
        const existing = (await store.getSongScores(id)).find(score => score.songId === request.songId && !score.deletedAt);
        if (existing && (existing.pages?.length || existing.lyrics || existing.scoreNote)) throw new Error('SCORE_ALREADY_EXISTS');
        const source = (await store.getSongScores(workspaceId(FEATURED_SONGS_OWNER_ALIAS))).find(score => score.songId === request.songId && !score.deletedAt && score.pages?.length);
        if (!source) throw new Error('SCORE_NOT_FOUND');
        const pages = [];
        const saved = { id: 'score-' + source.songId, songId: source.songId, songTitle: source.songTitle, songArtist: source.songArtist || '', pages, workspaceId: id, updatedAt: store.now() };
        try {
          for (const page of source.pages) pages.push(await store.copySongScorePage(id, source.songId, page));
          await store.saveCopiedSongScoreAtomically(songScoreDocumentId(id, saved.songId), saved);
        } catch (error) {
          if (pages.length && store.deleteCopiedScoreFiles) { try { await store.deleteCopiedScoreFiles(pages); } catch {} }
          throw error;
        }
        const scores = await store.resolveSongScores([publicSongScore(saved)]);
        return { ok: true, score: scores[0] };
      }
      if (request.action === 'songScores:pull') {
        await ensureOwnerSongScoresSeeded(store, id, workspace);
        const scores = await store.getSongScores(id);
        const visibleScores = scores.filter((score) => !score.deletedAt).map(publicSongScore);
        return { ok: true, scores: store.resolveSongScores ? await store.resolveSongScores(visibleScores) : visibleScores };
      }

      if (request.action === 'songScores:uploadPage') {
        const fileId = await store.uploadSongScorePage(id, request.songId, request.pageContent);
        return { ok: true, fileId };
      }

      if (request.action === 'songScores:save') {
        if (request.score.pages.some(page => !page.includes(`/song-request-scores/${id}/`))) throw new Error('INVALID_SONG_SCORE');
        const saved = { ...request.score, workspaceId: id, updatedAt: store.now() };
        await store.saveSongScoreAtomically(songScoreDocumentId(id, saved.songId), saved);
        const publicSaved = publicSongScore(saved);
        const resolved = store.resolveSongScores ? await store.resolveSongScores([publicSaved]) : [publicSaved];
        return { ok: true, score: resolved[0] };
      }

      if (request.action === 'songScores:delete') {
        await store.deleteSongScoreAtomically(songScoreDocumentId(id, request.songId), id, request.songId, store.now());
        return { ok: true };
      }

      // 录音：音频由云函数分片写入云存储，元数据与裁剪区间存在 workspace.recordings。
      if (request.action === 'recordings:pull') {
        const recordings = (workspace.recordings || []).filter((item) => !item.deletedAt).map(item => {
          const scoreHistory = mergeStoredRecordingRatings(item);
          return scoreHistory ? { ...item, scoreHistory, score: scoreHistory.at(-1).score } : item;
        });
        return { ok: true, recordings };
      }

      if (request.action === 'recordings:uploadChunk') {
        const fileID = await store.uploadRecordingChunk(id, request.songId, request.uploadId, request.index, request.chunkContent);
        return { ok: true, fileID };
      }

      if (request.action === 'recordings:finishUpload') {
        const fileID = await store.finishRecordingUpload(id, request.songId, request.uploadId, request.partFileIDs, request.ext);
        return { ok: true, fileID };
      }

      // 分段代理读录音：只允许读自己空间下的文件，前端拼回完整音频做裁剪 / 导出。
      if (request.action === 'recordings:readChunk') {
        if (!request.fileID.includes(`/song-request-recordings/${id}/`)) throw new Error('INVALID_RECORDING');
        const chunk = await store.readRecordingChunk(request.fileID, request.offset, request.length);
        return { ok: true, ...chunk };
      }

      if (request.action === 'recordings:save') return await updateRecordingWorkspace(store, id, workspace, (current) => {
        const recordings = [...current];
        const index = recordings.findIndex((item) => item.id === request.recording.id);
        if (recordings[index]?.deletedAt) throw new Error('NOT_FOUND');
        const existingMarkers = recordings[index]?.markers;
        const gain = request.recording.gain ?? recordings[index]?.gain;
        // 旧客户端保存裁剪时可能省略评论字段。百分制优先，显式 null 可以清除评分。
        const markersByTime = new Map((existingMarkers ?? []).map(marker => [marker.time, marker]));
        const hasNewOpeningMarker = request.recording.markers?.some(marker => marker.openHere);
        const markers = request.recording.markers?.map(({ falsettoScore, falsettoScore100, ...marker }) => {
          const previous = markersByTime.get(marker.time);
          const score = falsettoScore100 === undefined ? previous?.falsettoScore100 : falsettoScore100;
          const legacyScore = falsettoScore === undefined ? previous?.falsettoScore : falsettoScore;
          const end = marker.end ?? previous?.end;
          const opening = marker.openHere ?? previous?.openHere;
          const openHere = opening && (end !== undefined || (hasNewOpeningMarker && !marker.openHere)) ? false : opening;
          return {
            ...marker,
            ...(marker.topic === undefined && previous?.topic !== undefined ? { topic: previous.topic } : {}),
            ...(end === undefined ? {} : { end }),
            ...(openHere === undefined ? {} : { openHere }),
            ...(score !== undefined ? { falsettoScore100: score } : legacyScore === undefined ? {} : { falsettoScore: legacyScore }),
            ...(marker.highlightScore === undefined && previous?.highlightScore !== undefined ? { highlightScore: previous.highlightScore } : {}),
          };
        }) ?? existingMarkers;
        // 旧客户端每次保存裁剪也会送单个分数。有历史后以评分事件为准。
        const scoreHistory = mergeStoredRecordingRatings(recordings[index], request.recording.scoreHistory);
        const score = scoreHistory?.at(-1)?.score ?? (request.recording.score ?? recordings[index]?.score);
        const saved = {
          ...request.recording,
          ...(score ? { score } : {}),
          ...(scoreHistory === undefined ? {} : { scoreHistory }),
          ...(markers === undefined ? {} : { markers }),
          ...(gain === undefined ? {} : { gain }),
          workspaceId: id,
          updatedAt: store.now(),
        };
        if (!score) delete saved.score;
        if (!scoreHistory) delete saved.scoreHistory;
        if (index >= 0) recordings[index] = saved;
        else {
          const active = recordings.filter((item) => !item.deletedAt);
          if (active.length >= SONG_RECORDING_LIMIT) throw new Error('RECORDING_LIMIT_REACHED');
          recordings.push(saved);
        }
        if (Buffer.byteLength(JSON.stringify(recordings.filter(item => !item.deletedAt))) > SONG_RECORDING_META_MAX_BYTES) {
          throw new Error('RECORDING_STORAGE_FULL');
        }
        return { recordings, updatedAt: saved.updatedAt, result: { ok: true, recording: saved } };
      });

      if (request.action === 'recordings:delete') return await updateRecordingWorkspace(store, id, workspace, (current) => {
        const updatedAt = store.now();
        const recordings = current.map((item) => (
          item.id === request.id ? { ...item, deletedAt: updatedAt } : item
        ));
        return { recordings, updatedAt, result: { ok: true } };
      });

      // 兜底读谱：谱页在页面里用 <img> 能显示（不走跨域），但编辑器要用 fetch + canvas 取像素，
      // 一旦云存储没给这个站点开 CORS，浏览器就会拦下来。这里由云函数代取原图，
      // 以 base64 交回前端；fileID 形状已在 validation 里锁死，读不到谱子以外的文件。
      if (request.action === 'scorePages:read') {
        const bytes = await store.downloadSongScorePage(request.fileID);
        return { ok: true, contentType: 'image/jpeg', base64: bytes.toString('base64') };
      }

      if (request.action === 'roadshows:pull') {
        const records = id === workspaceId(FEATURED_SONGS_OWNER_ALIAS) ? (workspace.roadshows || []).filter((record) => !record.deletedAt) : [];
        return { ok: true, records };
      }

      if (request.action === 'roadshows:save') {
        const records = [...(workspace.roadshows || [])];
        const index = records.findIndex((record) => record.id === request.record.id);
        const saved = {
          ...request.record,
          ...(request.record.funGroupRounds === undefined && records[index]?.funGroupRounds !== undefined
            ? { funGroupRounds: records[index].funGroupRounds } : {}),
          updatedAt: store.now(),
        };
        if (index >= 0) records[index] = saved;
        else {
          if (records.filter((record) => !record.deletedAt).length >= 100) throw new Error('INVALID_RECORD');
          records.push(saved);
        }
        await store.setWorkspace(id, { ...workspace, roadshows: records, updatedAt: saved.updatedAt });
        return { ok: true, record: saved };
      }

      const records = [...(workspace.roadshows || [])];
      const index = records.findIndex((record) => record.id === request.id && !record.deletedAt);
      if (index < 0) throw new Error('NOT_FOUND');
      records[index] = { ...records[index], deletedAt: store.now(), updatedAt: store.now() };
      await store.setWorkspace(id, { ...workspace, roadshows: records, updatedAt: store.now() });
      return { ok: true };
    } catch (error) {
      const message = error?.message;
      if (PUBLIC_ERRORS.has(message)) return { ok: false, error: message };
      store.logError?.(error);
      return { ok: false, error: 'SYNC_FAILED' };
    }
  };
}

let defaultHandler;
exports.main = async (event) => {
  if (!defaultHandler) {
    const cloudbase = require('@cloudbase/node-sdk');
    const app = cloudbase.init({ env: cloudbase.SYMBOL_CURRENT_ENV });
    const db = app.database();
    const workspaces = db.collection('song_request_workspaces');
    const votes = db.collection('song_request_votes');
    const songRecords = db.collection('song_request_song_records');
    const songScores = db.collection('song_request_song_scores');
    const artistSettings = db.collection('song_request_artist_settings');
    const command = db.command;
    const copySongScorePageFile = async (accountId, songId, fileID) => {
      const downloaded = await app.downloadFile({ fileID });
      if (!downloaded.fileContent?.length) throw new Error('SCORE_DOWNLOAD_FAILED');
      const songHash = crypto.createHash('sha256').update(songId.trim().toLocaleLowerCase()).digest('hex');
      const uploaded = await app.uploadFile({ cloudPath: 'song-request-scores/' + accountId + '/' + songHash + '/' + crypto.randomUUID() + '.jpg', fileContent: downloaded.fileContent });
      if (!uploaded?.fileID) throw new Error('SCORE_UPLOAD_FAILED');
      return uploaded.fileID;
    };
    const readVoteCounts = async (location) => {
      const pageSize = 1000;
      const counts = {};
      const locationKey = location ? ROADSHOW_LOCATION_KEYS[location] : null;
      for (let offset = 0; ; offset += pageSize) {
        const result = await votes.skip(offset).limit(pageSize).get();
        const page = result.data || [];
        for (const item of page) {
          const count = Number(locationKey ? item.locationCounts?.[locationKey] : item.count) || 0;
          if (count > 0) counts[item._id] = count;
        }
        if (page.length < pageSize) return counts;
      }
    };
    const readVoteRequesters = async (location) => {
      const pageSize = 1000;
      const requesters = {};
      const locationKey = location ? ROADSHOW_LOCATION_KEYS[location] : null;
      for (let offset = 0; ; offset += pageSize) {
        const result = await votes.skip(offset).limit(pageSize).get();
        const page = result.data || [];
        for (const item of page) {
          const count = Number(locationKey ? item.locationCounts?.[locationKey] : item.count) || 0;
          if (count <= 0) continue;
          const names = cleanRequesterNames(locationKey ? item.locationRequesterNames?.[locationKey] : item.requesterNames);
          if (names.length) requesters[item._id] = names;
        }
        if (page.length < pageSize) return requesters;
      }
    };
    defaultHandler = createHandler({
      getGameCallerId: () => app.auth().getUserInfo().uid,
      mutateListeningGame: (request, uid) => mutateListeningGame(db, request, uid, new Date().toISOString()),
      async getWorkspace(id) {
        try {
          const result = await workspaces.doc(id).get();
          return Array.isArray(result.data) ? (result.data[0] ?? null) : (result.data ?? null);
        } catch (error) {
          if (/not found|does not exist/i.test(String(error?.message))) return null;
          throw error;
        }
      },
      setWorkspace: (id, value) => workspaces.doc(id).set(buildWritableWorkspace(value)),
      updateWorkspaceRecordings: (id, update) => updateWorkspaceRecordingsAtomically(db, id, update),
      async getTagEntries() {
        const entries = [];
        for (let offset = 0; ; offset += 100) {
          const result = await workspaces.where({ tags: db.command.exists(true) }).field({ artist: true, songId: true, tags: true }).orderBy('_id', 'asc').skip(offset).limit(100).get();
          entries.push(...result.data);
          if (result.data.length < 100) break;
        }
        return entries;
      },
      saveJournal: (id, revision, entries) => saveJournal(db, id, revision, entries),
      saveInquiries: (id, revision, entries) => saveJournal(db, id, revision, entries, 'inquiries'),
      ownerStars: request => ownerStars(db, request),
      registerWithInvitation: (id, account, code, now) => registerWithInvitation(db, id, account, code, now),
      revokeInvitation: (code, now) => revokeInvitation(db, code, now),
      saveNotebookAtomically: (id, revision, pages) => saveNotebookAtomically(db, id, revision, pages),
      saveSongGroupsAtomically: (id, revision, groups) => saveSongGroupsAtomically(db, id, revision, groups),
      setFeaturedSongIds: (id, songIds, updatedAt) => workspaces.doc(id).update({ featuredSongIds: songIds, updatedAt }),
      updateAudienceSongsAtomically: (id, changes) => updateAudienceSongsAtomically(db, id, changes),
      syncAudienceSongTagsAtomically: (id, request) => syncAudienceSongTagsAtomically(db, id, request),
      setQuizLibraryAssignments: (id, assignments, updatedAt) => workspaces.doc(id).update({ quizLibraryAssignments: assignments, updatedAt }),
      getVotes: readVoteCounts,
      getVoteRequesters: readVoteRequesters,
      clearQuizRankingAtomically: (id, location, clearedAt) => clearQuizRankingAtomically(db, id, location, clearedAt),
      async clearVotesAtomically(ownerWorkspaceId, kind) {
        const songIds = kind === 'pending' ? Object.keys(await readVoteCounts()) : [];
        const sungCounts = await clearVoteStateAtomically(db, ownerWorkspaceId, kind, songIds);
        return { counts: await readVoteCounts(), sungCounts };
      },
      incrementVote: (songId, location, requesterName) => incrementVoteAtomically(db, songId, location, requesterName),
      async finishVotesAtomically(ownerWorkspaceId) {
        const pendingSnapshot = await readVoteCounts();
        const songIds = Object.keys(pendingSnapshot);
        const sungCounts = await db.runTransaction(async (transaction) => {
          const workspaceRef = transaction.collection('song_request_workspaces').doc(ownerWorkspaceId);
          const workspaceResult = await workspaceRef.get();
          const currentWorkspace = Array.isArray(workspaceResult.data) ? workspaceResult.data[0] : workspaceResult.data;
          if (!currentWorkspace) throw new Error('AUTH_FAILED');
          const nextSungCounts = cleanVoteCounts(currentWorkspace.sungVoteCounts);
          const nextSungCountsByLocation = cleanLocationVoteCounts(currentWorkspace.sungVoteCountsByLocation);
          for (const songId of songIds) {
            const voteRef = transaction.collection('song_request_votes').doc(songId);
            const voteResult = await voteRef.get();
            const currentVote = Array.isArray(voteResult.data) ? voteResult.data[0] : voteResult.data;
            const count = Number(currentVote?.count) || 0;
            if (count <= 0) continue;
            nextSungCounts[songId] = (nextSungCounts[songId] || 0) + count;
            for (const locationKey of Object.values(ROADSHOW_LOCATION_KEYS)) {
              const locationCount = Number(currentVote?.locationCounts?.[locationKey]) || 0;
              if (locationCount > 0) nextSungCountsByLocation[locationKey][songId] = (nextSungCountsByLocation[locationKey][songId] || 0) + locationCount;
            }
            await voteRef.set({ count: 0, locationCounts: {}, updatedAt: new Date().toISOString() });
          }
          await workspaceRef.set(buildWritableWorkspace({
            ...currentWorkspace,
            sungVoteCounts: nextSungCounts,
            sungVoteCountsByLocation: nextSungCountsByLocation,
            updatedAt: new Date().toISOString(),
          }));
          return nextSungCounts;
        });
        return { counts: await readVoteCounts(), sungCounts };
      },
      adjustSungVoteAtomically: (ownerWorkspaceId, songId, delta, location) => adjustSungVoteAtomically(db, ownerWorkspaceId, songId, delta, location),
      adjustRoadshowSingCountAtomically: (ownerWorkspaceId, songId, delta, location, legacy, latest, eventId) => adjustRoadshowSingCountAtomically(db, ownerWorkspaceId, songId, delta, location, legacy, latest, eventId),
      recordRoadshowQuizAtomically: (ownerId, request, now) => recordRoadshowQuizAtomically(db, ownerId, request, now),
      clearRoadshowSingCountsAtomically: (ownerWorkspaceId, location, clearedAt) => clearRoadshowSingCountsAtomically(db, ownerWorkspaceId, location, clearedAt),
      migrateLegacyRoadshowSingCountsAtomically: (ownerWorkspaceId) => migrateLegacyRoadshowSingCountsAtomically(db, ownerWorkspaceId),
      async getSongRecords(workspaceId) {
        const pageSize = 1000;
        const records = [];
        for (let offset = 0; ; offset += pageSize) {
          const result = await songRecords.where({ workspaceId }).skip(offset).limit(pageSize).get();
          const page = result.data || [];
          records.push(...page);
          if (page.length < pageSize) return records;
        }
      },
      async getAllSongRecords() {
        const pageSize = 1000;
        const records = [];
        for (let offset = 0; ; offset += pageSize) {
          const result = await songRecords.skip(offset).limit(pageSize).get();
          const page = result.data || [];
          records.push(...page);
          if (page.length < pageSize) return records;
        }
      },
      async getAllRoadshows() {
        const pageSize = 1000;
        const records = [];
        for (let offset = 0; ; offset += pageSize) {
          const result = await workspaces.skip(offset).limit(pageSize).get();
          const page = result.data || [];
          for (const workspace of page) {
            records.push(...(workspace.roadshows || []).filter((record) => !record.deletedAt));
          }
          if (page.length < pageSize) return records;
        }
      },
      async getSongScores(workspaceId) {
        const pageSize = 100;
        const scores = [];
        for (let offset = 0; ; offset += pageSize) {
          const result = await songScores.where({ workspaceId }).skip(offset).limit(pageSize).get();
          const page = result.data || [];
          scores.push(...page);
          if (page.length < pageSize) return scores;
        }
      },
      async resolveSongScores(scores) {
        const fileIds = [...new Set(scores.flatMap((score) => score.pages || []))];
        if (!fileIds.length) return scores;
        const urlByFileId = new Map();
        for (let offset = 0; offset < fileIds.length; offset += 50) {
          const response = await app.getTempFileURL({ fileList: fileIds.slice(offset, offset + 50) });
          for (const item of response.fileList || []) {
            const fileId = item.fileID || item.fileid;
            const url = item.tempFileURL || item.download_url;
            if (fileId && url && (!item.code || item.code === 'SUCCESS')) urlByFileId.set(fileId, url);
          }
        }
        return scores.map((score) => ({ ...score, pageUrls: score.pages.map((page) => urlByFileId.get(page) || page) }));
      },
      deleteCopiedScoreFiles: fileList => app.deleteFile({ fileList }),
      copySongScorePage: copySongScorePageFile,
      async seedSongScoresFromOwner(targetWorkspaceId, ownerWorkspaceId, seededAt) {
        const pageSize = 100;
        const existingSongIds = new Set();
        for (let offset = 0; ; offset += pageSize) {
          const result = await songScores.where({ workspaceId: targetWorkspaceId }).skip(offset).limit(pageSize).get();
          const page = result.data || [];
          for (const score of page) if (score.songId) existingSongIds.add(score.songId);
          if (page.length < pageSize) break;
        }
        for (let offset = 0; ; offset += pageSize) {
          const result = await songScores.where({ workspaceId: ownerWorkspaceId }).skip(offset).limit(pageSize).get();
          const page = result.data || [];
          for (const source of page) {
            if (source.deletedAt || !source.songId || existingSongIds.has(source.songId)) continue;
            const pages = [];
            try {
              for (const fileID of source.pages || []) pages.push(await copySongScorePageFile(targetWorkspaceId, source.songId, fileID));
              await songScores.doc(songScoreDocumentId(targetWorkspaceId, source.songId)).set(buildSeededSongScore(source, targetWorkspaceId, pages, seededAt));
              existingSongIds.add(source.songId);
            } catch (error) {
              if (pages.length) { try { await app.deleteFile({ fileList: pages }); } catch {} }
              throw error;
            }
          }
          if (page.length < pageSize) return;
        }
      },
      saveCopiedSongScoreAtomically: (documentId, value) => db.runTransaction(async transaction => {
        const ref = transaction.collection('song_request_song_scores').doc(documentId);
        let current;
        try { const result = await ref.get(); current = Array.isArray(result.data) ? result.data[0] : result.data; }
        catch (error) { if (!/not found|does not exist/i.test(String(error?.message))) throw error; }
        if (current && !current.deletedAt && (current.pages?.length || current.lyrics || current.scoreNote)) throw new Error('SCORE_ALREADY_EXISTS');
        await ref.set(value);
      }),
      async uploadSongScorePage(workspaceId, songId, pageContent) {
        const songHash = crypto.createHash('sha256').update(songId.trim().toLocaleLowerCase()).digest('hex');
        const cloudPath = `song-request-scores/${workspaceId}/${songHash}/${crypto.randomUUID()}.jpg`;
        const uploaded = await app.uploadFile({ cloudPath, fileContent: pageContent });
        if (!uploaded?.fileID) throw new Error('SCORE_UPLOAD_FAILED');
        return uploaded.fileID;
      },
      // 录音分片上传：浏览器把大文件切成小片，云函数逐片写入云存储，
      // 最后在服务端合并成完整音频——绕开云函数请求体上限，也不需要开放存储桶写权限。
      async uploadRecordingChunk(workspaceId, songId, uploadId, index, content) {
        const songHash = crypto.createHash('sha256').update(songId.trim().toLocaleLowerCase()).digest('hex');
        const cloudPath = `song-request-recordings/${workspaceId}/${songHash}/_chunks/${uploadId}/${String(index).padStart(4, '0')}.part`;
        const uploaded = await app.uploadFile({ cloudPath, fileContent: content });
        if (!uploaded?.fileID) throw new Error('RECORDING_UPLOAD_FAILED');
        return uploaded.fileID;
      },
      async finishRecordingUpload(workspaceId, songId, uploadId, partFileIDs, ext) {
        const songHash = crypto.createHash('sha256').update(songId.trim().toLocaleLowerCase()).digest('hex');
        const allowedPrefix = `song-request-recordings/${workspaceId}/${songHash}/_chunks/${uploadId}/`;
        if (!Array.isArray(partFileIDs) || !partFileIDs.length || partFileIDs.length > 80) throw new Error('INVALID_RECORDING');
        if (partFileIDs.some(fileID => typeof fileID !== 'string' || !fileID.includes(allowedPrefix))) throw new Error('INVALID_RECORDING');
        const chunks = [];
        let totalBytes = 0;
        for (const fileID of partFileIDs) {
          const downloaded = await app.downloadFile({ fileID });
          const content = downloaded?.fileContent;
          if (!content?.length) throw new Error('RECORDING_UPLOAD_FAILED');
          const buffer = Buffer.isBuffer(content) ? content : Buffer.from(content);
          totalBytes += buffer.length;
          if (totalBytes > SONG_RECORDING_MERGE_MAX_BYTES) throw new Error('RECORDING_TOO_LARGE');
          chunks.push(buffer);
        }
        const merged = Buffer.concat(chunks);
        const cloudPath = `song-request-recordings/${workspaceId}/${songHash}/${crypto.randomUUID()}.${ext}`;
        const uploaded = await app.uploadFile({ cloudPath, fileContent: merged });
        if (!uploaded?.fileID) throw new Error('RECORDING_UPLOAD_FAILED');
        try { await app.deleteFile({ fileList: partFileIDs }); } catch { /* 分片清理失败不影响结果 */ }
        return uploaded.fileID;
      },
      // 换设备后本机没有原始音频，且签名地址直连可能撞上跨域；
      // 这里由云函数把文件取回来、按请求区间切片返回 base64，前端拼回整段。
      async readRecordingChunk(fileID, offset, length) {
        let downloaded;
        try {
          downloaded = await app.downloadFile({ fileID });
        } catch (error) {
          console.error('songRequestSync 录音代理读取失败', error);
          throw new Error('RECORDING_DOWNLOAD_FAILED');
        }
        const content = downloaded?.fileContent;
        if (!content?.length) throw new Error('RECORDING_DOWNLOAD_FAILED');
        const buffer = Buffer.isBuffer(content) ? content : Buffer.from(content);
        const slice = buffer.subarray(offset, Math.min(buffer.length, offset + length));
        return { base64: slice.toString('base64'), bytes: slice.length, totalBytes: buffer.length };
      },
      // 兜底读谱：按 fileID 直接把原图下载成 Buffer，绕开浏览器对 COS 签名地址的跨域限制。
      async downloadSongScorePage(fileID) {
        let downloaded;
        try {
          downloaded = await app.downloadFile({ fileID });
        } catch (error) {
          console.error('songRequestSync 谱页代理读取失败', error);
          throw new Error('SCORE_DOWNLOAD_FAILED');
        }
        const content = downloaded?.fileContent;
        if (!content?.length) throw new Error('SCORE_DOWNLOAD_FAILED');
        const bytes = Buffer.isBuffer(content) ? content : Buffer.from(content);
        if (bytes.length > SCORE_PAGE_PROXY_MAX_BYTES) throw new Error('SCORE_PAGE_TOO_LARGE');
        return bytes;
      },
      saveSongScoreAtomically: (documentId, value) => db.runTransaction(async (transaction) => {
        const ref = transaction.collection('song_request_song_scores').doc(documentId);
        await ref.set(value);
      }),
      deleteSongScoreAtomically: (documentId, workspaceId, songId, deletedAt) => db.runTransaction(async (transaction) => {
        const ref = transaction.collection('song_request_song_scores').doc(documentId);
        await ref.set({ workspaceId, songId, deletedAt, updatedAt: deletedAt });
      }),
      async getArtistSettings(accountId) {
        try {
          const result = await artistSettings.doc(!accountId || accountId === workspaceId(FEATURED_SONGS_OWNER_ALIAS) ? 'global' : accountId).get();
          return Array.isArray(result.data) ? (result.data[0] ?? null) : (result.data ?? null);
        } catch (error) {
          if (/not found|does not exist/i.test(String(error?.message))) return null;
          throw error;
        }
      },
      saveArtistSettingsAtomically: (ownerWorkspaceId, expectedRevision, snapshot) => db.runTransaction(async (transaction) => {
        const ref = transaction.collection('song_request_artist_settings').doc(ownerWorkspaceId === workspaceId(FEATURED_SONGS_OWNER_ALIAS) ? 'global' : ownerWorkspaceId);
        let current = null;
        try {
          const result = await ref.get();
          current = Array.isArray(result.data) ? (result.data[0] ?? null) : (result.data ?? null);
        } catch (error) {
          if (!/not found|does not exist/i.test(String(error?.message))) throw error;
        }
        if (!current) {
          if (expectedRevision !== null) throw new Error('CONFLICT');
        } else {
          if (current.ownerWorkspaceId !== ownerWorkspaceId) throw new Error('AUTH_FAILED');
          if (current.revision !== expectedRevision) throw new Error('CONFLICT');
        }
        const saved = {
          ...snapshot,
          ownerWorkspaceId,
          revision: current ? current.revision + 1 : 1,
          updatedAt: new Date().toISOString(),
        };
        await ref.set(saved);
        return saved;
      }),
      saveSongRecordAtomically: (documentId, value, onlyIfMissing = false) => db.runTransaction(async (transaction) => {
        const ref = transaction.collection('song_request_song_records').doc(documentId);
        let current = null;
        try {
          const result = await ref.get();
          current = Array.isArray(result.data) ? result.data[0] : result.data;
        } catch (error) {
          if (!/not found|does not exist/i.test(String(error?.message))) throw error;
        }
        if (onlyIfMissing && current) return { record: current, added: false };
        if (current?.deletedAt) throw new Error('NOT_FOUND');
        await ref.set(value);
        return { record: value, added: true };
      }),
      saveSongRecordsAtomically: (items) => db.runTransaction(async (transaction) => {
        const writable = [];
        for (const { documentId, value } of items) {
          const ref = transaction.collection('song_request_song_records').doc(documentId);
          let current = null;
          try {
            const result = await ref.get();
            current = Array.isArray(result.data) ? result.data[0] : result.data;
          } catch (error) {
            if (!/not found|does not exist/i.test(String(error?.message))) throw error;
          }
          if (current?.deletedAt) throw new Error('NOT_FOUND');
          writable.push({ ref, value });
        }
        for (const { ref, value } of writable) await ref.set(value);
      }),
      softDeleteSongRecordAtomically: (documentId, workspaceId, deletedAt) => db.runTransaction(async (transaction) => {
        const ref = transaction.collection('song_request_song_records').doc(documentId);
        let current;
        try {
          const result = await ref.get();
          current = Array.isArray(result.data) ? result.data[0] : result.data;
        } catch (error) {
          if (/not found|does not exist/i.test(String(error?.message))) throw new Error('NOT_FOUND');
          throw error;
        }
        await ref.set(buildSoftDeletedSongRecord(current, workspaceId, deletedAt));
      }),
      now: () => new Date().toISOString(),
      logError: (error) => console.error('songRequestSync failed', error),
    });
  }
  return defaultHandler(event);
};

exports.createHandler = createHandler;
exports.updateAudienceSongsAtomically = updateAudienceSongsAtomically;
exports.syncAudienceSongTagsAtomically = syncAudienceSongTagsAtomically;
exports.clearVoteStateAtomically = clearVoteStateAtomically;
exports.adjustRoadshowSingCountAtomically = adjustRoadshowSingCountAtomically;
exports.recordRoadshowQuizAtomically = recordRoadshowQuizAtomically;
exports.clearRoadshowSingCountsAtomically = clearRoadshowSingCountsAtomically;
exports.migrateLegacyRoadshowSingCountsAtomically = migrateLegacyRoadshowSingCountsAtomically;
exports.clearQuizRankingAtomically = clearQuizRankingAtomically;
exports.filterQuizRankingRoadshows = filterQuizRankingRoadshows;
exports.incrementVoteAtomically = incrementVoteAtomically;
exports.buildWritableWorkspace = buildWritableWorkspace;
exports.updateWorkspaceRecordingsAtomically = updateWorkspaceRecordingsAtomically;
exports.buildSoftDeletedSongRecord = buildSoftDeletedSongRecord;
exports.buildPublicPracticeRanking = buildPublicPracticeRanking;
exports.buildPublicQuizRanking = buildPublicQuizRanking;
exports.buildPublicQuizParticipantRanking = buildPublicQuizParticipantRanking;
exports.publicArtistSettings = publicArtistSettings;
