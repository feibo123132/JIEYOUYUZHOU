import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState, type RefObject } from 'react';
import { CalendarDays, ChevronDown, ChevronUp, Cloud, Disc3, FileText, Guitar, Headphones, MessageCircle, Mic, Music4, Plus, Save, SlidersHorizontal, Tag, Target, Trash2, Upload } from 'lucide-react';
import SongRecordings, { type DecodedRecordingTrimTarget, type RecordingTrimTarget, type SongRecordingsHandle } from './SongRecordingPanel';
import VocalSeparationDialog, { type VocalRecordingSource } from './VocalSeparationDialog';
import { isFeaturedSongManager } from './songRequest';
import type { Song } from './songCatalog';
import { findSongRoadshowHistory, type RoadshowRecord } from './roadshow';
import { QUIZ_LEVELS, type QuizLevel } from './songQuizLibrary';
import ScoreViewer from './ScoreViewer';
import type { RecordingWaveform } from './recordingPlayback';
import SongPerformanceControls from './SongPerformanceControls';
import type { CloudRoadshowSingState } from './songRequestCloud';
import { getLatestRoadshow } from './roadshow';
import ArtistTagsDialog from './ArtistTagsDialog';
import {
  appendSongScorePages, compressScoreImage, getSongScoreDisplayPages, moveSongScorePage,
  removeSongScorePage, replaceSongScorePage, SCORE_PAGE_LIMIT, SCORE_PAGES_TOTAL_LIMIT, withSongLyrics, withSongScoreNote, type SongScore,
} from './songScores';
import { useResolvedScorePages } from './useResolvedScorePages';
import {
  bestMatchScore,
  normalizeSingingMoods,
  getMatchQuality,
  getPracticeReflection,
  findPracticeOnDay,
  hasPracticeDetails,
  indexScoreFromMetrics,
  INDEX_METRIC_MAX,
  INDEX_METRIC_MIN,
  isValidSongRecord,
  PRACTICE_INDEX_ORDER,
  parseMatchScoreInput,
  primaryPracticeIndex,
  SINGING_ADVANTAGES,
  sortSongRecords,
  STRUM_BPM_MAX,
  STRUM_BPM_MIN,
  type PracticeRecord,
  type SongRecord,
  type SongRecordSession,
  type SongRoadshowRecord,
  type UpdateSongRecords,
} from './songRecords';
import { deleteSongRecord, mapSongRecordSyncError, readScorePageViaProxy, saveSongRecord } from './songRequestCloud';

const SongMixerDialog = lazy(() => import('./SongMixerDialog'));

interface SongDetailPanelProps {
  song: Song;
  records: SongRecord[];
  roadshows?: RoadshowRecord[];
  session: SongRecordSession | null;
  syncStatus?: string;
  quizLevel?: QuizLevel;
  quizCounts: Record<QuizLevel, number>;
  canManageQuiz: boolean;
  quizBusy?: boolean;
  score?: SongScore | null;
  scoreBusy?: boolean;
  scoreSyncStatus?: string;
  onQuizLevelChange: (level: QuizLevel) => void;
  onRecordsChange: UpdateSongRecords;
  onAddPracticeDay: () => void;
  onScoreChange: (songId: string, score: SongScore | null, alreadySynced?: boolean) => void;
  onOpenPrivateSpace: () => void;
  onOpenPracticeRanking: () => void;
  recordingsRef: RefObject<SongRecordingsHandle>;
  onOpenTrim: (target: DecodedRecordingTrimTarget, replace?: boolean) => void;
  onResumeTrim: (recordingId?: string) => boolean;
  onStartRecordingPlayback: () => void;
  showScoreInitially?: boolean;
  initialRecordingTarget?: RecordingTrimTarget;
  roadshowSingState: CloudRoadshowSingState;
  roadshowSingCountsReady: boolean;
  onRoadshowRecorded: (state: CloudRoadshowSingState) => void;
}

type JournalKind = 'practice' | 'roadshow' | 'score';
/** 练习记录里的四大指数，同一时间只展示一个输入框，但值各自独立保存。 */
type ScoreField = 'match' | 'chorus' | 'strum' | 'stool';
/**
 * 附属指标的草稿：快乐指数与过耳参与折算。
 * offline 已经没有输入入口（线下反馈并入「练习感受/线下反馈」），留着只为把旧记录里已有的内容原样带回去。
 */
interface IndexMetricsDraft { joy: number | ''; ear: number | ''; offline: string; }
const emptyMetricsDraft = (): Record<ScoreField, IndexMetricsDraft> => ({
  match: { joy: '', ear: '', offline: '' },
  chorus: { joy: '', ear: '', offline: '' },
  strum: { joy: '', ear: '', offline: '' },
  stool: { joy: '', ear: '', offline: '' },
});

const localDateTime = (value: string | Date = new Date()) => {
  const date = new Date(value);
  return new Date(date.getTime() - date.getTimezoneOffset() * 60_000).toISOString().slice(0, 16);
};

const recordId = (kind: SongRecord['kind']) => `${kind}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
const inputClass = 'h-12 w-full rounded-xl border border-white/10 bg-black/30 px-3 text-sm outline-none transition focus:border-orange-300/45';
const dateTimeInputClass = `${inputClass} cursor-pointer [color-scheme:dark]`;
const areaClass = 'min-h-28 w-full resize-y rounded-xl border border-white/10 bg-black/30 p-3 text-sm leading-6 outline-none transition placeholder:text-white/20 focus:border-orange-300/45';
const qualityTextClass = {
  white: 'text-white',
  green: 'text-emerald-400',
  lightBlue: 'text-sky-300',
  darkBlue: 'text-blue-600',
  purple: 'text-purple-400',
  gold: 'text-amber-300',
} as const;
const quizLevelTone: Record<QuizLevel, string> = {
  warmup: 'border-emerald-300/35 bg-emerald-300/15 text-emerald-100',
  standard: 'border-sky-300/35 bg-sky-300/15 text-sky-100',
  hard: 'border-violet-300/35 bg-violet-300/15 text-violet-100',
  hell: 'border-rose-300/35 bg-rose-300/15 text-rose-100',
};
const displayTime = (value: string) => new Intl.DateTimeFormat('zh-CN', {
  year: 'numeric', month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit',
}).format(new Date(value));
const displayRoadshowDate = (value: string) => value.replace(/-/g, '/');

const SongDetailPanel = ({
  song, records, roadshows = [], session, syncStatus = '', quizLevel, quizCounts,
  canManageQuiz, quizBusy = false, score = null, scoreBusy = false, scoreSyncStatus = '', onQuizLevelChange, onRecordsChange,
  onScoreChange, onAddPracticeDay, onOpenPrivateSpace, onOpenPracticeRanking, recordingsRef, onOpenTrim, onResumeTrim, onStartRecordingPlayback,
  showScoreInitially, initialRecordingTarget, roadshowSingState,
  roadshowSingCountsReady, onRoadshowRecorded,
}: SongDetailPanelProps) => {
  const songRecords = useMemo(() => sortSongRecords(records.filter((record) => record.songId === song.id)), [records, song.id]);
  const practices = songRecords.filter((record): record is PracticeRecord => record.kind === 'practice');
  const roadshowNotes = songRecords.filter((record): record is SongRoadshowRecord => record.kind === 'roadshow');
  const roadshowHistory = useMemo(() => findSongRoadshowHistory(roadshows, song), [roadshows, song]);
  const averageScore = bestMatchScore(practices);
  const [journal, setActiveJournal] = useState<JournalKind>(initialRecordingTarget || showScoreInitially ? 'score' : 'practice');
  const isOwner = isFeaturedSongManager(session?.alias);
  const activeJournal = session ? (journal === 'roadshow' && !isOwner ? 'practice' : journal) : 'score';
  const [practiceAt, setPracticeAt] = useState(localDateTime);
  const [matchScore, setMatchScore] = useState<number | ''>('');
  const [chorusScore, setChorusScore] = useState<number | ''>('');
  const [strumScore, setStrumScore] = useState<number | ''>('');
  const [strumBpm, setStrumBpm] = useState<number | ''>('');
  const [stoolScore, setStoolScore] = useState<number | ''>('');
  const [scoreField, setScoreField] = useState<ScoreField>('match');
  const [metrics, setMetrics] = useState<Record<ScoreField, IndexMetricsDraft>>(emptyMetricsDraft);
  const [feelings, setFeelings] = useState('');
  const [singingReflection, setSingingReflection] = useState('');
  const [singingMoods, setSingingMoods] = useState<NonNullable<PracticeRecord['singingMoods']>>([]);
  const [roadshowAt, setRoadshowAt] = useState(localDateTime);
  const [audienceName, setAudienceName] = useState('');
  const [feedback, setFeedback] = useState('');
  const [editingRecord, setEditingRecord] = useState<SongRecord | null>(null);
  const [busy, setBusy] = useState('');
  const [message, setMessage] = useState('');
  const [quizMenuOpen, setQuizMenuOpen] = useState(false);
  const [tagsOpen, setTagsOpen] = useState(false);
  const [scoreViewerOpen, setScoreViewerOpen] = useState(false);
  const [vocalSeparation, setVocalSeparation] = useState<{ recording?: VocalRecordingSource } | null>(null);
  const [mixerOpen, setMixerOpen] = useState(false);
  const [lyricsEditorOpen, setLyricsEditorOpen] = useState(false);
  const [lyricsDraft, setLyricsDraft] = useState(score?.lyrics ?? '');
  const [scoreNoteDraft, setScoreNoteDraft] = useState(score?.scoreNote ?? '');
  const [scoreNoteDirty, setScoreNoteDirty] = useState(false);
  const [scoreBusyLocal, setScoreBusyLocal] = useState('');
  const [recordingCount, setRecordingCount] = useState(0);
  const [isRecordingPlaying, setIsRecordingPlaying] = useState(false);
  const [recordingWaveform, setRecordingWaveform] = useState<RecordingWaveform | null>(null);
  useEffect(() => {
    if (initialRecordingTarget) void recordingsRef.current?.openTrimTarget(initialRecordingTarget);
  }, [initialRecordingTarget, recordingsRef]);
  const recordingFileRef = useRef<HTMLInputElement>(null);
  const scoreFileRef = useRef<HTMLInputElement>(null);
  const formRef = useRef<HTMLDivElement>(null);
  const matchQuality = getMatchQuality(Number(matchScore));
  const chorusQuality = getMatchQuality(Number(chorusScore));
  const strumQuality = getMatchQuality(Number(strumScore));
  const stoolQuality = getMatchQuality(Number(stoolScore));
  const activeScoreLabel = scoreField === 'match' ? '匹配指数' : scoreField === 'chorus' ? '合唱指数' : scoreField === 'strum' ? '狂扫指数' : '板凳指数';
  const activeScoreQuality = scoreField === 'match' ? matchQuality : scoreField === 'chorus' ? chorusQuality : scoreField === 'strum' ? strumQuality : stoolQuality;
  const activeMetrics = metrics[scoreField];
  // 快乐指数有值时，总分由 80%/20% 折算得来；两个都没填就沿用直接打的分。
  const activeComputedScore = indexScoreFromMetrics(activeMetrics.joy, activeMetrics.ear);
  const currentQuizLevel = QUIZ_LEVELS.find((level) => level.id === quizLevel);
  // 云端签名地址会过期，这里负责在挂载 / 回到前台 / 加载失败时自动换新，避免谱子变裂图。
  const { pages: scorePages, refresh: refreshScorePages } = useResolvedScorePages(
    score?.pages ?? [],
    score ? getSongScoreDisplayPages(score) : [],
  );

  // 编辑器要用 fetch + canvas 取像素，浏览器会按跨域规则拦下云存储的签名地址；
  // 这时用同一页的 cloud:// fileID 让云函数把原图代取回来，兜住「页面能看谱、却进不了编辑器」。
  const loadScorePageFallback = useCallback(async (index: number) => {
    const fileId = score?.pages?.[index];
    if (!session || !fileId) throw new Error('INVALID_SONG_SCORE');
    return readScorePageViaProxy(session, fileId);
  }, [session, score?.pages]);

  useEffect(() => {
    setLyricsDraft(score?.lyrics ?? '');
  }, [score?.lyrics, song.id]);

  useEffect(() => {
    setScoreNoteDirty(false);
    setScoreNoteDraft(score?.scoreNote ?? '');
  }, [song.id]);

  useEffect(() => {
    if (!scoreNoteDirty) setScoreNoteDraft(score?.scoreNote ?? '');
  }, [score?.scoreNote, scoreNoteDirty]);

  const commitSaved = (saved: SongRecord) => {
    onRecordsChange(current => sortSongRecords([...current.filter((record) => record.id !== saved.id), saved]));
  };

  const setScoreOfActive = (value: number | '') => {
    if (scoreField === 'match') setMatchScore(value);
    else if (scoreField === 'chorus') setChorusScore(value);
    else if (scoreField === 'strum') setStrumScore(value);
    else setStoolScore(value);
  };

  /** 改快乐指数 / 过耳时总分立刻按 80% / 20% 重算；清空快乐指数则连总分一起清掉。 */
  const updateMetric = (patch: Partial<IndexMetricsDraft>) => {
    const merged = { ...metrics[scoreField], ...patch };
    setMetrics((current) => ({ ...current, [scoreField]: merged }));
    if ('joy' in patch || 'ear' in patch) {
      setScoreOfActive(indexScoreFromMetrics(merged.joy, merged.ear) ?? '');
    }
  };

  /** 直接打总分＝不采用指标折算，顺手清掉快乐指数与过耳，避免两套口径并存。 */
  const updateActiveTotal = (value: number | '') => {
    setScoreOfActive(value);
    if (metrics[scoreField].joy !== '' || metrics[scoreField].ear !== '') {
      setMetrics((current) => ({ ...current, [scoreField]: { ...current[scoreField], joy: '', ear: '' } }));
    }
  };

  const beginEdit = (record: SongRecord) => {
    setActiveJournal(record.kind);
    setEditingRecord(record);
    setMessage('正在编辑这条记录');
    if (record.kind === 'practice') {
      setPracticeAt(localDateTime(record.occurredAt));
      setMatchScore(record.matchScore ?? '');
      setFeelings(record.feelings);
      setSingingReflection(getPracticeReflection(record));
      setChorusScore(record.chorusScore ?? '');
      setStrumScore(record.strumScore ?? '');
      setStrumBpm(record.strumBpm ?? '');
      setStoolScore(record.stoolScore ?? '');
      // 编辑时优先展示这条记录里已经评过的那个指数，避免看到空输入框以为数据丢了。
      setScoreField(record.chorusScore ? 'chorus' : record.strumScore ? 'strum' : record.stoolScore ? 'stool' : 'match');
      setMetrics({
        match: { joy: record.matchJoy ?? '', ear: record.matchEar ?? '', offline: '' },
        chorus: { joy: record.chorusJoy ?? '', ear: record.chorusEar ?? '', offline: record.chorusOffline ?? '' },
        strum: { joy: record.strumJoy ?? '', ear: record.strumEar ?? '', offline: record.strumOffline ?? '' },
        stool: { joy: record.stoolJoy ?? '', ear: record.stoolEar ?? '', offline: record.stoolOffline ?? '' },
      });
      setSingingMoods(normalizeSingingMoods(record.singingMoods ?? []));
    } else {
      setRoadshowAt(localDateTime(record.occurredAt));
      setAudienceName(record.audienceName);
      setFeedback(record.feedback);
    }
    requestAnimationFrame(() => formRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' }));
  };

  const submitPractice = async () => {
    if (!session) return;
    if (!Number.isFinite(Date.parse(practiceAt))) { setMessage('请选择有效的练习时间。'); return; }
    const chorusValue = chorusScore === '' ? null : Number(chorusScore);
    if (chorusValue !== null && (!Number.isInteger(chorusValue) || chorusValue < 70 || chorusValue > 100)) {
      setMessage('合唱指数请填 70–100 的整数；没评过就留空。');
      return;
    }
    const strumValue = strumScore === '' ? null : Number(strumScore);
    if (strumValue !== null && (!Number.isInteger(strumValue) || strumValue < 70 || strumValue > 100)) {
      setMessage('狂扫指数请填 70–100 的整数；没评过就留空。');
      return;
    }
    const bpmValue = strumBpm === '' ? null : Number(strumBpm);
    if (bpmValue !== null && (!Number.isInteger(bpmValue) || bpmValue < STRUM_BPM_MIN || bpmValue > STRUM_BPM_MAX)) {
      setMessage(`狂扫速度请填 ${STRUM_BPM_MIN}–${STRUM_BPM_MAX} 的整数 BPM；不填也行。`);
      return;
    }
    const now = new Date().toISOString();
    const stoolValue = stoolScore === '' ? null : Number(stoolScore);
    if (stoolValue !== null && (!Number.isInteger(stoolValue) || stoolValue < 70 || stoolValue > 100)) {
      setMessage('板凳指数请填 70–100 的整数；没评过就留空。');
      return;
    }
    for (const [label, draft] of [['匹配指数', metrics.match], ['合唱指数', metrics.chorus], ['狂扫指数', metrics.strum], ['板凳指数', metrics.stool]] as const) {
      for (const [metricLabel, value] of [['快乐指数', draft.joy], ['过耳', draft.ear]] as const) {
        if (value !== '' && (!Number.isInteger(Number(value)) || Number(value) < INDEX_METRIC_MIN || Number(value) > INDEX_METRIC_MAX)) {
          setMessage(`${label}的${metricLabel}请填 ${INDEX_METRIC_MIN}–${INDEX_METRIC_MAX} 的整数；没评就留空。`);
          return;
        }
      }
      if (draft.offline.trim().length > 1000) {
        setMessage(`${label}的线下反馈请控制在 1000 字以内。`);
        return;
      }
    }
    const occurredAt = new Date(practiceAt).toISOString();
    const todayEntry = findPracticeOnDay(records, song.id, occurredAt);
    const previous = editingRecord?.kind === 'practice' ? editingRecord
      : todayEntry?.calendarSource && !hasPracticeDetails(todayEntry) ? todayEntry : undefined;
    const record: PracticeRecord = {
      id: previous?.id ?? recordId('practice'), kind: 'practice', songId: song.id, songTitle: song.title, songArtist: song.artist,
      occurredAt,
      ...(previous?.calendarSource ? { calendarSource: previous.calendarSource } : {}),
      ...(matchScore === '' ? {} : { matchScore: Number(matchScore) }),
      feelings: feelings.trim(), problems: singingReflection.trim(), improvements: '',
      needsMorePractice: editingRecord?.kind === 'practice' ? editingRecord.needsMorePractice : false,
      needsImprovement: editingRecord?.kind === 'practice' ? editingRecord.needsImprovement : false,
      singingMoods, ...(chorusValue !== null ? { chorusScore: chorusValue } : {}),
      ...(strumValue !== null ? { strumScore: strumValue } : {}),
      ...(bpmValue !== null ? { strumBpm: bpmValue } : {}), updatedAt: now,
      ...(stoolValue !== null ? { stoolScore: stoolValue } : {}),
      ...(metrics.match.joy !== '' ? { matchJoy: Number(metrics.match.joy) } : {}),
      ...(metrics.match.ear !== '' ? { matchEar: Number(metrics.match.ear) } : {}),
      ...(metrics.chorus.joy !== '' ? { chorusJoy: Number(metrics.chorus.joy) } : {}),
      ...(metrics.chorus.ear !== '' ? { chorusEar: Number(metrics.chorus.ear) } : {}),
      ...(metrics.chorus.offline.trim() ? { chorusOffline: metrics.chorus.offline.trim() } : {}),
      ...(metrics.strum.joy !== '' ? { strumJoy: Number(metrics.strum.joy) } : {}),
      ...(metrics.strum.ear !== '' ? { strumEar: Number(metrics.strum.ear) } : {}),
      ...(metrics.strum.offline.trim() ? { strumOffline: metrics.strum.offline.trim() } : {}),
      ...(metrics.stool.joy !== '' ? { stoolJoy: Number(metrics.stool.joy) } : {}),
      ...(metrics.stool.ear !== '' ? { stoolEar: Number(metrics.stool.ear) } : {}),
      ...(metrics.stool.offline.trim() ? { stoolOffline: metrics.stool.offline.trim() } : {}),
    };
    if (!isValidSongRecord(record) || (!editingRecord && !hasPracticeDetails(record))) {
      setMessage('请选择有效的练习时间。四大指数都可以不填，但至少写一句练习感受/线下反馈再保存。');
      return;
    }
    setBusy('practice'); setMessage('');
    try {
      const saved = await saveSongRecord(session, record);
      commitSaved(saved);
      // 附属指标也一并核对：云端还是旧版时这些字段会被丢掉，要明确告诉用户。
      const localMetrics = JSON.stringify([
        metrics.match.joy, metrics.match.ear,
        metrics.chorus.joy, metrics.chorus.ear, metrics.chorus.offline.trim(),
        metrics.strum.joy, metrics.strum.ear, metrics.strum.offline.trim(),
        metrics.stool.joy, metrics.stool.ear, metrics.stool.offline.trim(),
      ]);
      const savedMetrics = saved.kind === 'practice' ? JSON.stringify([
        saved.matchJoy ?? '', saved.matchEar ?? '',
        saved.chorusJoy ?? '', saved.chorusEar ?? '', saved.chorusOffline ?? '',
        saved.strumJoy ?? '', saved.strumEar ?? '', saved.strumOffline ?? '',
        saved.stoolJoy ?? '', saved.stoolEar ?? '', saved.stoolOffline ?? '',
      ]) : '';
      if (saved.kind !== 'practice'
        || JSON.stringify([...(saved.singingMoods ?? [])].sort()) !== JSON.stringify([...singingMoods].sort())
        || (saved.matchScore ?? null) !== (matchScore === '' ? null : Number(matchScore))
        || (saved.chorusScore ?? null) !== chorusValue
        || (saved.strumScore ?? null) !== strumValue
        || (saved.strumBpm ?? null) !== bpmValue
        || (saved.stoolScore ?? null) !== stoolValue
        || localMetrics !== savedMetrics) {
        setEditingRecord(record);
        setMessage('练习内容已保存，但指数或附属指标未同步。已保留当前填写，请更新云端服务后再次保存。');
        return;
      }
      const wasEditing = editingRecord?.kind === 'practice';
      setEditingRecord(null);
      setFeelings(''); setSingingReflection(''); setMatchScore(''); setChorusScore('');
      setStrumScore(''); setStrumBpm(''); setStoolScore('');
      setMetrics(emptyMetricsDraft());
      setSingingMoods([]);
      setMessage(wasEditing ? '练习记录修改已同步' : '练习记录已同步');
    } catch (error) { setMessage(mapSongRecordSyncError(error)); }
    finally { setBusy(''); }
  };

  const submitRoadshow = async () => {
    if (!session) return;
    if (!Number.isFinite(Date.parse(roadshowAt))) { setMessage('请选择有效的路演时间。'); return; }
    const now = new Date().toISOString();
    const record: SongRoadshowRecord = {
      id: editingRecord?.kind === 'roadshow' ? editingRecord.id : recordId('roadshow'), kind: 'roadshow', songId: song.id, songTitle: song.title, songArtist: song.artist,
      occurredAt: new Date(roadshowAt).toISOString(), audienceName: audienceName.trim(), feedback: feedback.trim(), updatedAt: now,
    };
    if (!isValidSongRecord(record)) {
      setMessage('请选择有效时间，并填写现场反馈与观察。');
      return;
    }
    setBusy('roadshow'); setMessage('');
    try {
      commitSaved(await saveSongRecord(session, record));
      const wasEditing = editingRecord?.kind === 'roadshow';
      setEditingRecord(null);
      setAudienceName(''); setFeedback('');
      setMessage(wasEditing ? '路演记录修改已同步' : '路演记录已同步');
    } catch (error) { setMessage(mapSongRecordSyncError(error)); }
    finally { setBusy(''); }
  };

  const removeRecord = async (record: SongRecord) => {
    if (!session) return;
    if (!window.confirm('确定删除这条记录吗？')) return;
    setBusy(record.id); setMessage('');
    try {
      await deleteSongRecord(session, record.id);
      onRecordsChange(current => current.filter((item) => item.id !== record.id));
      setMessage('记录已从云端删除');
    } catch (error) { setMessage(mapSongRecordSyncError(error)); }
    finally { setBusy(''); }
  };

  const scorePending = Boolean(score?.pendingSync);
  const scoreWorking = scoreBusyLocal || (scoreBusy ? '正在同步谱子到云端…' : scoreSyncStatus);

  const addScorePages = async (files: FileList | null) => {
    if (!files?.length) return;
    const remaining = SCORE_PAGE_LIMIT - scorePages.length;
    if (remaining <= 0) { setMessage(`每首歌最多保存 ${SCORE_PAGE_LIMIT} 页谱子`); return; }
    const picked = [...files].slice(0, remaining);
    setScoreBusyLocal('正在处理谱子图片…');
    try {
      const added: string[] = [];
      for (const file of picked) added.push(await compressScoreImage(file));
      const next = appendSongScorePages(song, score, added);
      const localPagesSize = next.pages.filter((page) => page.startsWith('data:image/')).join('').length;
      if (localPagesSize > SCORE_PAGES_TOTAL_LIMIT) {
        setMessage('谱子总大小超出云端限制，请删减页数或分段上传更小的图');
        return;
      }
      onScoreChange(song.id, next);
      setMessage('图片已处理，正在同步到云端');
    } catch (error) {
      setMessage(error instanceof Error ? error.message : '谱子图片处理失败');
    } finally {
      setScoreBusyLocal('');
      if (scoreFileRef.current) scoreFileRef.current.value = '';
    }
  };

  const removeScorePage = (index: number) => {
    if (!score) return;
    const next = removeSongScorePage(score, index);
    if (next.pages.length || next.lyrics?.trim() || next.scoreNote?.trim()) onScoreChange(song.id, next);
    else onScoreChange(song.id, null);
  };

  const moveScorePage = (index: number, delta: -1 | 1) => {
    if (!score) return;
    onScoreChange(song.id, moveSongScorePage(score, index, delta));
  };

  const saveEditedScorePage = (index: number, editedPage: string) => {
    if (!session || !score || scoreBusy || scoreBusyLocal) throw new Error('SCORE_NOT_READY');
    const next = replaceSongScorePage(score, index, editedPage);
    if (next === score) throw new Error('INVALID_SCORE_PAGE');
    const localPagesSize = next.pages.filter((page) => page.startsWith('data:image/')).join('').length;
    if (localPagesSize > SCORE_PAGES_TOTAL_LIMIT) throw new Error('SCORE_TOO_LARGE');
    onScoreChange(song.id, next);
    setMessage('谱页批注已保存，正在同步到云端');
  };

  const removeAllScorePages = () => {
    if (!scorePages.length || !window.confirm('确定删除这首歌的全部谱子吗？')) return;
    onScoreChange(song.id, score?.lyrics?.trim() || score?.scoreNote?.trim() ? { ...score, pages: [], pageUrls: [], pendingSync: true, updatedAt: new Date().toISOString() } : null);
  };

  const saveScoreNote = () => {
    const next = withSongScoreNote(song, score, scoreNoteDraft);
    onScoreChange(song.id, next);
    setScoreNoteDraft(next?.scoreNote ?? '');
    setScoreNoteDirty(false);
    setMessage(next?.scoreNote?.trim() ? '谱子说明已保存，正在同步到云端' : '谱子说明已清空');
  };

  const saveLyrics = () => {
    const next = withSongLyrics(song, score, lyricsDraft);
    onScoreChange(song.id, next);
    setLyricsDraft(next?.lyrics ?? '');
    setLyricsEditorOpen(Boolean(next?.lyrics?.trim()));
    setMessage(next?.lyrics?.trim() ? '歌词已保存，正在同步到云端' : '歌词已清空');
  };

  return (
    <section className="space-y-6">
      <div className="relative w-full rounded-[2rem] border border-orange-200/15 bg-[linear-gradient(125deg,rgba(67,29,13,.72),rgba(8,8,13,.9)_58%)] p-6 shadow-[0_28px_90px_rgba(0,0,0,.34)] sm:p-9">
        <div className="pointer-events-none absolute inset-0 overflow-hidden rounded-[2rem]"><div className="absolute -right-20 -top-28 h-72 w-72 rounded-full bg-orange-400/10 blur-3xl" /></div>
        <div className="relative flex flex-col justify-between gap-7 sm:flex-row sm:items-start">
          <div className="min-w-0">
            <p data-journal-eyebrow className="text-[10px] font-black tracking-[.22em] text-orange-200/65">MY SONG JOURNAL</p>
            <div className="flex items-end gap-3">
              <h1 className="mt-2 font-serif text-4xl font-black tracking-[-.04em] sm:text-[3.5rem]/none">{song.title}</h1>
              <button type="button" aria-label={`查看${song.title}的歌曲标签`} title="歌曲标签" onClick={() => setTagsOpen(true)} className="mb-0.5 grid h-9 w-9 shrink-0 place-items-center rounded-full border border-orange-200/20 bg-orange-300/5 text-orange-200/65 transition hover:bg-orange-300/15 hover:text-orange-100"><Tag className="h-4 w-4" /></button>
            </div>
            {tagsOpen && <ArtistTagsDialog key={song.id} artist={song.title} songId={song.id} session={session} onClose={() => setTagsOpen(false)} />}
            <div data-journal-description className="mt-3 flex max-w-2xl flex-wrap items-center gap-x-3 gap-y-1">
              <p className="text-sm leading-7 text-white/45">{song.hotComment || `${song.artist} · ${song.category}`}</p>
              {(syncStatus || message) && <p className="inline-flex shrink-0 items-center gap-1.5 text-[10px] font-black tracking-[.12em] text-orange-100/55" role="status"><Cloud className="h-2.5 w-2.5" />{message || syncStatus}</p>}
            </div>
          </div>
          <div className="flex shrink-0 flex-col items-stretch gap-3 sm:items-end">
            <div className="grid min-w-64 grid-cols-3 gap-2">
              {(canManageQuiz || currentQuizLevel) && (
                <span className="relative">
                  <button
                    data-detail-quiz-trigger
                    type="button"
                    className="flex h-full min-h-[4.75rem] w-full flex-col items-center justify-center rounded-2xl border border-white/10 bg-black/20 p-3 text-center transition hover:border-sky-200/35 active:scale-95 disabled:opacity-45"
                    aria-label="听歌识曲等级"
                    aria-expanded={canManageQuiz ? quizMenuOpen : undefined}
                    title={currentQuizLevel ? `听歌识曲 · ${currentQuizLevel.label}` : '加入听歌识曲'}
                    disabled={!canManageQuiz || quizBusy}
                    onClick={() => setQuizMenuOpen((open) => !open)}
                  >
                    <strong className="block font-serif text-xl text-orange-100">{currentQuizLevel?.symbol ?? <Disc3 className="h-5 w-5" />}</strong>
                    <small className="mt-1 block text-[10px] tracking-[.14em] text-white/30">{currentQuizLevel?.label ?? '识曲'}</small>
                  </button>
                  {canManageQuiz && quizMenuOpen && (
                    <span data-detail-quiz-popover role="menu" aria-label={`${song.title}听歌识曲等级`} className="absolute right-0 top-full z-30 mt-2 grid w-56 gap-1 rounded-2xl border border-white/15 bg-[#100d16]/95 p-2 shadow-2xl backdrop-blur-xl">
                      <small className="px-2 pb-1 pt-1 text-[9px] font-black tracking-[.16em] text-white/30">听歌识曲</small>
                      <span className="grid grid-cols-2 gap-1">
                        {QUIZ_LEVELS.map((level) => (
                          <button
                            key={level.id}
                            type="button"
                            role="menuitemradio"
                            aria-checked={quizLevel === level.id}
                            disabled={quizBusy}
                            onClick={() => { setQuizMenuOpen(false); onQuizLevelChange(level.id); }}
                            className={`flex h-9 items-center gap-2 rounded-xl px-2 text-left text-xs font-bold transition hover:bg-white/10 disabled:opacity-40 ${quizLevel === level.id ? quizLevelTone[level.id] : 'text-white/55'}`}
                          >
                            <span className={`grid h-6 w-6 shrink-0 place-items-center rounded-full border ${quizLevelTone[level.id]}`}>{level.symbol}</span>
                            <span>{level.label}</span>
                            <small className="ml-auto tabular-nums text-[10px] opacity-55">{quizCounts[level.id]}</small>
                          </button>
                        ))}
                      </span>
                      <small className="px-2 pt-1 text-[9px] leading-4 text-white/30">再次点击当前等级可移出</small>
                    </span>
                  )}
                </span>
              )}
              {activeJournal === 'practice' ? <>
                <Stat label="练习" value={`${practices.length} 次`} />
                <Stat label="匹配指数" value={averageScore === null ? '—' : `${averageScore}`} />
              </> : activeJournal === 'roadshow' ? <>
                <Stat label="路演" value={`${roadshowHistory.length} 次`} />
                <Stat label="次数" value={roadshowHistory.length ? `${roadshowHistory.length} 次` : '—'} />
              </> : <>
                <Stat label="谱页" value={`${scorePages.length} 页`} />
                <Stat label="状态" value={scorePages.length ? (scorePending ? '待同步' : '已同步') : '待上传'} />
              </>}
            </div>
            <div data-journal-toolbar className="flex w-full flex-wrap items-center justify-end gap-3">
              {activeJournal !== 'score' && isRecordingPlaying && (
                <button
                  type="button"
                  onClick={() => recordingsRef.current?.stopPlayback()}
                  title="停止正在播放的录音"
                  className="inline-flex h-9 items-center gap-1.5 rounded-full border border-emerald-300/25 bg-emerald-400/10 px-3 text-xs font-black text-emerald-100 transition hover:bg-emerald-400/20"
                >
                  <Headphones className="h-3.5 w-3.5" />正在播放录音<span className="font-bold text-emerald-200/70">· 停止</span>
                </button>
              )}
              <div role="group" aria-label="切换记录类型" className="inline-flex rounded-2xl border border-white/10 bg-black/25 p-1">
                {session && <><button type="button" aria-pressed={activeJournal === 'practice'} onClick={() => setActiveJournal('practice')} className={`inline-flex h-9 items-center gap-2 rounded-xl px-3 text-xs font-bold transition ${activeJournal === 'practice' ? 'bg-orange-300 text-black shadow-[0_8px_25px_rgba(251,146,60,.2)]' : 'text-white/40 hover:text-white/75'}`}><Guitar className="h-4 w-4" />练习</button>
                {isOwner && <button type="button" aria-pressed={activeJournal === 'roadshow'} onClick={() => setActiveJournal('roadshow')} className={`inline-flex h-9 items-center gap-2 rounded-xl px-3 text-xs font-bold transition ${activeJournal === 'roadshow' ? 'bg-orange-300 text-black shadow-[0_8px_25px_rgba(251,146,60,.2)]' : 'text-white/40 hover:text-white/75'}`}><MessageCircle className="h-4 w-4" />路演</button>}</>}
                <button type="button" aria-pressed={activeJournal === 'score'} onClick={() => setActiveJournal('score')} className={`inline-flex h-9 items-center gap-2 rounded-xl px-3 text-xs font-bold transition ${activeJournal === 'score' ? 'bg-orange-300 text-black shadow-[0_8px_25px_rgba(251,146,60,.2)]' : 'text-white/40 hover:text-white/75'}`}><Music4 className="h-4 w-4" />谱子</button>
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* 谱子面板常驻挂载，切到练习/路演只隐藏：录音还在播的时候换个维度不该被卸载掐断。 */}
      <section data-song-score-panel aria-hidden={activeJournal !== 'score'} className={`${activeJournal === 'score' ? '' : 'hidden '}rounded-[1.75rem] border border-white/10 bg-[#09090d]/80 p-5 backdrop-blur-xl sm:p-7`}>
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="flex min-w-0 max-w-full items-start gap-3">
            <span className="grid h-11 w-11 shrink-0 place-items-center rounded-xl border border-orange-200/15 bg-orange-300/10 text-orange-200"><Music4 className="h-5 w-5" /></span>
            <div className="min-w-0">
              <h2 className="font-serif text-2xl font-black">专属谱子</h2>
              {session ? (
                <span className="mt-1 flex max-w-[38rem] flex-wrap items-center gap-2">
                  <textarea
                    value={scoreNoteDraft}
                    onChange={(event) => { setScoreNoteDirty(true); setScoreNoteDraft(event.target.value); }}
                    onKeyDown={(event) => { if (event.key === 'Enter' && (event.ctrlKey || event.metaKey) && !event.nativeEvent.isComposing) { event.preventDefault(); saveScoreNote(); } }}
                    rows={2}
                    maxLength={500}
                    aria-label="谱子说明"
                    placeholder="输入任意谱子说明，例如：男调夹几、注意哪一段、演唱提醒……"
                    className="h-14 w-[32.4rem] max-w-full resize-none rounded-lg border border-white/10 bg-black/25 px-3 py-1.5 text-xs font-bold leading-5 text-white/65 outline-none transition placeholder:text-white/25 focus:border-orange-300/45"
                  />
                  <button
                    type="button"
                    disabled={!scoreNoteDirty || Boolean(scoreBusy || scoreBusyLocal)}
                    onClick={saveScoreNote}
                    className="inline-flex h-8 shrink-0 items-center gap-1.5 rounded-lg border border-orange-200/25 bg-orange-300/10 px-3 text-xs font-black text-orange-100 transition hover:bg-orange-300/20 disabled:cursor-not-allowed disabled:opacity-35"
                  >
                    <Save className="h-3.5 w-3.5" />保存
                  </button>
                </span>
              ) : (
                <p className="mt-1 text-xs leading-5 text-white/35">无需登录，打开谱子即可查看。</p>
              )}
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {scorePages.length > 0 && (
              <button
                type="button"
                onClick={() => setScoreViewerOpen(true)}
                className="inline-flex h-11 items-center gap-2 rounded-full bg-orange-400 px-5 text-sm font-black text-black transition hover:bg-orange-300"
              >
                <Music4 className="h-4 w-4" />打开谱子
              </button>
            )}
            {session && <><label
              className={`inline-flex h-11 cursor-pointer items-center gap-2 rounded-full border px-5 text-sm font-black transition ${scorePages.length ? 'border-white/10 bg-black/25 text-white/70 hover:border-orange-200/30 hover:text-white' : 'border-orange-300/45 bg-orange-300 text-black hover:bg-orange-300/90'}`}
            >
              <Upload className="h-4 w-4" />{scorePages.length ? '添加谱子' : '上传谱子'}
              <input
                ref={scoreFileRef}
                type="file"
                accept="image/*"
                multiple
                className="hidden"
                onChange={(event) => void addScorePages(event.target.files)}
              />
            </label></>}
            {session && (
              <label className="inline-flex h-11 cursor-pointer items-center gap-2 rounded-full border border-orange-200/30 bg-orange-300/10 px-5 text-sm font-black text-orange-100 transition hover:bg-orange-300/20">
                <Mic className="h-4 w-4" />上传录音
                <input
                  ref={recordingFileRef}
                  type="file"
                  accept="audio/*"
                  className="hidden"
                  onChange={(event) => {
                    const file = event.target.files?.[0];
                    event.target.value = '';
                    if (file) void recordingsRef.current?.upload(file);
                  }}
                />
              </label>
            )}
            {session && (
              <button
                type="button"
                aria-haspopup="dialog"
                onClick={() => {
                  recordingsRef.current?.stopPlayback();
                  onStartRecordingPlayback();
                  setMixerOpen(true);
                }}
                className="inline-flex h-11 items-center gap-2 rounded-full border border-orange-200/30 bg-orange-300/10 px-5 text-sm font-black text-orange-100 transition hover:border-orange-200/50 hover:bg-orange-300/20"
              >
                <SlidersHorizontal className="h-4 w-4" aria-hidden="true" />混音台
              </button>
            )}
            {(session || score?.lyrics?.trim()) && (
              <button
                type="button"
                aria-pressed={lyricsEditorOpen}
                onClick={() => setLyricsEditorOpen((open) => !open)}
                className={`inline-flex h-11 items-center gap-2 rounded-full border px-5 text-sm font-black transition ${lyricsEditorOpen ? 'border-orange-300/45 bg-orange-300 text-black' : 'border-white/10 bg-black/25 text-white/70 hover:border-orange-200/30 hover:text-white'}`}
              >
                <FileText className="h-4 w-4" />歌词
              </button>
            )}
            {session && (
              <button type="button" onClick={onAddPracticeDay} className="inline-flex h-11 items-center gap-1.5 rounded-full border border-orange-200/25 bg-orange-300/10 px-5 text-sm font-black text-orange-100 transition hover:bg-orange-300/20">
                <Plus className="h-4 w-4" aria-hidden="true" />练习日历
              </button>
            )}
          </div>
        </div>
        {(scoreWorking || scorePending) && <p aria-live="polite" className="mt-3 text-[11px] font-bold text-orange-100/55">{scoreWorking || '仅保存在本机，等待同步'}</p>}
        {session && (
          <SongRecordings
            ref={recordingsRef}
            song={song}
            session={session}
            canManage={isOwner}
            onCountChange={setRecordingCount}
            onPlayingChange={setIsRecordingPlaying}
            showWaveform={scoreViewerOpen}
            onWaveformChange={setRecordingWaveform}
            onSeparateRecording={(recording) => setVocalSeparation({ recording })}
            onOpenTrim={onOpenTrim}
            onResumeTrim={onResumeTrim}
            onStartPlayback={onStartRecordingPlayback}
          />
        )}
        {isOwner && session && <SongPerformanceControls key={song.id} song={song} session={session} latestRoadshow={getLatestRoadshow(roadshows) ?? null} singState={roadshowSingState} ready={roadshowSingCountsReady} onRoadshowRecorded={onRoadshowRecorded} />}
        {lyricsEditorOpen && (
          <div className="mt-5 rounded-2xl border border-orange-200/15 bg-orange-300/[.045] p-4">
            <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
              <div>
                <h3 className="font-serif text-xl font-black">专属歌词</h3>
                <p className="mt-1 text-xs text-white/35">{session ? '可以只给需要的歌曲补歌词，支持分段换行。' : '当前歌词仅供查看。'}</p>
              </div>
              {session && <button type="button" disabled={Boolean(scoreBusy || scoreBusyLocal)} onClick={saveLyrics} className="inline-flex h-10 items-center gap-2 rounded-full bg-orange-300 px-4 text-xs font-black text-black transition hover:bg-orange-200 disabled:cursor-not-allowed disabled:opacity-40"><Save className="h-3.5 w-3.5" />保存歌词</button>}
            </div>
            {session ? (
              <textarea
                value={lyricsDraft}
                onChange={(event) => setLyricsDraft(event.target.value)}
                maxLength={12_000}
                placeholder="在这里输入歌词，可以分段换行……"
                className="min-h-56 w-full resize-y rounded-2xl border border-white/10 bg-black/35 p-4 text-sm leading-7 text-white outline-none transition placeholder:text-white/20 focus:border-orange-300/45"
              />
            ) : (
              <pre className="max-h-[32rem] overflow-y-auto whitespace-pre-wrap rounded-2xl border border-white/10 bg-black/35 p-4 text-sm leading-7 text-white/75">{score?.lyrics}</pre>
            )}
            {session && <p className="mt-2 text-right text-[10px] font-bold text-white/30">{lyricsDraft.length} / 12000</p>}
          </div>
        )}
        {scorePages.length ? (
          <>
            <ol className="mt-5 grid grid-cols-2 gap-3 sm:grid-cols-4">
              {scorePages.map((page, index) => (
                <li key={`${index}-${page.slice(-24)}`} className="relative overflow-hidden rounded-2xl border border-white/10 bg-black/30">
                  <img src={page} alt={`${song.title} 谱子第 ${index + 1} 页`} className="aspect-[3/4] w-full object-cover" loading="lazy" onError={() => refreshScorePages()} />
                  <span className="absolute left-2 top-2 rounded-full bg-black/70 px-2 py-0.5 text-[10px] font-black tabular-nums text-white/85">{index + 1}</span>
                  {session && <div className="absolute inset-x-0 bottom-0 flex items-center justify-center gap-1 bg-gradient-to-t from-black/85 to-transparent p-1.5 pt-5">
                    <button type="button" aria-label={`第 ${index + 1} 页上移`} disabled={index === 0} onClick={() => moveScorePage(index, -1)} className="grid h-7 w-7 place-items-center rounded-full bg-white/10 text-white/75 transition hover:bg-white/25 hover:text-white disabled:opacity-25"><ChevronUp className="h-3.5 w-3.5" /></button>
                    <button type="button" aria-label={`第 ${index + 1} 页下移`} disabled={index === scorePages.length - 1} onClick={() => moveScorePage(index, 1)} className="grid h-7 w-7 place-items-center rounded-full bg-white/10 text-white/75 transition hover:bg-white/25 hover:text-white disabled:opacity-25"><ChevronDown className="h-3.5 w-3.5" /></button>
                    <button type="button" aria-label={`删除第 ${index + 1} 页`} onClick={() => removeScorePage(index)} className="grid h-7 w-7 place-items-center rounded-full bg-white/10 text-rose-200/85 transition hover:bg-rose-400/30 hover:text-rose-100"><Trash2 className="h-3.5 w-3.5" /></button>
                  </div>}
                </li>
              ))}
            </ol>
            <p className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-white/35">
              <span>共 {scorePages.length} 页 · 会自动压缩并同步到云端，iPad 上打开即可看谱</span>
              {session && <button type="button" onClick={removeAllScorePages} className="font-bold text-rose-200/60 transition hover:text-rose-200">删除全部</button>}
            </p>
          </>
        ) : (
          <p className="mt-5 grid min-h-24 place-items-center rounded-2xl border border-dashed border-white/10 text-xs leading-6 text-white/25">
            还没有上传谱子{session && <><br />支持多选图片，会按顺序排成一本「谱书」</>}
          </p>
        )}
      </section>

      {mixerOpen && session && (
        <Suspense fallback={<p role="status">正在打开混音台…</p>}>
          <SongMixerDialog key={JSON.stringify([session.alias, song.id])} song={song} alias={session.alias}
            sources={recordingsRef.current?.mixerSources() ?? []} onClose={() => setMixerOpen(false)} />
        </Suspense>
      )}
      {vocalSeparation && <VocalSeparationDialog recording={vocalSeparation.recording} onClose={() => setVocalSeparation(null)} />}

      {scoreViewerOpen && scorePages.length > 0 && (
        <ScoreViewer
          songId={song.id}
          songTitle={song.title}
          songArtist={song.artist}
          pages={scorePages}
          onPagesStale={refreshScorePages}
          loadPageFallback={session ? loadScorePageFallback : undefined}
          onSavePage={session ? saveEditedScorePage : undefined}
          editingAllowed={!scoreBusy && !scoreBusyLocal}
          autoScrollAllowed={Boolean(session)}
          recordingPlayback={session && recordingCount > 0 ? {
            playing: isRecordingPlaying,
            toggle: async () => recordingsRef.current?.toggleScorePlayback(),
            waveform: recordingWaveform,
            readPosition: () => recordingsRef.current?.readPlaybackPosition() ?? 0,
            seek: async position => recordingsRef.current?.seekPlayback(position),
          } : undefined}
          onClose={() => setScoreViewerOpen(false)}
        />
      )}

      {activeJournal !== 'score' && (
      <div className="grid items-start gap-6 lg:grid-cols-[minmax(0,4fr)_minmax(0,5fr)]">
        <div ref={formRef}>
        <JournalColumn icon={activeJournal === 'practice' ? <Guitar className="h-5 w-5" /> : <MessageCircle className="h-5 w-5" />} title={activeJournal === 'practice' ? '练习记录' : '路演记录'} subtitle={activeJournal === 'practice' ? '每一次慢练，都是下一次从容的伏笔。' : '把现场真实的回声，留给下一次演唱。'} action={activeJournal === 'practice' ? <button type="button" onClick={onOpenPracticeRanking} className="inline-flex shrink-0 items-center rounded-full border border-orange-200/25 bg-orange-300/10 px-3 py-2 text-xs font-bold text-orange-100 transition hover:bg-orange-300/20">练习榜</button> : undefined}>
          {activeJournal === 'practice' ? <>
            <div className="grid gap-3 sm:grid-cols-[minmax(0,1.35fr)_minmax(0,1.65fr)]">
              <Field label="练习时间"><input type="datetime-local" value={practiceAt} onClick={(event) => event.currentTarget.showPicker?.()} onChange={(event) => setPracticeAt(event.target.value)} className={dateTimeInputClass} /></Field>
              <div>
                <span className="mb-2 block text-xs font-bold text-white/45">优点勾选</span>
                <details aria-label="优点勾选" className="group relative block">
                  <summary className="flex h-12 cursor-pointer list-none items-center justify-between gap-4 rounded-xl border border-orange-200/25 bg-black/20 px-3 text-sm font-bold text-orange-100 hover:border-orange-200/50 [&::-webkit-details-marker]:hidden">
                    <span className="truncate">{singingMoods.join(' · ') || '未选择'}</span><ChevronDown className="h-4 w-4 shrink-0 transition group-open:rotate-180" />
                  </summary>
                  <div className="absolute left-0 top-full z-20 mt-1 grid w-full min-w-56 grid-cols-2 rounded-xl border border-orange-200/20 bg-[#17110d] p-1 shadow-xl">
                    {SINGING_ADVANTAGES.map(mood => (
                      <label key={mood} className="flex cursor-pointer items-center gap-2 whitespace-nowrap rounded-lg px-3 py-2 text-sm text-orange-100 hover:bg-white/10">
                        <input type="checkbox" checked={singingMoods.includes(mood)} onChange={() => setSingingMoods(current =>
                          current.includes(mood) ? current.filter(item => item !== mood) : [...current, mood]
                        )} className="accent-orange-300" />
                        {mood}
                      </label>
                    ))}
                  </div>
                </details>
              </div>
            </div>
            <div className="rounded-2xl border border-white/10 bg-black/20 p-3">
              <div role="group" aria-label="选择要记录的指数" className="flex flex-wrap items-center gap-2">
                {([
                  { id: 'match', label: '匹配指数', value: matchScore, quality: matchQuality },
                  { id: 'chorus', label: '合唱指数', value: chorusScore, quality: chorusQuality },
                  { id: 'strum', label: '狂扫指数', value: strumScore, quality: strumQuality },
                  { id: 'stool', label: '板凳指数', value: stoolScore, quality: stoolQuality },
                ] as const).map(({ id, label, value, quality }) => {
                  const active = scoreField === id;
                  return (
                    <button key={id} type="button" aria-pressed={active} onClick={() => setScoreField(id)} title={`${active ? '正在记录' : '点选记录'}${label}`} className={`inline-flex h-9 items-center gap-1.5 rounded-full border px-3 text-xs font-black transition ${active ? 'border-orange-300/55 bg-orange-300 text-black' : 'border-white/10 bg-white/[.04] text-white/60 hover:border-orange-200/30 hover:text-white'}`}>
                      {label}
                      {value === '' ? null : <em className={`rounded-full px-1.5 text-[11px] tabular-nums ${active ? 'bg-black/15 text-black' : quality ? qualityTextClass[quality.tone] : 'text-white/45'}`}>{value}</em>}
                    </button>
                  );
                })}
                <span
                  className={`ml-auto text-[11px] ${activeComputedScore !== null ? 'font-black text-orange-300/80' : 'text-white/25'}`}
                  title={activeComputedScore !== null
                    ? `快乐指数 ${activeMetrics.joy} × 80%${activeMetrics.ear === '' ? '' : ` + 过耳 ${activeMetrics.ear} × 20%`} = ${activeComputedScore}`
                    : '可以直接打总分，也可以用快乐指数 / 过耳折算'}
                >
                  {activeComputedScore !== null ? `由指标折算 ${activeComputedScore} 分` : '点选切换 · 可分别记录'}
                </span>
              </div>
              <div className="mt-3 grid gap-3 sm:grid-cols-[minmax(0,1.4fr)_minmax(90px,.8fr)_minmax(90px,.8fr)]">
                <div className={scoreField === 'match' ? 'sm:col-span-2' : 'hidden'}><Field label="匹配指数（70–100）"><input type="number" inputMode="numeric" min="70" max="100" step="1" value={matchScore} onChange={(event) => updateActiveTotal(parseMatchScoreInput(event.target.value))} placeholder="未评" className={inputClass} /></Field></div>
                <div className={scoreField === 'chorus' ? 'sm:col-span-2' : 'hidden'}><Field label="合唱指数（70–100）"><input type="number" inputMode="numeric" min="70" max="100" step="1" value={chorusScore} onChange={(event) => updateActiveTotal(parseMatchScoreInput(event.target.value))} placeholder="未评" className={inputClass} /></Field></div>
                <div className={scoreField === 'strum' ? '' : 'hidden'}><Field label="狂扫指数（70–100）"><input type="number" inputMode="numeric" min="70" max="100" step="1" value={strumScore} onChange={(event) => updateActiveTotal(parseMatchScoreInput(event.target.value))} placeholder="未评" className={inputClass} /></Field></div>
                <div className={scoreField === 'strum' ? '' : 'hidden'}><Field label="BPM"><input type="number" inputMode="numeric" min={STRUM_BPM_MIN} max={STRUM_BPM_MAX} step="1" value={strumBpm} onChange={(event) => setStrumBpm(parseMatchScoreInput(event.target.value))} placeholder="未填" title={`狂扫速度，${STRUM_BPM_MIN}–${STRUM_BPM_MAX} BPM`} className={inputClass} /></Field></div>
                <div className={scoreField === 'stool' ? 'sm:col-span-2' : 'hidden'}><Field label="板凳指数（70–100）"><input type="number" inputMode="numeric" min="70" max="100" step="1" value={stoolScore} onChange={(event) => updateActiveTotal(parseMatchScoreInput(event.target.value))} placeholder="未评" className={inputClass} /></Field></div>
                <Field label="品质"><div aria-readonly="true" title={`按${activeScoreLabel}换算`} className={`${inputClass} flex items-center font-black ${activeScoreQuality ? qualityTextClass[activeScoreQuality.tone] : 'text-white/25'}`}>{activeScoreQuality?.label ?? '—'}</div></Field>
              </div>
              <div className="mt-3 grid gap-3 border-t border-white/[.06] pt-3 sm:grid-cols-2">
                <Field label={`快乐指数（${INDEX_METRIC_MIN}–${INDEX_METRIC_MAX} · 占 80%）`}><input type="number" inputMode="numeric" min={INDEX_METRIC_MIN} max={INDEX_METRIC_MAX} step="1" value={activeMetrics.joy} onChange={(event) => updateMetric({ joy: parseMatchScoreInput(event.target.value) })} placeholder="未评" className={inputClass} /></Field>
                <Field label={`过耳（${INDEX_METRIC_MIN}–${INDEX_METRIC_MAX} · 占 20%）`}><input type="number" inputMode="numeric" min={INDEX_METRIC_MIN} max={INDEX_METRIC_MAX} step="1" value={activeMetrics.ear} onChange={(event) => updateMetric({ ear: parseMatchScoreInput(event.target.value) })} placeholder="未评" title="留空时快乐指数占 100%" className={inputClass} /></Field>
              </div>
            </div>
            <Field label="练习感受/线下反馈"><textarea value={feelings} onChange={(event) => setFeelings(event.target.value)} placeholder="音色、情绪、舒适程度，以及现场谁说了什么、谁跟着唱、有没有人点下一首……" className={areaClass} /></Field>
            <button type="button" disabled={Boolean(busy)} onClick={() => void submitPractice()} className="inline-flex h-11 items-center gap-2 rounded-full bg-orange-400 px-5 text-sm font-black text-black transition hover:bg-orange-300 disabled:opacity-40"><Save className="h-4 w-4" />{editingRecord?.kind === 'practice' ? '保存修改' : '保存练习记录'}</button>
          </> : <>
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="路演时间"><input type="datetime-local" value={roadshowAt} onClick={(event) => event.currentTarget.showPicker?.()} onChange={(event) => setRoadshowAt(event.target.value)} className={dateTimeInputClass} /></Field>
              <Field label="观众称呼（可选）"><input value={audienceName} onChange={(event) => setAudienceName(event.target.value)} maxLength={100} placeholder="例如：穿蓝衣服的女生" className={inputClass} /></Field>
            </div>
            <Field label="现场反馈与观察"><textarea value={feedback} onChange={(event) => setFeedback(event.target.value)} maxLength={4000} placeholder="Ta 怎么评价？现场发生了什么？我听见了什么？" className={`${areaClass} min-h-40`} /></Field>
            <button type="button" disabled={Boolean(busy)} onClick={() => void submitRoadshow()} className="inline-flex h-11 items-center gap-2 rounded-full bg-orange-400 px-5 text-sm font-black text-black transition hover:bg-orange-300 disabled:opacity-40"><Save className="h-4 w-4" />{editingRecord?.kind === 'roadshow' ? '保存修改' : '保存路演记录'}</button>
          </>}
        </JournalColumn>
        </div>

        <JournalColumn icon={activeJournal === 'practice' ? <Target className="h-5 w-5" /> : <CalendarDays className="h-5 w-5" />} title={`${activeJournal === 'practice' ? '练习记录' : '路演记录'}数据`} subtitle={activeJournal === 'practice' ? '每一次练习都按时间沉淀在这里。' : '路演档案与每一次现场反馈都沉淀在这里。'}>
          {activeJournal === 'practice' ? (
            <RecordTimeline records={practices} busy={busy} editingId={editingRecord?.id ?? ''} onEdit={beginEdit} onDelete={removeRecord} />
          ) : <>
            <RoadshowArchiveTimeline records={roadshowHistory} />
            <RecordTimeline label="现场反馈" emptyText="还没有现场反馈" records={roadshowNotes} busy={busy} editingId={editingRecord?.id ?? ''} onEdit={beginEdit} onDelete={removeRecord} />
          </>}
        </JournalColumn>
      </div>
      )}
    </section>
  );
};

const Stat = ({ label, value }: { label: string; value: string }) => (
  <div className="min-w-0 overflow-hidden rounded-2xl border border-white/10 bg-black/20 p-3 text-center">
    <strong className="block truncate font-serif text-xl text-orange-100">{value}</strong>
    <small className="mt-1 block truncate text-[10px] tracking-[.14em] text-white/30">{label}</small>
  </div>
);
const Field = ({ label, children }: { label: string; children: React.ReactNode }) => <label className="block"><span className="mb-2 block text-xs font-bold text-white/45">{label}</span>{children}</label>;
const JournalColumn = ({ icon, title, subtitle, action, children }: { icon: React.ReactNode; title: string; subtitle: string; action?: React.ReactNode; children: React.ReactNode }) => <section className="rounded-[1.75rem] border border-white/10 bg-[#09090d]/80 p-5 backdrop-blur-xl sm:p-7"><div className="mb-6 flex items-start gap-3"><span className="grid h-11 w-11 shrink-0 place-items-center rounded-xl border border-orange-200/15 bg-orange-300/10 text-orange-200">{icon}</span><div className="min-w-0 flex-1"><h2 className="font-serif text-2xl font-black">{title}</h2><p className="mt-1 text-xs leading-5 text-white/35">{subtitle}</p></div>{action}</div><div className="space-y-4">{children}</div></section>;

const RoadshowArchiveTimeline = ({ records }: { records: RoadshowRecord[] }) => (
  <div className="border-t border-white/10 pt-5">
    <div className="mb-4 flex items-center justify-between gap-3"><p className="text-[10px] font-black tracking-[.2em] text-orange-200/55">参与路演</p><strong className="text-xs text-white/35">{records.length} 次</strong></div>
    {records.length ? <ol className="grid gap-2 sm:grid-cols-2">{records.map((record) => (
      <li key={record.id} className="flex items-center gap-3 rounded-2xl border border-white/10 bg-white/[.025] p-3.5">
        <span className="grid h-10 min-w-16 shrink-0 place-items-center rounded-xl border border-orange-200/15 bg-orange-300/[.07] px-2 font-serif text-xs font-black text-orange-100">{displayRoadshowDate(record.date).slice(5)}</span>
        <span className="min-w-0 flex-1"><strong className="block truncate text-sm text-white/85">{record.title}</strong><small className="mt-1 block text-[10px] text-white/30">{displayRoadshowDate(record.date)} · 已编入路演歌曲</small></span>
      </li>
    ))}</ol> : <div className="grid min-h-24 place-items-center rounded-2xl border border-dashed border-white/10 text-xs text-white/25">尚未参与路演</div>}
  </div>
);

const RecordTimeline = ({ records, busy, editingId, onEdit, onDelete, label = 'HISTORY', emptyText = '还没有记录' }: { records: SongRecord[]; busy: string; editingId: string; onEdit: (record: SongRecord) => void; onDelete: (record: SongRecord) => void; label?: string; emptyText?: string }) => (
  <div className="border-t border-white/10 pt-5">
    <p className="mb-3 text-[10px] font-black tracking-[.24em] text-white/25">{label} · {records.length}</p>
    <div className="space-y-3">{records.map((record) => (
      <article key={record.id} title="双击编辑" onDoubleClick={() => onEdit(record)} className={`group cursor-pointer rounded-2xl border bg-white/[.025] p-4 transition ${editingId === record.id ? 'border-orange-300/45 bg-orange-300/[.045]' : 'border-white/10 hover:border-orange-200/25'}`}>
        <div className="flex items-start gap-3"><span className="mt-0.5 grid h-8 w-8 shrink-0 place-items-center rounded-full bg-orange-300/10 text-orange-200">{record.kind === 'practice' ? <Target className="h-4 w-4" /> : <CalendarDays className="h-4 w-4" />}</span><div className="min-w-0 flex-1"><p className="text-xs text-white/35">{displayTime(record.occurredAt)}</p>{record.kind === 'practice' ? <PracticeRecordDetails record={record} /> : <><p className="mt-2 text-sm font-bold text-orange-100">{record.audienceName || '现场观众'}</p><RecordText label="反馈" text={record.feedback} /></>}</div><button type="button" disabled={busy === record.id} onDoubleClick={(event) => event.stopPropagation()} onClick={() => onDelete(record)} aria-label="删除记录" className="grid h-8 w-8 shrink-0 place-items-center rounded-full text-white/20 transition hover:bg-red-300/10 hover:text-red-200 disabled:opacity-30"><Trash2 className="h-4 w-4" /></button></div>
      </article>
    ))}{!records.length && <div className="grid min-h-24 place-items-center rounded-2xl border border-dashed border-white/10 text-xs text-white/25">{emptyText}</div>}</div>
  </div>
);

const ScoreBadge = ({ label, score }: { label: string; score: number }) => {
  const quality = getMatchQuality(score);
  return (
    <p className="flex items-center gap-1.5 text-xs leading-none" aria-label={`${label} ${score}`}>
      <span className={`font-black ${qualityTextClass[quality?.tone ?? 'white']}`}>{quality?.label ?? '—'}</span>
      <span className="text-white/50">{label} {score}</span>
    </p>
  );
};

const PracticeRecordDetails = ({ record }: { record: PracticeRecord }) => {
  const reflection = getPracticeReflection(record);
  // 四大指数都不必填：匹配指数没评时，由第一个已评的指数顶上主指数的位置，字体和样式完全一致。
  const primary = primaryPracticeIndex(record);
  const others = PRACTICE_INDEX_ORDER.flatMap(([field, label]) => {
    const score = record[field];
    if (!Number.isInteger(score) || (primary && label === primary.label)) return [];
    return [{ label, score: Number(score) }];
  });
  // 只想记一句感想时，四大指数和情绪标签可能全是空的，这一行就整行不渲染，免得留出一条空白间距。
  const hasIndexRow = Boolean(primary) || others.length > 0 || Boolean(record.strumBpm) || Boolean(record.singingMoods?.length);
  return <>{hasIndexRow ? <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1">{primary ? <p className="text-sm font-bold text-orange-100">{primary.label} {primary.score}</p> : null}{others.map(({ label, score }) => <ScoreBadge key={label} label={label} score={score} />)}{record.strumBpm ? <p className="text-xs leading-none text-white/45" aria-label={`狂扫速度 ${record.strumBpm} BPM`}>BPM {record.strumBpm}</p> : null}<PracticeMoodBadges record={record} /></div> : null}{record.feelings && <RecordText label="感受" text={record.feelings} />}{reflection && <RecordText label="弹唱感想" text={reflection} />}</>;
};

const PracticeMoodBadges = ({ record }: { record: PracticeRecord }) => (
  record.singingMoods?.length ? (
    <p className="flex flex-wrap gap-1.5 text-[10px] font-black">
      {normalizeSingingMoods(record.singingMoods ?? []).map((mood) => <span key={mood} className="rounded-full border border-rose-200/25 bg-rose-300/10 px-2 py-1 text-rose-100">{mood}</span>)}
    </p>
  ) : null
);

const RecordText = ({ label, text }: { label: string; text: string }) => <p className="mt-2 whitespace-pre-wrap text-sm leading-6 text-white/50"><span className="mr-2 text-[10px] font-black tracking-wider text-white/25">{label}</span>{text}</p>;

export default SongDetailPanel;
