import type { Song } from './songCatalog.ts';
import { ROADSHOW_SESSION_KEY } from './roadshow.ts';

export const SONG_REQUEST_SESSION_EVENT = 'jieyou-song-request-session-change';
export const SINGING_ADVANTAGES = ['欢快', '感动', '爆款', '爽歌', '音色', '歌词', '舒服', '意外之喜', '妙手回春'] as const;
const ACCEPTED_SINGING_MOODS = [...SINGING_ADVANTAGES, '快乐', '想哭'] as const;
type SingingMood = typeof ACCEPTED_SINGING_MOODS[number];
export type PracticeCalendarSource = 'automatic' | 'manual';

export interface SongRecordSession {
  alias: string;
  password: string;
}

interface SongRecordBase {
  id: string;
  songId: string;
  songTitle: string;
  songArtist: string;
  occurredAt: string;
  updatedAt: string;
}

export interface PracticeRecord extends SongRecordBase {
  kind: 'practice';
  calendarSource?: PracticeCalendarSource;
  /** 匹配指数：70–100 整数，未评分时留空。 */
  matchScore?: number;
  feelings: string;
  problems: string;
  improvements: string;
  needsMorePractice: boolean;
  needsImprovement: boolean;
  singingMoods?: SingingMood[];
  /** 合唱指数：70–100 整数，与匹配指数同一套刻度；缺省表示这次没评。 */
  chorusScore?: number;
  /** 狂扫指数：70–100 整数，与匹配指数同一套刻度；缺省表示这次没评。 */
  strumScore?: number;
  /** 狂扫速度 BPM：20–300 整数，跟狂扫指数一起填，缺省表示没记。 */
  strumBpm?: number;
  /** 板凳指数：70–100 整数，与匹配指数同一套刻度；缺省表示这次没评。 */
  stoolScore?: number;
  /** 匹配指数的快乐指数：80–100 整数，附属指标，占匹配指数 80%（过耳未评时占 100%）。 */
  matchJoy?: number;
  /** 匹配指数的过耳：80–100 整数，占匹配指数 20%。 */
  matchEar?: number;
  /** 快乐指数：80–100 整数，附属指标，占所属指数总分 80%（过耳未评时占 100%）。 */
  chorusJoy?: number;
  /** 过耳：80–100 整数，附属指标，占所属指数总分 20%。 */
  chorusEar?: number;
  /** 线下反馈：只做记录，不参与折算。 */
  chorusOffline?: string;
  strumJoy?: number;
  strumEar?: number;
  strumOffline?: string;
  stoolJoy?: number;
  stoolEar?: number;
  stoolOffline?: string;
  /** @deprecated 历史字段「合唱星级」（0–5）。读取时会换算成 chorusScore，新记录不再写入。 */
  chorusStars?: number;
  /** @deprecated 历史字段，仅用于兼容旧记录读取，新记录不再写入。 */
  femaleKey?: string;
}

export interface SongRoadshowRecord extends SongRecordBase {
  kind: 'roadshow';
  audienceName: string;
  feedback: string;
}

export type SongRecord = PracticeRecord | SongRoadshowRecord;
export type UpdateSongRecords = (update: (records: SongRecord[]) => SongRecord[]) => void;

export interface PublicPracticeRankingItem {
  songId: string;
  songTitle: string;
  songArtist: string;
  score: number;
  /** 合唱指数 70–100；null 表示没评过。 */
  chorusScore: number | null;
  /** 狂扫指数 70–100；null 表示没评过。 */
  strumScore: number | null;
  /** 狂扫速度 BPM；null 表示没记。 */
  strumBpm: number | null;
  /** 板凳指数 70–100；null 表示没评过。 */
  stoolScore: number | null;
}

interface ReadableStorage { getItem: (key: string) => string | null; }
interface WritableStorage { setItem: (key: string, value: string) => void; }
interface RemovableStorage { removeItem: (key: string) => void; }

const CACHE_PREFIX = 'jieyou-song-records-v1:';
/** 狂扫速度的可填范围，超出视为误填。 */
export const STRUM_BPM_MIN = 20;
export const STRUM_BPM_MAX = 300;
/** 附属指标（快乐指数 / 过耳）的可填范围：70–79 算不上快乐，也算不上好听。 */
export const INDEX_METRIC_MIN = 80;
export const INDEX_METRIC_MAX = 100;
/** 快乐指数在总分里的权重；过耳没评时它独占 100%。 */
export const INDEX_JOY_WEIGHT = 0.8;
export const INDEX_EAR_WEIGHT = 0.2;
const isText = (value: unknown, max: number, required = true) => (
  typeof value === 'string' && value.length <= max && (!required || Boolean(value.trim()))
);
const isIsoTime = (value: unknown) => typeof value === 'string' && value.trim() !== '' && Number.isFinite(Date.parse(value));
/** 附属指标允许缺省；一旦填了就必须是 80–100 的整数。 */
const isMetricScore = (value: unknown) => (
  value === undefined || (Number.isInteger(value) && Number(value) >= INDEX_METRIC_MIN && Number(value) <= INDEX_METRIC_MAX)
);
const isOptionalNote = (value: unknown) => value === undefined || isText(value, 1000, false);
/** 四大指数共用 70–100 整数刻度，且都可以留空。 */
const scoreInRange = (value: unknown): value is number => (
  Number.isInteger(value) && Number(value) >= 70 && Number(value) <= 100
);

export const hasPracticeDetails = (record: Partial<PracticeRecord>) => (
  [record.matchScore, record.chorusScore, record.strumScore, record.stoolScore].some(scoreInRange)
  || (typeof record.feelings === 'string' && record.feelings.trim() !== '')
  || (typeof record.problems === 'string' && record.problems.trim() !== '')
  || (Array.isArray(record.singingMoods) && record.singingMoods.length > 0)
);

/** 一条练习记录里「主指数」的顺序：匹配指数优先，没评就由合唱 / 狂扫 / 板凳顺位顶上。 */
export const PRACTICE_INDEX_ORDER = [
  ['matchScore', '匹配指数'],
  ['chorusScore', '合唱指数'],
  ['strumScore', '狂扫指数'],
  ['stoolScore', '板凳指数'],
] as const;

/** 时间线 / 榜单的「主指数」：第一个已评的指数，包含名称与分数。 */
export const primaryPracticeIndex = (
  record: Pick<PracticeRecord, 'matchScore' | 'chorusScore' | 'strumScore' | 'stoolScore'>,
): { label: string; score: number } | null => {
  for (const [field, label] of PRACTICE_INDEX_ORDER) {
    const score = record[field];
    if (scoreInRange(score)) return { label, score: Number(score) };
  }
  return null;
};

/**
 * 由附属指标折算指数总分：快乐指数 80% + 过耳 20%；过耳没评时快乐指数独占 100%。
 * 两个指标都在 80–100，折算结果必然落在 80–100，不会掉到指数下限 70 以下。
 * 快乐指数也没填时返回 null，表示这次没有折算出总分。
 */
export const indexScoreFromMetrics = (joy?: number | '' | null, ear?: number | '' | null): number | null => {
  if (joy === undefined || joy === null || joy === '') return null;
  const joyValue = Number(joy);
  if (!Number.isInteger(joyValue) || joyValue < INDEX_METRIC_MIN || joyValue > INDEX_METRIC_MAX) return null;
  const hasEar = ear !== undefined && ear !== null && ear !== '';
  const earValue = Number(ear);
  if (hasEar && (!Number.isInteger(earValue) || earValue < INDEX_METRIC_MIN || earValue > INDEX_METRIC_MAX)) return null;
  return Math.round(hasEar ? joyValue * INDEX_JOY_WEIGHT + earValue * INDEX_EAR_WEIGHT : joyValue);
};

export const isValidSongRecord = (value: unknown): value is SongRecord => {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  const record = value as Partial<SongRecord> & Record<string, unknown>;
  const commonValid = isText(record.id, 100)
    && isText(record.songId, 100)
    && isText(record.songTitle, 100)
    && isText(record.songArtist, 100, false)
    && isIsoTime(record.occurredAt)
    && isIsoTime(record.updatedAt);
  if (!commonValid) return false;
  if (record.kind === 'practice') {
    return (record.matchScore === undefined || scoreInRange(record.matchScore))
      && isText(record.feelings, 2000, false) && isText(record.problems, 2000, false) && isText(record.improvements, 2000, false)
      && (record.needsMorePractice === undefined || typeof record.needsMorePractice === 'boolean')
      && (record.needsImprovement === undefined || typeof record.needsImprovement === 'boolean')
      && (record.femaleKey === undefined || isText(record.femaleKey, 80, false))
      && (record.chorusScore === undefined || (Number.isInteger(record.chorusScore) && Number(record.chorusScore) >= 70 && Number(record.chorusScore) <= 100))
      && (record.strumScore === undefined || (Number.isInteger(record.strumScore) && Number(record.strumScore) >= 70 && Number(record.strumScore) <= 100))
      && (record.strumBpm === undefined || (Number.isInteger(record.strumBpm) && Number(record.strumBpm) >= STRUM_BPM_MIN && Number(record.strumBpm) <= STRUM_BPM_MAX))
      && (record.stoolScore === undefined || (Number.isInteger(record.stoolScore) && Number(record.stoolScore) >= 70 && Number(record.stoolScore) <= 100))
      && isMetricScore(record.matchJoy) && isMetricScore(record.matchEar)
      && isMetricScore(record.chorusJoy) && isMetricScore(record.chorusEar) && isOptionalNote(record.chorusOffline)
      && isMetricScore(record.strumJoy) && isMetricScore(record.strumEar) && isOptionalNote(record.strumOffline)
      && isMetricScore(record.stoolJoy) && isMetricScore(record.stoolEar) && isOptionalNote(record.stoolOffline)
      && (record.chorusStars === undefined || (Number.isInteger(record.chorusStars) && Number(record.chorusStars) >= 0 && Number(record.chorusStars) <= 5))
      && (record.singingMoods === undefined || (Array.isArray(record.singingMoods)
        && record.singingMoods.length <= ACCEPTED_SINGING_MOODS.length
        && record.singingMoods.every(mood => ACCEPTED_SINGING_MOODS.includes(mood))))
      && (record.calendarSource === undefined || record.calendarSource === 'automatic' || record.calendarSource === 'manual')
      && (Boolean(record.calendarSource) || hasPracticeDetails(record));
  }
  return record.kind === 'roadshow'
    && isText(record.audienceName, 100, false)
    && isText(record.feedback, 4000);
};

export const sortSongRecords = (records: SongRecord[]) => [...records]
  .sort((left, right) => right.occurredAt.localeCompare(left.occurredAt) || right.updatedAt.localeCompare(left.updatedAt));

export const averageMatchScore = (records: Array<Pick<PracticeRecord, 'matchScore'>>): number | null => {
  const scored = records.filter((record): record is { matchScore: number } => scoreInRange(record.matchScore));
  if (!scored.length) return null;
  const average = scored.reduce((sum, record) => sum + record.matchScore, 0) / scored.length;
  return Math.round(average * 10) / 10;
};

// 取多次练习中的最高匹配分（整数）。matchScore 本身是 70–100 整数，所以无需小数。
// 没填匹配指数的练习不参与比较——它们只会计入各自的合唱 / 狂扫 / 板凳榜。
export const bestMatchScore = (records: Array<Pick<PracticeRecord, 'matchScore'>>): number | null => {
  const scored = records.filter((record): record is { matchScore: number } => scoreInRange(record.matchScore));
  if (!scored.length) return null;
  return scored.reduce((top, record) => (record.matchScore > top ? record.matchScore : top), scored[0].matchScore);
};

export const parseMatchScoreInput = (value: string): number | '' => value === '' ? '' : Number(value);

// 旧版「合唱星级」(1–5) 等分映射到 70–100：1★=76、2★=82、3★=88、4★=94、5★=100。
export const chorusStarsToScore = (stars: unknown): number | null => (
  Number.isInteger(stars) && Number(stars) >= 1 && Number(stars) <= 5
    ? 70 + Math.round((Number(stars) / 5) * 30)
    : null
);

/** 单条记录的合唱指数：优先新字段，旧记录按星级换算。 */
const recordChorusScore = (record: Pick<PracticeRecord, 'chorusScore' | 'chorusStars'>): number | null => {
  if (Number.isInteger(record.chorusScore) && Number(record.chorusScore) >= 70 && Number(record.chorusScore) <= 100) {
    return Number(record.chorusScore);
  }
  return chorusStarsToScore(record.chorusStars);
};

// 取多次练习中的最高合唱指数，没评过的记录不参与比较。
export const bestChorusScore = (records: Array<Pick<PracticeRecord, 'chorusScore' | 'chorusStars'>>): number | null => {
  let top: number | null = null;
  for (const record of records) {
    const score = recordChorusScore(record);
    if (score !== null && (top === null || score > top)) top = score;
  }
  return top;
};

/** 单条记录的狂扫指数：只认合法的 70–100 整数，没评就是 null。 */
const recordStrumScore = (record: Pick<PracticeRecord, 'strumScore'>): number | null => (
  Number.isInteger(record.strumScore) && Number(record.strumScore) >= 70 && Number(record.strumScore) <= 100
    ? Number(record.strumScore)
    : null
);

// 取多次练习中的最高狂扫指数，没评过的记录不参与比较。
export const bestStrumScore = (records: Array<Pick<PracticeRecord, 'strumScore'>>): number | null => {
  let top: number | null = null;
  for (const record of records) {
    const score = recordStrumScore(record);
    if (score !== null && (top === null || score > top)) top = score;
  }
  return top;
};

/**
 * 狂扫速度跟着「最高分那次」走：取狂扫指数最高的那条记录的 BPM，同分取更晚的一次。
 * 这样榜单上的指数和 BPM 永远来自同一次练习，不会拼出「A 的分 + B 的速度」。
 */
export const bestStrumBpm = (
  records: Array<Pick<PracticeRecord, 'strumScore' | 'strumBpm' | 'occurredAt'>>,
): number | null => {
  let best: { score: number; occurredAt: string; bpm: number } | null = null;
  for (const record of records) {
    const score = recordStrumScore(record);
    const bpm = Number(record.strumBpm);
    if (score === null || !Number.isInteger(bpm) || bpm < STRUM_BPM_MIN || bpm > STRUM_BPM_MAX) continue;
    if (!best || score > best.score || (score === best.score && record.occurredAt > best.occurredAt)) {
      best = { score, occurredAt: record.occurredAt, bpm };
    }
  }
  return best ? best.bpm : null;
};

/** 单条记录的板凳指数：只认合法的 70–100 整数，没评就是 null。 */
const recordStoolScore = (record: Pick<PracticeRecord, 'stoolScore'>): number | null => (
  Number.isInteger(record.stoolScore) && Number(record.stoolScore) >= 70 && Number(record.stoolScore) <= 100
    ? Number(record.stoolScore)
    : null
);

// 取多次练习中的最高板凳指数，没评过的记录不参与比较。
export const bestStoolScore = (records: Array<Pick<PracticeRecord, 'stoolScore'>>): number | null => {
  let top: number | null = null;
  for (const record of records) {
    const score = recordStoolScore(record);
    if (score !== null && (top === null || score > top)) top = score;
  }
  return top;
};

/** 单条记录的附属指标：只认合法的 80–100 整数，没填就是 null。 */
const metricScore = (value: unknown): number | null => (
  Number.isInteger(value) && Number(value) >= INDEX_METRIC_MIN && Number(value) <= INDEX_METRIC_MAX ? Number(value) : null
);
const offlineNote = (value: unknown): string | null => (
  typeof value === 'string' && value.trim() ? value.trim() : null
);

export type MatchQuality = {
  label: '普通' | '优秀' | '精良' | '稀有' | '传奇';
  tone: 'white' | 'green' | 'lightBlue' | 'darkBlue' | 'purple' | 'gold';
};

/** 匹配指数与合唱 / 狂扫 / 板凳指数共用同一套 70–100 品质分档。 */
export const getMatchQuality = (score: number): MatchQuality | null => {
  if (!Number.isInteger(score) || score < 70 || score > 100) return null;
  if (score >= 96) return { label: '传奇', tone: 'gold' };
  if (score >= 90) return { label: '稀有', tone: 'purple' };
  if (score >= 85) return { label: '精良', tone: 'darkBlue' };
  if (score >= 80) return { label: '精良', tone: 'lightBlue' };
  if (score >= 75) return { label: '优秀', tone: 'green' };
  return { label: '普通', tone: 'white' };
};

export interface PracticeDayGroup {
  key: string;
  count: number;
  averageScore: number | null;
  records: PracticeRecord[];
}

export interface PracticeWeekGroup { key: string; days: PracticeDayGroup[]; }
export interface PracticeMonthGroup { key: string; weeks: PracticeWeekGroup[]; }

export const localDateKey = (value: string | Date): string => {
  const date = new Date(value);
  const pad = (part: number) => String(part).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
};

export const findPracticeOnDay = (records: SongRecord[], songId: string, occurredAt: string | Date) => {
  const day = localDateKey(occurredAt);
  return records.find((record): record is PracticeRecord =>
    record.kind === 'practice' && record.songId === songId && localDateKey(record.occurredAt) === day,
  );
};

const weekStartKey = (dateKey: string): string => {
  const [year, month, day] = dateKey.split('-').map(Number);
  const date = new Date(year, month - 1, day);
  const weekday = date.getDay() || 7;
  date.setDate(date.getDate() - weekday + 1);
  return localDateKey(date);
};

export const groupPracticeRecordsByCalendar = (records: SongRecord[]): PracticeMonthGroup[] => {
  const months = new Map<string, Map<string, Map<string, PracticeRecord[]>>>();
  for (const record of records) {
    if (record.kind !== 'practice') continue;
    const dayKey = localDateKey(record.occurredAt);
    const monthKey = dayKey.slice(0, 7);
    const weekKey = weekStartKey(dayKey);
    const weeks = months.get(monthKey) ?? new Map<string, Map<string, PracticeRecord[]>>();
    const days = weeks.get(weekKey) ?? new Map<string, PracticeRecord[]>();
    days.set(dayKey, [...(days.get(dayKey) ?? []), record]);
    weeks.set(weekKey, days);
    months.set(monthKey, weeks);
  }
  return [...months.entries()].sort(([left], [right]) => right.localeCompare(left)).map(([key, weeks]) => ({
    key,
    weeks: [...weeks.entries()].sort(([left], [right]) => right.localeCompare(left)).map(([weekKey, days]) => ({
      key: weekKey,
      days: [...days.entries()].sort(([left], [right]) => right.localeCompare(left)).map(([dayKey, dayRecords]) => {
        const hasDetails = (record: PracticeRecord) => !record.calendarSource || hasPracticeDetails(record);
        const listedSongs = new Set(dayRecords.filter(hasDetails).map(record => record.songId));
        const sorted = (sortSongRecords(dayRecords) as PracticeRecord[]).filter(record => {
          if (hasDetails(record)) return true;
          if (listedSongs.has(record.songId)) return false;
          listedSongs.add(record.songId);
          return true;
        });
        return { key: dayKey, count: sorted.length, averageScore: bestMatchScore(sorted), records: sorted };
      }),
    })),
  }));
};

/** 榜单行（排序前）：每首歌一行，四个指数可能是 null（这首歌没评过该项）。 */
export interface PracticeRankingSeed {
  song: Song;
  score: number;
  practiceCount: number;
  chorusScore: number | null;
  strumScore: number | null;
  strumBpm: number | null;
  stoolScore: number | null;
}

export const rankSongsByPracticeMatch = (songs: Song[], records: SongRecord[]): PracticeRankingSeed[] => {
  const practicesBySong = new Map<string, PracticeRecord[]>();
  for (const record of records) {
    if (record.kind !== 'practice') continue;
    practicesBySong.set(record.songId, [...(practicesBySong.get(record.songId) ?? []), record]);
  }
  return songs.flatMap((song, catalogIndex) => {
    const practices = practicesBySong.get(song.id) ?? [];
    if (!practices.length) return [];
    const score = bestMatchScore(practices);
    const chorusScore = bestChorusScore(practices);
    const strumScore = bestStrumScore(practices);
    const stoolScore = bestStoolScore(practices);
    // 只评了其它指数的歌也要留在这里（匹配指数记 0），否则合唱 / 狂扫 / 板凳榜会整首漏掉；
    // 练习榜再按 score > 0 过滤，一个指数都没评的则不收录。
    if (score === null && chorusScore === null && strumScore === null && stoolScore === null) return [];
    return [{
      song,
      score: score ?? 0,
      practiceCount: practices.length,
      chorusScore,
      strumScore,
      strumBpm: bestStrumBpm(practices),
      stoolScore,
      catalogIndex,
    }];
  }).sort((left, right) => right.score - left.score || left.catalogIndex - right.catalogIndex)
    .map(({ song, score, practiceCount, chorusScore, strumScore, strumBpm, stoolScore }) => ({ song, score, practiceCount, chorusScore, strumScore, strumBpm, stoolScore }));
};

export const collectPracticeSongIdsByMood = (records: SongRecord[], mood: SingingMood): Set<string> => {
  const songIds = new Set<string>();
  for (const record of records) {
    if (record.kind === 'practice' && record.singingMoods?.includes(mood)) songIds.add(record.songId);
  }
  return songIds;
};

/** 筛选后沿用已有榜单数据，也为符合条件的未评分歌曲补一行。 */
export const rankPracticeSongsByIds = (
  songs: Song[],
  songIds: ReadonlySet<string>,
  ranking: PracticeRankingSeed[],
  options: { artist?: string | null; practiceCounts?: Map<string, number> } = {},
): PracticeRankingSeed[] => {
  const seedBySong = new Map(ranking.map((item) => [item.song.id, item]));
  const artist = options.artist ?? null;
  return songs.flatMap((song) => {
    if (!songIds.has(song.id)) return [];
    if (artist && song.artist !== artist) return [];
    const seed = seedBySong.get(song.id);
    if (seed) return [seed];
    return [{
      song,
      score: 0,
      practiceCount: options.practiceCounts?.get(song.id) ?? 0,
      chorusScore: null,
      strumScore: null,
      strumBpm: null,
      stoolScore: null,
    }];
  });
};

export const parsePublicPracticeRanking = (value: unknown): PublicPracticeRankingItem[] => {
  if (!Array.isArray(value)) return [];
  return value.flatMap((item) => {
    if (!item || typeof item !== 'object' || Array.isArray(item)) return [];
    const entry = item as Record<string, unknown>;
    if (!isText(entry.songId, 100) || !isText(entry.songTitle, 100)
      || !isText(entry.songArtist, 100, false) || typeof entry.score !== 'number'
      || !Number.isFinite(entry.score) || entry.score < 0 || entry.score > 100) return [];
    // 0 表示这首歌还没有评过匹配指数（只评了其它指数），仍要保留，好在合唱 / 狂扫 / 板凳榜里出现。
    return [{
      songId: String(entry.songId).trim(),
      songTitle: String(entry.songTitle).trim(),
      songArtist: String(entry.songArtist).trim(),
      score: Math.round(entry.score * 10) / 10,
      // 新版云端返回 chorusScore / strumScore；旧部署仍返回 stars，这里一并兼容。
      chorusScore: Number.isInteger(entry.chorusScore) && Number(entry.chorusScore) >= 70 && Number(entry.chorusScore) <= 100
        ? Number(entry.chorusScore)
        : chorusStarsToScore(entry.stars),
      strumScore: Number.isInteger(entry.strumScore) && Number(entry.strumScore) >= 70 && Number(entry.strumScore) <= 100
        ? Number(entry.strumScore)
        : null,
      strumBpm: Number.isInteger(entry.strumBpm) && Number(entry.strumBpm) >= STRUM_BPM_MIN && Number(entry.strumBpm) <= STRUM_BPM_MAX
        ? Number(entry.strumBpm)
        : null,
      stoolScore: Number.isInteger(entry.stoolScore) && Number(entry.stoolScore) >= 70 && Number(entry.stoolScore) <= 100
        ? Number(entry.stoolScore)
        : null,
    }];
  });
};

export const getPracticeReflection = (record: Pick<PracticeRecord, 'problems' | 'improvements'>): string => (
  [record.problems.trim(), record.improvements.trim()].filter(Boolean).join('\n')
);

const cleanSongRecord = (record: SongRecord): SongRecord => {
  const base = {
    id: record.id,
    songId: record.songId,
    songTitle: record.songTitle,
    songArtist: record.songArtist,
    occurredAt: record.occurredAt,
    updatedAt: record.updatedAt,
  };
  if (record.kind !== 'practice') {
    return {
      ...base,
      kind: 'roadshow',
      audienceName: record.audienceName,
      feedback: record.feedback,
    };
  }
  // 旧记录的星级在这里就地换算成合唱指数，之后全链路只认 chorusScore。
  const chorusScore = recordChorusScore(record);
  return {
    ...base,
    kind: 'practice',
    ...(record.calendarSource ? { calendarSource: record.calendarSource } : {}),
    ...(scoreInRange(record.matchScore) ? { matchScore: Number(record.matchScore) } : {}),
    feelings: record.feelings,
    problems: record.problems,
    improvements: record.improvements,
    needsMorePractice: Boolean(record.needsMorePractice),
    needsImprovement: Boolean(record.needsImprovement),
    singingMoods: normalizeSingingMoods(record.singingMoods ?? []),
    ...(chorusScore !== null ? { chorusScore } : {}),
    ...(recordStrumScore(record) !== null ? { strumScore: recordStrumScore(record) as number } : {}),
    ...(Number.isInteger(record.strumBpm) && Number(record.strumBpm) >= STRUM_BPM_MIN && Number(record.strumBpm) <= STRUM_BPM_MAX
      ? { strumBpm: Number(record.strumBpm) } : {}),
    ...(recordStoolScore(record) !== null ? { stoolScore: recordStoolScore(record) as number } : {}),
    ...(metricScore(record.matchJoy) !== null ? { matchJoy: metricScore(record.matchJoy) as number } : {}),
    ...(metricScore(record.matchEar) !== null ? { matchEar: metricScore(record.matchEar) as number } : {}),
    ...(metricScore(record.chorusJoy) !== null ? { chorusJoy: metricScore(record.chorusJoy) as number } : {}),
    ...(metricScore(record.chorusEar) !== null ? { chorusEar: metricScore(record.chorusEar) as number } : {}),
    ...(offlineNote(record.chorusOffline) ? { chorusOffline: offlineNote(record.chorusOffline) as string } : {}),
    ...(metricScore(record.strumJoy) !== null ? { strumJoy: metricScore(record.strumJoy) as number } : {}),
    ...(metricScore(record.strumEar) !== null ? { strumEar: metricScore(record.strumEar) as number } : {}),
    ...(offlineNote(record.strumOffline) ? { strumOffline: offlineNote(record.strumOffline) as string } : {}),
    ...(metricScore(record.stoolJoy) !== null ? { stoolJoy: metricScore(record.stoolJoy) as number } : {}),
    ...(metricScore(record.stoolEar) !== null ? { stoolEar: metricScore(record.stoolEar) as number } : {}),
    ...(offlineNote(record.stoolOffline) ? { stoolOffline: offlineNote(record.stoolOffline) as string } : {}),
    ...(record.femaleKey?.trim() ? { femaleKey: record.femaleKey.trim() } : {}),
  };
};

export const parseSongRecords = (value: unknown): SongRecord[] => (
  Array.isArray(value) ? sortSongRecords(value.filter(isValidSongRecord).map(cleanSongRecord)) : []
);

export const normalizeSongRecordAlias = (alias: string) => alias.trim().toLocaleLowerCase().replace(/\s+/g, ' ');

export const readSongRecordSession = (storage: ReadableStorage): SongRecordSession | null => {
  try {
    const value = JSON.parse(storage.getItem(ROADSHOW_SESSION_KEY) || 'null') as Partial<SongRecordSession> | null;
    if (!value || typeof value.alias !== 'string' || !value.alias.trim()
      || typeof value.password !== 'string' || value.password.length < 6 || value.password.length > 64) return null;
    return { alias: value.alias.trim(), password: value.password };
  } catch {
    return null;
  }
};

const serializeSongRecordSession = (session: SongRecordSession) => JSON.stringify({
  alias: session.alias.trim(),
  password: session.password,
});

export const saveBrowserSongRecordSession = (session: SongRecordSession) => {
  if (typeof window === 'undefined') return;
  const serialized = serializeSongRecordSession(session);
  try { window.sessionStorage.setItem(ROADSHOW_SESSION_KEY, serialized); } catch {}
  try { window.localStorage.setItem(ROADSHOW_SESSION_KEY, serialized); } catch {}
};

export const readBrowserSongRecordSession = (): SongRecordSession | null => {
  if (typeof window === 'undefined') return null;
  const current = readSongRecordSession(window.sessionStorage);
  if (current) return current;
  const remembered = readSongRecordSession(window.localStorage);
  if (remembered) {
    try { window.sessionStorage.setItem(ROADSHOW_SESSION_KEY, serializeSongRecordSession(remembered)); } catch {}
  }
  return remembered;
};

export const clearBrowserSongRecordSession = () => {
  if (typeof window === 'undefined') return;
  try { window.sessionStorage.removeItem(ROADSHOW_SESSION_KEY); } catch {}
  try { window.localStorage.removeItem(ROADSHOW_SESSION_KEY); } catch {}
};

export const songRecordCacheKey = (alias: string) => `${CACHE_PREFIX}${encodeURIComponent(normalizeSongRecordAlias(alias))}`;

export const loadSongRecordCache = (storage: ReadableStorage, session: SongRecordSession | null): SongRecord[] => {
  if (!session?.alias || !session.password) return [];
  try {
    const raw = storage.getItem(songRecordCacheKey(session.alias));
    if (!raw) return [];
    const parsed = JSON.parse(raw) as { version?: unknown; records?: unknown };
    return parsed.version === 1 ? parseSongRecords(parsed.records) : [];
  } catch {
    return [];
  }
};

export const saveSongRecordCache = (storage: WritableStorage, alias: string, records: SongRecord[]) => {
  storage.setItem(songRecordCacheKey(alias), JSON.stringify({ version: 1, records: parseSongRecords(records) }));
};

export const clearSongRecordCache = (storage: RemovableStorage, alias: string) => {
  storage.removeItem(songRecordCacheKey(alias));
};

export const recoverSongsFromRecords = (records: SongRecord[], knownSongs: Song[]): Song[] => {
  const knownIds = new Set(knownSongs.map((song) => song.id));
  const recovered = new Map<string, Song>();
  for (const record of records) {
    if (knownIds.has(record.songId) || recovered.has(record.songId)) continue;
    recovered.set(record.songId, {
      id: record.songId,
      title: record.songTitle,
      artist: record.songArtist,
      category: '私有自定义',
      featured: false,
    });
  }
  return [...recovered.values()];
};

export const normalizeSingingMoods = (moods: NonNullable<PracticeRecord['singingMoods']>) => [...new Set(moods.map(mood => mood === '快乐' ? '欢快' as const : mood === '想哭' ? '爆款' as const : mood))];
