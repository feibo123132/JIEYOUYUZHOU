const assert = require('node:assert/strict');
const { existsSync, readFileSync } = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const crypto = require('node:crypto');

// Existing accounts predate invitation-only signup; provision them directly as fixtures.
async function seedExistingAccount(store, { alias, password }) {
  const id = crypto.createHash('sha256').update(alias.trim().toLowerCase()).digest('hex');
  const passwordSalt = crypto.randomBytes(16).toString('hex');
  await store.setWorkspace(id, { alias, passwordSalt, passwordHash: crypto.scryptSync(password, passwordSalt, 32).toString('hex'), roadshows: [] });
}

const functionPath = path.join(__dirname, '..', 'cloudfunctions', 'songRequestSync', 'index.js');
const validationPath = path.join(__dirname, '..', 'cloudfunctions', 'songRequestSync', 'validation.js');
const cloudbaseConfigPath = path.join(__dirname, '..', 'cloudbaserc.json');

test('audience song tags sync per account, merge device edits, and preserve removals on retry and import', async () => {
  const { createHandler, syncAudienceSongTagsAtomically } = loadFunction();
  const store = memoryStore();
  let queued = Promise.resolve();
  const db = {
    runTransaction(callback) {
      const operation = queued.then(() => callback({
        collection: () => ({ doc: id => ({
          get: async () => ({ data: await store.getWorkspace(id) }),
          set: value => store.setWorkspace(id, value),
        }) }),
      }));
      queued = operation.catch(() => {});
      return operation;
    },
  };
  store.syncAudienceSongTagsAtomically = (id, request) => syncAudienceSongTagsAtomically(db, id, request);
  const handler = createHandler(store);
  const owner = { alias: 'tag-owner', password: 'fixture-password' };
  const other = { alias: 'tag-other', password: 'other-fixture-password' };
  await seedExistingAccount(store, owner);
  await seedExistingAccount(store, other);
  const sync = (credentials, payload = {}) => handler({ action: 'audienceSongTags:sync', ...credentials, ...payload });
  const mark = { operationId: 'device-one-mark', tag: 'practice', songId: 'qing-tian', marked: true };
  const star = { operationId: 'device-two-star', tag: 'featured', songId: 'qing-tian', marked: true };

  assert.deepEqual(await sync({ ...owner, password: 'wrong-password' }), { ok: false, error: 'AUTH_FAILED' });
  assert.deepEqual(await sync(owner, { changes: [{ ...mark, tag: 'other' }] }), { ok: false, error: 'INVALID_AUDIENCE_SONG_TAGS' });
  const updates = await Promise.all([sync(owner, { changes: [mark] }), sync(owner, { changes: [star] })]);
  assert.ok(updates.every(update => update.ok));
  assert.deepEqual(await sync(owner), { ok: true, tags: { practice: ['qing-tian'], featured: ['qing-tian'] } });
  assert.deepEqual(await sync(other), { ok: true, tags: { practice: [], featured: [] } });

  assert.ok((await sync(owner, { changes: [{ ...mark, operationId: 'device-two-unmark', marked: false }] })).ok);
  const replay = await sync(owner, { changes: [mark], legacy: { practice: ['qing-tian', 'hua-hai'], featured: [] } });
  assert.deepEqual(replay, { ok: true, tags: { practice: ['hua-hai'], featured: ['qing-tian'] } });
  assert.deepEqual(await sync(owner), replay);
});

test('CloudBase deployment config points directly at the small function directory', () => {
  const config = JSON.parse(readFileSync(cloudbaseConfigPath, 'utf8'));
  assert.equal(config.functionRoot, 'cloudfunctions');
  assert.deepEqual(config.functions, [{
    name: 'songRequestSync',
    dir: 'cloudfunctions/songRequestSync',
    runtime: 'Nodejs20.19',
    handler: 'index.main',
    installDependency: true,
    timeout: 60,
  }]);
});

test('recording markers and gain sync privately and survive older clients saving trims', async () => {
  const store = memoryStore();
  const handler = loadFunction().createHandler(store);
  const account = { alias: 'recording-owner', password: 'recording-fixture-password' };
  const other = { alias: 'other-listener', password: 'other-fixture-password' };
  await seedExistingAccount(store, account);
  await seedExistingAccount(store, other);
  const recording = {
    id: 'rec-1', title: '录音', songId: 'song-1', songTitle: '我们俩', songArtist: '郭顶',
    fileID: `cloud://fixture/song-request-recordings/${'a'.repeat(64)}/${'b'.repeat(64)}/take.mp3`,
    fileName: 'take.mp3', mimeType: 'audio/mpeg', size: 100, duration: 30, clipStart: 0, clipEnd: 30,
    createdAt: '2026-08-25T12:00:00.000Z', updatedAt: '2026-08-25T12:00:00.000Z',
  };
  const originalMarker = { time: 23.456, note: '这里很好听\n✅ 原调', color: '#fda4af' };
  const markers = [{ ...originalMarker, topic: '原调' }];
  const save = fields => handler({ action: 'recordings:save', ...account, recording: { ...recording, ...fields } });
  const pull = credentials => handler({ action: 'recordings:pull', ...credentials });
  assert.equal((await save({})).recording.markers, undefined);
  assert.deepEqual((await save({ markers })).recording.markers, markers);
  const trimmed = await save({ clipEnd: 20 });
  assert.equal(trimmed.recording.clipEnd, 20);
  assert.deepEqual(trimmed.recording.markers, markers);
  assert.deepEqual((await pull(account)).recordings[0].markers, markers);
  assert.deepEqual((await save({ markers: [originalMarker] })).recording.markers, markers);
  assert.deepEqual((await save({ markers: [{ ...originalMarker, topic: '' }] })).recording.markers,
    [{ ...originalMarker, topic: '' }]);
  assert.deepEqual((await pull(other)).recordings, []);
  assert.equal((await save({ markers: [{ ...markers[0], time: 31 }] })).ok, false);
  assert.deepEqual((await save({ markers: [] })).recording.markers, []);
  assert.deepEqual((await save({})).recording.markers, []);

  const gain = { overallDb: 3, ranges: [{ start: 4, end: 8, db: -6 }, { start: 12, end: 14, db: 2 }] };
  assert.deepEqual((await save({ gain })).recording.gain, gain);
  assert.deepEqual((await save({ clipEnd: 9 })).recording.gain, gain);
  assert.deepEqual((await pull(account)).recordings[0].gain, gain);
  assert.equal((await save({ gain: { ...gain, ranges: [...gain.ranges, { start: 13, end: 30, db: 1 }] } })).ok, false);
  const reset = { overallDb: 0, ranges: [] };
  assert.deepEqual((await save({ gain: reset })).recording.gain, reset);
  assert.deepEqual((await pull(account)).recordings[0].gain, reset);
  assert.deepEqual((await pull(other)).recordings, []);
});

test('recording ratings merge concurrent devices and survive older trim saves and retries', async () => {
  const store = memoryStore();
  const { createHandler, updateWorkspaceRecordingsAtomically } = loadFunction();
  let queued = Promise.resolve();
  const db = {
    runTransaction(callback) {
      const operation = queued.then(() => callback({
        collection: () => ({ doc: id => ({
          get: async () => ({ data: await store.getWorkspace(id) }),
          set: value => store.setWorkspace(id, value),
        }) }),
      }));
      queued = operation.catch(() => {});
      return operation;
    },
  };
  store.updateWorkspaceRecordings = (id, update) => updateWorkspaceRecordingsAtomically(db, id, update);
  const handler = createHandler(store);
  const account = { alias: 'rating-owner', password: 'rating-fixture-password' };
  await seedExistingAccount(store, account);
  const recording = {
    id: 'rec-history', title: '录音', songId: 'song-1', songTitle: '测试歌曲', songArtist: '测试歌手',
    fileID: `cloud://fixture/song-request-recordings/${'a'.repeat(64)}/${'b'.repeat(64)}/take.mp3`,
    fileName: 'take.mp3', mimeType: 'audio/mpeg', size: 100, duration: 30, clipStart: 0, clipEnd: 30,
    createdAt: '2026-11-01T10:00:00.000Z', updatedAt: '2026-11-01T10:00:00.000Z',
  };
  const save = fields => handler({ action: 'recordings:save', ...account, recording: { ...recording, ...fields } });
  const pull = async () => (await handler({ action: 'recordings:pull', ...account })).recordings[0];
  const old = { id: 'legacy-87', score: 87 };
  const pc = { id: 'device-pc', score: 95, ratedAt: '2026-11-24T11:00:00.000Z' };
  const phone = { id: 'device-phone', score: 91, ratedAt: '2026-11-24T11:02:00.000Z' };
  const later = { id: 'later', score: 93, ratedAt: '2026-11-24T12:02:00.000Z' };
  const separate = { id: 'separate', score: 96, ratedAt: '2026-11-24T13:02:00.001Z' };
  assert.equal((await save({ score: 87 })).recording?.score, 87);

  const rated = await Promise.all([save({ scoreHistory: [pc] }), save({ scoreHistory: [old, phone] })]);
  assert.ok(rated.every(result => result.ok));
  assert.deepEqual((await pull()).scoreHistory, [old, { ...phone, firstRatedAt: pc.ratedAt }]);
  assert.equal((await pull()).score, 91);
  assert.equal((await save({ score: 87, clipEnd: 20 })).recording?.clipEnd, 20);
  assert.equal((await pull()).score, 91);
  assert.equal((await save({ scoreHistory: [old, pc], clipEnd: 20 })).ok, true);
  assert.deepEqual((await pull()).scoreHistory, [old, { ...phone, firstRatedAt: pc.ratedAt }]);
  assert.equal((await save({ scoreHistory: [later, separate] })).ok, true);
  assert.equal((await save({ scoreHistory: [pc, phone, later, separate] })).ok, true);
  assert.deepEqual((await pull()).scoreHistory, [old, { ...later, firstRatedAt: pc.ratedAt }, separate]);
  assert.equal((await save({ scoreHistory: [{ ...phone, firstRatedAt: later.ratedAt }] })).error, 'INVALID_RECORDING');
  assert.equal((await save({ scoreHistory: [{ ...pc, score: 101 }] })).error, 'INVALID_RECORDING');
  assert.equal((await save({ scoreHistory: [{ ...pc, ratedAt: 'invalid' }] })).error, 'INVALID_RECORDING');
  assert.equal((await save({ scoreHistory: [pc, pc] })).error, 'INVALID_RECORDING');
  assert.equal((await handler({ action: 'recordings:delete', ...account, id: recording.id })).ok, true);
  assert.equal((await save({ scoreHistory: [old, pc] })).error, 'NOT_FOUND');
});

function loadFunction() {
  assert.ok(existsSync(functionPath), 'songRequestSync cloud function must exist');
  return require(functionPath);
}

function memoryStore() {
  const workspaces = new Map();
  const votes = new Map();
  const songRecords = new Map();
  const songScores = new Map();
  const locationKeys = { '医大（武鸣）': 'medicalWuming', '医大（本部）': 'medicalMain', '南湖': 'nanhu' };
  let artistSettings = null;
  const personalSettings = new Map();
  const ownerId = crypto.createHash('sha256').update('2421415030@qq.com').digest('hex');
  const scoreDocumentId = (workspaceId, songId) => crypto.createHash('sha256').update(`${workspaceId}:score:${songId}`).digest('hex');
  return {
    workspaces,
    votes,
    songRecords,
    songScores,
    get artistSettings() { return artistSettings; },
    getWorkspace: async (id) => workspaces.get(id) ?? null,
    setWorkspace: async (id, value) => { workspaces.set(id, structuredClone(value)); },
    registerWithInvitation: async (id, account, code, now) => {
      if (workspaces.has(id)) throw new Error('ALREADY_REGISTERED');
      const inviteId = `invite-${crypto.createHash('sha256').update(code.trim().toUpperCase()).digest('hex')}`;
      const invite = workspaces.get(inviteId);
      if (!invite || invite.kind !== 'invitation' || invite.usedAt || invite.revokedAt
        || !(Date.parse(invite.expiresAt) > Date.parse(now))
        || (invite.boundAlias && invite.boundAlias !== account.alias.trim().toLowerCase())) throw new Error('INVALID_INVITATION');
      workspaces.set(inviteId, { ...invite, usedAt: now, usedBy: id });
      workspaces.set(id, structuredClone(account));
    },
    revokeInvitation: async (code, now) => {
      const inviteId = `invite-${crypto.createHash('sha256').update(code.trim().toUpperCase()).digest('hex')}`;
      const invite = workspaces.get(inviteId);
      if (!invite || invite.kind !== 'invitation') throw new Error('INVALID_INVITATION');
      workspaces.set(inviteId, { ...invite, revokedAt: now });
    },
    setFeaturedSongIds: async (id, songIds, updatedAt) => {
      workspaces.set(id, { ...workspaces.get(id), featuredSongIds: structuredClone(songIds), updatedAt });
    },
    setQuizLibraryAssignments: async (id, assignments, updatedAt) => {
      workspaces.set(id, { ...workspaces.get(id), quizLibraryAssignments: structuredClone(assignments), updatedAt });
    },
    getVotes: async (location) => Object.fromEntries([...votes.entries()].flatMap(([songId, vote]) => {
      const count = location ? vote.locationCounts?.[locationKeys[location]] || 0 : vote.count;
      return count > 0 ? [[songId, count]] : [];
    })),
    getVoteRequesters: async (location) => Object.fromEntries([...votes.entries()].flatMap(([songId, vote]) => {
      const key = locationKeys[location];
      const count = location ? vote.locationCounts?.[key] || 0 : vote.count;
      const names = location ? vote.locationRequesterNames?.[key] || [] : vote.requesterNames || [];
      return count > 0 && names.length ? [[songId, names]] : [];
    })),
    incrementVote: async (songId, location, requesterName) => {
      const current = votes.get(songId) || { count: 0, locationCounts: {}, requesterNames: [], locationRequesterNames: {} };
      const key = locationKeys[location];
      const name = typeof requesterName === 'string' ? requesterName.trim() : '';
      const requesterNames = name ? [name, ...(current.requesterNames || []).filter((item) => item !== name)].slice(0, 8) : current.requesterNames || [];
      const locationRequesterNames = structuredClone(current.locationRequesterNames || {});
      if (key && name) locationRequesterNames[key] = [name, ...(locationRequesterNames[key] || []).filter((item) => item !== name)].slice(0, 8);
      const next = {
        count: current.count + 1,
        locationCounts: { ...current.locationCounts, ...(key ? { [key]: (current.locationCounts[key] || 0) + 1 } : {}) },
        requesterNames,
        locationRequesterNames,
      };
      votes.set(songId, next);
      return next.count;
    },
    finishVotesAtomically: async (ownerWorkspaceId) => {
      const workspace = workspaces.get(ownerWorkspaceId);
      const sungCounts = { ...(workspace?.sungVoteCounts || {}) };
      const sungVoteCountsByLocation = structuredClone(workspace?.sungVoteCountsByLocation || {});
      for (const [songId, vote] of votes) {
        if (vote.count > 0) sungCounts[songId] = (sungCounts[songId] || 0) + vote.count;
        for (const [key, count] of Object.entries(vote.locationCounts || {})) {
          sungVoteCountsByLocation[key] ||= {};
          sungVoteCountsByLocation[key][songId] = (sungVoteCountsByLocation[key][songId] || 0) + count;
        }
      }
      votes.clear();
      workspaces.set(ownerWorkspaceId, { ...workspace, sungVoteCounts: sungCounts, sungVoteCountsByLocation });
      return { counts: {}, sungCounts: structuredClone(sungCounts) };
    },
    adjustSungVoteAtomically: async (ownerWorkspaceId, songId, delta) => {
      const workspace = workspaces.get(ownerWorkspaceId);
      const sungVoteCounts = { ...(workspace?.sungVoteCounts || {}) };
      const next = Math.max(0, (sungVoteCounts[songId] || 0) + delta);
      if (next) sungVoteCounts[songId] = next;
      else delete sungVoteCounts[songId];
      workspaces.set(ownerWorkspaceId, { ...workspace, sungVoteCounts });
      return structuredClone(sungVoteCounts);
    },
    adjustRoadshowSingCountAtomically: async (ownerWorkspaceId, songId, delta) => {
      const workspace = workspaces.get(ownerWorkspaceId);
      const roadshowSingCounts = { ...(workspace?.roadshowSingCounts || {}) };
      const next = Math.max(0, (roadshowSingCounts[songId] || 0) + delta);
      if (next) roadshowSingCounts[songId] = next;
      else delete roadshowSingCounts[songId];
      workspaces.set(ownerWorkspaceId, { ...workspace, roadshowSingCounts });
      return structuredClone(roadshowSingCounts);
    },
    migrateLegacyRoadshowSingCountsAtomically: async (ownerWorkspaceId) => {
      const workspace = workspaces.get(ownerWorkspaceId);
      const roadshowSingCounts = { ...(workspace?.roadshowSingCounts || {}) };
      const sungCounts = { ...(workspace?.sungVoteCounts || {}) };
      if (Object.keys(roadshowSingCounts).length || !Object.keys(sungCounts).length) {
        return { roadshowSingCounts: structuredClone(roadshowSingCounts), sungCounts: structuredClone(sungCounts), migrated: false };
      }
      workspaces.set(ownerWorkspaceId, {
        ...workspace,
        roadshowSingCounts: sungCounts,
        sungVoteCounts: {},
        sungVoteCountsByLocation: {},
      });
      return { roadshowSingCounts: structuredClone(sungCounts), sungCounts: {}, migrated: true };
    },
    getSongRecords: async (workspaceId) => [...songRecords.values()]
      .filter((record) => record.workspaceId === workspaceId && !record.deletedAt)
      .map((record) => structuredClone(record)),
    getAllSongRecords: async () => [...songRecords.values()].map((record) => structuredClone(record)),
    getAllRoadshows: async () => [...workspaces.values()].flatMap((workspace) => (
      workspace.roadshows || []
    )).filter((record) => !record.deletedAt).map((record) => structuredClone(record)),
    saveSongRecordAtomically: async (documentId, value, onlyIfMissing = false) => {
      const current = songRecords.get(documentId);
      if (onlyIfMissing && current) return { record: structuredClone(current), added: false };
      if (current?.deletedAt) throw new Error('NOT_FOUND');
      songRecords.set(documentId, structuredClone(value));
      return { record: structuredClone(value), added: true };
    },
    saveSongRecordsAtomically: async (items) => {
      for (const { documentId, value } of items) {
        const current = songRecords.get(documentId);
        if (current?.deletedAt) throw new Error('NOT_FOUND');
      }
      for (const { documentId, value } of items) songRecords.set(documentId, structuredClone(value));
    },
    softDeleteSongRecordAtomically: async (documentId, workspaceId, deletedAt) => {
      const current = songRecords.get(documentId);
      if (!current || current.workspaceId !== workspaceId || current.deletedAt) throw new Error('NOT_FOUND');
      songRecords.set(documentId, { ...current, deletedAt, updatedAt: deletedAt });
    },
    getSongScores: async (workspaceId) => [...songScores.values()]
      .filter((score) => score.workspaceId === workspaceId)
      .map((score) => structuredClone(score)),
    resolveSongScores: async (scores) => scores.map((score) => structuredClone(score)),
    copySongScorePage: async (workspaceId, songId, fileID) => `${fileID}::copy:${workspaceId}:${songId}`,
    seedSongScoresFromOwner: async (targetWorkspaceId, ownerWorkspaceId, seededAt) => {
      const existingSongIds = new Set([...songScores.values()]
        .filter((score) => score.workspaceId === targetWorkspaceId)
        .map((score) => score.songId));
      for (const source of [...songScores.values()].filter((score) => score.workspaceId === ownerWorkspaceId)) {
        if (source.deletedAt || existingSongIds.has(source.songId)) continue;
        const pages = [];
        for (const page of source.pages || []) pages.push(`${page}::copy:${targetWorkspaceId}:${source.songId}`);
        const { scoreNote: _scoreNote, pageUrls: _pageUrls, ...seededScore } = structuredClone(source);
        songScores.set(scoreDocumentId(targetWorkspaceId, source.songId), {
          ...seededScore,
          workspaceId: targetWorkspaceId,
          pages,
          updatedAt: seededAt,
        });
        existingSongIds.add(source.songId);
      }
    },
    saveCopiedSongScoreAtomically: async (documentId, value) => {
      const current = songScores.get(documentId);
      if (current && !current.deletedAt && (current.pages?.length || current.lyrics)) throw new Error('SCORE_ALREADY_EXISTS');
      songScores.set(documentId, structuredClone(value));
    },
    saveSongScoreAtomically: async (documentId, value) => {
      songScores.set(documentId, structuredClone(value));
    },
    deleteSongScoreAtomically: async (documentId, workspaceId, songId, deletedAt) => {
      songScores.set(documentId, { workspaceId, songId, deletedAt, updatedAt: deletedAt });
    },
    getArtistSettings: async (id) => structuredClone(!id || id === ownerId ? artistSettings : personalSettings.get(id) ?? null),
    saveArtistSettingsAtomically: async (ownerWorkspaceId, expectedRevision, snapshot) => {
      if (ownerWorkspaceId !== ownerId) {
        const current = personalSettings.get(ownerWorkspaceId);
        if ((current?.revision ?? null) !== expectedRevision) throw new Error('CONFLICT');
        const saved = { ...structuredClone(snapshot), ownerWorkspaceId, revision: (current?.revision || 0) + 1, updatedAt: '2026-08-25T12:00:00.000Z' };
        personalSettings.set(ownerWorkspaceId, saved); return structuredClone(saved);
      }
      if (!artistSettings) {
        if (expectedRevision !== null) throw new Error('CONFLICT');
        artistSettings = { ...structuredClone(snapshot), ownerWorkspaceId, revision: 1, updatedAt: '2026-08-25T12:00:00.000Z' };
        return structuredClone(artistSettings);
      }
      if (artistSettings.ownerWorkspaceId !== ownerWorkspaceId) throw new Error('AUTH_FAILED');
      if (expectedRevision !== artistSettings.revision) throw new Error('CONFLICT');
      artistSettings = { ...structuredClone(snapshot), ownerWorkspaceId, revision: artistSettings.revision + 1, updatedAt: '2026-08-25T12:00:00.000Z' };
      return structuredClone(artistSettings);
    },
    now: () => '2026-08-25T12:00:00.000Z',
  };
}

const artistSettingsPayload = () => ({
  version: 1,
  artistOrder: ['周杰伦', '林俊杰'],
  songOrder: ['qing-tian', 'dao-xiang'],
  customAvatars: { 周杰伦: 'data:image/png;base64,iVBORw0KGgo=' },
  avatarAdjustments: { 周杰伦: { x: 50, y: 28, scale: 1.4, rotation: 0 } },
});

test('validates public and private actions without rejecting platform metadata', () => {
  assert.ok(existsSync(validationPath), 'songRequestSync validation must exist');
  const { validateRequest } = require(validationPath);

  assert.deepEqual(validateRequest({ action: 'votes:increment', songId: 'qing-tian', userInfo: { uid: 'u1' } }), {
    action: 'votes:increment', songId: 'qing-tian',
  });
  assert.deepEqual(validateRequest({ action: 'votes:increment', songId: 'qing-tian', requesterName: ' 小刘 ' }), {
    action: 'votes:increment', songId: 'qing-tian', requesterName: '小刘',
  });
  assert.deepEqual(validateRequest({ action: 'votes:finishAll', alias: '2421415030@qq.com', password: 'guitar-2026' }), {
    action: 'votes:finishAll', alias: '2421415030@qq.com', password: 'guitar-2026',
  });
  assert.deepEqual(validateRequest({ action: 'votes:adjustSung', alias: '2421415030@qq.com', password: 'guitar-2026', songId: 'qing-tian', delta: 1 }), {
    action: 'votes:adjustSung', alias: '2421415030@qq.com', password: 'guitar-2026', songId: 'qing-tian', delta: 1,
  });
  assert.deepEqual(validateRequest({ action: 'roadshowSings:pull', alias: '2421415030@qq.com', password: 'guitar-2026' }), {
    action: 'roadshowSings:pull', alias: '2421415030@qq.com', password: 'guitar-2026',
  });
  assert.deepEqual(validateRequest({ action: 'roadshowSings:migrateLegacy', alias: '2421415030@qq.com', password: 'guitar-2026' }), {
    action: 'roadshowSings:migrateLegacy', alias: '2421415030@qq.com', password: 'guitar-2026',
  });
  assert.deepEqual(validateRequest({ action: 'roadshowSings:adjust', alias: '2421415030@qq.com', password: 'guitar-2026', songId: 'qing-tian', delta: 1 }), {
    action: 'roadshowSings:adjust', alias: '2421415030@qq.com', password: 'guitar-2026', songId: 'qing-tian', delta: 1,
  });
  assert.deepEqual(validateRequest({ action: 'roadshows:publicQuizRanking', location: '医大（武鸣）' }), { action: 'roadshows:publicQuizRanking', location: '医大（武鸣）' });
  assert.deepEqual(validateRequest({ action: 'votes:pull', location: '南湖' }), { action: 'votes:pull', location: '南湖' });
  assert.throws(() => validateRequest({ action: 'votes:pull', location: '其他' }), /INVALID_LOCATION/);
  assert.throws(() => validateRequest({ action: 'roadshows:register', alias: '', password: '123456' }), /INVALID_ALIAS/);
  assert.throws(() => validateRequest({ action: 'roadshows:register', alias: 'JIEYOU', password: '123' }), /INVALID_PASSWORD/);
})

test('站主调整游客点歌已唱次数会保存为全设备共用的云端累计值', async () => {
  const { createHandler } = loadFunction();
  const store = memoryStore();
  const auth = { alias: '2421415030@qq.com', password: 'guitar-2026' };
  await seedExistingAccount(store, auth);
  const handler = createHandler(store);
  assert.deepEqual(await handler({ action: 'votes:adjustSung', ...auth, songId: 'qing-tian', delta: 1 }), { ok: true, sungCounts: { 'qing-tian': 1 } });
  assert.deepEqual(await handler({ action: 'votes:adjustSung', ...auth, songId: 'qing-tian', delta: -1 }), { ok: true, sungCounts: {} });
  await seedExistingAccount(store, { alias: 'visitor', password: 'guitar-2026' });
  assert.deepEqual(await handler({ action: 'votes:adjustSung', alias: 'visitor', password: 'guitar-2026', songId: 'qing-tian', delta: 1 }), { ok: false, error: 'AUTH_FAILED' });
});

test('站主路演演唱次数和游客点歌已唱次数分开保存', async () => {
  const { createHandler } = loadFunction();
  const store = memoryStore();
  const auth = { alias: '2421415030@qq.com', password: 'guitar-2026' };
  await seedExistingAccount(store, auth);
  const handler = createHandler(store);

  assert.deepEqual(await handler({ action: 'votes:adjustSung', ...auth, songId: 'qing-tian', delta: 1 }), { ok: true, sungCounts: { 'qing-tian': 1 } });
  assert.deepEqual(await handler({ action: 'roadshowSings:adjust', ...auth, songId: 'qing-tian', delta: 1 }), { ok: true, roadshowSingCounts: { 'qing-tian': 1 } });
  assert.deepEqual(await handler({ action: 'roadshowSings:adjust', ...auth, songId: 'qing-tian', delta: 1 }), { ok: true, roadshowSingCounts: { 'qing-tian': 2 } });
  assert.deepEqual(await handler({ action: 'votes:pull' }), { ok: true, counts: {}, sungCounts: { 'qing-tian': 1 } });
  assert.deepEqual(await handler({ action: 'roadshowSings:pull', ...auth }), { ok: true, roadshowSingCounts: { 'qing-tian': 2 } });
});

test('旧的已唱累计可一次性迁入路演演唱并清空游客点歌已唱', async () => {
  const { createHandler } = loadFunction();
  const store = memoryStore();
  const auth = { alias: '2421415030@qq.com', password: 'guitar-2026' };
  await seedExistingAccount(store, auth);
  const handler = createHandler(store);

  assert.deepEqual(await handler({ action: 'votes:adjustSung', ...auth, songId: 'qing-tian', delta: 1 }), { ok: true, sungCounts: { 'qing-tian': 1 } });
  assert.deepEqual(await handler({ action: 'votes:adjustSung', ...auth, songId: 'xin-qiang', delta: 1 }), { ok: true, sungCounts: { 'qing-tian': 1, 'xin-qiang': 1 } });
  assert.deepEqual(await handler({ action: 'roadshowSings:migrateLegacy', ...auth }), {
    ok: true,
    roadshowSingCounts: { 'qing-tian': 1, 'xin-qiang': 1 },
    sungCounts: {},
    migrated: true,
  });
  assert.deepEqual(await handler({ action: 'votes:pull' }), { ok: true, counts: {}, sungCounts: {} });
  assert.deepEqual(await handler({ action: 'roadshowSings:pull', ...auth }), { ok: true, roadshowSingCounts: { 'qing-tian': 1, 'xin-qiang': 1 } });
  assert.deepEqual(await handler({ action: 'roadshowSings:migrateLegacy', ...auth }), {
    ok: true,
    roadshowSingCounts: { 'qing-tian': 1, 'xin-qiang': 1 },
    sungCounts: {},
    migrated: false,
  });
});

test('谱子云函数逐页接收压缩图片，并只用云存储引用保存谱子', () => {
  const { validateRequest } = require(validationPath);
  const auth = { alias: 'JIEYOU', password: 'guitar-2026' };
  const pageBytes = Buffer.from([0xff, 0xd8, 0xff, 0xdb, 0x00, 0x43]);
  const pageDataUrl = `data:image/jpeg;base64,${pageBytes.toString('base64')}`;
  const fileId = `cloud://env-123/song-request-scores/${'a'.repeat(64)}/${'b'.repeat(64)}/123e4567-e89b-12d3-a456-426614174000.jpg`;
  const storedScore = {
    id: 'score-qing-tian', songId: 'qing-tian', songTitle: '晴天', songArtist: '周杰伦',
    pages: [fileId],
  };
  const score = { ...storedScore, updatedAt: '2026-09-02T08:00:00.000Z' };

  assert.deepEqual(validateRequest({ action: 'songScores:save', ...auth, score }), {
    action: 'songScores:save', ...auth, score: storedScore,
  });
  assert.deepEqual(validateRequest({ action: 'songScores:uploadPage', ...auth, songId: 'qing-tian', pageDataUrl }), {
    action: 'songScores:uploadPage', ...auth, songId: 'qing-tian', pageContent: pageBytes,
  });
  assert.throws(() => validateRequest({
    action: 'songScores:save', ...auth,
    score: { ...score, pages: ['data:image/jpeg;base64,/9j/'] },
  }), /INVALID_SONG_SCORE/);
  assert.throws(() => validateRequest({
    action: 'songScores:uploadPage', ...auth, songId: 'qing-tian',
    pageDataUrl: 'data:image/jpeg;base64,SGVsbG8=',
  }), /INVALID_SONG_SCORE/);
  assert.deepEqual(validateRequest({ action: 'songScores:save', ...auth, score: { ...storedScore, pages: [], lyrics: '第一句\n第二句' } }).score, {
    ...storedScore, pages: [], lyrics: '第一句\n第二句',
  });
  assert.deepEqual(validateRequest({ action: 'songScores:save', ...auth, score: { ...storedScore, pages: [], scoreNote: '夹三品，副歌轻一点' } }).score, {
    ...storedScore, pages: [], scoreNote: '夹三品，副歌轻一点',
  });
  assert.throws(() => validateRequest({ action: 'songScores:save', ...auth, score: { ...storedScore, pages: [], lyrics: '' } }), /INVALID_SONG_SCORE/);
  assert.throws(() => validateRequest({ action: 'songScores:save', ...auth, score: { ...storedScore, lyrics: 'x'.repeat(12001) } }), /INVALID_SONG_SCORE/);
  assert.throws(() => validateRequest({ action: 'songScores:save', ...auth, score: { ...storedScore, scoreNote: 'x'.repeat(501) } }), /INVALID_SONG_SCORE/);
});

test('已认证谱子图片由云函数上传，浏览器不再直传云存储', async () => {
  const store = memoryStore();
  const uploaded = [];
  store.uploadSongScorePage = async (workspaceId, songId, pageContent) => {
    uploaded.push({ workspaceId, songId, pageContent });
    return `cloud://env-123/song-request-scores/${workspaceId}/${'b'.repeat(64)}/123e4567-e89b-12d3-a456-426614174000.jpg`;
  };
  const { createHandler } = loadFunction();
  const handler = createHandler(store);
  const auth = { alias: 'JIEYOU', password: 'guitar-2026' };
  const pageBytes = Buffer.from([0xff, 0xd8, 0xff, 0xdb]);
  await seedExistingAccount(store, auth);

  const result = await handler({
    action: 'songScores:uploadPage', ...auth, songId: 'qing-tian',
    pageDataUrl: `data:image/jpeg;base64,${pageBytes.toString('base64')}`,
  });

  assert.equal(result.ok, true);
  assert.match(result.fileId, /^cloud:\/\/env-123\/song-request-scores\//);
  assert.equal(uploaded.length, 1);
  assert.equal(uploaded[0].songId, 'qing-tian');
  assert.deepEqual(uploaded[0].pageContent, pageBytes);
});

const scorePageFileId = (workspace = 'a'.repeat(64)) =>
  `cloud://env-123/song-request-scores/${workspace}/${'b'.repeat(64)}/123e4567-e89b-12d3-a456-426614174000.jpg`;

test('兜底读谱只允许读谱页文件，其它云端文件一律拒绝', () => {
  const { validateRequest } = require(validationPath);
  const auth = { alias: 'JIEYOU', password: 'guitar-2026' };
  const pageId = scorePageFileId();

  assert.equal(validateRequest({ action: 'scorePages:read', ...auth, fileID: pageId }).fileID, pageId);
  // 换成别的目录、别的扩展名、少了哈希层级的文件都不许借这个接口读。
  assert.throws(() => validateRequest({ action: 'scorePages:read', ...auth, fileID: 'cloud://env-123/artist-avatars/x.jpg' }), /INVALID_SONG_SCORE/);
  assert.throws(() => validateRequest({ action: 'scorePages:read', ...auth, fileID: `cloud://env-123/song-request-scores/${'a'.repeat(64)}/${'b'.repeat(64)}/secret.pdf` }), /INVALID_SONG_SCORE/);
  assert.throws(() => validateRequest({ action: 'scorePages:read', ...auth, fileID: `cloud://env-123/song-request-scores/${'a'.repeat(64)}/not-a-hash/x.jpg` }), /INVALID_SONG_SCORE/);
  // 和不带口令的公开动作不同，代理读谱必须带上账号口令。
  assert.throws(() => validateRequest({ action: 'scorePages:read', fileID: pageId }), /INVALID_ALIAS/);
});

test('编辑器直连谱页被跨域拦下时，云函数按 fileID 代取原图', async () => {
  const store = memoryStore();
  const bytes = Buffer.from([0xff, 0xd8, 0xff, 0xdb, 0x00, 0x11, 0x22]);
  const requested = [];
  store.downloadSongScorePage = async (fileID) => { requested.push(fileID); return bytes; };
  const { createHandler } = loadFunction();
  const handler = createHandler(store);
  const auth = { alias: 'JIEYOU', password: 'guitar-2026' };
  await seedExistingAccount(store, auth);
  const pageId = scorePageFileId();

  const result = await handler({ action: 'scorePages:read', ...auth, fileID: pageId });

  assert.equal(result.ok, true);
  assert.equal(result.contentType, 'image/jpeg');
  assert.equal(result.base64, bytes.toString('base64'));
  assert.deepEqual(requested, [pageId]);
});

test('未登记的账号不能借代理读谱，谱页超大时返回可识别的错误', async () => {
  const store = memoryStore();
  const requested = [];
  store.downloadSongScorePage = async (fileID) => { requested.push(fileID); throw new Error('SCORE_PAGE_TOO_LARGE'); };
  const { createHandler } = loadFunction();
  const handler = createHandler(store);
  const pageId = scorePageFileId();

  const denied = await handler({ action: 'scorePages:read', alias: 'guest', password: 'guitar-2026', fileID: pageId });
  assert.equal(denied.ok, false);
  assert.equal(requested.length, 0);

  const auth = { alias: 'JIEYOU', password: 'guitar-2026' };
  await seedExistingAccount(store, auth);
  assert.deepEqual(await handler({ action: 'scorePages:read', ...auth, fileID: pageId }), { ok: false, error: 'SCORE_PAGE_TOO_LARGE' });
});

test('谱子图片云存储失败时返回可识别的错误，而不是笼统同步失败', async () => {
  const store = memoryStore();
  store.uploadSongScorePage = async () => { throw new Error('SCORE_UPLOAD_FAILED'); };
  const { createHandler } = loadFunction();
  const handler = createHandler(store);
  const auth = { alias: 'JIEYOU', password: 'guitar-2026' };
  await seedExistingAccount(store, auth);

  const result = await handler({
    action: 'songScores:uploadPage', ...auth, songId: 'qing-tian',
    pageDataUrl: `data:image/jpeg;base64,${Buffer.from([0xff, 0xd8, 0xff, 0xdb]).toString('base64')}`,
  });

  assert.deepEqual(result, { ok: false, error: 'SCORE_UPLOAD_FAILED' });
});

test('保存谱子时由云函数返回可显示的临时地址', async () => {
  const store = memoryStore();
  let saved;
  store.saveSongScoreAtomically = async (_documentId, value) => { saved = structuredClone(value); };
  store.resolveSongScores = async (scores) => scores.map((score) => ({
    ...score,
    pageUrls: score.pages.map(() => 'https://example.test/private-score.jpg'),
  }));
  const { createHandler } = loadFunction();
  const handler = createHandler(store);
  const auth = { alias: 'JIEYOU', password: 'guitar-2026' };
  await seedExistingAccount(store, auth);
  const accountId = crypto.createHash('sha256').update(auth.alias.toLowerCase()).digest('hex');
  const fileId = `cloud://env-123/song-request-scores/${accountId}/${'b'.repeat(64)}/123e4567-e89b-12d3-a456-426614174000.jpg`;

  const result = await handler({
    action: 'songScores:save', ...auth,
    score: { id: 'score-qing-tian', songId: 'qing-tian', songTitle: '晴天', songArtist: '周杰伦', pages: [fileId] },
  });

  assert.equal(result.ok, true);
  assert.deepEqual(result.score.pageUrls, ['https://example.test/private-score.jpg']);
  assert.equal(saved.workspaceId.length, 64);
});

test('新用户首次拉取谱子时获得站主独立副本，删除不会牵连站主和其它用户', async () => {
  const store = memoryStore();
  const uploads = [];
  store.uploadSongScorePage = async (workspaceId, songId) => {
    uploads.push({ workspaceId, songId });
    return `cloud://env-123/song-request-scores/${workspaceId}/${'b'.repeat(64)}/123e4567-e89b-12d3-a456-426614174000.jpg`;
  };
  const { createHandler } = loadFunction();
  const handler = createHandler(store);
  const owner = { alias: '2421415030@qq.com', password: 'guitar-2026' };
  const firstUser = { alias: 'first@example.com', password: 'guitar-2026' };
  const secondUser = { alias: 'second@example.com', password: 'guitar-2026' };
  const ownerId = crypto.createHash('sha256').update(owner.alias).digest('hex');
  const ownerPage = `cloud://env-123/song-request-scores/${ownerId}/${'b'.repeat(64)}/123e4567-e89b-12d3-a456-426614174000.jpg`;
  const score = {
    id: 'score-qing-tian',
    songId: 'qing-tian',
    songTitle: '晴天',
    songArtist: '周杰伦',
    pages: [ownerPage],
    scoreNote: '站主说明',
  };

  await seedExistingAccount(store, owner);
  assert.equal((await handler({ action: 'songScores:save', ...owner, score })).ok, true);
  const firstInvite = await handler({ action: 'invitations:create', ...owner, boundAlias: firstUser.alias });
  assert.equal(firstInvite.ok, true);
  assert.deepEqual(await handler({ action: 'roadshows:register', ...firstUser, invitationCode: firstInvite.code }), { ok: true, records: [] });

  const firstPull = await handler({ action: 'songScores:pull', ...firstUser });
  assert.equal(firstPull.ok, true);
  assert.equal(firstPull.scores.length, 1);
  assert.equal(firstPull.scores[0].songId, 'qing-tian');
  assert.notEqual(firstPull.scores[0].pages[0], ownerPage);
  assert.match(firstPull.scores[0].pages[0], /::copy:/);
  assert.equal(firstPull.scores[0].scoreNote, undefined);
  assert.deepEqual(await handler({ action: 'songScores:save', ...firstUser, score: { ...score, scoreNote: '冒用站主文件' } }), { ok: false, error: 'INVALID_SONG_SCORE' });

  const uploaded = await handler({
    action: 'songScores:uploadPage', ...firstUser, songId: 'qing-tian',
    pageDataUrl: `data:image/jpeg;base64,${Buffer.from([0xff, 0xd8, 0xff, 0xdb]).toString('base64')}`,
  });
  assert.equal(uploaded.ok, true);
  const firstUserId = crypto.createHash('sha256').update(firstUser.alias).digest('hex');
  assert.deepEqual(uploads, [{ workspaceId: firstUserId, songId: 'qing-tian' }]);
  const personalSave = await handler({
    action: 'songScores:save', ...firstUser,
    score: { ...score, workspaceId: ownerId, pages: [uploaded.fileId], scoreNote: '用户自己的说明' },
  });
  assert.equal(personalSave.ok, true);
  assert.equal((await handler({ action: 'songScores:pull', ...firstUser })).scores[0].scoreNote, '用户自己的说明');
  assert.deepEqual((await handler({ action: 'songScores:pull', ...owner })).scores[0].pages, [ownerPage]);
  assert.equal((await handler({ action: 'songScores:pull', ...owner })).scores[0].scoreNote, '站主说明');

  assert.deepEqual(await handler({ action: 'songScores:delete', ...firstUser, songId: 'qing-tian' }), { ok: true });
  assert.deepEqual((await handler({ action: 'songScores:pull', ...firstUser })).scores, []);

  const ownerPull = await handler({ action: 'songScores:pull', ...owner });
  assert.equal(ownerPull.scores.length, 1);
  assert.deepEqual(ownerPull.scores[0].pages, [ownerPage]);
  assert.equal(ownerPull.scores[0].scoreNote, '站主说明');

  const secondInvite = await handler({ action: 'invitations:create', ...owner, boundAlias: secondUser.alias });
  assert.equal(secondInvite.ok, true);
  assert.deepEqual(await handler({ action: 'roadshows:register', ...secondUser, invitationCode: secondInvite.code }), { ok: true, records: [] });
  const secondPull = await handler({ action: 'songScores:pull', ...secondUser });
  assert.equal(secondPull.scores.length, 1);
  assert.equal(secondPull.scores[0].songId, 'qing-tian');
  assert.equal(secondPull.scores[0].scoreNote, undefined);
});

test('validates global artist settings actions, revisions, images, and payload limits', () => {
  const { validateRequest } = require(validationPath);
  const auth = { alias: 'JIEYOU', password: 'guitar-2026' };

  assert.deepEqual(validateRequest({ action: 'artistSettings:pull', userInfo: { uid: 'u1' } }), { action: 'artistSettings:pull' });
  assert.deepEqual(validateRequest({
    action: 'artistSettings:push', ...auth, expectedRevision: null,
    snapshot: { ...artistSettingsPayload(), revision: 999, updatedAt: 'client-time' },
  }), { action: 'artistSettings:push', ...auth, expectedRevision: null, snapshot: artistSettingsPayload() });
  assert.throws(() => validateRequest({ action: 'artistSettings:push', ...auth, expectedRevision: 0, snapshot: artistSettingsPayload() }), /INVALID_ARTIST_SETTINGS/);
  assert.throws(() => validateRequest({
    action: 'artistSettings:push', ...auth, expectedRevision: null,
    snapshot: { ...artistSettingsPayload(), customAvatars: { 周杰伦: 'data:image/png;base64,SGVsbG8=' } },
  }), /INVALID_ARTIST_SETTINGS/);
  const oversizedImage = `data:image/png;base64,${Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(1024 * 1024)]).toString('base64')}`;
  assert.throws(() => validateRequest({
    action: 'artistSettings:push', ...auth, expectedRevision: null,
    snapshot: { ...artistSettingsPayload(), customAvatars: { 周杰伦: oversizedImage } },
  }), /INVALID_ARTIST_SETTINGS/);
  assert.throws(() => validateRequest({ action: 'artistSettings:pull', padding: 'x'.repeat(5 * 1024 * 1024) }), /PAYLOAD_TOO_LARGE/);
})

test('publishes and transactionally protects one global artist settings snapshot', async () => {
  const store = memoryStore();
  const { createHandler } = loadFunction();
  const handler = createHandler(store);
  const owner = { alias: '2421415030@qq.com', password: 'guitar-2026' };
  const other = { alias: 'OTHER', password: 'guitar-2026' };
  await seedExistingAccount(store, owner);
  await seedExistingAccount(store, other);

  assert.deepEqual(await handler({ action: 'artistSettings:pull' }), { ok: true, snapshot: null });
  const first = await handler({ action: 'artistSettings:push', ...owner, expectedRevision: null, snapshot: artistSettingsPayload() });
  assert.equal(first.ok, true);
  assert.equal(first.snapshot.revision, 1);
  assert.equal(first.snapshot.updatedAt, '2026-08-25T12:00:00.000Z');
  assert.equal('ownerWorkspaceId' in first.snapshot, false);
  assert.deepEqual(await handler({ action: 'artistSettings:pull' }), { ok: true, snapshot: first.snapshot });

  assert.deepEqual(await handler({ action: 'artistSettings:push', ...owner, expectedRevision: null, snapshot: artistSettingsPayload() }), { ok: false, error: 'CONFLICT' });
  assert.deepEqual(await handler({ action: 'artistSettings:push', ...other, expectedRevision: 1, snapshot: artistSettingsPayload() }), { ok: false, error: 'CONFLICT' });
  const second = await handler({ action: 'artistSettings:push', ...owner, expectedRevision: 1, snapshot: { ...artistSettingsPayload(), artistOrder: ['林俊杰', '周杰伦'], revision: 888, updatedAt: 'client-time' } });
  assert.equal(second.snapshot.revision, 2);
  assert.deepEqual(second.snapshot.artistOrder, ['林俊杰', '周杰伦']);
  assert.notEqual(second.snapshot.updatedAt, 'client-time');
  assert.deepEqual(await handler({ action: 'artistSettings:push', ...owner, expectedRevision: 1, snapshot: artistSettingsPayload() }), { ok: false, error: 'CONFLICT' });
})

test('stores non-owner settings without creating the global document', async () => {
  const store = memoryStore();
  const { createHandler } = loadFunction();
  const handler = createHandler(store);
  const visitor = { alias: 'VISITOR', password: 'guitar-2026' };
  await seedExistingAccount(store, visitor);

  assert.equal((await handler({
    action: 'artistSettings:push',
    ...visitor,
    expectedRevision: null,
    snapshot: artistSettingsPayload(),
  })).ok, true);
  assert.equal(store.artistSettings, null);
})

test('artist settings writes hide whether a private workspace exists', async () => {
  const { createHandler } = loadFunction();
  const handler = createHandler(memoryStore());

  assert.deepEqual(await handler({
    action: 'artistSettings:push',
    alias: 'MISSING',
    password: 'guitar-2026',
    expectedRevision: null,
    snapshot: artistSettingsPayload(),
  }), { ok: false, error: 'AUTH_FAILED' });
})

test('production artist settings storage uses the fixed global document transactionally', () => {
  const source = readFileSync(functionPath, 'utf8');

  assert.match(source, /db\.collection\('song_request_artist_settings'\)/);
  assert.ok(source.includes("doc(ownerWorkspaceId === workspaceId(FEATURED_SONGS_OWNER_ALIAS) ? 'global' : ownerWorkspaceId)"));
  assert.match(source, /saveArtistSettingsAtomically/);
})

test('artist settings datastore failures remain sync failures and never look empty', async () => {
  const readStore = memoryStore();
  readStore.getArtistSettings = async () => { throw new Error('database offline'); };
  const writeStore = memoryStore();
  writeStore.saveArtistSettingsAtomically = async () => { throw new Error('database offline'); };
  const { createHandler } = loadFunction();
  assert.deepEqual(await createHandler(readStore)({ action: 'artistSettings:pull' }), { ok: false, error: 'SYNC_FAILED' });
  const writeHandler = createHandler(writeStore);
  await seedExistingAccount(writeStore, { alias: '2421415030@qq.com', password: 'guitar-2026' });
  assert.deepEqual(await writeHandler({ action: 'artistSettings:push', alias: '2421415030@qq.com', password: 'guitar-2026', expectedRevision: null, snapshot: artistSettingsPayload() }), { ok: false, error: 'SYNC_FAILED' });
})

test('increments and pulls public song request votes', async () => {
  const { createHandler } = loadFunction();
  const handler = createHandler(memoryStore());

  assert.deepEqual(await handler({ action: 'votes:increment', songId: 'qing-tian' }), { ok: true, count: 1, location: null });
  assert.deepEqual(await handler({ action: 'votes:increment', songId: 'qing-tian' }), { ok: true, count: 2, location: null });
  assert.deepEqual(await handler({ action: 'votes:pull' }), { ok: true, counts: { 'qing-tian': 2 }, sungCounts: {} });
})

test('public song request votes can include guest requester names', async () => {
  const { createHandler } = loadFunction();
  const handler = createHandler(memoryStore());

  assert.deepEqual(await handler({ action: 'votes:increment', songId: 'qing-tian', requesterName: '001' }), { ok: true, count: 1, location: null });
  assert.deepEqual(await handler({ action: 'votes:increment', songId: 'qing-tian', requesterName: '阿宁' }), { ok: true, count: 2, location: null });
  assert.deepEqual(await handler({ action: 'votes:pull' }), {
    ok: true,
    counts: { 'qing-tian': 2 },
    sungCounts: {},
    requesterNames: { 'qing-tian': ['阿宁', '001'] },
  });
})

test('only the authenticated owner can move every pending vote into cumulative sung counts', async () => {
  const store = memoryStore();
  const { createHandler } = loadFunction();
  const handler = createHandler(store);
  const owner = { alias: '2421415030@qq.com', password: 'guitar-2026' };
  const visitor = { alias: 'visitor@example.com', password: 'guitar-2026' };
  await seedExistingAccount(store, owner);
  await seedExistingAccount(store, visitor);
  await handler({ action: 'votes:increment', songId: 'qing-tian' });
  await handler({ action: 'votes:increment', songId: 'qing-tian' });
  await handler({ action: 'votes:increment', songId: 'hua-hai' });

  assert.deepEqual(await handler({ action: 'votes:finishAll', ...visitor }), { ok: false, error: 'AUTH_FAILED' });
  assert.deepEqual(await handler({ action: 'votes:finishAll', ...owner, password: 'wrong-password' }), { ok: false, error: 'AUTH_FAILED' });
  assert.deepEqual(await handler({ action: 'votes:finishAll', ...owner }), {
    ok: true, counts: {}, sungCounts: { 'qing-tian': 2, 'hua-hai': 1 },
  });
  assert.deepEqual(await handler({ action: 'votes:pull' }), {
    ok: true, counts: {}, sungCounts: { 'qing-tian': 2, 'hua-hai': 1 },
  });

  await handler({ action: 'votes:increment', songId: 'qing-tian' });
  assert.deepEqual(await handler({ action: 'votes:finishAll', ...owner }), {
    ok: true, counts: {}, sungCounts: { 'qing-tian': 3, 'hua-hai': 1 },
  });
})

test('only the authenticated owner email can publish global featured songs', async () => {
  const store = memoryStore();
  const { createHandler } = loadFunction();
  const handler = createHandler(store);
  const owner = { alias: '2421415030@qq.com', password: 'guitar-2026' };
  const visitor = { alias: 'visitor@example.com', password: 'guitar-2026' };
  await seedExistingAccount(store, owner);
  await seedExistingAccount(store, visitor);

  assert.deepEqual(await handler({ action: 'featuredSongs:pull' }), { ok: true, songIds: null });
  assert.deepEqual(await handler({ action: 'featuredSongs:set', ...visitor, songIds: ['a'] }), { ok: false, error: 'AUTH_FAILED' });
  assert.deepEqual(await handler({ action: 'featuredSongs:set', ...owner, password: 'wrong-password', songIds: ['a'] }), { ok: false, error: 'AUTH_FAILED' });
  assert.deepEqual(await handler({ action: 'featuredSongs:set', ...owner, songIds: ['c', 'a', 'a'] }), { ok: true, songIds: ['c', 'a'] });
  assert.deepEqual(await handler({ action: 'featuredSongs:pull' }), { ok: true, songIds: ['c', 'a'] });
})

test('validates featured song ids and keeps the pull action public', () => {
  const { validateRequest } = require(validationPath);
  const owner = { alias: '2421415030@qq.com', password: 'guitar-2026' };

  assert.deepEqual(validateRequest({ action: 'featuredSongs:pull' }), { action: 'featuredSongs:pull' });
  assert.deepEqual(validateRequest({ action: 'featuredSongs:set', ...owner, songIds: ['a', 'custom:1', 'a'] }), {
    action: 'featuredSongs:set', ...owner, songIds: ['a', 'custom:1'],
  });
  assert.throws(() => validateRequest({ action: 'featuredSongs:set', ...owner, songIds: Array(501).fill('a') }), /INVALID_FEATURED_SONGS/);
})

test('识曲歌库仅允许固定管理员发布并可公开读取', async () => {
  const store = memoryStore();
  const { createHandler } = loadFunction();
  const handler = createHandler(store);
  const owner = { alias: '2421415030@qq.com', password: 'guitar-2026' };
  const visitor = { alias: 'visitor@example.com', password: 'guitar-2026' };
  await seedExistingAccount(store, owner);
  await seedExistingAccount(store, visitor);

  assert.deepEqual(await handler({ action: 'quizLibrary:pull' }), { ok: true, assignments: null });
  assert.deepEqual(await handler({ action: 'quizLibrary:set', ...visitor, assignments: { a: 'warmup' } }), { ok: false, error: 'AUTH_FAILED' });
  assert.deepEqual(await handler({
    action: 'quizLibrary:set', ...owner, assignments: { a: 'warmup', b: 'hell' },
  }), { ok: true, assignments: { a: 'warmup', b: 'hell' } });
  assert.deepEqual(await handler({ action: 'quizLibrary:pull' }), { ok: true, assignments: { a: 'warmup', b: 'hell' } });
});

test('audience song updates preserve order, edits from another device and the separate featured list', async () => {
  const store = memoryStore();
  const { createHandler, updateAudienceSongsAtomically } = loadFunction();
  const owner = { alias: '2421415030@qq.com', password: 'guitar-2026' };
  const visitor = { alias: 'visitor@example.com', password: 'guitar-2026' };
  await seedExistingAccount(store, owner);
  await seedExistingAccount(store, visitor);
  const db = {
    runTransaction: (work) => work({ collection: () => ({ doc: (id) => ({
      get: async () => ({ data: await store.getWorkspace(id) }),
      set: (value) => store.setWorkspace(id, value),
    }) }) }),
  };
  store.updateAudienceSongsAtomically = (id, changes) => updateAudienceSongsAtomically(db, id, changes);
  const handler = createHandler(store);
  const pull = () => handler({ action: 'audienceSongs:pull' });
  const update = (credentials, add, remove = []) => handler({ action: 'audienceSongs:update', ...credentials, add, remove });

  assert.deepEqual(await pull(), { ok: true, songIds: [] });
  assert.deepEqual(await update(visitor, ['a']), { ok: false, error: 'AUTH_FAILED' });
  assert.deepEqual(await update({ ...owner, password: 'wrong-password' }, ['a']), { ok: false, error: 'AUTH_FAILED' });
  await handler({ action: 'featuredSongs:set', ...owner, songIds: ['hot'] });
  const songs = Array.from({ length: 45 }, (_, index) => `song-${index}`);
  assert.deepEqual(await update(owner, [...songs, songs[0]]), { ok: true, songIds: songs });
  await update(owner, ['added-on-another-device']);
  const changes = [owner, ['new'], [songs[0]]];
  const expected = { ok: true, songIds: [...songs.slice(1), 'added-on-another-device', 'new'] };
  assert.deepEqual(await update(...changes), expected);
  assert.deepEqual(await update(...changes), expected);
  assert.deepEqual(await update(owner, ['  ']), { ok: false, error: 'INVALID_AUDIENCE_SONGS' });
  assert.deepEqual(await pull(), expected);
  assert.deepEqual(await handler({ action: 'featuredSongs:pull' }), { ok: true, songIds: ['hot'] });
});

test('segments pending and sung vote counts by the owner latest roadshow location while preserving totals', async () => {
  const store = memoryStore();
  const { createHandler } = loadFunction();
  const handler = createHandler(store);
  const owner = { alias: '2421415030@qq.com', password: 'guitar-2026' };
  const roadshow = (id, date, location) => ({
    id, title: id, date, location, updatedAt: `${date}T12:00:00.000Z`, performanceSongs: [], recognitionSongs: [],
  });

  await seedExistingAccount(store, owner);
  await handler({ action: 'roadshows:save', ...owner, record: roadshow('武鸣场', '2026-09-01', '医大（武鸣）') });
  await handler({ action: 'votes:increment', songId: 'qing-tian' });
  assert.deepEqual(await handler({ action: 'votes:pull', location: '医大（武鸣）' }), { ok: true, counts: { 'qing-tian': 1 }, sungCounts: {} });
  assert.deepEqual(await handler({ action: 'votes:pull', location: '南湖' }), { ok: true, counts: {}, sungCounts: {} });
  assert.deepEqual(await handler({ action: 'votes:pull' }), { ok: true, counts: { 'qing-tian': 1 }, sungCounts: {} });

  await handler({ action: 'votes:finishAll', ...owner });
  assert.deepEqual(await handler({ action: 'votes:pull', location: '医大（武鸣）' }), { ok: true, counts: {}, sungCounts: { 'qing-tian': 1 } });
});

test('识曲歌库校验四档、数量并合并清理后的重复歌曲编号', () => {
  const { validateRequest } = require(validationPath);
  const owner = { alias: '2421415030@qq.com', password: 'guitar-2026' };

  assert.deepEqual(validateRequest({ action: 'quizLibrary:pull' }), { action: 'quizLibrary:pull' });
  assert.deepEqual(validateRequest({
    action: 'quizLibrary:set', ...owner, assignments: { a: 'warmup', ' a ': 'hard', b: 'hell' },
  }), { action: 'quizLibrary:set', ...owner, assignments: { a: 'hard', b: 'hell' } });
  assert.throws(() => validateRequest({ action: 'quizLibrary:set', ...owner, assignments: { a: 'unknown' } }), /INVALID_QUIZ_LIBRARY/);
  assert.throws(() => validateRequest({
    action: 'quizLibrary:set', ...owner,
    assignments: Object.fromEntries(Array.from({ length: 501 }, (_, index) => [`song-${index}`, 'warmup'])),
  }), /INVALID_QUIZ_LIBRARY/);
});

test('publishes only sanitized practice averages to guests without credentials', async () => {
  const store = memoryStore();
  const { createHandler } = loadFunction();
  const handler = createHandler(store);
  const auth = { alias: 'JIEYOU', password: 'guitar-2026' };
  const practice = (id, songId, songTitle, score, chorusScore, strum, stoolScore) => ({
    id, kind: 'practice', songId, songTitle, songArtist: '邓紫棋',
    occurredAt: '2026-08-26T12:00:00.000Z', matchScore: score,
    feelings: '私人感受', problems: '私人问题', improvements: '私人计划', updatedAt: '2026-08-26T12:00:00.000Z',
    ...(chorusScore ? { chorusScore } : {}),
    ...(strum ? { strumScore: strum[0], strumBpm: strum[1] } : {}),
    ...(stoolScore ? { stoolScore } : {}),
  });

  await seedExistingAccount(store, auth);
  await handler({ action: 'songRecords:saveBatch', ...auth, records: [
    practice('practice-1', 'guang-nian-zhi-wai', '光年之外', 86, 88, [80, 96]),
    practice('practice-2', 'guang-nian-zhi-wai', '光年之外', 83, 100, [95, 132], 97),
    practice('practice-3', 'ju-hao', '句号', 80),
  ] });

  const result = await handler({ action: 'songRecords:publicRanking' });
  assert.deepEqual(result, {
    ok: true,
    ranking: [
      { songId: 'guang-nian-zhi-wai', songTitle: '光年之外', songArtist: '邓紫棋', score: 84.5, chorusScore: 100, strumScore: 95, strumBpm: 132, stoolScore: 97 },
      { songId: 'ju-hao', songTitle: '句号', songArtist: '邓紫棋', score: 80, chorusScore: 0, strumScore: 0, strumBpm: 0, stoolScore: 0 },
    ],
  });
  assert.doesNotMatch(JSON.stringify(result), /occurredAt|practiceCount|feelings|problems|improvements|updatedAt|workspaceId/);
})

test('protects private roadshows with an alias and password', async () => {
  const store = memoryStore();
  const { createHandler } = loadFunction();
  const handler = createHandler(store);

  await seedExistingAccount(store, { alias: 'JIEYOU', password: 'guitar-2026' });
  assert.deepEqual(await handler({ action: 'roadshows:pull', alias: 'JIEYOU', password: 'wrong-password' }), { ok: false, error: 'AUTH_FAILED' });
  assert.deepEqual(await handler({ action: 'roadshows:pull', alias: 'JIEYOU', password: 'guitar-2026' }), { ok: true, records: [] });

  const workspace = [...store.workspaces.values()][0];
  assert.notEqual(workspace.passwordHash, 'guitar-2026');
  assert.ok(workspace.passwordSalt);
})

test('saves roadshows and keeps soft-deleted records out of pulls', async () => {
  const store = memoryStore();
  const { createHandler } = loadFunction();
  const handler = createHandler(store);
  const auth = { alias: '2421415030@qq.com', password: 'guitar-2026' };
  const record = {
    id: 'roadshow-1', title: '第一次路演', date: '2026-08-25', updatedAt: '2026-08-25T11:00:00.000Z',
    location: '解忧杂货铺', weather: '晴',
    performanceSongs: [{ id: 'catalog:qing-tian', catalogId: 'qing-tian', title: '晴天', artist: '周杰伦', source: 'catalog' }],
    recognitionSongs: [{ id: 'manual:test', title: '测试歌曲', artist: '', source: 'manual' }],
  };

  await seedExistingAccount(store, auth);
  assert.deepEqual(await handler({ action: 'roadshows:save', ...auth, record }), { ok: true, record: { ...record, updatedAt: '2026-08-25T12:00:00.000Z' } });
  assert.equal((await handler({ action: 'roadshows:pull', ...auth })).records.length, 1);
  assert.deepEqual(await handler({ action: 'roadshows:delete', ...auth, id: 'roadshow-1' }), { ok: true });
  assert.deepEqual(await handler({ action: 'roadshows:pull', ...auth }), { ok: true, records: [] });

  const workspace = [...store.workspaces.values()][0];
  assert.equal(workspace.roadshows[0].deletedAt, '2026-08-25T12:00:00.000Z');
})

test('preserves saved song-group rounds when an older roadshow client omits the field', async () => {
  const store = memoryStore();
  const { createHandler } = loadFunction();
  const handler = createHandler(store);
  const auth = { alias: '2421415030@qq.com', password: 'guitar-2026' };
  await seedExistingAccount(store, auth);
  const base = { id: 'roadshow-rounds', title: '歌组场', date: '2026-09-30', updatedAt: '', performanceSongs: [], recognitionSongs: [] };
  const round = { id: 'round-one', groupId: 'love-group', round: 1, songIds: ['song-a'], sungAt: '2026-09-30T12:00:00.000Z' };
  assert.equal((await handler({ action: 'roadshows:save', ...auth, record: { ...base, funGroupRounds: [round] } })).record.funGroupRounds.length, 1);
  assert.deepEqual((await handler({ action: 'roadshows:save', ...auth, record: { ...base, title: '歌组场更新' } })).record.funGroupRounds, [round]);
  assert.deepEqual((await handler({ action: 'roadshows:save', ...auth, record: { ...base, funGroupRounds: [] } })).record.funGroupRounds, []);
})

test('publishes a quiz ranking from roadshow answers without exposing private workspaces', async () => {
  const store = memoryStore();
  const { createHandler } = loadFunction();
  const handler = createHandler(store);
  const first = { alias: '2421415030@qq.com', password: 'guitar-2026' };
  const second = { alias: '2421415030@qq.com', password: 'guitar-2026' };
  const song = (id, title, artist, correct, attempt, participantName) => ({
    id: attempt, catalogId: id, title, artist, correct, answeredAt: `2026-09-01T12:00:0${attempt.slice(-1)}.000Z`,
    ...(participantName ? { participantName } : {}),
  });
  const roadshow = (id, recognitionAttempts, location = '医大（武鸣）') => ({
    id, title: id, date: '2026-09-01', location, updatedAt: '2026-09-01T12:00:00.000Z',
    performanceSongs: [], recognitionSongs: [], recognitionAttempts,
  });

  await seedExistingAccount(store, first);
  await seedExistingAccount(store, second);
  await handler({ action: 'roadshows:save', ...first, record: roadshow('第一场', [
    song('a', '晴天', '周杰伦', true, 'attempt-1', '小安'),
    song('a', '晴天', '周杰伦', false, 'attempt-2', '小安'),
    song('b', '江南', '林俊杰', true, 'attempt-3', 'ALICE'),
  ]) });
  await handler({ action: 'roadshows:save', ...second, record: roadshow('第二场', [
    song('a', '晴天', '周杰伦', true, 'attempt-4', 'alice'),
  ], '南湖') });

  const result = await handler({ action: 'roadshows:publicQuizRanking' });
  assert.deepEqual(result, { ok: true, ranking: [
    { songId: 'b', songTitle: '江南', songArtist: '林俊杰', answerCount: 1, correctCount: 1, accuracy: 100 },
    { songId: 'a', songTitle: '晴天', songArtist: '周杰伦', answerCount: 3, correctCount: 2, accuracy: 66.7 },
  ], participantRanking: [
    { participantName: 'ALICE', score: 2, answerCount: 2, correctCount: 2, accuracy: 100 },
    { participantName: '小安', score: 1, answerCount: 2, correctCount: 1, accuracy: 50 },
  ] });
  assert.doesNotMatch(JSON.stringify(result), /alias|password|workspaceId|answeredAt/);
  const wuming = await handler({ action: 'roadshows:publicQuizRanking', location: '医大（武鸣）' });
  assert.deepEqual(wuming.ranking, [
    { songId: 'b', songTitle: '江南', songArtist: '林俊杰', answerCount: 1, correctCount: 1, accuracy: 100 },
    { songId: 'a', songTitle: '晴天', songArtist: '周杰伦', answerCount: 2, correctCount: 1, accuracy: 50 },
  ]);
})

test('participant ranking applies every tie-break and caps results at 500', () => {
  const { buildPublicQuizParticipantRanking } = loadFunction();
  const attempt = (participantName, correct, index) => ({ id: `a-${index}`, title: '歌', artist: '', correct, participantName, answeredAt: `2026-09-01T12:${String(index).padStart(2, '0')}:00.000Z` });
  const ranking = buildPublicQuizParticipantRanking([{ recognitionAttempts: [
    attempt('Alpha', true, 1), attempt('Alpha', true, 2),
    attempt('Beta', true, 3), attempt('Beta', true, 4), attempt('Beta', false, 5),
    attempt('Gamma', true, 6), attempt('Gamma', true, 7), attempt('Gamma', false, 8),
  ] }]);
  assert.deepEqual(ranking.map((item) => item.participantName), ['Alpha', 'Beta', 'Gamma']);
  const capped = buildPublicQuizParticipantRanking([{ recognitionAttempts: Array.from({ length: 501 }, (_, index) => attempt(`用户${String(index).padStart(3, '0')}`, true, index)) }]);
  assert.equal(capped.length, 500);
});

test('validates private song practice and roadshow record payloads', () => {
  const { validateRequest } = require(validationPath);
  const auth = { alias: 'JIEYOU', password: 'guitar-2026' };
  const practice = {
    id: 'practice-1', kind: 'practice', songId: 'qing-tian', songTitle: '晴天', songArtist: '周杰伦',
    occurredAt: '2026-08-25T10:00:00.000Z', matchScore: 88,
    feelings: '适合', problems: '', improvements: '慢练', updatedAt: '2026-08-25T10:00:00.000Z',
  };

  assert.equal(validateRequest({ action: 'songRecords:save', ...auth, record: practice }).record.matchScore, 88);
  assert.deepEqual(
    {
      needsMorePractice: validateRequest({ action: 'songRecords:save', ...auth, record: { ...practice, needsMorePractice: true, needsImprovement: true } }).record.needsMorePractice,
      needsImprovement: validateRequest({ action: 'songRecords:save', ...auth, record: { ...practice, needsMorePractice: true, needsImprovement: true } }).record.needsImprovement,
    },
    { needsMorePractice: true, needsImprovement: true },
  );
  assert.deepEqual(
    {
      needsMorePractice: validateRequest({ action: 'songRecords:save', ...auth, record: practice }).record.needsMorePractice,
      needsImprovement: validateRequest({ action: 'songRecords:save', ...auth, record: practice }).record.needsImprovement,
    },
    { needsMorePractice: false, needsImprovement: false },
  );
  const roadshowArchive = {
    id: 'roadshow-1', title: '第一次路演', date: '2026-09-05', feelings: '第一次在夜色里和大家合唱。',
    performanceSongs: [], recognitionSongs: [], updatedAt: '2026-09-05T12:00:00.000Z',
  };
  assert.equal(validateRequest({ action: 'roadshows:save', ...auth, record: roadshowArchive }).record.feelings, roadshowArchive.feelings);
  assert.throws(() => validateRequest({ action: 'roadshows:save', ...auth, record: { ...roadshowArchive, feelings: '感'.repeat(10001) } }), /INVALID_RECORD/);
  assert.equal('durationMinutes' in validateRequest({ action: 'songRecords:save', ...auth, record: { ...practice, durationMinutes: 30 } }).record, false);
  assert.equal(validateRequest({ action: 'songRecords:save', ...auth, record: { ...practice, matchScore: 70 } }).record.matchScore, 70);
  assert.deepEqual(validateRequest({ action: 'songRecords:save', ...auth, record: { ...practice, feelings: '', problems: '', improvements: '' } }).record.feelings, '');
  assert.throws(() => validateRequest({ action: 'songRecords:save', ...auth, record: { ...practice, needsMorePractice: 'true' } }), /INVALID_SONG_RECORD/);
  assert.throws(() => validateRequest({ action: 'songRecords:save', ...auth, record: { ...practice, matchScore: 69 } }), /INVALID_SONG_RECORD/);
  assert.throws(() => validateRequest({ action: 'songRecords:save', ...auth, record: { ...practice, kind: 'roadshow', audienceName: '', feedback: '' } }), /INVALID_SONG_RECORD/);
  assert.equal(validateRequest({ action: 'songRecords:saveBatch', ...auth, records: [practice, { ...practice, id: 'practice-2' }] }).records.length, 2);
  assert.throws(() => validateRequest({ action: 'songRecords:saveBatch', ...auth, records: [] }), /INVALID_SONG_RECORD/);
  assert.throws(() => validateRequest({ action: 'songRecords:saveBatch', ...auth, records: Array.from({ length: 51 }, (_, index) => ({ ...practice, id: `practice-${index}` })) }), /INVALID_SONG_RECORD/);
})

test('batch saves daily practices after one authentication', async () => {
  const store = memoryStore();
  const { createHandler } = loadFunction();
  const handler = createHandler(store);
  const auth = { alias: 'JIEYOU', password: 'guitar-2026' };
  const practice = (id, score) => ({
    id, kind: 'practice', songId: id, songTitle: id, songArtist: '',
    occurredAt: '2026-08-26T12:00:00.000Z', matchScore: score,
    feelings: '', problems: '', improvements: '', updatedAt: '2026-08-26T12:00:00.000Z',
  });

  await seedExistingAccount(store, auth);
  const result = await handler({ action: 'songRecords:saveBatch', ...auth, records: [practice('a', 80), practice('b', 90)] });
  assert.equal(result.ok, true);
  assert.deepEqual(result.records.map((record) => [record.id, record.matchScore]), [['a', 80], ['b', 90]]);
  assert.equal((await handler({ action: 'songRecords:pull', ...auth })).records.length, 2);
  assert.match(readFileSync(functionPath, 'utf8'), /\.skip\(offset\)\.limit\(pageSize\)/);
})

test('soft delete strips the CloudBase reserved document id before writing', () => {
  const { buildSoftDeletedSongRecord } = loadFunction();
  const deletedAt = '2026-08-26T01:00:00.000Z';
  const current = { _id: 'cloud-document-id', id: 'practice-1', workspaceId: 'workspace-1', updatedAt: 'old' };

  assert.equal(typeof buildSoftDeletedSongRecord, 'function');
  assert.deepEqual(buildSoftDeletedSongRecord(current, 'workspace-1', deletedAt), {
    id: 'practice-1', workspaceId: 'workspace-1', deletedAt, updatedAt: deletedAt,
  });
  assert.throws(() => buildSoftDeletedSongRecord(current, 'workspace-2', deletedAt), /NOT_FOUND/);
  assert.match(readFileSync(functionPath, 'utf8'), /ref\.set\(buildSoftDeletedSongRecord\(current, workspaceId, deletedAt\)\)/);
})

test('roadshow save strips the CloudBase reserved workspace id before writing', () => {
  const { buildWritableWorkspace } = loadFunction();
  const workspace = { _id: 'cloud-document-id', version: 1, alias: 'JIEYOU', roadshows: [] };

  assert.equal(typeof buildWritableWorkspace, 'function');
  assert.deepEqual(buildWritableWorkspace(workspace), { version: 1, alias: 'JIEYOU', roadshows: [] });
  assert.match(readFileSync(functionPath, 'utf8'), /setWorkspace: \(id, value\) => workspaces\.doc\(id\)\.set\(buildWritableWorkspace\(value\)\)/);
})

test('preserves practice markers through save, reload, edit, and clearing', async () => {
  const store = memoryStore();
  const { createHandler } = loadFunction();
  const handler = createHandler(store);
  const auth = { alias: 'JIEYOU', password: 'guitar-2026' };
  await seedExistingAccount(store, auth);
  for (const [needsMorePractice, needsImprovement] of [[true, false], [false, true], [true, true], [false, false]]) {
    const singingMoods = needsMorePractice ? ['快乐', '感动', '妙手回春'] : needsImprovement ? ['想哭', '意外之喜'] : [];
    const normalizedMoods = singingMoods.map(mood => mood === '快乐' ? '欢快' : mood === '想哭' ? '爆款' : mood);
    const record = {
      id: 'practice-markers', kind: 'practice', songId: 'qing-tian', songTitle: '晴天', songArtist: '周杰伦',
      occurredAt: '2026-08-25T10:00:00.000Z', matchScore: 88,
      feelings: '慢练', problems: '', improvements: '', updatedAt: '2026-08-25T10:00:00.000Z',
      needsMorePractice, needsImprovement,
      singingMoods,
    };
    const saved = await handler({ action: 'songRecords:save', ...auth, record });
    assert.equal(saved.ok, true);
    assert.equal(saved.record.needsMorePractice, needsMorePractice);
    assert.equal(saved.record.needsImprovement, needsImprovement);
    assert.deepEqual(saved.record.singingMoods, normalizedMoods);
    const reloaded = await handler({ action: 'songRecords:pull', ...auth });
    assert.equal(reloaded.records.length, 1);
    assert.equal(reloaded.records[0].needsMorePractice, needsMorePractice);
    assert.equal(reloaded.records[0].needsImprovement, needsImprovement);
    assert.deepEqual(reloaded.records[0].singingMoods, normalizedMoods);
    assert.deepEqual(await handler({ action: 'songRecords:save', ...auth, record: { ...record, singingMoods: ['未知'] } }), { ok: false, error: 'INVALID_SONG_RECORD' });
    assert.deepEqual(await handler({ action: 'songRecords:save', ...auth, record: { ...record, singingMoods: '快乐' } }), { ok: false, error: 'INVALID_SONG_RECORD' });
  }
});

test('keeps private song records isolated, independent, and soft-deleted', async () => {
  const store = memoryStore();
  const { createHandler } = loadFunction();
  const handler = createHandler(store);
  const auth = { alias: '2421415030@qq.com', password: 'guitar-2026' };
  const otherAuth = { alias: 'OTHER', password: 'guitar-2026' };
  const practice = {
    id: 'practice-1', kind: 'practice', songId: 'qing-tian', songTitle: '晴天', songArtist: '周杰伦',
    occurredAt: '2026-08-25T10:00:00.000Z', matchScore: 88,
    feelings: '适合', problems: '', improvements: '慢练', updatedAt: '2026-08-25T10:00:00.000Z',
  };
  const roadshow = {
    id: 'feedback-1', kind: 'roadshow', songId: 'qing-tian', songTitle: '晴天', songArtist: '周杰伦',
    occurredAt: '2026-08-25T11:00:00.000Z', audienceName: '小林', feedback: '副歌很有共鸣', updatedAt: '2026-08-25T11:00:00.000Z',
  };

  await seedExistingAccount(store, auth);
  await seedExistingAccount(store, otherAuth);
  assert.equal((await handler({ action: 'songRecords:save', ...auth, record: practice })).record.updatedAt, '2026-08-25T12:00:00.000Z');
  assert.equal((await handler({ action: 'songRecords:save', ...auth, record: roadshow })).record.id, 'feedback-1');
  assert.equal((await handler({ action: 'songRecords:pull', ...auth })).records.length, 2);
  assert.deepEqual(await handler({ action: 'songRecords:pull', ...auth, password: 'wrong-password' }), { ok: false, error: 'AUTH_FAILED' });
  assert.deepEqual(await handler({ action: 'songRecords:pull', ...otherAuth }), { ok: true, records: [] });

  const stored = [...store.songRecords.values()];
  assert.ok(stored.every((record) => record.workspaceId && record.songTitle === '晴天' && record.songArtist === '周杰伦'));
  assert.deepEqual(await handler({ action: 'songRecords:delete', ...auth, id: 'practice-1' }), { ok: true });
  assert.deepEqual((await handler({ action: 'songRecords:pull', ...auth })).records.map((record) => record.id), ['feedback-1']);
  assert.deepEqual(await handler({ action: 'songRecords:save', ...auth, record: practice }), { ok: false, error: 'NOT_FOUND' });
})

test('segment comment ends survive save, trim from an older client, and reload', async () => {
  const store = memoryStore();
  const handler = loadFunction().createHandler(store);
  const account = { alias: 'segment-owner', password: 'segment-fixture-password' };
  await seedExistingAccount(store, account);
  const recording = {
    id: 'rec-span', title: '录音', songId: 'song-span', songTitle: '我们俩', songArtist: '郭顶',
    fileID: `cloud://fixture/song-request-recordings/${'a'.repeat(64)}/${'b'.repeat(64)}/take.mp3`,
    fileName: 'take.mp3', mimeType: 'audio/mpeg', size: 100, duration: 30, clipStart: 0, clipEnd: 30,
    createdAt: '2026-08-25T12:00:00.000Z', updatedAt: '2026-08-25T12:00:00.000Z',
  };
  const save = fields => handler({ action: 'recordings:save', ...account, recording: { ...recording, ...fields } });
  const marker = { time: 12, end: 18.5, topic: '副歌', note: '这段气不够', color: '#6ee7b7' };

  assert.deepEqual((await save({ markers: [marker] })).recording.markers, [marker]);
  // 老客户端只认识 time/topic：云端补回 end，评论不会退化成点。
  const legacy = { time: 12, topic: '副歌', note: '这段气不够', color: '#6ee7b7' };
  assert.deepEqual((await save({ markers: [legacy] })).recording.markers, [marker]);
  assert.deepEqual((await save({ clipEnd: 20 })).recording.markers, [marker]);
  assert.deepEqual((await handler({ action: 'recordings:pull', ...account })).recordings[0].markers, [marker]);

  // 终点早于起点 / 太短 / 越界都要拒绝。
  for (const end of [9, 12.01, 31]) {
    assert.equal((await save({ markers: [{ ...marker, end }] })).ok, false);
  }
  // 退回点标记仍然允许。
  assert.deepEqual((await save({ markers: [{ time: 12, topic: '副歌', note: '这段气不够', color: '#6ee7b7' }] }))
    .recording.markers, [marker]);
  assert.deepEqual((await save({ markers: [] })).recording.markers, []);
});

test('falsetto and highlight scores sync independently, survive legacy writes, and can be cleared', async () => {
  const store = memoryStore();
  const handler = loadFunction().createHandler(store);
  const account = { alias: 'falsetto-owner', password: 'falsetto-fixture-password' };
  await seedExistingAccount(store, account);
  const recording = {
    id: 'falsetto-rec', title: '录音', songId: 'song-one', songTitle: '测试', songArtist: '测试歌手',
    fileID: `cloud://fixture/song-request-recordings/${'a'.repeat(64)}/${'b'.repeat(64)}/take.mp3`,
    fileName: 'take.mp3', mimeType: 'audio/mpeg', size: 100, duration: 30, clipStart: 0, clipEnd: 30,
    createdAt: '2026-11-25T12:00:00.000Z', updatedAt: '2026-11-25T12:00:00.000Z',
  };
  const marker = { time: 3, end: 5, note: '副歌', color: '#7dd3fc' };
  const save = value => handler({ action: 'recordings:save', ...account, recording: { ...recording, markers: [value] } });
  assert.deepEqual((await save({ ...marker, falsettoScore: 9 })).recording?.markers, [{ ...marker, falsettoScore: 9 }]);
  assert.equal((await save(marker)).recording.markers[0].falsettoScore, 9);
  assert.equal((await save({ ...marker, end: undefined, falsettoScore: 9 })).error, 'INVALID_RECORDING');
  assert.equal((await save({ ...marker, falsettoScore: 11 })).error, 'INVALID_RECORDING');
  assert.equal((await save({ ...marker, falsettoScore: null })).recording.markers[0].falsettoScore, null);
  for (const score of [0, 7, 100]) {
    assert.deepEqual((await save({ ...marker, falsettoScore100: score })).recording?.markers, [{ ...marker, falsettoScore100: score }]);
    assert.equal((await save(marker)).recording.markers[0].falsettoScore100, score);
  }
  for (const invalid of [-1, 101, 39.5, '40']) {
    assert.equal((await save({ ...marker, falsettoScore100: invalid })).error, 'INVALID_RECORDING');
  }
  assert.equal((await save({ ...marker, end: undefined, falsettoScore100: 0 })).error, 'INVALID_RECORDING');
  assert.equal((await save({ ...marker, falsettoScore100: null })).recording.markers[0].falsettoScore100, null);
  assert.equal((await save({ ...marker, topic: null })).recording.markers[0].topic, null);
  assert.equal((await save(marker)).recording.markers[0].topic, null);
  for (const score of [80, 100]) {
    assert.equal((await save({ ...marker, highlightScore: score })).recording.markers[0].highlightScore, score);
    assert.equal((await save({ ...marker, falsettoScore100: 75 })).recording.markers[0].highlightScore, score);
  }
  for (const invalid of [79, 101, 84.5, '90']) {
    assert.equal((await save({ ...marker, highlightScore: invalid })).error, 'INVALID_RECORDING');
  }
  assert.equal((await save({ ...marker, end: undefined, highlightScore: 80 })).error, 'INVALID_RECORDING');
  assert.equal((await save({ ...marker, highlightScore: null })).recording.markers[0].highlightScore, null);
  assert.equal((await save({ ...marker, end: undefined })).recording.markers[0].highlightScore, null);
  const { recordings } = await handler({ action: 'recordings:pull', ...account });
  assert.deepEqual(recordings[0].markers, [{ ...marker, topic: null, falsettoScore100: 75, highlightScore: null }]);
});

test('recordings synchronize a single opening point and allow clearing it', async () => {
  const store = memoryStore();
  const handler = loadFunction().createHandler(store);
  const account = { alias: 'opening-point-owner', password: 'opening-point-fixture-password' };
  await seedExistingAccount(store, account);
  const recording = {
    id: 'opening-point-rec', title: '录音', songId: 'song-one', songTitle: '测试', songArtist: '测试歌手',
    fileID: `cloud://fixture/song-request-recordings/${'a'.repeat(64)}/${'b'.repeat(64)}/take.mp3`,
    fileName: 'take.mp3', mimeType: 'audio/mpeg', size: 100, duration: 30, clipStart: 0, clipEnd: 30,
    createdAt: '2026-11-25T12:00:00.000Z', updatedAt: '2026-11-25T12:00:00.000Z',
  };
  const first = { time: 0, note: '', color: '#fcd34d' };
  const second = { time: 6, note: '', color: '#fcd34d' };
  const save = markers => handler({ action: 'recordings:save', ...account, recording: { ...recording, markers } });
  assert.deepEqual((await save([{ ...first, openHere: true }, second])).recording.markers.map(marker => marker.openHere), [true, undefined]);
  assert.equal((await save([first, second])).recording.markers[0].openHere, true);
  assert.deepEqual((await save([first, { ...second, openHere: true }])).recording.markers.map(marker => marker.openHere), [false, true]);
  assert.equal((await save([first, { ...second, end: 9, openHere: true }])).error, 'INVALID_RECORDING');
  assert.deepEqual((await save([first, { ...second, end: 9 }])).recording.markers.map(marker => marker.openHere), [false, false]);
  assert.equal((await save([{ ...first, openHere: 'true' }, second])).error, 'INVALID_RECORDING');
  assert.equal((await save([{ ...first, openHere: true }, { ...second, openHere: true }])).error, 'INVALID_RECORDING');
  await save([{ ...first, openHere: true }, second]);
  await save([{ ...first, openHere: false }, second]);
  const { recordings } = await handler({ action: 'recordings:pull', ...account });
  assert.equal(recordings[0].markers.some(marker => marker.openHere), false);
});

// 站主练到第 31 段时，云端静默返回 SYNC_FAILED，前端只能显示「云端暂时没有回应」。
// 现在上限放宽到 2000，并且把「到顶了」「元数据塞满」「数据不合规」分开报给前端。
test('recording cap allows 2000 takes and reports a dedicated limit error', async () => {
  const limit = Number(/const SONG_RECORDING_LIMIT = (\d+)/.exec(readFileSync(functionPath, 'utf8'))[1]);
  assert.ok(limit >= 2000, `recording cap should allow at least 2000 takes, got ${limit}`);
  const store = memoryStore();
  const handler = loadFunction().createHandler(store);
  const account = { alias: 'recording-cap-owner', password: 'recording-cap-fixture-password' };
  await seedExistingAccount(store, account);
  const workspaceId = crypto.createHash('sha256').update(account.alias.trim().toLowerCase()).digest('hex');
  const base = {
    title: '录音', songId: 'song-cap', songTitle: '我们俩', songArtist: '郭顶',
    fileID: `cloud://fixture/song-request-recordings/${'a'.repeat(64)}/${'b'.repeat(64)}/take.mp3`,
    fileName: 'take.mp3', mimeType: 'audio/mpeg', size: 100, duration: 30, clipStart: 0, clipEnd: 30,
    createdAt: '2026-08-25T12:00:00.000Z', updatedAt: '2026-08-25T12:00:00.000Z',
  };
  const take = index => ({ ...base, id: `rec-cap-${index}` });
  const save = index => handler({ action: 'recordings:save', ...account, recording: take(index) });

  // 先放 limit-1 段，第 limit 段还能存进去。
  const seeded = await store.getWorkspace(workspaceId);
  await store.setWorkspace(workspaceId, {
    ...seeded, recordings: Array.from({ length: limit - 1 }, (_, index) => take(index)),
  });
  assert.equal((await save(limit - 1)).ok, true);
  // 再多一段被拒，且错误码可辨识（前端据此提示「先删旧录音」）。
  assert.deepEqual(await save(limit), { ok: false, error: 'RECORDING_LIMIT_REACHED' });
  // 软删一段就腾出名额，符合「只算未删除」的口径。
  await handler({ action: 'recordings:delete', ...account, id: 'rec-cap-0' });
  assert.equal((await save(limit)).ok, true);
  // 校验不通过时也给出明确错误码，不再伪装成云端无响应。
  assert.deepEqual(await handler({
    action: 'recordings:save', ...account, recording: { ...take(limit + 1), duration: 0 },
  }), { ok: false, error: 'INVALID_RECORDING' });
});


test('练习日历快速添加保留空白和来源，并按同一首歌的本地日期去重', async () => {
  const store = memoryStore();
  const auth = { alias: 'practice-calendar-test', password: 'local-test-password' };
  await seedExistingAccount(store, auth);
  const handler = loadFunction().createHandler(store);
  const add = (occurredAt, calendarSource, songId = 'qing-tian') => handler({
    action: 'songRecords:addPracticeDay', ...auth, timeZone: 'Asia/Shanghai',
    songId, songTitle: '晴天', songArtist: '周杰伦', occurredAt, calendarSource,
  });
  const [first, other] = await Promise.all([
    add('2026-12-02T00:30:00+08:00', 'automatic'),
    add('2026-12-02T00:31:00+08:00', 'manual'),
  ]);
  assert.equal(first.ok, true);
  assert.equal(other.ok, true);
  assert.equal(Number(first.added) + Number(other.added), 1);
  assert.equal(first.record.id, other.record.id);
  assert.equal(other.record.calendarSource, first.record.calendarSource);
  assert.equal(first.record.matchScore, undefined);
  assert.equal(first.record.feelings, '');
  const detailed = await handler({
    action: 'songRecords:save', ...auth,
    record: { ...first.record, id: 'existing-detailed', songId: 'other-song', matchScore: 93 },
  });
  assert.equal(detailed.ok, true);
  const existing = await add('2026-12-02T19:00:00+08:00', 'manual', 'other-song');
  assert.equal(existing.added, false);
  assert.equal(existing.record.id, 'existing-detailed');
  assert.equal(existing.record.matchScore, 93);
  const nextDay = await add('2026-12-03T00:00:00+08:00', 'manual');
  assert.equal(nextDay.added, true);
  assert.notEqual(nextDay.record.id, first.record.id);
  const pulled = await handler({ action: 'songRecords:pull', ...auth });
  assert.equal(pulled.records.length, 3);

  const moved = await handler({
    action: 'songRecords:save', ...auth,
    record: { ...nextDay.record, occurredAt: '2026-12-04T01:00:00.000Z', matchScore: 88 },
  });
  assert.equal(moved.ok, true);
  const originalDay = await add('2026-12-03T09:00:00+08:00', 'manual');
  assert.equal(originalDay.added, true);
  assert.notEqual(originalDay.record.id, nextDay.record.id);
  assert.equal((await add('2026-12-04T09:00:00+08:00', 'manual')).record.matchScore, 88);

  assert.equal((await handler({ action: 'songRecords:delete', ...auth, id: originalDay.record.id })).ok, true);
  const replacement = await add('2026-12-03T10:00:00+08:00', 'manual');
  assert.equal(replacement.added, true);
  assert.notEqual(replacement.record.id, originalDay.record.id);
  assert.equal((await handler({ action: 'songRecords:save', ...auth, record: originalDay.record })).error, 'NOT_FOUND');
});
