export const AUDIO_MARKER_COLORS = [
  { label: '天蓝', value: '#7dd3fc' },
  { label: '琥珀', value: '#fcd34d' },
  { label: '玫瑰', value: '#fda4af' },
  { label: '薄荷', value: '#6ee7b7' },
  { label: '淡紫', value: '#c4b5fd' },
] as const;

/** 区间标记的最短长度：太短的「片段」画不出虚线框，也会和点标记撞在一起。 */
export const MIN_AUDIO_MARKER_SPAN = 0.05;

/**
 * 音频标记。`time` 既是起点也是身份（同一时刻只能有一条）。
 * 不带 `end` 的是点标记（波形上的 M 旗标）；带 `end` 的是区间标记（给某个局部片段写的评论）。
 */
export interface AudioMarker {
  time: number;
  /** 区间终点（秒）。缺省表示点标记。 */
  end?: number;
  /** 打开录音时的默认定位点。false 表示明确取消。 */
  openHere?: boolean;
  /** null 表示用户清空了自动主题。 */
  topic?: string | null;
  /** 旧版 1–10 分制。 */
  falsettoScore?: number | null;
  /** 片段评论的假音指数（百分制）。null 表示明确移除评分。 */
  falsettoScore100?: number | null;
  /** 片段评论的佳片指数。null 表示明确移除评分。 */
  highlightScore?: number | null;
  note: string;
  color: typeof AUDIO_MARKER_COLORS[number]['value'];
}

export const DEFAULT_AUDIO_MARKER_COLOR = AUDIO_MARKER_COLORS[0].value;
export const OPENING_AUDIO_MARKER_COLOR = AUDIO_MARKER_COLORS[1].value;
export const SEGMENT_SCORE_MAX = 100;
export const HIGHLIGHT_SCORE_MIN = 80;

const FALSETTO_QUALITIES = [
  { min: 90, label: '夯爆了', color: '#fdba74' },
  { min: 80, label: '顶级', color: '#c4b5fd' },
  { min: 70, label: '人上人', color: '#7dd3fc' },
  { min: 60, label: '尚可', color: '#6ee7b7' },
  { min: 40, label: '糟糕', color: '#fca5a5' },
  { min: 0, label: '拉完了', color: '#ef4444' },
] as const;

const HIGHLIGHT_QUALITIES = [
  { min: 96, label: '传奇', color: '#fdba74' },
  { min: 90, label: '稀有', color: '#c4b5fd' },
  { min: 85, label: '良好', color: '#7dd3fc' },
  { min: HIGHLIGHT_SCORE_MIN, label: '优秀', color: '#6ee7b7' },
] as const;

export const isFalsettoScore = (score: unknown): score is number => (
  typeof score === 'number' && Number.isInteger(score) && score >= 0 && score <= SEGMENT_SCORE_MAX
);

export const getFalsettoQuality = (score: unknown) => (
  isFalsettoScore(score) ? FALSETTO_QUALITIES.find(({ min }) => score >= min) : undefined
);

export const isHighlightScore = (score: unknown): score is number => isFalsettoScore(score) && score >= HIGHLIGHT_SCORE_MIN;

export const getHighlightQuality = (score: unknown) => (
  isHighlightScore(score) ? HIGHLIGHT_QUALITIES.find(({ min }) => score >= min) : undefined
);

const isLegacyFalsettoScore = (score: unknown): score is number => isFalsettoScore(score) && score >= 1 && score <= 10;

export const getMarkerFalsettoScore = (marker?: AudioMarker): number | null | undefined => {
  const score = marker?.falsettoScore100;
  if (score === null || isFalsettoScore(score)) return score;
  const legacy = marker?.falsettoScore;
  return isLegacyFalsettoScore(legacy) ? legacy * 10 : legacy === null ? null : undefined;
};

const getAudioMarkerQuality = (marker: AudioMarker) => (
  getFalsettoQuality(getMarkerFalsettoScore(marker)) ?? getHighlightQuality(marker.highlightScore)
);

export const audioMarkerColor = (marker: AudioMarker) => getAudioMarkerQuality(marker)?.color ?? marker.color;

export const getAudioMarkerTopic = (marker: AudioMarker): string => {
  if (marker.topic === null) return '';
  return marker.topic || getAudioMarkerQuality(marker)?.label || '';
};

/** Snap by screen distance while retaining the marker's exact source time. */
export const snapAudioMarkerTime = (
  time: number, displayTime: number, targets: Array<{ time: number; displayTime: number }>,
  secondsPerPixel: number, radiusPixels = 8,
): number => {
  if (!(secondsPerPixel > 0)) return time;
  let nearest = time;
  let distance = secondsPerPixel * radiusPixels;
  for (const target of targets) {
    const candidateDistance = Math.abs(target.displayTime - displayTime);
    if (candidateDistance <= distance) {
      nearest = target.time;
      distance = candidateDistance;
    }
  }
  return nearest;
};

/** 标记覆盖的终点：点标记就是自身位置。 */
export const audioMarkerEnd = (marker: Pick<AudioMarker, 'time' | 'end'>) => marker.end ?? marker.time;
export const isAudioMarkerSpan = (marker: Pick<AudioMarker, 'time' | 'end'>) => (
  typeof marker.end === 'number' && marker.end - marker.time >= MIN_AUDIO_MARKER_SPAN
);

export const setRecordingOpeningMarker = (markers: AudioMarker[], time: number, enabled: boolean): AudioMarker[] => {
  if (!markers.some(marker => marker.time === time && marker.end === undefined)) return markers;
  return markers.map(marker => {
    if (enabled && marker.time === time) return { ...marker, openHere: true, color: OPENING_AUDIO_MARKER_COLOR };
    if (marker.openHere && (enabled || marker.time === time)) return { ...marker, openHere: false };
    return marker;
  });
};

export const normalizeAudioMarkers = (entries: unknown, duration: number): AudioMarker[] => {
  if (!Array.isArray(entries)) return [];

  const markers = new Map<number, AudioMarker>();
  for (const entry of entries) {
    const details = entry && typeof entry === 'object' ? entry : null;
    const time = typeof entry === 'number' ? entry : details?.time;
    if (typeof time !== 'number' || !Number.isFinite(time) || time < 0 || time > duration || markers.has(time)) continue;
    // 区间终点越界或颠倒就当没写：退化成点标记，至少评论内容不丢。
    const rawEnd = details?.end;
    const end = typeof rawEnd === 'number' && Number.isFinite(rawEnd)
      && rawEnd - time >= MIN_AUDIO_MARKER_SPAN && rawEnd <= duration ? rawEnd : undefined;
    const score100 = details?.falsettoScore100;
    const legacyScore = details?.falsettoScore;
    const highlightScore = details?.highlightScore;
    const score = score100 === null || isFalsettoScore(score100) ? { falsettoScore100: score100 }
      : legacyScore === null || isLegacyFalsettoScore(legacyScore) ? { falsettoScore: legacyScore } : {};
    markers.set(time, {
      time,
      ...(end === undefined ? {} : { end }),
      ...(details?.openHere === false || (details?.openHere === true && end === undefined) ? { openHere: details.openHere } : {}),
      ...(details?.topic === null || typeof details?.topic === 'string' ? { topic: details.topic } : {}),
      ...(end === undefined ? {} : score),
      ...(end !== undefined && (highlightScore === null || isHighlightScore(highlightScore)) ? { highlightScore } : {}),
      note: typeof details?.note === 'string' ? details.note : '',
      color: AUDIO_MARKER_COLORS.find(option => option.value === details?.color)?.value ?? DEFAULT_AUDIO_MARKER_COLOR,
    });
  }
  return [...markers.values()].sort((left, right) => left.time - right.time);
};

export const parseAudioMarkers = (raw: string, duration: number): AudioMarker[] => {
  try { return normalizeAudioMarkers(JSON.parse(raw), duration); } catch { return []; }
};

export const loadLegacyAudioMarkers = (
  storage: Pick<Storage, 'getItem'>, alias: string, recordingId: string, duration: number,
): AudioMarker[] => {
  const key = `jieyou-recording-markers-v1:${encodeURIComponent(alias.trim().toLowerCase())}:${recordingId}`;
  try { return parseAudioMarkers(storage.getItem(key) ?? '[]', duration); } catch { return []; }
};
