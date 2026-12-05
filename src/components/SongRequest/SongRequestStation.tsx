import { useCallback, useEffect, useMemo, useRef, useState, type DragEvent, type FormEvent } from 'react';
import { createPortal } from 'react-dom';
import { toast } from 'sonner';
import {
  ArrowLeft, ArrowLeftRight, ArrowUpDown, CalendarDays, Check, ChevronDown, ChevronLeft, ChevronRight, Disc3, Eye, Guitar,
  GripVertical, Library, ListMusic, ListOrdered, LogIn, LogOut, Menu, Mic2, PenLine, Play, Plus, RotateCcw, Scissors, Search, SlidersHorizontal, Sparkles, Target, Trash2, Trophy, Upload, UserRound, X,
} from 'lucide-react';
import useAppStore from '../../store/appStore';
import { SONGS, type Song } from './songCatalog';
import {
  addCatalogArtist, addCatalogSong, addSongVoteRequester, cleanVoteRequesterName, createEditableCatalog, getFeaturedSongs,
  getPersonalRankingPodiumSize, getRankingMedalTone, getSongSubtitle, incrementSongVote, isFeaturedSongManager,
  insertCatalogArtist, insertCatalogSong, loadEditableCatalog, loadRoadshowSingCounts, loadSungVoteCounts, loadVoteCounts, rankArtistsByVotes, rankSongsByVotes,
  moveCatalogArtist, moveCatalogSong, removeCatalogArtist, removeCatalogSong, saveEditableCatalog, saveRoadshowSingCounts, saveSungVoteCounts, saveVoteCounts,
  orderPersonalRankingItems, paginateRankingItems, RECORDING_BOARD_LABELS, shuffleSongs, sortCatalogByMatchScore, togglePersonalRankingReverse,
  updateCatalogSong, upgradeEditableCatalog,
  type EditableCatalog, type PracticeBoard, type RankingDisplayMode, type RecordingBoard, type VoteCounts, type VoteRequesters,
} from './songRequest';
import {
  collectUsedRecognitionSongIds, createRoadshowSong, deduplicateRoadshowSongs, findSongAppearances, getLatestRoadshow, groupSongsByArtist, parseRoadshowCache,
  parsePublicQuizParticipantRanking, parsePublicQuizRanking, prepareLatestRoadshowPerformanceSong, prepareLatestRoadshowRecognitionSong, ROADSHOW_CACHE_KEY, ROADSHOW_RANKING_LOCATIONS, ROADSHOW_RECOGNITION_SONG_LIMIT,
  ROADSHOW_LOCATIONS, type PublicQuizParticipantRankingItem, type PublicQuizRankingItem, type RoadshowLocation, type RoadshowRankingLocation, type RoadshowRecord, type RoadshowSong,
} from './roadshow';
import {
  addPracticeCalendarDay, adjustCloudRoadshowSingCount, adjustCloudSungVote, clearCloudQuizRanking, clearCloudVotes, clearCloudRoadshowSingCounts, finishCloudVotes, incrementCloudVote, mapArtistSettingsSyncError, mapSongRecordSyncError, mapSongScoreSyncError, pullArtistSettings, pullCloudFeaturedSongIds, pullCloudRoadshowSingState, pullCloudVoteState,
  pullCloudQuizAssignments, pullPublicPracticeRanking, pullPublicQuizRanking, pullRoadshows, pullSongRecords, pullSongScores, pullPublicSongScores, pushArtistSettings,
  pullCloudAudienceSongIds, pullCloudSongRecordings, updateCloudAudienceSongIds,
  saveCloudFeaturedSongIds, saveCloudQuizAssignments, saveRoadshow, syncSongScoreToCloud, deleteSongScore, type CloudRoadshowSingState,
} from './songRequestCloud';
import RoadshowPanel, { type RoadshowEditorTab } from './RoadshowPanel';
import SongDetailPanel from './SongDetailPanel';
import { recordingNoteKey, type DecodedRecordingTrimTarget, type RecordingTrimTarget, type SongRecordingsHandle } from './SongRecordingPanel';
import AudioTrimDialog, { type AudioTrimDialogHandle, type AudioTrimPosition } from './AudioTrimDialog';
import { formatMarkerTime } from './audioClipping';
import { getFalsettoQuality, getHighlightQuality, getMarkerFalsettoScore, loadLegacyAudioMarkers, SEGMENT_SCORE_MAX, type AudioMarker } from './audioMarkers';
import {
  collectRecordingScores, collectSegmentScores, isRecordingScore, loadRecordingCache, mergeSongRecordings, parseSongRecordings,
  type SegmentRankingScore, type SongRecording,
} from './songRecordings';
import SongRequestEntryDialog from './SongRequestEntryDialog';
import ListeningGamePage from './ListeningGamePage';
import { shouldOpenListeningGame } from './listeningGame';
import ArtistTagsDialog from './ArtistTagsDialog';
import TagDirectory from './TagDirectory';
import InquiryPage from './InquiryPage';
import { MessageCircle } from 'lucide-react';
import { Tag } from 'lucide-react';
import PopularSongBarrage from './PopularSongBarrage';
import AudienceSongBoard, { AudienceSongEditor } from './AudienceSongBoard';
import {
  AUDIENCE_SONG_ORDER_STORAGE_KEY, AUDIENCE_SONG_TAGS, audienceSongTags,
  reconcileAudienceSongOrder, restoreAudienceSongOrder, type AudienceSongTag,
} from './audienceSongs';
import { useAudienceSongTags } from './useAudienceSongTags';
import { createInitialBarragePreferences, setBarragePreference } from '../StarrySky/barragePreferences';
import { calculateAvatarCropLayout } from './avatarCrop';
import { artistSettingsStorageError, openArtistSettingsStorage, type ArtistSettingsStorage } from './artistSettingsStorage';
import {
  hasCloudSongScore, isCloudScorePage, isPendingSongScore, loadSongScoreCache, parseSongScores, saveSongScoreCache,
  type SongScore,
} from './songScores';
import {
  bestMatchScore, clearBrowserSongRecordSession, clearSongRecordCache, collectPracticeSongIdsByMood, getMatchQuality, loadSongRecordCache, parsePublicPracticeRanking, parseSongRecords, rankPracticeSongsByIds, rankSongsByPracticeMatch, readBrowserSongRecordSession, recoverSongsFromRecords,
  findPracticeOnDay, localDateKey, saveSongRecordCache, sortSongRecords, SONG_REQUEST_SESSION_EVENT,
  type PracticeCalendarSource, type PracticeRecord, type PublicPracticeRankingItem, type SongRecord, type SongRecordSession, type UpdateSongRecords,
} from './songRecords';
import { PRACTICE_STAY_MINUTES, watchPracticeStay } from './practiceStay';
import {
  clearArtistSettingsDraft, createArtistSettingsDraft, createArtistSettingsPayload,
  ensureArtistSettingsRetryDraft, hasCustomArtistSettings, loadArtistSettingsCache, loadArtistSettingsDraft, mergeArtistOrder, mergeSongOrder,
  parseArtistSettingsSnapshot, rebaseArtistSettingsDraft, resolveArtistSettingsPull, resolveSuccessfulArtistSettingsPush,
  saveArtistSettingsCache, saveArtistSettingsDraft,
  type ArtistSettingsPayload,
} from './artistSettings';
import {
  countQuizSongs, groupQuizSongs, parseQuizAssignments, prepareLatestRoadshowQuizReplacement, QUIZ_LEVELS, setQuizLevel,
  type QuizAssignments, type QuizLevel,
} from './songQuizLibrary';

interface SongRequestStationProps { onBack: () => void; canReturnToUniverse: boolean; }
type SongShowcase = 'playlists' | 'audience';
type SectionId = 'ranking' | 'artists' | 'roadshows' | SongShowcase | 'quiz';
type RankingView = 'requests' | 'personal' | 'quiz';
type RequestVoteView = 'pending' | 'sung';
type SungStatsSource = 'requests' | 'roadshow';
type SungRankingMode = 'artists' | 'songs';
type ArtistLanguageFilter = 'chinese' | 'foreign' | 'single';
type SongDisplayMode = 'random' | 'full';
type ArtistDropPlacement = 'before' | 'after';

interface RecordingRankingReturn {
  song: Song;
  target: RecordingTrimTarget;
  section: SectionId | null;
  artist: string | null;
  rankingView: RankingView;
  rankingBoard: PracticeBoard;
  rankingArtist: string | null;
  scrollY: number | null;
}

const createInitialSongBarragePreferences = () => ({
  ...createInitialBarragePreferences(),
  fill: true,
});

const ARTIST_LANGUAGE_FILTERS: { value: ArtistLanguageFilter; label: string }[] = [
  { value: 'chinese', label: '华语歌手' },
  { value: 'foreign', label: '外语歌手' },
  { value: 'single', label: '一人一曲' },
];

const CARD_DRAW_PROJECT_URL = 'https://feibo123132.github.io/Mingxinpian/';
const PERSONAL_RANKING_SCROLL_THRESHOLD = 8;
const REQUEST_RANKING_SCROLL_THRESHOLD = 8;
const PERSONAL_RANKING_PAGE_SIZE = 50;
const ARTISTS_PER_PAGE = 24;
const RANKING_MEDAL_CLASSES = {
  gold: 'bg-amber-300 text-black ring-1 ring-amber-100/70 shadow-[0_0_16px_rgba(252,211,77,0.2)]',
  silver: 'bg-slate-200 text-slate-950 ring-1 ring-white/65 shadow-[0_0_14px_rgba(226,232,240,0.16)]',
  bronze: 'bg-orange-700 text-orange-50 ring-1 ring-orange-300/55 shadow-[0_0_14px_rgba(194,65,12,0.18)]',
  neutral: 'bg-white/10 text-white/55',
} as const;

/** 练习榜 / 合唱 / 狂扫 / 板凳 / 录音榜共用的行结构，录音榜只填 recordingScore。 */
type PersonalRankingRow = {
  song: Song;
  score: number;
  chorusScore?: number | null;
  strumScore?: number | null;
  strumBpm?: number | null;
  stoolScore?: number | null;
  practiceCount?: number;
  recordingScore?: number;
  recordingCount?: number;
  /** 这首歌每段已评录音的分（降序），榜上只显示最高分，其余用作悬停明细。 */
  recordingScores?: number[];
  segmentScores?: SegmentRankingScore[];
} & { originalRank: number };

/** 排序前的行（还没拿到名次）；catalogIndex 只用来在分数相同时保持歌单顺序。 */
type PersonalRankingSeed = Omit<PersonalRankingRow, 'originalRank'> & { catalogIndex?: number };

const QUIZ_LEVEL_STYLES: Record<QuizLevel, { accent: string; panel: string; badge: string }> = {
  warmup: { accent: 'text-emerald-200', panel: 'border-emerald-300/20 bg-emerald-400/[.055]', badge: 'border-emerald-300/35 bg-emerald-300/15 text-emerald-100' },
  standard: { accent: 'text-sky-200', panel: 'border-sky-300/20 bg-sky-400/[.055]', badge: 'border-sky-300/35 bg-sky-300/15 text-sky-100' },
  hard: { accent: 'text-violet-200', panel: 'border-violet-300/20 bg-violet-400/[.055]', badge: 'border-violet-300/35 bg-violet-300/15 text-violet-100' },
  hell: { accent: 'text-rose-200', panel: 'border-rose-300/20 bg-rose-400/[.055]', badge: 'border-rose-300/35 bg-rose-300/15 text-rose-100' },
};

const HUB_DIRECTIONS = [
  { id: 'ranking', label: '排行榜', eyebrow: 'RANKINGS', description: '切换查看点歌、吉他练习与猜歌榜', icon: Trophy, tone: 'from-amber-400/20 to-orange-600/5' },
  { id: 'artists', label: '歌手', eyebrow: 'ARTISTS', description: '按歌手找到我会唱的歌', icon: Mic2, tone: 'from-rose-400/20 to-pink-700/5' },
  { id: 'roadshows', label: '私人记录', eyebrow: 'PRIVATE ARCHIVE', description: '日常练习与路演记录', icon: CalendarDays, tone: 'from-cyan-400/20 to-blue-700/5' },
  { id: 'playlists', label: '热门歌曲', eyebrow: 'HOT SONGS', description: '看歌名化作彩色弹幕穿过星空', icon: Library, tone: 'from-violet-400/20 to-purple-700/5' },
] as const;
const AUDIENCE_DIRECTION = {
  id: 'audience', label: '观众点歌', eyebrow: 'AUDIENCE PICKS', description: '每次挑一组歌，点一首你想听的',
  icon: ListMusic, tone: 'from-amber-300/20 via-orange-700/10 to-rose-950/15',
} as const;

const artistAvatarUrl = (fileName: string) => `${import.meta.env.BASE_URL}images/song-request/artists/${fileName}`;
const maskSongRecordAccount = (alias: string) => {
  const trimmed = alias.trim();
  return trimmed.length > 6 ? `${trimmed.slice(0, 6)}...` : trimmed;
};

const ARTIST_AVATARS: Record<string, { src: string; position: string; scale: number }> = {
  周杰伦: { src: artistAvatarUrl('jay-chou.webp'), position: '50% 24%', scale: 1.35 },
  林俊杰: { src: artistAvatarUrl('jj-lin.webp'), position: '50% 38%', scale: 1.35 },
  孙燕姿: { src: artistAvatarUrl('stefanie-sun.webp'), position: '50% 24%', scale: 1.65 },
  邓紫棋: { src: artistAvatarUrl('gem.webp'), position: '50% 34%', scale: 1.45 },
  薛之谦: { src: artistAvatarUrl('joker-xue.webp'), position: '50% 29%', scale: 1.3 },
  汪苏泷: { src: artistAvatarUrl('silence-wang.webp'), position: '50% 27%', scale: 1.35 },
  梁静茹: { src: artistAvatarUrl('fish-leong.webp'), position: '50% 30%', scale: 1.4 },
  陶喆: { src: artistAvatarUrl('david-tao.webp'), position: '67% 46%', scale: 2.7 },
  王力宏: { src: artistAvatarUrl('wang-leehom.webp'), position: '50% 34%', scale: 1.35 },
  许嵩: { src: artistAvatarUrl('vae.webp'), position: '63% 25%', scale: 1.55 },
  陈奕迅: { src: artistAvatarUrl('eason-chan.webp'), position: '50% 43%', scale: 2.45 },
  郑润泽: { src: artistAvatarUrl('zheng-runze.webp'), position: '50% 22%', scale: 1.35 },
};

interface ArtistAvatar { src: string; position: string; scale: number; }
interface AvatarAdjustment { x: number; y: number; scale: number; rotation: number; }
const ARTIST_AVATAR_ADJUSTMENTS_KEY = 'jieyou-artist-avatar-adjustments-v1';
const CUSTOM_ARTIST_AVATARS_KEY = 'jieyou-custom-artist-avatars-v1';

const getDefaultAvatarAdjustment = (avatar: { position: string; scale: number }): AvatarAdjustment => {
  const [x = 50, y = 50] = avatar.position.split(' ').map((value) => Number.parseFloat(value));
  return { x, y, scale: avatar.scale, rotation: 0 };
};

const ArtistAvatarImage = ({ avatar, adjustment, alt = '', loading }: {
  avatar: ArtistAvatar;
  adjustment: AvatarAdjustment;
  alt?: string;
  loading?: 'eager' | 'lazy';
}) => {
  const [naturalSize, setNaturalSize] = useState<{ width: number; height: number } | null>(null);
  useEffect(() => setNaturalSize(null), [avatar.src]);
  const layout = naturalSize
    ? calculateAvatarCropLayout(naturalSize.width, naturalSize.height, adjustment)
    : null;

  return <img
    src={avatar.src}
    alt={alt}
    loading={loading}
    decoding="async"
    onLoad={(event) => {
      const image = event.currentTarget;
      if (image.naturalWidth > 0 && image.naturalHeight > 0) {
        setNaturalSize({ width: image.naturalWidth, height: image.naturalHeight });
      }
    }}
    className={layout ? 'absolute max-w-none' : 'h-full w-full object-cover'}
    style={layout ? {
      width: `${layout.width}%`,
      height: `${layout.height}%`,
      left: `${layout.left}%`,
      top: `${layout.top}%`,
      transform: `rotate(${adjustment.rotation}deg)`,
      transformOrigin: 'center',
    } : {
      objectPosition: `${adjustment.x}% ${adjustment.y}%`,
      transform: `scale(${adjustment.scale}) rotate(${adjustment.rotation}deg)`,
    }}
  />;
};

const loadAvatarAdjustments = (storage: Pick<Storage, 'getItem'>): Record<string, AvatarAdjustment> => {
  try { return JSON.parse(storage.getItem(ARTIST_AVATAR_ADJUSTMENTS_KEY) || '{}'); } catch { return {}; }
};

const loadCustomArtistAvatars = (storage: Pick<Storage, 'getItem'>): Record<string, string> => {
  try {
    const parsed = JSON.parse(storage.getItem(CUSTOM_ARTIST_AVATARS_KEY) || '{}') as Record<string, unknown>;
    return Object.fromEntries(Object.entries(parsed).filter((entry): entry is [string, string] => (
      typeof entry[1] === 'string' && entry[1].startsWith('data:image/')
    )));
  } catch { return {}; }
};

const resizeArtistAvatar = (file: File): Promise<string> => new Promise((resolve, reject) => {
  if (!file.type.startsWith('image/')) return reject(new Error('请选择图片文件。'));
  const reader = new FileReader();
  reader.onerror = () => reject(new Error('图片读取失败。'));
  reader.onload = () => {
    const image = new Image();
    image.onerror = () => reject(new Error('无法识别这张图片。'));
    image.onload = () => {
      const canvas = document.createElement('canvas');
      const maxSize = 512;
      const scale = Math.min(1, maxSize / Math.max(image.naturalWidth, image.naturalHeight));
      canvas.width = Math.max(1, Math.round(image.naturalWidth * scale));
      canvas.height = Math.max(1, Math.round(image.naturalHeight * scale));
      const context = canvas.getContext('2d');
      if (!context || !image.naturalWidth || !image.naturalHeight) return reject(new Error('图片处理失败。'));
      context.drawImage(image, 0, 0, canvas.width, canvas.height);
      resolve(canvas.toDataURL('image/webp', 0.82));
    };
    image.src = String(reader.result);
  };
  reader.readAsDataURL(file);
});

const PENDING_SING_COUNTS_KEY = 'jieyou-pending-sing-counts-v1';
const REQUESTER_NAME_STORAGE_KEY = 'jieyou-song-request-requester-name-v1';

const SongRequestStation = ({ onBack, canReturnToUniverse, settingsStorage }: SongRequestStationProps & { settingsStorage: ArtistSettingsStorage }) => {
  const accountAlias = readBrowserSongRecordSession()?.alias.trim().toLowerCase() || '';
  const [catalogReady, setCatalogReady] = useState(false);
  const nickname = useAppStore((state) => state.user?.nickname || '');
  const [activeSection, setActiveSection] = useState<SectionId | null>(null);
  const [songShowcase, setSongShowcase] = useState<SongShowcase>('audience');
  const [audienceSongIds, setAudienceSongIds] = useState<string[] | null>(null);
  const [audiencePublicCatalog, setAudiencePublicCatalog] = useState<Song[] | null>(null);
  const [audienceSongOffset, setAudienceSongOffset] = useState(0);
  const [audienceSongFilter, setAudienceSongFilter] = useState<AudienceSongTag | null>(null);
  const [audienceLoadFailed, setAudienceLoadFailed] = useState(false);
  const [audienceLoadAttempt, setAudienceLoadAttempt] = useState(0);
  const [audienceEditorOpen, setAudienceEditorOpen] = useState(false);
  const [audienceSaving, setAudienceSaving] = useState(false);
  const audienceSaveRef = useRef(false);
  const [gameOpen, setGameOpen] = useState(() => shouldOpenListeningGame(isFeaturedSongManager(accountAlias), window.location.search));
  const [rankingView, setRankingView] = useState<RankingView>('requests');
  const [requestVoteView, setRequestVoteView] = useState<RequestVoteView>('pending');
  const [sungStatsSource, setSungStatsSource] = useState<SungStatsSource>('requests');
  const [sungRankingMode, setSungRankingMode] = useState<SungRankingMode>('songs');
  const [rankingLocation, setRankingLocation] = useState<RoadshowRankingLocation>('总榜');
  const [personalRankingArtist, setPersonalRankingArtist] = useState<string | null>(null);
  const [personalRankingMode, setPersonalRankingMode] = useState<RankingDisplayMode>('normal');
  const [personalRankingBoard, setPersonalRankingBoard] = useState<PracticeBoard>('practice');
  const isSegmentBoard = personalRankingBoard === 'falsetto' || personalRankingBoard === 'highlight';
  const getSegmentQuality = personalRankingBoard === 'highlight' ? getHighlightQuality : getFalsettoQuality;
  // 录音库：本机缓存与云端合并后的全部录音，「有录音的歌曲」「录音榜分数」都由它派生。
  const [recordingLibrary, setRecordingLibrary] = useState<SongRecording[]>([]);
  // 有录音已上云的歌曲：榜单里的 🎤 徽章与「只看有录音的歌」筛选都看这一份。
  const uploadedRecordingSongIds = useMemo(
    () => new Set(recordingLibrary.filter(({ fileID }) => fileID.startsWith('cloud://')).map(({ songId }) => songId)),
    [recordingLibrary],
  );
  // 录音榜的数据源：每首歌取所有录音里最高的录音指数，并记住已评过几段（各段分数留作悬停明细）。
  const recordingScoresBySong = useMemo(() => collectRecordingScores(recordingLibrary), [recordingLibrary]);
  const segmentScoresBySong = useMemo(() => collectSegmentScores(
    recordingLibrary, personalRankingBoard === 'highlight' ? marker => marker.highlightScore : getMarkerFalsettoScore,
  ), [recordingLibrary, personalRankingBoard]);
  // 每首歌一共录了几段（没评分的那段也算），录音榜里显示「录音 N 段」。
  const recordingCountBySong = useMemo(() => {
    const map = new Map<string, number>();
    for (const { songId } of recordingLibrary) map.set(songId, (map.get(songId) ?? 0) + 1);
    return map;
  }, [recordingLibrary]);
  // 最近一次合并好的录音列表（本机缓存 + 云端），切榜时据此增量刷新录音指数。
  const recordingSnapshotRef = useRef<SongRecording[]>([]);
  const [personalRankingRecordingsOnly, setPersonalRankingRecordingsOnly] = useState(false);
  const [personalRankingRevivalOnly, setPersonalRankingRevivalOnly] = useState(false);
  // 从某首歌的详情跳进练习榜时记住它，榜单侧栏据此显示「回到这首歌」的按钮。
  const [practiceRankingReturnSongId, setPracticeRankingReturnSongId] = useState<string | null>(null);
  const [recordingRankingReturn, setRecordingRankingReturn] = useState<RecordingRankingReturn | null>(null);
  const [personalRankingPage, setPersonalRankingPage] = useState(1);
  const [expandedSegmentSongId, setExpandedSegmentSongId] = useState<string | null>(null);
  const [personalRankingSelectMode, setPersonalRankingSelectMode] = useState(false);
  const [selectedPersonalRankingSongIds, setSelectedPersonalRankingSongIds] = useState<string[]>([]);
  const [selectedArtist, setSelectedArtist] = useState<string | null>(null);
  const [selectedSong, setSelectedSong] = useState<Song | null>(null);
  const [recordingTrimTarget, setRecordingTrimTarget] = useState<RecordingTrimTarget | null>(null);
  const [activeRecordingTrim, setActiveRecordingTrim] = useState<{
    key: number;
    song: Song;
    target: DecodedRecordingTrimTarget;
    initialMarkers: AudioMarker[];
    minimized: boolean;
  } | null>(null);
  const recordingTrimKey = useRef(0);
  const trimDialogRef = useRef<AudioTrimDialogHandle>(null);
  const recordingsRef = useRef<SongRecordingsHandle>(null);
  const songDetailReturnScrollRef = useRef<number | null>(null);
  // Keep the source tab while the archive panel is unmounted for song details.
  const [roadshowEditorTab, setRoadshowEditorTab] = useState<RoadshowEditorTab>('performance');
  const [popularActionSong, setPopularActionSong] = useState<Song | null>(null);
  const [query, setQuery] = useState('');
  const [artistLanguageFilter, setArtistLanguageFilter] = useState<ArtistLanguageFilter>('chinese');
  const [artistPage, setArtistPage] = useState(1);
  const [showHotSongs, setShowHotSongs] = useState(false);
  const [hotSongsPage, setHotSongsPage] = useState(1);
  const [catalog, setCatalog] = useState<EditableCatalog>(() => (
    typeof window === 'undefined' ? createEditableCatalog(SONGS) : loadEditableCatalog(settingsStorage, SONGS)
  ));
  const [votes, setVotes] = useState<VoteCounts>(() => (
    typeof window === 'undefined' ? {} : loadVoteCounts(window.localStorage, catalog.songs.map((song) => song.id))
  ));
  const [sungVotes, setSungVotes] = useState<VoteCounts>(() => (
    typeof window === 'undefined' ? {} : loadSungVoteCounts(window.localStorage, catalog.songs.map((song) => song.id))
  ));
  const [roadshowSingCounts, setRoadshowSingCounts] = useState<VoteCounts>(() => (
    typeof window === 'undefined' ? {} : loadRoadshowSingCounts(window.localStorage, catalog.songs.map((song) => song.id))
  ));
  const [roadshowSingCountsByLocation, setRoadshowSingCountsByLocation] = useState<Partial<Record<RoadshowLocation, VoteCounts>>>({});
  const [roadshowSingCountsClearedAt, setRoadshowSingCountsClearedAt] = useState('');
  const [roadshowSingCountsReady, setRoadshowSingCountsReady] = useState(false);
  const roadshowSingSyncVersionRef = useRef(0);
  const applyRoadshowSingState = useCallback((state: CloudRoadshowSingState) => {
    setRoadshowSingCounts(state.roadshowSingCounts);
    setRoadshowSingCountsByLocation(state.roadshowSingCountsByLocation ?? {});
    setRoadshowSingCountsClearedAt(state.roadshowSingCountsClearedAt ?? '');
    saveRoadshowSingCounts(window.localStorage, state.roadshowSingCounts);
    setRoadshowSingCountsReady(true);
  }, []);
  const [locationVotes, setLocationVotes] = useState<VoteCounts>({});
  const [locationSungVotes, setLocationSungVotes] = useState<VoteCounts>({});
  const [voteRequesters, setVoteRequesters] = useState<VoteRequesters>({});
  const [locationVoteRequesters, setLocationVoteRequesters] = useState<VoteRequesters>({});
  const [requesterDialogOpen, setRequesterDialogOpen] = useState(false);
  const [requesterNameDraft, setRequesterNameDraft] = useState(() => (
    typeof window === 'undefined' ? '' : window.localStorage.getItem(REQUESTER_NAME_STORAGE_KEY) ?? ''
  ));
  const [guestRequesterName, setGuestRequesterName] = useState(() => (
    typeof window === 'undefined' ? '' : window.localStorage.getItem(REQUESTER_NAME_STORAGE_KEY) ?? ''
  ));
  const [pendingRequesterSong, setPendingRequesterSong] = useState<Song | null>(null);
  const [finishingVotes, setFinishingVotes] = useState(false);
  const [clearingVotes, setClearingVotes] = useState(false);
  const voteMutationBusyRef = useRef(false);
  const sungCountMutationBusyRef = useRef(false);
  const voteSyncVersionRef = useRef(0);
  const [requestedId, setRequestedId] = useState<string | null>(null);
  const [featuredSongIds, setFeaturedSongIds] = useState<string[]>(() => getFeaturedSongs(catalog.songs).map((song) => song.id));
  const [featuredBusyId, setFeaturedBusyId] = useState<string | null>(null);
  const [quizAssignments, setQuizAssignments] = useState<QuizAssignments>({});
  const [quizBusyId, setQuizBusyId] = useState<string | null>(null);
  const [pendingRandomActive, setPendingRandomActive] = useState(false);
  const [shuffleTick, setShuffleTick] = useState(0);
  const [pendingSingCounts, setPendingSingCounts] = useState<Record<string, number>>(() => {
    if (typeof window === 'undefined') return {};
    try { const raw = window.localStorage.getItem(PENDING_SING_COUNTS_KEY); return raw ? JSON.parse(raw) : {}; } catch { return {}; }
  });
  const [roadshowBusyId, setRoadshowBusyId] = useState<string | null>(null);
  const [quizMenuSongId, setQuizMenuSongId] = useState<string | null>(null);
  const [roadshowArchives, setRoadshowArchives] = useState<RoadshowRecord[]>(() => {
    if (typeof window === 'undefined' || !isFeaturedSongManager(accountAlias)) return [];
    try { return parseRoadshowCache(window.localStorage.getItem(ROADSHOW_CACHE_KEY)); } catch { return []; }
  });
  const roadshowArchiveSyncVersionRef = useRef(0);
  const commitRoadshowArchives = useCallback((records: RoadshowRecord[]) => {
    ++roadshowArchiveSyncVersionRef.current;
    setRoadshowArchives(records);
    try { window.localStorage.setItem(ROADSHOW_CACHE_KEY, JSON.stringify({ version: 1, records })); } catch {}
  }, []);
  const latestRoadshow = useMemo(() => getLatestRoadshow(roadshowArchives) ?? null, [roadshowArchives]);
  const usedRecognitionSongIds = useMemo(
    () => collectUsedRecognitionSongIds(roadshowArchives),
    [roadshowArchives],
  );
  const [syncMessage, setSyncMessage] = useState('');
  const syncMessageTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const showSyncMessage = useCallback((message: string) => {
    if (syncMessageTimerRef.current) clearTimeout(syncMessageTimerRef.current);
    setSyncMessage(message);
    syncMessageTimerRef.current = setTimeout(() => setSyncMessage(''), 10000);
  }, []);
  const [songRecordSession] = useState<SongRecordSession | null>(() => (
    typeof window === 'undefined' ? null : readBrowserSongRecordSession()
  ));
  const { taggedSongIds: audienceTaggedSongIds, toggle: toggleAudienceTag, syncFailed: audienceTagsSyncFailed } = useAudienceSongTags(
    songRecordSession, isFeaturedSongManager(songRecordSession?.alias), activeSection === 'audience',
  );
  useEffect(() => {
    if (audienceTagsSyncFailed) showSyncMessage('「多练」和「精选」暂未同步，页面会自动重试');
  }, [audienceTagsSyncFailed, showSyncMessage]);
  const [accountMenuOpen, setAccountMenuOpen] = useState(false);
  const [tagDirectoryOpen, setTagDirectoryOpen] = useState(false);
  const [inquiriesOpen, setInquiriesOpen] = useState(false);
  const [tagsArtist, setTagsArtist] = useState<string | null>(null);
  const [loginDialogOpen, setLoginDialogOpen] = useState(false);
  const logoutSongRecordSession = useCallback(() => {
    if (!songRecordSession || typeof window === 'undefined') return;
    clearSongRecordCache(window.localStorage, songRecordSession.alias);
    clearBrowserSongRecordSession();
    setRecordingRankingReturn(null);
    setAccountMenuOpen(false);
    window.dispatchEvent(new Event(SONG_REQUEST_SESSION_EVENT));
  }, [songRecordSession]);
  const openCardDrawProject = useCallback(() => {
    if (typeof window === 'undefined') return;
    setAccountMenuOpen(false);
    window.open(CARD_DRAW_PROJECT_URL, '_blank', 'noopener,noreferrer');
  }, []);
  const canManageCatalog = Boolean(songRecordSession && catalogReady);
  const requireCatalogManager = () => {
    if (canManageCatalog) return true;
    showSyncMessage('请先登录，并等待账户歌单读取完成。');
    return false;
  };
  const [songRecords, setSongRecords] = useState<SongRecord[]>(() => (
    typeof window === 'undefined' ? [] : loadSongRecordCache(window.localStorage, readBrowserSongRecordSession())
  ));
  const songRecordsRef = useRef(songRecords);
  const [practiceMode, setPracticeMode] = useState(false);
  const pendingPracticeDays = useRef(new Map<string, ReturnType<typeof addPracticeCalendarDay>>());
  const commitSongRecords: UpdateSongRecords = useCallback((update) => {
    const next = update(songRecordsRef.current);
    songRecordsRef.current = next;
    setSongRecords(next);
    if (songRecordSession) {
      try { saveSongRecordCache(window.localStorage, songRecordSession.alias, next); } catch {}
    }
  }, [songRecordSession]);
  const [songScores, setSongScores] = useState<SongScore[]>(() => (
    typeof window === 'undefined' ? [] : loadSongScoreCache(window.localStorage, readBrowserSongRecordSession()?.alias ?? null)
  ));
  const [scoreBusy, setScoreBusy] = useState(false);
  const [scoreSyncStatus, setScoreSyncStatus] = useState('');
  const [publicPracticeRanking, setPublicPracticeRanking] = useState<PublicPracticeRankingItem[]>([]);
  const [publicRankingStatus, setPublicRankingStatus] = useState('正在读取公开榜单');
  const [publicQuizRanking, setPublicQuizRanking] = useState<PublicQuizRankingItem[]>([]);
  const [publicQuizParticipantRanking, setPublicQuizParticipantRanking] = useState<PublicQuizParticipantRankingItem[]>([]);
  const [quizRankingMode, setQuizRankingMode] = useState<'participants' | 'songs'>('songs');
  const [publicQuizRankingStatus, setPublicQuizRankingStatus] = useState('正在读取猜歌榜');
  const [clearingQuizRanking, setClearingQuizRanking] = useState(false);
  const quizRankingMutationBusyRef = useRef(false);
  const quizRankingSyncVersionRef = useRef(0);
  const recoveredSongs = useMemo(() => recoverSongsFromRecords(songRecords, catalog.songs), [songRecords, catalog.songs]);
  const [recordSyncStatus, setRecordSyncStatus] = useState('');
  const [avatarAdjustMode, setAvatarAdjustMode] = useState(false);
  const [artistOrderMode, setArtistOrderMode] = useState(false);
  const [draggedArtist, setDraggedArtist] = useState<string | null>(null);
  const [artistDropTarget, setArtistDropTarget] = useState<{ artist: string; placement: ArtistDropPlacement } | null>(null);
  const [songEditMode, setSongEditMode] = useState(false);
  const [songMarkerShowcase, setSongMarkerShowcase] = useState<SongShowcase>('playlists');
  const [songEditDrafts, setSongEditDrafts] = useState<Record<string, { title: string; hotComment: string }>>({});
  const [artistEditMode, setArtistEditMode] = useState(false);
  const [showPracticeBadges, setShowPracticeBadges] = useState(() => {
    try { return localStorage.getItem('jieyou_show_practice_badges') !== 'false'; } catch { return true; }
  });
  const [draggedSongId, setDraggedSongId] = useState<string | null>(null);
  const [songDropTarget, setSongDropTarget] = useState<{ songId: string; placement: ArtistDropPlacement } | null>(null);
  const [adjustingArtist, setAdjustingArtist] = useState<string | null>(null);
  const [customArtistAvatars, setCustomArtistAvatars] = useState<Record<string, string>>(() => (
    typeof window === 'undefined' ? {} : loadCustomArtistAvatars(settingsStorage)
  ));
  const [avatarAdjustments, setAvatarAdjustments] = useState<Record<string, AvatarAdjustment>>(() => (
    typeof window === 'undefined' ? {} : loadAvatarAdjustments(settingsStorage)
  ));
  const [songAssistantOpen, setSongAssistantOpen] = useState(false);
  const [barragePreferences, setBarragePreferences] = useState(createInitialSongBarragePreferences);
  const barrageMode = barragePreferences.immersive;
  const intimateMode = barragePreferences.intimate;
  const fillMode = barragePreferences.fill;
  const [songDisplayMode, setSongDisplayMode] = useState<SongDisplayMode>('full');
  const artistSettingsInitializedRef = useRef(false);
  const artistSettingsRevisionRef = useRef<number | null>(
    typeof window === 'undefined' ? null : loadArtistSettingsCache(settingsStorage)?.revision ?? null,
  );
  const artistSettingsSessionRef = useRef<SongRecordSession | null>(songRecordSession);
  const artistSettingsPushRef = useRef<Promise<void> | null>(null);
  const avatarUploadBusyRef = useRef(false);

  useEffect(() => {
    if (canManageCatalog) return;
    setAvatarAdjustMode(false);
    setArtistOrderMode(false);
    setSongEditMode(false);
    setAdjustingArtist(null);
    setDraggedArtist(null);
    setArtistDropTarget(null);
    setDraggedSongId(null);
    setSongDropTarget(null);
  }, [canManageCatalog]);

  const applyCloudArtistSettings = (snapshot: ReturnType<typeof parseArtistSettingsSnapshot>) => {
    if (!snapshot) return;
    artistSettingsRevisionRef.current = snapshot.revision;
    const cloudCatalog = snapshot.catalog ? upgradeEditableCatalog(snapshot.catalog, SONGS) : null;
    const orderedCloudCatalog = cloudCatalog ? {
      ...cloudCatalog,
      artists: mergeArtistOrder(snapshot.artistOrder, cloudCatalog.artists),
      songs: mergeSongOrder(snapshot.songOrder, cloudCatalog.songs),
    } : null;
    // 在 React 状态更新之前准备迁移快照，避免延迟执行更新器时漏掉云端保存。
    const upgradedPayload = cloudCatalog && cloudCatalog !== snapshot.catalog && orderedCloudCatalog
      ? createArtistSettingsPayload(
        orderedCloudCatalog.artists,
        snapshot.customAvatars,
        snapshot.avatarAdjustments,
        orderedCloudCatalog.songs.map((song) => song.id),
        orderedCloudCatalog,
      ) : null;
    setCatalog((current) => {
      const next = orderedCloudCatalog ?? {
        ...current,
        artists: mergeArtistOrder(snapshot.artistOrder, current.artists),
        songs: mergeSongOrder(snapshot.songOrder, current.songs),
      };
      try { saveEditableCatalog(settingsStorage, next); } catch {}
      void settingsStorage.flush().catch((error) => showSyncMessage(artistSettingsStorageError(error)));
      return next;
    });
    setCustomArtistAvatars(snapshot.customAvatars);
    setAvatarAdjustments(snapshot.avatarAdjustments);
    try {
      settingsStorage.setItem(CUSTOM_ARTIST_AVATARS_KEY, JSON.stringify(snapshot.customAvatars));
      settingsStorage.setItem(ARTIST_AVATAR_ADJUSTMENTS_KEY, JSON.stringify(snapshot.avatarAdjustments));
      saveArtistSettingsCache(settingsStorage, upgradedPayload ? { ...snapshot, ...upgradedPayload } : snapshot);
    } catch {}
    void settingsStorage.flush().catch((error) => showSyncMessage(artistSettingsStorageError(error)));
    if (upgradedPayload && artistSettingsSessionRef.current) void queueArtistSettings(upgradedPayload);
  };

  const runArtistSettingsPush = () => {
    if (artistSettingsPushRef.current) return artistSettingsPushRef.current;
    const worker = (async () => {
      let conflictRetries = 0;
      while (true) {
        try { await settingsStorage.flush(); }
        catch (error) { showSyncMessage(artistSettingsStorageError(error)); return; }
        const draft = loadArtistSettingsDraft(settingsStorage);
        const session = artistSettingsSessionRef.current;
        if (!draft || !session) {
          return;
        }
        // Edits can arrive while the previous flush is pending.
        try { await settingsStorage.flush(); }
        catch (error) { showSyncMessage(artistSettingsStorageError(error)); return; }
        try {
          const serverSnapshot = parseArtistSettingsSnapshot(await pushArtistSettings(session, draft.baseRevision, draft.snapshot));
          if (!serverSnapshot) throw new Error('INVALID_ARTIST_SETTINGS');
          artistSettingsRevisionRef.current = serverSnapshot.revision;
          conflictRetries = 0;
          saveArtistSettingsCache(settingsStorage, serverSnapshot);
          const latestDraft = loadArtistSettingsDraft(settingsStorage);
          const nextDraft = resolveSuccessfulArtistSettingsPush(latestDraft, draft.changeId, serverSnapshot);
          if (nextDraft) saveArtistSettingsDraft(settingsStorage, nextDraft);
          else clearArtistSettingsDraft(settingsStorage);
          try { await settingsStorage.flush(); }
          catch (error) { showSyncMessage(artistSettingsStorageError(error)); return; }
          showSyncMessage('');
          if (!nextDraft) return;
        } catch (error) {
          if (error instanceof Error && error.message === 'CONFLICT' && conflictRetries < 3) {
            conflictRetries += 1;
            try {
              const pulled = await pullArtistSettings(isFeaturedSongManager(session.alias) ? null : session, draft.snapshot);
              const cloud = pulled === null ? null : parseArtistSettingsSnapshot(pulled);
              if (pulled !== null && !cloud) throw new Error('INVALID_ARTIST_SETTINGS');
              artistSettingsRevisionRef.current = cloud?.revision ?? null;
              const latestDraft = loadArtistSettingsDraft(settingsStorage);
              if (!latestDraft) return;
              saveArtistSettingsDraft(
                settingsStorage,
                rebaseArtistSettingsDraft(latestDraft, artistSettingsRevisionRef.current),
              );
              await settingsStorage.flush();
              continue;
            } catch (refreshError) {
              showSyncMessage(mapArtistSettingsSyncError(refreshError));
              return;
            }
          }
          showSyncMessage(mapArtistSettingsSyncError(error));
          return;
        }
      }
    })().finally(() => { artistSettingsPushRef.current = null; });
    artistSettingsPushRef.current = worker;
    return worker;
  };

  const queueArtistSettings = async (snapshot: ArtistSettingsPayload) => {
    const session = artistSettingsSessionRef.current;
    if (!session) {
      showSyncMessage('请登录后修改自己的歌单设置。');
      return false;
    }
    const previous = loadArtistSettingsDraft(settingsStorage);
    const draft = createArtistSettingsDraft(previous, previous?.baseRevision ?? artistSettingsRevisionRef.current, snapshot);
    saveArtistSettingsDraft(settingsStorage, draft);
    try { await settingsStorage.flush(); }
    catch (error) { showSyncMessage(artistSettingsStorageError(error)); return false; }
    void runArtistSettingsPush();
    return true;
  };

  useEffect(() => {
    artistSettingsSessionRef.current = songRecordSession;
    if (!songRecordSession) return;
    if (catalogReady && loadArtistSettingsDraft(settingsStorage)) void runArtistSettingsPush();
  }, [songRecordSession, canManageCatalog]);

  useEffect(() => {
    const retryArtistSettingsPush = () => {
      if (!artistSettingsInitializedRef.current || !artistSettingsSessionRef.current
        || !loadArtistSettingsDraft(settingsStorage)) return;
      void runArtistSettingsPush();
    };
    window.addEventListener('online', retryArtistSettingsPush);
    window.addEventListener('focus', retryArtistSettingsPush);
    return () => {
      window.removeEventListener('online', retryArtistSettingsPush);
      window.removeEventListener('focus', retryArtistSettingsPush);
    };
  }, []);

  useEffect(() => {
    artistSettingsInitializedRef.current = true;
    let active = true;
    const defaultCatalog = createEditableCatalog(SONGS);
    const local = createArtistSettingsPayload(
      catalog.artists,
      customArtistAvatars,
      avatarAdjustments,
      catalog.songs.map((song) => song.id),
      catalog,
    );
    pullArtistSettings(isFeaturedSongManager(accountAlias) ? null : songRecordSession, local).then((value) => {
      if (!active) return;
      const cloud = value === null ? null : parseArtistSettingsSnapshot(value);
      if (value !== null && !cloud) throw new Error('INVALID_ARTIST_SETTINGS');
      setCatalogReady(true);
      artistSettingsRevisionRef.current = cloud?.revision ?? null;
      const draft = loadArtistSettingsDraft(settingsStorage);
      const hasManagerSession = Boolean(artistSettingsSessionRef.current);
      const decision = resolveArtistSettingsPull({
        cloud, local, draft, hasSession: hasManagerSession,
        defaultArtistOrder: defaultCatalog.artists,
        defaultSongOrder: defaultCatalog.songs.map((song) => song.id),
      });
      if (decision.kind === 'apply-cloud') {
        applyCloudArtistSettings(decision.snapshot);
        if (songRecordSession && !decision.snapshot.catalog) {
          queueArtistSettings({ ...decision.snapshot, catalog });
        }
        return;
      }
      if (decision.kind === 'conflict') {
        saveArtistSettingsDraft(
          settingsStorage,
          rebaseArtistSettingsDraft(decision.draft, decision.cloud?.revision ?? null),
        );
        if (hasManagerSession) void runArtistSettingsPush();
        return;
      }
      if (decision.kind === 'push-draft') {
        void runArtistSettingsPush();
        return;
      }
      if (decision.kind === 'seed-cloud') {
        saveArtistSettingsDraft(settingsStorage, createArtistSettingsDraft(null, null, decision.payload));
        void runArtistSettingsPush();
        return;
      }
      if (cloud === null && hasCustomArtistSettings(local, defaultCatalog.artists, defaultCatalog.songs.map((song) => song.id))) {
        if (hasManagerSession) {
          saveArtistSettingsDraft(settingsStorage, createArtistSettingsDraft(null, null, local));
          void runArtistSettingsPush();
        }
      }
    }).catch(() => {
      if (!active) return;
      showSyncMessage('账户歌单读取失败，请刷新重试；暂未开放编辑，以免覆盖云端数据。');
    });
    return () => { active = false; };
  }, []);

  useEffect(() => {
    let active = true;
    const location = rankingLocation === '总榜' ? undefined : rankingLocation;
    if (clearingVotes) return;
    const version = voteSyncVersionRef.current;
    // 始终拉取总榜数据到 votes，确保总榜有数据
    pullCloudVoteState().then(({ counts, sungCounts, requesterNames }) => {
      if (!active || version !== voteSyncVersionRef.current) return;
      setVotes(counts);
      setSungVotes(sungCounts);
      setVoteRequesters(requesterNames);
      try { saveVoteCounts(window.localStorage, counts); } catch {}
      try { saveSungVoteCounts(window.localStorage, sungCounts); } catch {}
    }).catch(() => { if (active && version === voteSyncVersionRef.current) showSyncMessage('云端暂时未连接，本次点歌稍后再试'); });
    // 若选了具体地点，额外拉取地点分榜到 locationVotes
    if (location) {
      pullCloudVoteState(location).then(({ counts, sungCounts, requesterNames }) => {
        if (!active || version !== voteSyncVersionRef.current) return;
        setLocationVotes(counts);
        setLocationSungVotes(sungCounts);
        setLocationVoteRequesters(requesterNames);
      }).catch(() => {});
    } else {
      setLocationVotes({});
      setLocationSungVotes({});
      setLocationVoteRequesters({});
    }
    return () => { active = false; };
  }, [rankingLocation, showSyncMessage, clearingVotes]);

  useEffect(() => {
    if (!songRecordSession || !isFeaturedSongManager(songRecordSession.alias)) {
      setRoadshowSingCounts({});
      setRoadshowSingCountsByLocation({});
      setRoadshowSingCountsReady(false);
      return;
    }
    let active = true;
    const version = roadshowSingSyncVersionRef.current;
    const cached = loadRoadshowSingCounts(window.localStorage, catalog.songs.map((song) => song.id));
    setRoadshowSingCounts(cached);
    pullCloudRoadshowSingState(songRecordSession).then((state) => {
      if (!active || version !== roadshowSingSyncVersionRef.current) return;
      // 空的路演统计也以云端为准，不能从点歌已唱再次自动搬入数据。
      applyRoadshowSingState(state);
    }).catch(() => {
      if (active) showSyncMessage('路演演唱次数暂未同步，请稍后刷新。');
    });
    return () => { active = false; };
  }, [songRecordSession, catalog.songs, showSyncMessage, applyRoadshowSingState]);

  useEffect(() => {
    let active = true;
    const refresh = () => {
      const version = ++quizRankingSyncVersionRef.current;
      setPublicQuizRankingStatus('正在读取猜歌榜');
      const location = rankingLocation === '总榜' ? undefined : rankingLocation;
      pullPublicQuizRanking(location).then(({ ranking, participantRanking }) => {
        if (!active || version !== quizRankingSyncVersionRef.current) return;
        setPublicQuizRanking(parsePublicQuizRanking(ranking));
        setPublicQuizParticipantRanking(parsePublicQuizParticipantRanking(participantRanking));
        setPublicQuizRankingStatus('');
      }).catch(() => { if (active && version === quizRankingSyncVersionRef.current) setPublicQuizRankingStatus('猜歌榜暂时未连接'); });
    };
    refresh();
    window.addEventListener('jieyou-quiz-ranking-updated', refresh);
    return () => {
      active = false;
      window.removeEventListener('jieyou-quiz-ranking-updated', refresh);
    };
  }, [rankingLocation]);

  useEffect(() => {
    let active = true;
    pullCloudFeaturedSongIds().then((songIds) => {
      if (active && songIds) setFeaturedSongIds(songIds);
    }).catch(() => undefined);
    return () => { active = false; };
  }, []);

  useEffect(() => {
    let active = true;
    pullCloudQuizAssignments().then((assignments) => {
      const parsed = parseQuizAssignments(assignments);
      if (active && parsed) setQuizAssignments(parsed);
    }).catch(() => undefined);
    return () => { active = false; };
  }, []);

  useEffect(() => {
    let active = true;
    pullPublicPracticeRanking().then((ranking) => {
      if (!active) return;
      setPublicPracticeRanking(parsePublicPracticeRanking(ranking));
      setPublicRankingStatus('');
    }).catch(() => { if (active) setPublicRankingStatus('公开榜单暂时未连接'); });
    return () => { active = false; };
  }, []);

  useEffect(() => {
    if (!songRecordSession || !isFeaturedSongManager(songRecordSession.alias)) {
      setRoadshowArchives([]);
      return;
    }
    let active = true;
    const version = roadshowArchiveSyncVersionRef.current;
    pullRoadshows(songRecordSession).then((records) => {
      if (!active || version !== roadshowArchiveSyncVersionRef.current) return;
      commitRoadshowArchives(records);
    }).catch(() => undefined);
    return () => { active = false; };
  }, [songRecordSession, selectedSong?.id, commitRoadshowArchives]);

  useEffect(() => {
    if (!songRecordSession) {
      setRecordSyncStatus('');
      return;
    }
    let active = true;
    const cached = songRecordsRef.current;
    setRecordSyncStatus(cached.length ? '正在同步，当前显示本地记录' : '正在从腾讯云同步');
    pullSongRecords(songRecordSession).then((cloudRecords) => {
      if (!active) return;
      const validRecords = parseSongRecords(cloudRecords);
      commitSongRecords(current => {
        if (current === cached) return validRecords;
        // 拉取开始后，本机可能已经新增、编辑或删除了记录。
        const beforePull = new Map(cached.map(record => [record.id, record]));
        const merged = new Map(validRecords.map(record => [record.id, record]));
        const currentIds = new Set(current.map(record => record.id));
        for (const id of beforePull.keys()) if (!currentIds.has(id)) merged.delete(id);
        for (const record of current) if (beforePull.get(record.id) !== record) merged.set(record.id, record);
        return sortSongRecords([...merged.values()]);
      });
      setRecordSyncStatus('已同步');
    }).catch(() => {
      if (active) setRecordSyncStatus(cached.length ? '云端暂时未连接，当前记录尚未同步' : '云端暂时未连接');
    });
    return () => { active = false; };
  }, [songRecordSession, commitSongRecords]);

  const addSongToPracticeCalendar = useCallback(async (song: Song, source: PracticeCalendarSource) => {
    if (!songRecordSession) return;
    const now = new Date();
    const key = JSON.stringify([localDateKey(now), song.id]);
    const showExisting = (record: PracticeRecord) => {
      if (source === 'manual') toast.info(record.calendarSource === 'automatic'
        ? `今天已自动将《${song.title}》加入练习日历`
        : `《${song.title}》今天已在练习日历中`);
    };
    const existing = findPracticeOnDay(songRecordsRef.current, song.id, now);
    if (existing) { showExisting(existing); return; }
    const pending = pendingPracticeDays.current.get(key);
    const request = pending ?? addPracticeCalendarDay(songRecordSession, song, now, source).then(result => {
      if (readBrowserSongRecordSession()?.alias === songRecordSession.alias) {
        commitSongRecords(current => sortSongRecords([...current.filter(record => record.id !== result.record.id), result.record]));
      }
      return result;
    }).finally(() => pendingPracticeDays.current.delete(key));
    if (!pending) pendingPracticeDays.current.set(key, request);
    try {
      const result = await request;
      if (readBrowserSongRecordSession()?.alias !== songRecordSession.alias) return;
      if (pending || !result.added) showExisting(result.record);
      else if (source === 'manual') toast.success(`已将《${song.title}》加入练习日历`);
    } catch (error) {
      if (readBrowserSongRecordSession()?.alias === songRecordSession.alias) {
        toast.error(`《${song.title}》未加入练习日历。${mapSongRecordSyncError(error)}`, { id: key });
      }
    }
  }, [songRecordSession, commitSongRecords]);

  const practiceSong = !gameOpen && !inquiriesOpen && !tagDirectoryOpen ? selectedSong : null;
  useEffect(() => {
    if (!practiceMode || !songRecordSession || !practiceSong) return;
    return watchPracticeStay(document, () => { void addSongToPracticeCalendar(practiceSong, 'automatic'); });
  }, [practiceMode, songRecordSession, practiceSong, addSongToPracticeCalendar]);

  useEffect(() => {
    if (!songRecordSession) {
      let active = true;
      setSongScores([]);
      setScoreSyncStatus('正在读取公开谱子');
      void pullPublicSongScores().then((scores) => {
        if (active) { setSongScores(scores); setScoreSyncStatus(''); }
      }).catch(() => { if (active) setScoreSyncStatus('谱子读取失败，请稍后刷新重试'); });
      return () => { active = false; };
    }
    let active = true;
    const cachedScores = loadSongScoreCache(window.localStorage, songRecordSession.alias);
    const pendingScores = cachedScores.filter(isPendingSongScore);
    setSongScores(cachedScores);
    setScoreSyncStatus(pendingScores.length ? '仅保存在本机，等待同步' : '正在从云端读取谱子');
    void (async () => {
      try {
        const cloudScores = parseSongScores(await pullSongScores(songRecordSession));
        if (!active) return;
        let mergedScores = [
          ...pendingScores,
          ...cloudScores.filter((score) => !pendingScores.some((pending) => pending.songId === score.songId)),
        ];
        setSongScores(mergedScores);
        saveSongScoreCache(window.localStorage, songRecordSession.alias, mergedScores);
        let migrationFailed = false;
        for (const pendingScore of pendingScores) {
          try {
            const syncedScore = await syncSongScoreToCloud(songRecordSession, pendingScore);
            if (!active) return;
            mergedScores = [syncedScore, ...mergedScores.filter((score) => score.songId !== pendingScore.songId)];
            setSongScores(mergedScores);
            saveSongScoreCache(window.localStorage, songRecordSession.alias, mergedScores);
          } catch {
            migrationFailed = true;
          }
        }
        if (active) setScoreSyncStatus(migrationFailed ? '云端暂时未连接，谱子仅保存在本机' : mergedScores.some(isPendingSongScore) ? '文字已保存在本机，等待云端更新' : '已同步到云端');
      } catch {
        if (active) setScoreSyncStatus('云端暂时未连接，谱子仅保存在本机');
      }
    })();
    return () => { active = false; };
  }, [songRecordSession]);

  const catalogSongs = useMemo(() => {
    if (songRecordSession && !isFeaturedSongManager(songRecordSession.alias)) return catalog.songs;
    const ids = new Set(catalog.songs.map((song) => song.id));
    return [...catalog.songs, ...recoveredSongs.filter((song) => !ids.has(song.id))];
  }, [catalog.songs, recoveredSongs, songRecordSession]);
  const providedSongs = useMemo(() => {
    const featured = new Set(featuredSongIds);
    return catalogSongs.filter((song) => featured.has(song.id));
  }, [catalogSongs, featuredSongIds]);
  const audienceSongs = useMemo(() => {
    if (audienceSongIds === null) return null;
    const songsById = new Map((audiencePublicCatalog ?? catalog.songs).map(song => [song.id, song]));
    return audienceSongIds.flatMap(id => {
      const song = songsById.get(id);
      return song ? [song] : [];
    });
  }, [audienceSongIds, audiencePublicCatalog, catalog.songs]);
  const displayedAudienceSongs = useMemo(() => {
    if (!audienceSongFilter || !audienceSongs) return audienceSongs;
    return audienceSongs.filter(song => audienceTaggedSongIds[audienceSongFilter].has(song.id));
  }, [audienceSongs, audienceSongFilter, audienceTaggedSongIds]);
  const quizGroups = useMemo(() => groupQuizSongs(catalogSongs, quizAssignments), [catalogSongs, quizAssignments]);
  const quizCounts = useMemo(() => countQuizSongs(quizAssignments), [quizAssignments]);
  const randomSongs = useMemo(() => shuffleSongs(providedSongs).slice(0, 60), [providedSongs]);
  const barrageSongs = useMemo(() => {
    const needle = query.trim().toLowerCase();
    if (needle) {
      return providedSongs.filter((song) => song.title.toLowerCase().includes(needle)
        || song.artist.toLowerCase().includes(needle));
    }
    return songDisplayMode === 'full' ? providedSongs : randomSongs;
  }, [providedSongs, query, randomSongs, songDisplayMode]);
  const ranking = useMemo(() => rankSongsByVotes(
    catalogSongs,
    rankingLocation === '总榜' ? votes : locationVotes,
    rankingLocation === '总榜' ? voteRequesters : locationVoteRequesters,
  ), [catalogSongs, votes, locationVotes, voteRequesters, locationVoteRequesters, rankingLocation]);
  const displayRanking = useMemo(() => {
    if (requestVoteView !== 'pending' || !pendingRandomActive) return ranking;
    const arr = [...ranking];
    for (let i = arr.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [arr[i], arr[j]] = [arr[j], arr[i]];
    }
    return arr;
  }, [ranking, requestVoteView, pendingRandomActive, shuffleTick]);
  const requestSungCounts = rankingLocation === '总榜' ? sungVotes : locationSungVotes;
  const activeSungCounts = sungStatsSource === 'roadshow'
    ? rankingLocation === '总榜' ? roadshowSingCounts : roadshowSingCountsByLocation[rankingLocation] ?? {}
    : requestSungCounts;
  const sungSongRanking = useMemo(() => rankSongsByVotes(catalogSongs, activeSungCounts), [catalogSongs, activeSungCounts]);
  const sungArtistRanking = useMemo(() => rankArtistsByVotes(catalogSongs, activeSungCounts), [catalogSongs, activeSungCounts]);
  const privatePersonalRanking = useMemo(() => rankSongsByPracticeMatch(catalogSongs, songRecords), [catalogSongs, songRecords]);
  const publicPersonalRanking = useMemo(() => publicPracticeRanking.map((entry) => ({
    song: catalogSongs.find((song) => song.id === entry.songId) ?? {
      id: entry.songId,
      title: entry.songTitle,
      artist: entry.songArtist,
      category: '公开练习榜',
      featured: false,
    },
    score: entry.score,
    chorusScore: entry.chorusScore,
    strumScore: entry.strumScore,
    strumBpm: entry.strumBpm,
    stoolScore: entry.stoolScore,
    practiceCount: 0,
  })), [catalogSongs, publicPracticeRanking]);
  const personalRanking = songRecordSession ? privatePersonalRanking : publicPersonalRanking;
  const practiceRankingReturnSong = useMemo(
    () => (practiceRankingReturnSongId ? catalogSongs.find((song) => song.id === practiceRankingReturnSongId) ?? null : null),
    [catalogSongs, practiceRankingReturnSongId],
  );
  const rankingReturnLabel = recordingRankingReturn
    ? `返回「${recordingRankingReturn.target.recording.title}」的录音裁剪`
    : practiceRankingReturnSong && `返回《${practiceRankingReturnSong.title}》的练习记录`;
  const personalRankingReversed = personalRankingMode === 'reverse';
  const revivalSongIds = useMemo(() => collectPracticeSongIdsByMood(songRecords, '妙手回春'), [songRecords]);
  const revivalFilterActive = Boolean(songRecordSession && personalRankingRevivalOnly && !isSegmentBoard);
  // 每首歌练过几次（只写感想、没评指数的记录也算），供「只看有录音」时补上练习次数。
  const practiceCountBySong = useMemo(() => {
    const map = new Map<string, number>();
    for (const record of songRecords) {
      if (record.kind !== 'practice') continue;
      map.set(record.songId, (map.get(record.songId) ?? 0) + 1);
    }
    return map;
  }, [songRecords]);
  const segmentSongs = useMemo(() => {
    const songs = new Map(catalogSongs.map(song => [song.id, song]));
    for (const recording of recordingLibrary) {
      if (segmentScoresBySong.has(recording.songId) && !songs.has(recording.songId)) {
        songs.set(recording.songId, { id: recording.songId, title: recording.songTitle, artist: recording.songArtist, category: '录音', featured: false });
      }
    }
    return [...songs.values()].filter(song => segmentScoresBySong.has(song.id));
  }, [catalogSongs, recordingLibrary, segmentScoresBySong]);
  const visiblePersonalRanking = useMemo<PersonalRankingRow[]>(() => {
    if (isSegmentBoard) {
      const rows = segmentSongs
        .filter(song => !personalRankingArtist || song.artist === personalRankingArtist)
        .map(song => ({ song, score: 0, segmentScores: segmentScoresBySong.get(song.id)! }))
        .sort((left, right) => right.segmentScores[0].score - left.segmentScores[0].score);
      return orderPersonalRankingItems(rows, personalRankingMode);
    }
    const filteredSongIds = revivalFilterActive
      ? new Set([...revivalSongIds].filter(id => !personalRankingRecordingsOnly || uploadedRecordingSongIds.has(id)))
      : personalRankingRecordingsOnly ? uploadedRecordingSongIds : null;
    const filteredRows = (songIds: ReadonlySet<string>): PersonalRankingSeed[] => rankPracticeSongsByIds(
      catalogSongs,
      songIds,
      personalRanking,
      { artist: personalRankingArtist, practiceCounts: practiceCountBySong },
    ).map((seed) => {
      const recording = recordingScoresBySong.get(seed.song.id);
      return {
        ...seed,
        recordingScore: recording?.score,
        recordingCount: recordingCountBySong.get(seed.song.id) ?? recording?.count,
        recordingScores: recording?.scores,
      };
    });
    // 录音榜默认只收录音指数，打开筛选时也显示命中条件的未评分歌曲。
    if (personalRankingBoard === 'recording') {
      const rows = filteredSongIds
        ? filteredRows(filteredSongIds).sort((left, right) => (right.recordingScore ?? 0) - (left.recordingScore ?? 0))
        : catalogSongs
          .flatMap((song, catalogIndex) => {
            if (personalRankingArtist && song.artist !== personalRankingArtist) return [];
            const hit = recordingScoresBySong.get(song.id);
            if (!hit) return [];
            return [{
              song, catalogIndex,
              score: 0, chorusScore: null, strumScore: null, strumBpm: null, stoolScore: null, practiceCount: 0,
              recordingScore: hit.score, recordingCount: hit.count, recordingScores: hit.scores,
            }];
          })
          .sort((left, right) => right.recordingScore - left.recordingScore || left.catalogIndex - right.catalogIndex);
      return orderPersonalRankingItems(rows, personalRankingMode);
    }
    const base: PersonalRankingSeed[] = filteredSongIds
      ? filteredRows(filteredSongIds)
      : personalRankingArtist
        ? personalRanking.filter(({ song }) => song.artist === personalRankingArtist)
        : personalRanking;
    // 每个分榜只收「评过这项指数」的歌：只评了合唱的歌不该带着空分蹲在狂扫榜底部。
    const allowUnscored = filteredSongIds !== null;
    const ranked = personalRankingBoard === 'chorus'
      ? base.filter((item) => allowUnscored || item.chorusScore != null)
        .sort((left, right) => ((right.chorusScore ?? 0) - (left.chorusScore ?? 0)) || (right.score - left.score))
      : personalRankingBoard === 'strum'
        ? base.filter((item) => allowUnscored || item.strumScore != null)
          .sort((left, right) => ((right.strumScore ?? 0) - (left.strumScore ?? 0)) || (right.score - left.score))
        : personalRankingBoard === 'stool'
          ? base.filter((item) => allowUnscored || item.stoolScore != null)
            .sort((left, right) => ((right.stoolScore ?? 0) - (left.stoolScore ?? 0)) || (right.score - left.score))
          // 练习榜只看匹配指数：只评了其它指数的歌会出现在对应的合唱 / 狂扫 / 板凳榜里。
          : base.filter((item) => allowUnscored || item.score > 0);
    if (revivalFilterActive && personalRankingBoard === 'practice') ranked.sort((left, right) => right.score - left.score);
    return orderPersonalRankingItems(ranked, personalRankingMode);
  }, [personalRanking, personalRankingArtist, personalRankingMode, personalRankingBoard, personalRankingRecordingsOnly,
    revivalFilterActive, revivalSongIds, uploadedRecordingSongIds, catalogSongs, recordingScoresBySong,
    recordingCountBySong, practiceCountBySong, isSegmentBoard, segmentSongs, segmentScoresBySong]);
  const paginatedPersonalRanking = useMemo(
    () => paginateRankingItems(visiblePersonalRanking, personalRankingPage, PERSONAL_RANKING_PAGE_SIZE),
    [personalRankingPage, visiblePersonalRanking],
  );
  const canScrollPersonalRanking = isSegmentBoard
    || paginatedPersonalRanking.items.length > PERSONAL_RANKING_SCROLL_THRESHOLD;
  const selectedPersonalRankingSongs = useMemo(() => {
    if (!selectedPersonalRankingSongIds.length) return [];
    const selectedIds = new Set(selectedPersonalRankingSongIds);
    return visiblePersonalRanking
      .map(({ song }) => song)
      .filter((song) => selectedIds.has(song.id));
  }, [selectedPersonalRankingSongIds, visiblePersonalRanking]);

  useEffect(() => {
    setPersonalRankingPage(1);
    setExpandedSegmentSongId(null);
    setPersonalRankingSelectMode(false);
    setSelectedPersonalRankingSongIds([]);
  }, [personalRankingArtist, personalRankingMode, personalRankingBoard, personalRankingRecordingsOnly, revivalFilterActive]);

  useEffect(() => {
    setPersonalRankingPage((current) => Math.min(current, paginatedPersonalRanking.pageCount));
  }, [paginatedPersonalRanking.pageCount]);

  const artistSongCount = personalRankingArtist
    ? catalogSongs.filter((song) => song.artist === personalRankingArtist).length
    : 0;
  const personalRankingPodiumSize = getPersonalRankingPodiumSize(personalRankingArtist ? artistSongCount : null);
  const personalRankingArtists = useMemo(() => groupSongsByArtist(isSegmentBoard ? segmentSongs : catalogSongs)
    .filter(({ songs }) => isSegmentBoard || songs.length >= 2), [catalogSongs, isSegmentBoard, segmentSongs]);
  const artistGroups = useMemo(() => {
    const grouped = new Map(groupSongsByArtist(catalogSongs).map((group) => [group.artist, group.songs]));
    const needle = query.trim().toLowerCase();
    const visibleArtists = [...new Set([...catalog.artists, ...(songRecordSession && !isFeaturedSongManager(songRecordSession.alias) ? [] : recoveredSongs.map((song) => song.artist))])];
    return visibleArtists.map((artist) => ({ artist, songs: grouped.get(artist) ?? [] })).filter(({ artist, songs }) => {
      const singleSongArtist = songs.length <= 1;
      const chineseArtist = songs.length === 0 || !songs.some((song) => song.category === '欧美流行');
      const matchesCatalogGroup = artistLanguageFilter === 'single' ? singleSongArtist : songs.length >= 2;
      const matchesLanguage = artistLanguageFilter === 'single'
        || (artistLanguageFilter === 'chinese' ? chineseArtist : !chineseArtist);
      const matchesQuery = !needle || artist.toLowerCase().includes(needle)
        || songs.some((song) => song.title.toLowerCase().includes(needle));
      return matchesQuery && (Boolean(needle) || (matchesCatalogGroup && matchesLanguage));
    });
  }, [artistLanguageFilter, catalog.artists, catalogSongs, query, recoveredSongs, songRecordSession]);
  const artistPageCount = Math.max(1, Math.ceil(artistGroups.length / ARTISTS_PER_PAGE));
  const paginatedArtistGroups = useMemo(() => (
    artistOrderMode
      ? artistGroups
      : artistGroups.slice((artistPage - 1) * ARTISTS_PER_PAGE, artistPage * ARTISTS_PER_PAGE)
  ), [artistGroups, artistOrderMode, artistPage]);

  const HOT_SONGS_PER_PAGE = 14;
  const hotSongsPageCount = Math.max(1, Math.ceil(providedSongs.length / HOT_SONGS_PER_PAGE));
  const paginatedHotSongs = useMemo(() => (
    providedSongs.slice((hotSongsPage - 1) * HOT_SONGS_PER_PAGE, hotSongsPage * HOT_SONGS_PER_PAGE)
  ), [providedSongs, hotSongsPage]);

  const songSearchResults = useMemo(() => {
    const needle = query.trim().toLowerCase();
    if (!needle) return [];
    return catalogSongs.filter((song) => song.title.toLowerCase().includes(needle));
  }, [catalogSongs, query]);

  const songPracticeStats = useMemo(() => {
    const bySong = new Map<string, Array<{ matchScore?: number }>>();
    for (const record of songRecords) {
      if (record.kind === 'practice') {
        bySong.set(record.songId, [...(bySong.get(record.songId) ?? []), record]);
      }
    }
    const map = new Map<string, { count: number; score: number | null }>();
    for (const [songId, records] of bySong) {
      map.set(songId, { count: records.length, score: bestMatchScore(records) });
    }
    return map;
  }, [songRecords]);

  useEffect(() => {
    setArtistPage(1);
    setHotSongsPage(1);
  }, [artistLanguageFilter, query]);

  useEffect(() => {
    setArtistPage((current) => Math.min(current, artistPageCount));
  }, [artistPageCount]);

  const commitCatalog = (next: EditableCatalog) => {
    setCatalog(next);
    try { saveEditableCatalog(settingsStorage, next); } catch {}
    queueArtistSettings(createArtistSettingsPayload(next.artists, customArtistAvatars, avatarAdjustments, next.songs.map(song => song.id), next));
  };

  const syncCurrentArtistSettings = (
    artists = catalog.artists,
    avatars = customArtistAvatars,
    adjustments = avatarAdjustments,
    songOrder = catalog.songs.map((song) => song.id),
  ) => {
    if (!requireCatalogManager()) return;
    const currentCatalog = loadEditableCatalog(settingsStorage, SONGS);
    queueArtistSettings(createArtistSettingsPayload(artists, avatars, adjustments, songOrder, currentCatalog));
  };

  const commitSongOrder = (next: EditableCatalog) => {
    if (!requireCatalogManager()) return;
    if (next === catalog) return;
    commitCatalog(next);
    syncCurrentArtistSettings(
      next.artists,
      customArtistAvatars,
      avatarAdjustments,
      next.songs.map((song) => song.id),
    );
  };

  const handleSortByMatch = () => {
    if (!requireCatalogManager()) return;
    const practiceRecords = songRecords.filter((record) => record.kind === 'practice');
    const sorted = sortCatalogByMatchScore(catalog, practiceRecords);
    if (sorted === catalog) {
      showSyncMessage('当前歌单已按匹配指数排序');
      return;
    }
    commitSongOrder(sorted);
    showSyncMessage('已按匹配指数重新排序并同步到站内');
  };

  const commitSongScore = (songId: string, next: SongScore | null, alreadySynced = false) => {
    if (!songRecordSession) return;
    const previous = songScores.find((score) => score.songId === songId) ?? null;
    const pendingScore = next ? { ...next, pendingSync: !alreadySynced } : null;
    const updated = pendingScore
      ? [pendingScore, ...songScores.filter((score) => score.songId !== songId)]
      : songScores.filter((score) => score.songId !== songId);
    setSongScores(updated);
    if (!songRecordSession) {
      setScoreSyncStatus('仅保存在本机，等待同步');
      return;
    }
    try { saveSongScoreCache(window.localStorage, songRecordSession.alias, updated); } catch {}
    if (alreadySynced) { setScoreSyncStatus('已同步到云端'); return; }
    if (!pendingScore && (!previous || previous.pendingSync) && !hasCloudSongScore(previous)) {
      setScoreSyncStatus('已从本机删除');
      return;
    }
    setScoreBusy(true);
    setScoreSyncStatus('正在同步谱子到云端…');
    const retainedFileIds = new Set(pendingScore?.pages.filter(isCloudScorePage) ?? []);
    const retiredFileIds = previous?.pages.filter((page) => isCloudScorePage(page) && !retainedFileIds.has(page)) ?? [];
    void (async () => {
      try {
        let nextSyncStatus = '已同步到云端';
        if (pendingScore) {
          const syncedScore = await syncSongScoreToCloud(songRecordSession, pendingScore, retiredFileIds);
          const syncedScores = [syncedScore, ...updated.filter((score) => score.songId !== songId)];
          setSongScores(syncedScores);
          saveSongScoreCache(window.localStorage, songRecordSession.alias, syncedScores);
          if (syncedScore.pendingSync) nextSyncStatus = '文字已保存在本机，等待云端更新';
        } else {
          await deleteSongScore(songRecordSession, songId, retiredFileIds);
        }
        setScoreSyncStatus(nextSyncStatus);
      } catch (error) {
        if (!pendingScore && previous) {
          const restored = [previous, ...updated.filter((score) => score.songId !== songId)];
          setSongScores(restored);
          saveSongScoreCache(window.localStorage, songRecordSession.alias, restored);
        }
        setScoreSyncStatus('云端暂时未连接，谱子仅保存在本机');
        showSyncMessage(mapSongScoreSyncError(error));
      } finally {
        setScoreBusy(false);
      }
    })();
  };

  const openSongDetail = (song: Song, trimTarget: RecordingTrimTarget | null = null) => {
    if (isFeaturedSongManager(songRecordSession?.alias)) { try { commitRoadshowArchives(parseRoadshowCache(window.localStorage.getItem(ROADSHOW_CACHE_KEY))); } catch {} }
    songDetailReturnScrollRef.current = typeof window === 'undefined' ? null : window.scrollY;
    setRecordingTrimTarget(trimTarget);
    setSelectedSong(song);
  };
  const openRecordingTrim = (song: Song, target: DecodedRecordingTrimTarget, replace = false) => {
    const current = trimDialogRef.current;
    if (current && (!replace || !current.requestClose())) return;
    const { recording, buffer } = target;
    setActiveRecordingTrim({
      key: ++recordingTrimKey.current,
      song,
      target,
      initialMarkers: recording.markers ?? loadLegacyAudioMarkers(
        window.localStorage, songRecordSession?.alias ?? '', recording.id, buffer.duration,
      ),
      minimized: false,
    });
  };
  const restoreRecordingTrim = () => {
    if (!activeRecordingTrim) return;
    if (gameOpen) closeListeningGame();
    if (selectedSong?.id !== activeRecordingTrim.song.id || inquiriesOpen || tagDirectoryOpen) {
      setInquiriesOpen(false);
      setTagDirectoryOpen(false);
      openSongDetail(activeRecordingTrim.song);
    }
    setActiveRecordingTrim({ ...activeRecordingTrim, minimized: false });
  };
  const resumeRecordingTrim = (recordingId?: string) => {
    if (!activeRecordingTrim || activeRecordingTrim.song.id !== selectedSong?.id) return false;
    if (recordingId && activeRecordingTrim.target.recording.id !== recordingId) return false;
    restoreRecordingTrim();
    return true;
  };
  const openRecordingRanking = (board: RecordingBoard, position: AudioTrimPosition) => {
    if (!activeRecordingTrim) return;
    const { song, target } = activeRecordingTrim;
    const recording = recordingsRef.current?.getRecording(target.recording.id) ?? target.recording;
    setRecordingRankingReturn({
      song,
      target: { recording, position },
      section: activeSection,
      artist: selectedArtist,
      rankingView,
      rankingBoard: personalRankingBoard,
      rankingArtist: personalRankingArtist,
      scrollY: songDetailReturnScrollRef.current,
    });
    setActiveRecordingTrim(null);
    setPracticeRankingReturnSongId(null);
    setPersonalRankingBoard(board);
    setPersonalRankingPage(1);
    setSelectedSong(null);
    setSelectedArtist(null);
    setPersonalRankingArtist(null);
    setRankingView('personal');
    setActiveSection('ranking');
    window.scrollTo({ top: 0, behavior: 'auto' });
  };
  const openSegmentRating = (song: Song, rating: SegmentRankingScore) => {
    const recording = recordingLibrary.find(item => item.id === rating.recordingId);
    if (recording) openSongDetail(song, { recording, markerTime: rating.start });
  };
  const canOpenPracticeDetails = Boolean(songRecordSession);
  const openPracticeSongDetail = (song: Song) => {
    if (canOpenPracticeDetails) {
      setPracticeRankingReturnSongId(song.id);
      openSongDetail(song);
    }
  };
  const returnFromRanking = () => {
    if (recordingRankingReturn) {
      const origin = recordingRankingReturn;
      setRecordingRankingReturn(null);
      setActiveSection(origin.section);
      setSelectedArtist(origin.artist);
      setRankingView(origin.rankingView);
      setPersonalRankingBoard(origin.rankingBoard);
      setPersonalRankingArtist(origin.rankingArtist);
      openSongDetail(origin.song, origin.target);
      songDetailReturnScrollRef.current = origin.scrollY;
      return;
    }
    if (!practiceRankingReturnSong) return;
    // 与「练习榜」入口对称：进去和回来都回到页面顶部，保证先看到歌曲标题。
    openPracticeSongDetail(practiceRankingReturnSong);
    if (typeof window !== 'undefined') window.scrollTo({ top: 0, behavior: 'auto' });
  };

  const handleAddArtist = () => {
    if (!requireCatalogManager()) return;
    const artist = window.prompt('请输入新歌手名：')?.trim();
    if (!artist) return;
    if (catalog.artists.includes(artist)) {
      setSelectedArtist(artist);
      setArtistLanguageFilter('single');
      setQuery('');
      return window.alert('该歌手已存在，已为你选中，可直接添加歌曲。');
    }
    commitCatalog(addCatalogArtist(catalog, artist));
    setSelectedArtist(artist);
    setArtistLanguageFilter('single');
    setQuery('');
  };

  const handleRemoveArtist = () => {
    if (!requireCatalogManager()) return;
    const artist = window.prompt('请输入要删除的歌手名：')?.trim();
    if (!artist) return;
    handleRemoveArtistByName(artist);
  };

  const handleRemoveArtistByName = (artist: string) => {
    if (!requireCatalogManager()) return;
    if (!catalog.artists.includes(artist)) return window.alert('没有找到该歌手。');
    if (!window.confirm(`确定删除"${artist}"及其全部歌曲吗？`)) return;
    commitCatalog(removeCatalogArtist(catalog, artist));
    if (selectedArtist === artist) setSelectedArtist(null);
  };

  const handleAddSong = () => {
    if (!requireCatalogManager()) return;
    if (!selectedArtist) return;
    const title = window.prompt(`请输入要添加给“${selectedArtist}”的歌名：`)?.trim();
    if (!title) return;
    if (catalogSongs.some((song) => song.artist === selectedArtist && song.title === title)) return window.alert('该歌曲已存在。');
    const hotComment = window.prompt('请输入歌曲热评（可留空）：')?.trim();
    const artistCategory = catalogSongs.find((song) => song.artist === selectedArtist)?.category ?? '华语流行';
    const id = `custom-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    commitCatalog(addCatalogSong(catalog, {
      id, title, artist: selectedArtist, category: artistCategory, featured: false,
      ...(hotComment ? { hotComment } : {}),
    }));
  };

  const handleDeleteSongById = (songId: string) => {
    if (!requireCatalogManager()) return;
    const song = catalog.songs.find((s) => s.id === songId);
    if (!song) return;
    if (!window.confirm(`确定要删除歌曲「${song.title}」吗？`)) return;
    const next = removeCatalogSong(catalog, songId);
    commitCatalog(next);
    setSongEditDrafts((current) => {
      const copy = { ...current };
      delete copy[songId];
      return copy;
    });
    syncCurrentArtistSettings(next.artists, customArtistAvatars, avatarAdjustments, next.songs.map((s) => s.id));
    showSyncMessage(`已删除「${song.title}」并同步到站内`);
  };

  const getSongEditDraft = (song: Song) => songEditDrafts[song.id] ?? { title: song.title, hotComment: song.hotComment ?? '' };

  const updateSongEditDraft = (song: Song, patch: Partial<{ title: string; hotComment: string }>) => {
    setSongEditDrafts((current) => ({
      ...current,
      [song.id]: { ...(current[song.id] ?? { title: song.title, hotComment: song.hotComment ?? '' }), ...patch },
    }));
  };

  const getVisibleEditableCatalog = (): EditableCatalog => ({
    ...catalog,
    artists: [...new Set([...catalog.artists, ...catalogSongs.map(song => song.artist)])],
    songs: catalogSongs,
  });

  const commitSongTextEdit = (songId: string) => {
    if (!requireCatalogManager()) return;
    const editable = getVisibleEditableCatalog();
    const song = editable.songs.find((item) => item.id === songId);
    if (!song) return;
    const draft = songEditDrafts[songId];
    if (!draft) return;
    const title = draft.title.trim();
    const hotComment = draft.hotComment.trim();
    if (!title) {
      setSongEditDrafts((current) => ({ ...current, [songId]: { title: song.title, hotComment: song.hotComment ?? '' } }));
      showSyncMessage('歌名不能为空，已恢复原歌名');
      return;
    }
    if (editable.songs.some((item) => item.id !== songId && item.artist === song.artist && item.title === title)) {
      setSongEditDrafts((current) => ({ ...current, [songId]: { title: song.title, hotComment: song.hotComment ?? '' } }));
      showSyncMessage('同一歌手下已经有这首歌，已恢复原内容');
      return;
    }
    const next = updateCatalogSong(editable, songId, { title, hotComment });
    if (next === editable) return;
    commitCatalog(next);
    setSongEditDrafts((current) => ({ ...current, [songId]: { title, hotComment } }));
    showSyncMessage(`已更新「${title}」并同步到站内`);
  };

  const moveVisibleArtist = (artist: string, direction: -1 | 1) => {
    if (!requireCatalogManager()) return;
    const currentIndex = artistGroups.findIndex((group) => group.artist === artist);
    const targetArtist = artistGroups[currentIndex + direction]?.artist;
    if (!targetArtist) return;
    commitCatalog(moveCatalogArtist(catalog, artist, targetArtist));
  };

  const clearArtistDragState = () => {
    setDraggedArtist(null);
    setArtistDropTarget(null);
  };

  const getArtistDropPlacement = (event: DragEvent<HTMLElement>): ArtistDropPlacement => {
    const rect = event.currentTarget.getBoundingClientRect();
    const singleColumn = typeof window !== 'undefined' && window.matchMedia('(max-width: 639px)').matches;
    return singleColumn
      ? (event.clientY < rect.top + rect.height / 2 ? 'before' : 'after')
      : (event.clientX < rect.left + rect.width / 2 ? 'before' : 'after');
  };

  const handleArtistDragStart = (event: DragEvent<HTMLElement>, artist: string) => {
    if (!requireCatalogManager()) return;
    event.dataTransfer.effectAllowed = 'move';
    event.dataTransfer.setData('text/plain', artist);
    setDraggedArtist(artist);
    setArtistDropTarget(null);
  };

  const handleArtistDragOver = (event: DragEvent<HTMLElement>, targetArtist: string) => {
    if (!canManageCatalog) return;
    const sourceArtist = draggedArtist || event.dataTransfer.getData('text/plain');
    if (!artistOrderMode || !sourceArtist || sourceArtist === targetArtist) return;
    event.preventDefault();
    event.dataTransfer.dropEffect = 'move';
    const placement = getArtistDropPlacement(event);
    setArtistDropTarget((current) => (
      current?.artist === targetArtist && current.placement === placement ? current : { artist: targetArtist, placement }
    ));
  };

  const handleArtistDrop = (event: DragEvent<HTMLElement>, targetArtist: string) => {
    if (!requireCatalogManager()) return;
    event.preventDefault();
    const sourceArtist = draggedArtist || event.dataTransfer.getData('text/plain');
    const placement = artistDropTarget?.artist === targetArtist
      ? artistDropTarget.placement
      : getArtistDropPlacement(event);
    if (sourceArtist && sourceArtist !== targetArtist) {
      commitCatalog(insertCatalogArtist(catalog, sourceArtist, targetArtist, placement));
    }
    clearArtistDragState();
  };

  const clearSongDragState = () => {
    setDraggedSongId(null);
    setSongDropTarget(null);
  };

  const getSongDropPlacement = (event: DragEvent<HTMLElement>): ArtistDropPlacement => {
    const rect = event.currentTarget.getBoundingClientRect();
    const singleColumn = typeof window !== 'undefined' && window.matchMedia('(max-width: 639px)').matches;
    return singleColumn
      ? (event.clientY < rect.top + rect.height / 2 ? 'before' : 'after')
      : (event.clientX < rect.left + rect.width / 2 ? 'before' : 'after');
  };

  const moveVisibleSong = (songId: string, direction: -1 | 1) => {
    if (!requireCatalogManager()) return;
    if (!selectedArtist) return;
    const editable = getVisibleEditableCatalog();
    const songs = editable.songs.filter((song) => song.artist === selectedArtist);
    const currentIndex = songs.findIndex((song) => song.id === songId);
    const targetSong = songs[currentIndex + direction];
    if (!targetSong) return;
    commitSongOrder(moveCatalogSong(editable, songId, targetSong.id));
  };

  const handleSongDragStart = (event: DragEvent<HTMLElement>, songId: string) => {
    if (!requireCatalogManager()) return;
    event.dataTransfer.effectAllowed = 'move';
    event.dataTransfer.setData('text/plain', songId);
    setDraggedSongId(songId);
    setSongDropTarget(null);
  };

  const handleSongDragOver = (event: DragEvent<HTMLElement>, targetSongId: string) => {
    if (!canManageCatalog) return;
    const sourceSongId = draggedSongId || event.dataTransfer.getData('text/plain');
    if (!songEditMode || !sourceSongId || sourceSongId === targetSongId) return;
    event.preventDefault();
    event.dataTransfer.dropEffect = 'move';
    const placement = getSongDropPlacement(event);
    setSongDropTarget((current) => (
      current?.songId === targetSongId && current.placement === placement
        ? current
        : { songId: targetSongId, placement }
    ));
  };

  const handleSongDrop = (event: DragEvent<HTMLElement>, targetSongId: string) => {
    if (!requireCatalogManager()) return;
    event.preventDefault();
    const sourceSongId = draggedSongId || event.dataTransfer.getData('text/plain');
    const placement = songDropTarget?.songId === targetSongId
      ? songDropTarget.placement
      : getSongDropPlacement(event);
    if (sourceSongId && sourceSongId !== targetSongId) {
      commitSongOrder(insertCatalogSong(getVisibleEditableCatalog(), sourceSongId, targetSongId, placement));
    }
    clearSongDragState();
  };

  const getArtistAvatar = (artist: string): ArtistAvatar | undefined => (
    customArtistAvatars[artist]
      ? { src: customArtistAvatars[artist], position: '50% 50%', scale: 1 }
      : ARTIST_AVATARS[artist]
  );

  const getAvatarStyle = (artist: string) => {
    const avatar = getArtistAvatar(artist);
    return avatar ? (avatarAdjustments[artist] ?? getDefaultAvatarAdjustment(avatar)) : null;
  };

  const updateAvatarAdjustment = (artist: string, patch: Partial<AvatarAdjustment>) => {
    if (!requireCatalogManager()) return;
    const avatar = getArtistAvatar(artist);
    if (!avatar) return;
    setAvatarAdjustments((current) => {
      const next = { ...current, [artist]: { ...(current[artist] ?? getDefaultAvatarAdjustment(avatar)), ...patch } };
      try { settingsStorage.setItem(ARTIST_AVATAR_ADJUSTMENTS_KEY, JSON.stringify(next)); } catch {}
      void settingsStorage.flush().catch((error) => showSyncMessage(artistSettingsStorageError(error)));
      return next;
    });
  };

  const resetAvatarAdjustment = (artist: string) => {
    if (!requireCatalogManager()) return;
    setAvatarAdjustments((current) => {
      const next = { ...current };
      delete next[artist];
      try { settingsStorage.setItem(ARTIST_AVATAR_ADJUSTMENTS_KEY, JSON.stringify(next)); } catch {}
      void settingsStorage.flush().catch((error) => showSyncMessage(artistSettingsStorageError(error)));
      return next;
    });
  };

  const handleArtistAvatarUpload = async (artist: string, file: File) => {
    if (!requireCatalogManager()) return;
    if (avatarUploadBusyRef.current) { showSyncMessage('正在保存头像，请稍候。'); return; }
    avatarUploadBusyRef.current = true;
    try {
      const src = await resizeArtistAvatar(file);
      const nextAvatars = { ...customArtistAvatars, [artist]: src };
      const nextAdjustments = { ...avatarAdjustments };
      delete nextAdjustments[artist];
      settingsStorage.setItem(CUSTOM_ARTIST_AVATARS_KEY, JSON.stringify(nextAvatars));
      settingsStorage.setItem(ARTIST_AVATAR_ADJUSTMENTS_KEY, JSON.stringify(nextAdjustments));
      const saved = await queueArtistSettings(createArtistSettingsPayload(
        catalog.artists, nextAvatars, nextAdjustments, catalog.songs.map((song) => song.id), catalog,
      ));
      if (!saved) return;
      setCustomArtistAvatars(nextAvatars);
      setAvatarAdjustments(nextAdjustments);
    } catch (error) {
      window.alert(error instanceof Error ? error.message : '头像保存失败，请换一张图片重试。');
    } finally { avatarUploadBusyRef.current = false; }
  };

  const goBack = () => {
    if (inquiriesOpen) { setInquiriesOpen(false); return; }
    if (tagDirectoryOpen) { setTagDirectoryOpen(false); return; }
    if (selectedSong) {
      const returnScrollY = songDetailReturnScrollRef.current;
      setSelectedSong(null);
      songDetailReturnScrollRef.current = null;
      if (typeof window !== 'undefined' && returnScrollY !== null) {
        window.requestAnimationFrame(() => {
          window.requestAnimationFrame(() => window.scrollTo({ top: returnScrollY, left: 0, behavior: 'auto' }));
        });
      }
      return;
    }
    if (activeSection === null) { if (canReturnToUniverse) onBack(); return; }
    if (selectedArtist) {
      setSongEditMode(false);
      clearSongDragState();
      setSelectedArtist(null);
      return;
    }
    setRecordingRankingReturn(null);
    setActiveSection(null);
    setQuery('');
  };

  const openPrivateSpace = () => {
    setSelectedSong(null);
    setSelectedArtist(null);
    setActiveSection('roadshows');
  };

  const openRequesterDialog = (song?: Song) => {
    setPendingRequesterSong(song ?? null);
    setRequesterNameDraft(guestRequesterName);
    setRequesterDialogOpen(true);
  };

  const requestSong = async (song: Song, explicitRequesterName?: string) => {
    const requesterName = cleanVoteRequesterName(explicitRequesterName ?? guestRequesterName);
    if (!requesterName) {
      openRequesterDialog(song);
      return;
    }
    if (voteMutationBusyRef.current) return;
    const version = voteSyncVersionRef.current;
    const previousVotes = votes;
    const previousRequesters = voteRequesters;
    const optimistic = incrementSongVote(votes, song.id);
    setVotes(optimistic);
    setVoteRequesters(addSongVoteRequester(voteRequesters, song.id, requesterName));
    setRequestedId(song.id);
    showSyncMessage('');
    try {
      const incrementResult = await incrementCloudVote(song.id, undefined, requesterName);
      // 拉取总榜数据确保 votes 始终有数据，ranking 不会为空
      const totalSynced = await pullCloudVoteState();
      if (version !== voteSyncVersionRef.current) return;
      setVotes(totalSynced.counts);
      setSungVotes(totalSynced.sungCounts);
      setVoteRequesters(totalSynced.requesterNames);
      saveVoteCounts(window.localStorage, totalSynced.counts);
      // 若当前查看了具体地点，同步刷新地点分榜
      if (rankingLocation !== '总榜') {
        pullCloudVoteState(rankingLocation).then(({ counts, sungCounts, requesterNames }) => {
          if (version !== voteSyncVersionRef.current) return;
          setLocationVotes(counts);
          setLocationSungVotes(sungCounts);
          setLocationVoteRequesters(requesterNames);
        }).catch(() => {});
      }
      // 明确告知实际归入的地点
      const attributed = incrementResult.location;
      if (attributed && attributed !== rankingLocation) {
        showSyncMessage(`点歌成功，已按最近路演归入「${attributed}」，可切到该地点或"总榜"查看`);
      } else if (!attributed) {
        showSyncMessage('点歌成功，已计入"总榜"（当前无路演地点）');
      }
    } catch {
      if (version !== voteSyncVersionRef.current) return;
      setVotes(previousVotes);
      setVoteRequesters(previousRequesters);
      showSyncMessage('点歌未提交，请检查网络后重试');
    } finally {
      window.setTimeout(() => setRequestedId((current) => current === song.id ? null : current), 1000);
    }
  };

  const submitRequesterName = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const nextName = cleanVoteRequesterName(requesterNameDraft);
    if (!nextName) {
      showSyncMessage('请先输入点歌昵称');
      return;
    }
    setGuestRequesterName(nextName);
    setRequesterNameDraft(nextName);
    try { window.localStorage.setItem(REQUESTER_NAME_STORAGE_KEY, nextName); } catch {}
    const song = pendingRequesterSong;
    setRequesterDialogOpen(false);
    setPendingRequesterSong(null);
    if (song) void requestSong(song, nextName);
    else showSyncMessage(`已使用「${nextName}」点歌`);
  };

  const canManageFeaturedSongs = isFeaturedSongManager(songRecordSession?.alias);
  const shouldLoadAudienceSongs = canManageFeaturedSongs || activeSection === 'audience';
  useEffect(() => {
    if (!shouldLoadAudienceSongs || audienceSongIds !== null) return;
    let active = true;
    setAudienceLoadFailed(false);
    // 普通登录账号使用自己的曲库，观众点歌统一使用站主的公开曲库。
    const publicCatalog = songRecordSession && !canManageFeaturedSongs
      ? pullArtistSettings().then(settings => settings?.catalog ? upgradeEditableCatalog(settings.catalog, SONGS).songs : SONGS)
      : Promise.resolve(null);
    Promise.all([pullCloudAudienceSongIds(), publicCatalog]).then(([songIds, publicSongs]) => {
      if (!active) return;
      let orderedIds = songIds;
      try {
        orderedIds = restoreAudienceSongOrder(songIds, window.localStorage.getItem(AUDIENCE_SONG_ORDER_STORAGE_KEY));
      } catch { /* storage may be unavailable */ }
      setAudiencePublicCatalog(publicSongs);
      setAudienceSongIds(orderedIds);
    }).catch(() => {
      if (active) setAudienceLoadFailed(true);
    });
    return () => { active = false; };
  }, [shouldLoadAudienceSongs, audienceSongIds, audienceLoadAttempt, songRecordSession, canManageFeaturedSongs]);

  useEffect(() => {
    if (audienceSongIds === null) return;
    try {
      window.localStorage.setItem(AUDIENCE_SONG_ORDER_STORAGE_KEY, JSON.stringify(audienceSongIds));
    } catch { /* keep the order in memory for this visit */ }
  }, [audienceSongIds]);

  const openSongShowcase = (showcase: SongShowcase) => {
    setSongShowcase(showcase);
    setActiveSection(showcase);
    setSelectedArtist(null);
    setSelectedSong(null);
    setSongAssistantOpen(false);
    setQuery('');
    window.scrollTo(0, 0);
  };

  const goToAudienceBatch = (start: number) => {
    setAudienceSongOffset(start);
    window.scrollTo(0, 0);
  };

  const shuffleAudienceSongs = () => {
    if (!audienceSongIds || audienceSongIds.length < 2) return;
    const shuffled = shuffleSongs(audienceSongIds);
    setAudienceSongIds(current => reconcileAudienceSongOrder(shuffled, current ?? []));
    setSongAssistantOpen(false);
    goToAudienceBatch(0);
  };

  const toggleAudienceSongTag = (tag: AudienceSongTag, songId: string) => {
    const saved = toggleAudienceTag(tag, songId);
    if (!saved) showSyncMessage(`浏览器无法保存「${AUDIENCE_SONG_TAGS[tag].label}」标记，刷新后可能丢失`);
    return saved;
  };

  const toggleAudienceSongFilter = (tag: AudienceSongTag) => {
    setAudienceSongFilter(current => current === tag ? null : tag);
    setSongAssistantOpen(false);
    goToAudienceBatch(0);
  };

  const saveAudienceSongs = async (add: string[], remove: string[]) => {
    if (!songRecordSession || !canManageFeaturedSongs || audienceSaveRef.current) return false;
    audienceSaveRef.current = true;
    setAudienceSaving(true);
    try {
      const savedIds = await updateCloudAudienceSongIds(songRecordSession, add, remove);
      setAudienceSongIds(current => reconcileAudienceSongOrder(current ?? [], savedIds));
      setAudienceSongOffset(0);
      showSyncMessage('观众点歌歌单已更新');
      return true;
    } catch {
      showSyncMessage('观众点歌歌单保存失败，请重试');
      return false;
    } finally {
      audienceSaveRef.current = false;
      setAudienceSaving(false);
    }
  };

  const toggleAudienceSong = (song: Song) => {
    if (audienceSongIds === null) return;
    const marked = audienceSongIds.includes(song.id);
    void saveAudienceSongs(marked ? [] : [song.id], marked ? [song.id] : []);
  };
  const nonOwnerSession = Boolean(songRecordSession && !canManageFeaturedSongs);
  const visibleRankingView: RankingView = nonOwnerSession ? 'personal' : rankingView;
  const showingPracticeRanking = activeSection === 'ranking' && visibleRankingView === 'personal' && !selectedSong;

  useEffect(() => {
    if (!showingPracticeRanking || !songRecordSession) return;
    let active = true;
    const updateRecordings = (recordings: SongRecording[]) => {
      recordingSnapshotRef.current = recordings;
      setRecordingLibrary(recordings);
    };

    const localCache = loadRecordingCache(window.localStorage, songRecordSession.alias);
    updateRecordings(localCache);
    pullCloudSongRecordings(songRecordSession).then(recordings => {
      // 并而不是覆盖：没同步上云的录音指数也要能在录音榜里看到。
      if (active) updateRecordings(mergeSongRecordings(localCache, parseSongRecordings(recordings)));
    }).catch(() => { /* 离线时沿用本机已上传录音的索引。 */ });
    return () => { active = false; };
  }, [showingPracticeRanking, songRecordSession]);

  // 切到录音相关榜单时重读本机缓存，让刚保存的评分立刻可见。
  useEffect(() => {
    if ((personalRankingBoard !== 'recording' && !isSegmentBoard) || !songRecordSession) return;
    const merged = mergeSongRecordings(loadRecordingCache(window.localStorage, songRecordSession.alias), recordingSnapshotRef.current);
    recordingSnapshotRef.current = merged;
    setRecordingLibrary(merged);
  }, [isSegmentBoard, personalRankingBoard, songRecordSession]);

  useEffect(() => {
    if (visibleRankingView !== 'personal') {
      setPersonalRankingSelectMode(false);
      setSelectedPersonalRankingSongIds([]);
    }
  }, [visibleRankingView]);

  useEffect(() => {
    if (!canManageFeaturedSongs && rankingLocation !== '总榜') {
      setRankingLocation('总榜');
    }
  }, [canManageFeaturedSongs, rankingLocation]);

  const adjustRequestSungCount = async (songId: string, delta: 1 | -1 = 1) => {
    if (!songRecordSession || !canManageFeaturedSongs || sungCountMutationBusyRef.current) {
      if (!songRecordSession || !canManageFeaturedSongs) showSyncMessage('请先以站主账号进入我的档案后再记录已唱次数。');
      return;
    }
    sungCountMutationBusyRef.current = true;
    try {
      const location = rankingLocation === '总榜' ? undefined : rankingLocation;
      const synced = await adjustCloudSungVote(songRecordSession, songId, delta, location);
      setSungVotes(synced);
      if (location) {
        setLocationSungVotes((current) => {
          const nextCount = Math.max(0, (current[songId] ?? 0) + delta);
          const next = { ...current };
          if (nextCount) next[songId] = nextCount;
          else delete next[songId];
          return next;
        });
      }
      saveSungVoteCounts(window.localStorage, synced);
    } catch {
      showSyncMessage('已唱次数未同步，请检查网络后重试。');
    } finally {
      sungCountMutationBusyRef.current = false;
    }
  };

  const adjustRoadshowSingCount = async (songId: string, delta: 1 | -1 = 1, location?: string) => {
    if (!songRecordSession || !canManageFeaturedSongs || !roadshowSingCountsReady || sungCountMutationBusyRef.current) {
      if (!songRecordSession || !canManageFeaturedSongs) showSyncMessage('请先以站主账号进入我的档案后再记录路演次数。');
      return;
    }
    sungCountMutationBusyRef.current = true;
    ++roadshowSingSyncVersionRef.current;
    try {
      const venue = ROADSHOW_LOCATIONS.find((item) => item === location);
      const synced = await adjustCloudRoadshowSingCount(songRecordSession, songId, delta, venue);
      applyRoadshowSingState(synced);
    } catch {
      showSyncMessage('路演演唱次数未同步，请检查网络后重试。');
    } finally {
      sungCountMutationBusyRef.current = false;
    }
  };

  useEffect(() => {
    if (!songRecordSession || !canManageFeaturedSongs || !roadshowSingCountsReady) return;
    if (roadshowSingCountsClearedAt) {
      if (Object.keys(pendingSingCounts).length) setPendingSingCounts({});
      try { window.localStorage.removeItem(PENDING_SING_COUNTS_KEY); } catch {}
      return;
    }
    const legacyCounts = Object.entries(pendingSingCounts).filter(([, count]) => Number.isInteger(count) && count > 0);
    if (!legacyCounts.length || sungCountMutationBusyRef.current) return;
    let active = true;
    sungCountMutationBusyRef.current = true;
    void (async () => {
      try {
        let latest: CloudRoadshowSingState = { roadshowSingCounts };
        for (const [songId, count] of legacyCounts) {
          for (let index = 0; index < count; index += 1) latest = await adjustCloudRoadshowSingCount(songRecordSession, songId, 1, undefined, true);
        }
        if (!active) return;
        applyRoadshowSingState(latest);
        setPendingSingCounts({});
        window.localStorage.removeItem(PENDING_SING_COUNTS_KEY);
        showSyncMessage('本设备原有的路演演唱次数已迁移到云端。');
      } catch {
        if (active) showSyncMessage('本设备原有的路演演唱次数暂未迁移，请检查网络后重试。');
      } finally {
        sungCountMutationBusyRef.current = false;
      }
    })();
    return () => { active = false; };
  }, [songRecordSession, canManageFeaturedSongs, pendingSingCounts, roadshowSingCountsReady, roadshowSingCountsClearedAt, showSyncMessage, applyRoadshowSingState]);

  const finishAllRequestedSongs = async () => {
    if (!songRecordSession || !canManageFeaturedSongs || voteMutationBusyRef.current || ranking.length === 0) return;
    voteMutationBusyRef.current = true;
    const version = ++voteSyncVersionRef.current;
    setFinishingVotes(true);
    showSyncMessage('');
    try {
      await finishCloudVotes(songRecordSession);
      // 唱完后刷新总榜数据
      const totalSynced = await pullCloudVoteState();
      setVotes(totalSynced.counts);
      setSungVotes(totalSynced.sungCounts);
      saveVoteCounts(window.localStorage, totalSynced.counts);
      saveSungVoteCounts(window.localStorage, totalSynced.sungCounts);
      // 若当前查看了具体地点，同步刷新地点分榜
      if (rankingLocation !== '总榜') {
        pullCloudVoteState(rankingLocation).then(({ counts, sungCounts }) => {
          if (version !== voteSyncVersionRef.current) return;
          setLocationVotes(counts);
          setLocationSungVotes(sungCounts);
        }).catch(() => {});
      } else {
        setLocationVotes({});
        setLocationSungVotes({});
      }
      setRequestVoteView('sung');
      setSungRankingMode('songs');
      showSyncMessage('已将全部待唱歌曲转入已唱');
    } catch {
      showSyncMessage('唱完状态未同步，请检查网络后重试');
    } finally {
      voteMutationBusyRef.current = false;
      setFinishingVotes(false);
    }
  };
  const clearRoadshowSings = async () => {
    if (!songRecordSession || !canManageFeaturedSongs || voteMutationBusyRef.current || sungCountMutationBusyRef.current) return;
    const location = rankingLocation === '总榜' ? undefined : rankingLocation;
    const label = location ?? '总榜及所有地点';
    if (!window.confirm(`确定清空${label}的路演演唱次数吗？此操作不可恢复。`)) return;
    voteMutationBusyRef.current = true;
    sungCountMutationBusyRef.current = true;
    ++roadshowSingSyncVersionRef.current;
    setClearingVotes(true);
    try {
      applyRoadshowSingState(await clearCloudRoadshowSingCounts(songRecordSession, location));
      setPendingSingCounts({});
      window.localStorage.removeItem(PENDING_SING_COUNTS_KEY);
      showSyncMessage(`已清空${label}的路演演唱次数，云端已同步。`);
    } catch (error) {
      showSyncMessage(error instanceof Error && error.message === 'INVALID_ACTION'
        ? '云端路演统计功能尚未更新，原数据已保留。'
        : '清空未同步，原数据已保留，请检查网络或重新登录。');
    } finally {
      voteMutationBusyRef.current = false;
      sungCountMutationBusyRef.current = false;
      setClearingVotes(false);
    }
  };

  const clearRequestedVotes = async (kind: 'pending' | 'sung') => {
    if (!songRecordSession || !canManageFeaturedSongs || voteMutationBusyRef.current) return;
    const label = kind === 'pending' ? '已点歌曲' : '已唱记录';
    if (!window.confirm(`确定要清空总榜及所有地点的${label}吗？此操作不可恢复。`)) return;
    voteMutationBusyRef.current = true;
    ++voteSyncVersionRef.current;
    setClearingVotes(true);
    showSyncMessage('正在清除云端记录…');
    try {
      const synced = await clearCloudVotes(songRecordSession, kind);
      setVotes(synced.counts);
      setSungVotes(synced.sungCounts);
      if (kind === 'pending') setLocationVotes({});
      if (kind === 'sung') setLocationSungVotes({});
      saveVoteCounts(window.localStorage, synced.counts);
      saveSungVoteCounts(window.localStorage, synced.sungCounts);
      setPendingSingCounts({});
      try { window.localStorage.removeItem(PENDING_SING_COUNTS_KEY); } catch {}
      showSyncMessage(`已清空${label}，云端已同步`);
    } catch (error) {
      const code = error instanceof Error ? error.message : '';
      showSyncMessage(code === 'INVALID_ACTION'
        ? '云端清除功能尚未更新，原列表已保留。'
        : code === 'AUTH_FAILED' ? '管理口令失效，请重新进入私人记录后再清除。'
          : '清除未同步，原列表已保留，请检查网络后重试。');
    } finally {
      ++voteSyncVersionRef.current;
      voteMutationBusyRef.current = false;
      setClearingVotes(false);
    }
  };
  const clearQuizRanking = async () => {
    if (!songRecordSession || !canManageFeaturedSongs || quizRankingMutationBusyRef.current) return;
    const scope = rankingLocation === '总榜' ? '总榜及所有地点' : rankingLocation;
    if (!window.confirm(`确定要清空${scope}的猜歌榜数据吗？歌曲榜和用户榜将一起重新累计，路演中的原始答题记录会保留。`)) return;
    quizRankingMutationBusyRef.current = true;
    ++quizRankingSyncVersionRef.current;
    setClearingQuizRanking(true);
    showSyncMessage('正在清空猜歌榜…');
    try {
      await clearCloudQuizRanking(songRecordSession, rankingLocation === '总榜' ? undefined : rankingLocation);
      ++quizRankingSyncVersionRef.current;
      setPublicQuizRanking([]);
      setPublicQuizParticipantRanking([]);
      setPublicQuizRankingStatus('');
      window.dispatchEvent(new Event('jieyou-quiz-ranking-updated'));
      showSyncMessage(`已清空${scope}的猜歌榜，云端已同步`);
    } catch (error) {
      const code = error instanceof Error ? error.message : '';
      showSyncMessage(code === 'INVALID_ACTION'
        ? '云端猜歌榜清空功能尚未更新，原榜单已保留。'
        : code === 'AUTH_FAILED' ? '管理口令失效，请重新进入私人记录后再清空。'
          : '清空未同步，原榜单已保留，请检查网络后重试。');
      window.dispatchEvent(new Event('jieyou-quiz-ranking-updated'));
    } finally {
      quizRankingMutationBusyRef.current = false;
      setClearingQuizRanking(false);
    }
  };
  const rememberRoadshowUpdate = (records: RoadshowRecord[], saved: RoadshowRecord) => {
    const nextRecords = records
      .map((record) => record.id === saved.id ? saved : record)
      .sort((left, right) => right.date.localeCompare(left.date) || right.updatedAt.localeCompare(left.updatedAt));
    commitRoadshowArchives(nextRecords);
  };

  const updateQuizLevel = async (song: Song, level: QuizLevel) => {
    if (!songRecordSession || !canManageFeaturedSongs || quizBusyId) return;
    const next = setQuizLevel(quizAssignments, song.id, level);
    setQuizAssignments(next);
    setQuizMenuSongId(null);
    setQuizBusyId(song.id);
    showSyncMessage('');
    try {
      const saved = parseQuizAssignments(await saveCloudQuizAssignments(songRecordSession, next));
      if (!saved) throw new Error('INVALID_QUIZ_LIBRARY');
      setQuizAssignments(saved);
    } catch {
      showSyncMessage('听歌识曲尚未同步，当前选择已保留');
    } finally {
      setQuizBusyId(null);
    }
  };

  const addSongToLatestRoadshow = async (song: Song) => {
    if (!songRecordSession || roadshowBusyId) return;
    setRoadshowBusyId(song.id);
    showSyncMessage('');
    try {
      const records = await pullRoadshows(songRecordSession);
      const prepared = prepareLatestRoadshowRecognitionSong(records, song);
      if (prepared.kind === 'missing') {
        showSyncMessage('还没有路演，请先在私人记录中创建一场路演');
        return;
      }
      if (prepared.kind === 'duplicate') {
        setRoadshowArchives(records);
        showSyncMessage(`${song.title}已在最新路演的听歌识曲中`);
        return;
      }
      const saved = await saveRoadshow(songRecordSession, prepared.record);
      rememberRoadshowUpdate(records, saved);
      showSyncMessage(`${song.title}已加入“${saved.title}”的听歌识曲`);
    } catch {
      showSyncMessage('加入最新路演失败，请检查网络后重试');
    } finally {
      setRoadshowBusyId(null);
    }
  };

  const replaceLatestRoadshowQuizBatch = async () => {
    if (!songRecordSession) {
      showSyncMessage('请先进入私人记录，再使用一键选歌');
      return;
    }
    if (roadshowBusyId) return;
    setRoadshowBusyId('quiz-batch');
    showSyncMessage('');
    try {
      const records = await pullRoadshows(songRecordSession);
      const prepared = prepareLatestRoadshowQuizReplacement(records, catalogSongs, quizAssignments);
      if (prepared.kind === 'missing') {
        setRoadshowArchives(records);
        showSyncMessage('还没有路演，请先在私人记录中创建一场路演');
        return;
      }
      if (prepared.kind === 'insufficient') {
        setRoadshowArchives(records);
        const detail = prepared.shortages.map(({ level, required, available }) => {
          const label = QUIZ_LEVELS.find((item) => item.id === level)?.label ?? level;
          return `${label}需${required}首、剩${available}首`;
        }).join('；');
        showSyncMessage(`未使用歌曲不足，已保留原歌单。${detail}`);
        return;
      }
      if (prepared.kind === 'limit') {
        setRoadshowArchives(records);
        showSyncMessage(`本场已有 ${prepared.fixedSongCount} 首固定送分，加上新题目会超过 ${ROADSHOW_RECOGNITION_SONG_LIMIT} 首上限。已保留原歌单。`);
        return;
      }
      if (prepared.previousSongCount > 0 && !window.confirm(
        `确定用新选的 30 首歌曲替换“${prepared.record.title}”原有的 ${prepared.previousSongCount} 首普通识曲题目吗？固定送分、趣味歌组和答题记录会保留。`,
      )) {
        return;
      }
      const saved = await saveRoadshow(songRecordSession, prepared.record);
      rememberRoadshowUpdate(records, saved);
      window.dispatchEvent(new CustomEvent('jieyou-roadshow-imported', { detail: { recordId: saved.id } }));
      showSyncMessage(`已将“${saved.title}”的普通识曲题目更新为新选的 30 首`);
    } catch {
      showSyncMessage('一键选歌失败，请检查网络后重试');
    } finally {
      setRoadshowBusyId(null);
    }
  };

  const addSongToLatestRoadshowPerformance = async (song: Song) => {
    if (!songRecordSession || roadshowBusyId) return;
    setRoadshowBusyId(song.id);
    showSyncMessage('');
    try {
      const records = await pullRoadshows(songRecordSession);
      const prepared = prepareLatestRoadshowPerformanceSong(records, song);
      if (prepared.kind === 'missing') {
        setRoadshowArchives([]);
        showSyncMessage('还没有路演，请先在私人记录中创建一场路演');
        return;
      }
      if (prepared.kind === 'duplicate') {
        setRoadshowArchives(records);
        showSyncMessage(`${song.title}已在最新路演的路演歌曲中`);
        return;
      }
      const saved = await saveRoadshow(songRecordSession, prepared.record);
      rememberRoadshowUpdate(records, saved);
      setQuizMenuSongId(null);
      showSyncMessage(`${song.title}已加入“${saved.title}”的路演歌曲`);
    } catch {
      showSyncMessage('加入最新路演失败，请检查网络后重试');
    } finally {
      setRoadshowBusyId(null);
    }
  };

  const addSelectedPersonalRankingSongsToLatestRoadshow = async () => {
    if (!songRecordSession || !canManageFeaturedSongs) {
      showSyncMessage('请先以站主账号进入我的档案后再加入路演歌曲。');
      return;
    }
    if (roadshowBusyId) return;
    if (!selectedPersonalRankingSongs.length) {
      setPersonalRankingSelectMode(true);
      showSyncMessage('请先选择要加入最新路演的歌曲');
      return;
    }
    setRoadshowBusyId('practice-batch');
    showSyncMessage('');
    try {
      const records = await pullRoadshows(songRecordSession);
      const latest = getLatestRoadshow(records);
      if (!latest) {
        setRoadshowArchives([]);
        showSyncMessage('还没有路演，请先在私人记录中创建一场路演');
        return;
      }
      const previousSongs = deduplicateRoadshowSongs(latest.performanceSongs);
      const performanceSongs = deduplicateRoadshowSongs([
        ...previousSongs,
        ...selectedPersonalRankingSongs.map(createRoadshowSong),
      ]);
      const addedCount = performanceSongs.length - previousSongs.length;
      if (addedCount <= 0) {
        setRoadshowArchives(records);
        setPersonalRankingSelectMode(false);
        setSelectedPersonalRankingSongIds([]);
        showSyncMessage('所选歌曲都已在最新路演中，无需重复加入');
        return;
      }
      const updated: RoadshowRecord = { ...latest, performanceSongs, updatedAt: new Date().toISOString() };
      const saved = await saveRoadshow(songRecordSession, updated);
      rememberRoadshowUpdate(records, saved);
      setPersonalRankingSelectMode(false);
      setSelectedPersonalRankingSongIds([]);
      window.dispatchEvent(new CustomEvent('jieyou-roadshow-imported', { detail: { recordId: saved.id } }));
      showSyncMessage(`已将 ${addedCount} 首练习榜歌曲加入“${saved.title}”`);
    } catch {
      showSyncMessage('批量加入最新路演失败，请检查网络后重试');
    } finally {
      setRoadshowBusyId(null);
    }
  };

  const QuizLevelControl = ({ song }: { song: Song }) => {
    const currentLevel = quizAssignments[song.id];
    const current = QUIZ_LEVELS.find((level) => level.id === currentLevel);
    if (!songRecordSession) {
      return current ? <span title={`听歌识曲 · ${current.label}`} className={`inline-flex h-9 min-w-9 shrink-0 items-center justify-center rounded-full border px-2 text-[10px] font-black ${QUIZ_LEVEL_STYLES[current.id].badge}`}>{current.symbol}</span> : null;
    }
    const menuOpen = quizMenuSongId === song.id;
    const inAudienceSongs = audienceSongIds?.includes(song.id) ?? false;
    const isInLatestRoadshow = Boolean(latestRoadshow?.performanceSongs.some((item) => (
      item.catalogId === song.id || (item.title === song.title && item.artist === song.artist)
    )));
    return (
      <span className="relative shrink-0">
        <button type="button" aria-expanded={menuOpen} aria-label={`编排${song.title}`} title={current ? `编排歌曲 · 识曲${current.label}` : '编排歌曲'} disabled={Boolean(quizBusyId || roadshowBusyId)}
          onClick={(event) => { event.stopPropagation(); setQuizMenuSongId(menuOpen ? null : song.id); }}
          className={`relative grid h-9 min-w-9 place-items-center rounded-full border px-2 text-[10px] font-black transition active:scale-95 disabled:opacity-45 ${current ? QUIZ_LEVEL_STYLES[current.id].badge : 'border-white/10 bg-black/25 text-white/35 hover:border-sky-200/35 hover:text-sky-100'}`}>
          {current?.symbol ?? <Disc3 className="h-4 w-4" />}
          {isInLatestRoadshow && <span title="已加入最新路演" aria-label="已加入最新路演" className="absolute -right-1 -top-1 grid h-4 w-4 place-items-center rounded-full border border-black/70 bg-orange-300 text-black shadow-[0_0_10px_rgba(253,186,116,.35)]"><Check className="h-2.5 w-2.5" /></span>}
        </button>
        {menuOpen && (
          <span role="menu" aria-label={`${song.title}编排选项`} className="absolute bottom-full right-0 z-40 mb-2 grid max-h-[calc(100vh-2rem)] overflow-y-auto w-56 gap-1 overscroll-contain rounded-2xl border border-white/15 bg-[#100d16]/95 p-2 shadow-2xl backdrop-blur-xl">
            {canManageFeaturedSongs && <>
              <small className="px-2 pb-1 pt-1 text-[9px] font-black tracking-[.16em] text-white/30">听歌识曲</small>
              <span className="grid grid-cols-2 gap-1">
                {QUIZ_LEVELS.map((level) => (
                  <button key={level.id} type="button" role="menuitemradio" aria-checked={currentLevel === level.id}
                    onClick={(event) => { event.stopPropagation(); void updateQuizLevel(song, level.id); }}
                    className={`flex items-center gap-2 rounded-xl px-2 py-2 text-left text-xs font-bold transition hover:bg-white/10 ${currentLevel === level.id ? QUIZ_LEVEL_STYLES[level.id].accent : 'text-white/65'}`}>
                    <span className={`grid h-6 w-6 shrink-0 place-items-center rounded-full border ${QUIZ_LEVEL_STYLES[level.id].badge}`}>{level.symbol}</span>{level.label}
                    <span className="ml-auto tabular-nums text-[10px] text-white/40">{quizCounts[level.id]}</span>
                  </button>
                ))}
              </span>
              <small className="px-2 pt-1 text-[9px] leading-4 text-white/30">再次选择可移出歌库</small>
            </>}
            <span className="mx-2 my-1 border-t border-white/10" />
            <small className="px-2 pb-1 text-[9px] font-black tracking-[.16em] text-orange-200/45">最新路演 · 路演歌曲</small>
            {latestRoadshow ? (
              <button type="button" disabled={isInLatestRoadshow || Boolean(roadshowBusyId)}
                onClick={(event) => { event.stopPropagation(); void addSongToLatestRoadshowPerformance(song); }}
                className={`flex items-center gap-3 rounded-xl px-3 py-2.5 text-left text-xs font-bold transition ${isInLatestRoadshow ? 'cursor-default bg-orange-300/[.08] text-orange-100/55' : 'text-orange-100 hover:bg-orange-300/10'}`}>
                <span className="grid h-7 w-7 shrink-0 place-items-center rounded-full border border-orange-200/20 bg-orange-300/10">{isInLatestRoadshow ? <Check className="h-3.5 w-3.5" /> : <Plus className="h-3.5 w-3.5" />}</span>
                <span className="min-w-0"><span className="block truncate">{isInLatestRoadshow ? `已加入“${latestRoadshow.title}”` : `加入“${latestRoadshow.title}”`}</span><small className="mt-0.5 block font-normal text-white/30">作为本次准备演唱的歌曲</small></span>
              </button>
            ) : <span className="rounded-xl px-3 py-2 text-[10px] leading-5 text-white/30">尚未创建路演，请先前往私人记录创建。</span>}
            {canManageFeaturedSongs && audienceSongIds !== null && (inAudienceSongs || catalog.songs.some(item => item.id === song.id)) && (
              <>
                <span className="mx-2 my-1 border-t border-white/10" />
                <button type="button" role="menuitemcheckbox" aria-checked={inAudienceSongs} disabled={audienceSaving}
                  onClick={event => {
                    event.stopPropagation();
                    toggleAudienceSong(song);
                  }}
                  className="flex items-center gap-2.5 rounded-xl px-3 py-2.5 text-left text-xs font-bold text-amber-100 hover:bg-amber-300/10 disabled:opacity-45">
                  {inAudienceSongs ? <Check className="h-4 w-4" /> : <Plus className="h-4 w-4" />}
                  {inAudienceSongs ? '从观众点歌移出' : '加入观众点歌'}
                </button>
              </>
            )}
          </span>
        )}
      </span>
    );
  };

  const toggleFeaturedSong = async (song: Song) => {
    if (!songRecordSession || !canManageFeaturedSongs || featuredBusyId) return;
    const previous = featuredSongIds;
    const featured = previous.includes(song.id);
    const next = featured ? previous.filter((songId) => songId !== song.id) : [...previous, song.id];
    setFeaturedSongIds(next);
    setFeaturedBusyId(song.id);
    showSyncMessage('');
    try {
      setFeaturedSongIds(await saveCloudFeaturedSongIds(songRecordSession, next));
    } catch {
      setFeaturedSongIds(previous);
      showSyncMessage('热门歌曲标记未同步，请稍后重试');
    } finally {
      setFeaturedBusyId(null);
    }
  };

  const markingAudience = songMarkerShowcase === 'audience';
  const songMarkerLabel = markingAudience ? '观众选歌' : '热门歌曲';
  const songMarkerEmoji = markingAudience ? '🎵' : '🔥';

  const SongShowcaseControl = ({ song }: { song: Song }) => {
    const marked = (markingAudience ? audienceSongIds : featuredSongIds)?.includes(song.id) ?? false;
    const disabled = markingAudience
      ? audienceSaving || audienceSongIds === null || (!marked && !catalog.songs.some(item => item.id === song.id))
      : Boolean(featuredBusyId);
    const label = marked ? `取消${song.title}的${songMarkerLabel}标记` : `将${song.title}设为${songMarkerLabel}`;
    return (
      <button type="button" aria-pressed={marked} aria-label={label} title={label} disabled={disabled}
        onClick={event => {
          event.stopPropagation();
          if (markingAudience) toggleAudienceSong(song);
          else void toggleFeaturedSong(song);
        }}
        className={`grid h-9 w-9 shrink-0 place-items-center rounded-full border text-base transition active:scale-95 disabled:opacity-45 ${marked ? 'border-amber-300/45 bg-amber-300/15 shadow-[0_0_18px_rgba(251,191,36,.16)]' : 'border-white/10 bg-black/25 grayscale opacity-45 hover:border-amber-200/30 hover:grayscale-0 hover:opacity-100'}`}>
        <span aria-hidden="true">{songMarkerEmoji}</span>
      </button>
    );
  };

  const RequestButton = ({ song }: { song: Song }) => {
    const done = requestedId === song.id;
    return (
      <button type="button" onClick={(event) => { event.stopPropagation(); void requestSong(song); }} disabled={done}
        className={`inline-flex shrink-0 items-center gap-1.5 rounded-full border px-3.5 py-2 text-xs font-bold transition active:scale-95 ${done ? 'border-emerald-300/30 bg-emerald-300/15 text-emerald-100' : 'border-orange-200/25 bg-orange-400/15 text-orange-100 hover:bg-orange-400/25'}`}>
        {done ? <><Check className="h-4 w-4" />已点</> : '点歌'}
      </button>
    );
  };

  const PracticeBadges = ({ song }: { song: Song }) => {
    if (!showPracticeBadges) return null;
    const stats = songPracticeStats.get(song.id);
    const roadshowCount = findSongAppearances(roadshowArchives, { catalogId: song.id, title: song.title, artist: song.artist }, undefined, 'performanceSongs').length;
    if (!stats && roadshowCount === 0) return null;
    return (
      <span className="inline-flex shrink-0 items-center gap-1">
        {stats && <span className="rounded-md bg-white/[0.08] px-1 py-[1px] text-[10px] font-medium text-white/45">{stats.count}次</span>}
        {stats && stats.score !== null && <span className="rounded-md bg-white/[0.08] px-1 py-[1px] text-[10px] font-medium text-white/45">{stats.score}</span>}
        {roadshowCount > 0 && (
          <span title={`本曲已收录于 ${roadshowCount} 场路演`} aria-label={`本曲已收录于 ${roadshowCount} 场路演`} className="inline-flex h-5 min-w-5 items-center justify-center rounded-full border border-white/15 bg-white/[0.08] px-1 text-[10px] font-medium tabular-nums text-white/45">{roadshowCount}</span>
        )}
      </span>
    );
  };

  // Render inline so draft updates preserve the input DOM and active IME composition.
  const renderSongRows = (songs: Song[]) => (
    <div className="grid gap-3 sm:grid-cols-2">
      {songs.map((song, index) => {
        const isDragged = draggedSongId === song.id;
        const dropPlacement = songDropTarget?.songId === song.id ? songDropTarget.placement : null;
        const editDraft = getSongEditDraft(song);
        return (
          <article
            key={song.id}
            onDragOver={songEditMode ? (event) => handleSongDragOver(event, song.id) : undefined}
            onDrop={songEditMode ? (event) => handleSongDrop(event, song.id) : undefined}
            className={`group relative flex min-w-0 items-center justify-between rounded-2xl border bg-black/25 p-2 transition ${songEditMode ? 'gap-1.5 sm:gap-2' : 'gap-3 hover:border-orange-200/25 hover:bg-white/[.045]'} ${isDragged ? 'opacity-40' : ''} ${dropPlacement ? 'border-orange-300/60 bg-orange-300/[.055]' : 'border-white/10'}`}
          >
            {dropPlacement && (
              <span aria-hidden="true" className={`pointer-events-none absolute z-20 rounded-full bg-orange-300 shadow-[0_0_18px_rgba(253,186,116,.8)] ${dropPlacement === 'before' ? '-top-1 left-2 right-2 h-1 sm:-left-1 sm:bottom-2 sm:right-auto sm:top-2 sm:h-auto sm:w-1' : '-bottom-1 left-2 right-2 h-1 sm:-right-1 sm:bottom-2 sm:left-auto sm:top-2 sm:h-auto sm:w-1'}`} />
            )}
            {songEditMode && (
              <span draggable onDragStart={event => handleSongDragStart(event, song.id)} onDragEnd={clearSongDragState} title="拖拽排序"
                className="hidden shrink-0 cursor-grab select-none rounded-md py-3 text-orange-200/55 hover:bg-white/10 active:cursor-grabbing sm:block">
                <GripVertical className="h-5 w-5" aria-hidden="true" />
              </span>
            )}
            {songEditMode ? (
              <div className="min-w-0 flex-1 space-y-1 rounded-xl px-2 py-1.5 text-left">
                <div className="flex min-w-0 items-center gap-2">
                  <input
                    aria-label={`编辑${song.title}歌名`}
                    value={editDraft.title}
                    onChange={(event) => updateSongEditDraft(song, { title: event.target.value })}
                    onBlur={() => commitSongTextEdit(song.id)}
                    onKeyDown={(event) => { if (event.key === 'Enter' && !event.nativeEvent.isComposing && event.nativeEvent.keyCode !== 229) event.currentTarget.blur(); }}
                    className="min-w-0 flex-1 rounded-lg border border-white/10 bg-black/35 px-2.5 py-1.5 text-sm font-bold text-orange-50 outline-none transition placeholder:text-white/25 focus:border-orange-200/45 focus:bg-black/55"
                    placeholder="输入歌名"
                  />
                  <PracticeBadges song={song} />
                </div>
                <input
                  aria-label={`编辑${song.title}说明`}
                  value={editDraft.hotComment}
                  onChange={(event) => updateSongEditDraft(song, { hotComment: event.target.value })}
                  onBlur={() => commitSongTextEdit(song.id)}
                  onKeyDown={(event) => { if (event.key === 'Enter' && !event.nativeEvent.isComposing && event.nativeEvent.keyCode !== 229) event.currentTarget.blur(); }}
                  className="w-full rounded-lg border border-white/10 bg-black/25 px-2.5 py-1.5 text-xs text-white/55 outline-none transition placeholder:text-white/25 focus:border-orange-200/35 focus:bg-black/45 focus:text-white/80"
                  placeholder="输入歌名下方的文字"
                />
              </div>
            ) : (
              <button type="button" onClick={() => openSongDetail(song)} className="min-w-0 flex-1 rounded-xl px-2 py-2 text-left outline-none focus-visible:ring-2 focus-visible:ring-orange-300/50">
                <span className="flex min-w-0 items-center gap-2"><h3 className="truncate font-bold transition group-hover:text-orange-100">{song.title}</h3><PracticeBadges song={song} /></span><p title={song.hotComment} className="mt-1 truncate text-xs text-white/40">{getSongSubtitle(song)}</p>
              </button>
            )}
            {songEditMode ? (
              <span className="grid shrink-0 grid-cols-2 gap-1 lg:flex">
                <button type="button" aria-label={`${song.title}前移`} title="前移" disabled={index === 0} onClick={() => moveVisibleSong(song.id, -1)} className="grid h-8 w-8 place-items-center rounded-full border border-white/10 text-white/55 transition hover:border-orange-200/35 hover:text-orange-100 disabled:cursor-not-allowed disabled:opacity-20"><ChevronLeft className="h-4 w-4" /></button>
                <button type="button" aria-label={`${song.title}后移`} title="后移" disabled={index === songs.length - 1} onClick={() => moveVisibleSong(song.id, 1)} className="grid h-8 w-8 place-items-center rounded-full border border-white/10 text-white/55 transition hover:border-orange-200/35 hover:text-orange-100 disabled:cursor-not-allowed disabled:opacity-20"><ChevronRight className="h-4 w-4" /></button>
                <button type="button" aria-label={`删除${song.title}`} title="删除" onClick={() => handleDeleteSongById(song.id)} className="col-span-2 grid h-8 w-8 place-items-center justify-self-end rounded-full border border-red-300/25 text-red-200/50 transition hover:border-red-300/50 hover:bg-red-300/10 hover:text-red-200">
                  <Trash2 className="h-4 w-4" />
                </button>
              </span>
            ) : (
              canManageFeaturedSongs && <span className="flex shrink-0 items-center gap-2"><QuizLevelControl song={song} /><SongShowcaseControl song={song} /><RequestButton song={song} /></span>
            )}
          </article>
        );
      })}
      {songEditMode && (
        <button type="button" onClick={handleAddSong} className="inline-flex items-center justify-center gap-2 rounded-2xl border border-dashed border-white/15 bg-black/20 p-3 text-xs font-bold text-white/45 transition hover:border-rose-200/30 hover:bg-rose-300/10 hover:text-rose-100">
          <Plus className="h-4 w-4" />新增歌曲
        </button>
      )}
    </div>
  );

  const sectionTitle = activeSection === 'quiz' ? '听歌识曲' : activeSection === 'audience' ? AUDIENCE_DIRECTION.label : HUB_DIRECTIONS.find((item) => item.id === activeSection)?.label;
  const personalBoardNoun = { practice: '练习', chorus: '合唱', strum: '狂扫', stool: '板凳', recording: '录音', falsetto: '假音', highlight: '佳片' }[personalRankingBoard];
  const personalBoardLabel = `${personalBoardNoun}榜`;
  const rankingHeading = visibleRankingView === 'requests'
    ? '点歌榜'
    : visibleRankingView === 'personal'
      ? personalRankingArtist ? `${personalRankingArtist} · ${personalBoardLabel}` : personalBoardLabel
      : '猜歌榜';
  const detailBackLabel = selectedSong
    ? activeSection === 'ranking'
      ? rankingHeading
      : activeSection === 'playlists' ? '热门歌曲'
        : activeSection === 'audience' ? '观众点歌'
        : activeSection === 'quiz' ? '听歌识曲'
          : activeSection === 'roadshows' ? '我的档案'
          : activeSection === 'artists' && selectedArtist ? selectedArtist : '点歌台'
    : '';
  const popularImmersive = activeSection === 'playlists' && !selectedSong;
  const audienceVisible = activeSection === 'audience' && !selectedSong;
  const otherShowcase = songShowcase === 'playlists' ? 'audience' : 'playlists';
  const otherShowcaseLabel = otherShowcase === 'audience' ? '观众点歌' : '热门歌曲';
  const showBackButton = canReturnToUniverse || activeSection !== null || Boolean(selectedSong || tagDirectoryOpen || inquiriesOpen);

  const closeListeningGame = () => {
    const url = new URL(window.location.href);
    url.searchParams.delete('game');
    window.history.replaceState(null, '', `${url.pathname}${url.search}${url.hash}`);
    setActiveSection(canManageFeaturedSongs ? 'quiz' : null);
    setGameOpen(false);
  };

  // 裁剪试听随点歌台保留，切换歌曲和列表时保持同一个编辑器。
  const recordingTrimOverlay = activeRecordingTrim && (() => {
    const { key, target, minimized, initialMarkers } = activeRecordingTrim;
    const { recording, buffer, markerTime, position } = target;
    return <>
      <AudioTrimDialog
        key={key}
        ref={trimDialogRef}
        recordingTitle={recording.title}
        buffer={buffer}
        initialStart={recording.clipStart}
        initialEnd={recording.clipEnd}
        initialCuts={recording.cuts}
        initialGain={recording.gain}
        initialMarkers={initialMarkers}
        initialMarkerTime={markerTime}
        initialPosition={position}
        initialScore={recording.score}
        noteStorageKey={recordingNoteKey(songRecordSession?.alias, recording.id)}
        onScoreChange={score => recordingsRef.current?.rateRecording(recording.id, score) ?? false}
        onOpenRecordingBoard={openRecordingRanking}
        minimized={minimized}
        onMinimize={() => setActiveRecordingTrim({ ...activeRecordingTrim, minimized: true })}
        onPlay={() => recordingsRef.current?.stopPlayback()}
        onCancel={() => setActiveRecordingTrim(null)}
        onSave={clip => recordingsRef.current?.saveTrim(target, clip) ?? false}
      />
      {minimized && createPortal(
        <button type="button" onClick={restoreRecordingTrim} className="fixed bottom-5 right-5 z-[85] inline-flex h-11 items-center gap-2 rounded-full border border-orange-200/30 bg-[#211814] px-4 text-sm font-bold text-orange-100 shadow-lg hover:bg-[#33221a]">
          <Scissors aria-hidden="true" className="h-4 w-4" />返回录音
        </button>,
        document.body,
      )}
    </>;
  })();

  const stationPage = gameOpen ? (
    <>
      {loginDialogOpen && <SongRequestEntryDialog
        onClose={() => setLoginDialogOpen(false)}
        onGuest={() => setLoginDialogOpen(false)}
        onAuthenticated={() => setLoginDialogOpen(false)}
      />}
      <ListeningGamePage
        session={songRecordSession}
        manager={canManageFeaturedSongs}
        songs={catalogSongs}
        assignments={quizAssignments}
        initialRoomId={new URL(window.location.href).searchParams.get('game')}
        onLogin={() => setLoginDialogOpen(true)}
        onBack={closeListeningGame}
      />
    </>
  ) : (
    <main className={`relative z-20 min-h-screen text-white ${popularImmersive ? 'h-screen overflow-hidden bg-transparent' : 'overflow-y-auto bg-[radial-gradient(circle_at_15%_0%,rgba(249,115,22,.14),transparent_30%),radial-gradient(circle_at_88%_18%,rgba(124,58,237,.12),transparent_28%)] px-4 py-5 sm:px-7 lg:px-10 lg:py-8'}`}>
      <div className="pointer-events-none fixed inset-0 opacity-[.16] [background-image:linear-gradient(rgba(255,255,255,.035)_1px,transparent_1px),linear-gradient(90deg,rgba(255,255,255,.035)_1px,transparent_1px)] [background-size:42px_42px]" />
      {loginDialogOpen && (
        <SongRequestEntryDialog
          onClose={() => setLoginDialogOpen(false)}
          onGuest={() => setLoginDialogOpen(false)}
          onAuthenticated={() => setLoginDialogOpen(false)}
        />
      )}
      {tagsArtist && <ArtistTagsDialog key={tagsArtist} artist={tagsArtist} session={songRecordSession} onClose={() => setTagsArtist(null)} />}
      {(audienceVisible || (popularImmersive && !barrageMode)) && (
        <header className="pointer-events-none fixed inset-x-0 top-0 z-30 flex items-start justify-between p-4 pr-16 sm:p-6 sm:pr-20">
          <button type="button" onClick={goBack} className="pointer-events-auto inline-flex h-11 items-center gap-2 rounded-xl border border-white/10 bg-black/45 px-4 text-sm font-semibold text-white/75 shadow-2xl backdrop-blur-xl transition hover:bg-white/15 hover:text-white">
            <ArrowLeft className="h-4 w-4" /> 点歌台
          </button>
          <div className="absolute left-1/2 top-4 -translate-x-1/2 whitespace-nowrap text-center sm:top-6">
            <div className="h-[13.5px] sm:h-[15px]">
              {popularImmersive && <p className="text-[9px] font-black tracking-[0.3em] text-violet-200/45 sm:text-[10px]">JIEYOU · HOT SONGS</p>}
            </div>
            <h1 id="song-showcase-title" className="mt-1 font-serif text-2xl font-black tracking-[-0.03em] text-white sm:text-4xl">{audienceVisible ? '观众点歌' : '✨ 热门歌曲 ✨'}</h1>
          </div>
        </header>
      )}
      {(popularImmersive || audienceVisible) && !songAssistantOpen && (
        <button type="button" aria-label="打开歌曲助手" onClick={() => { (window as any).playClickSound?.(); setSongAssistantOpen(true); }} className="fixed right-4 top-4 z-40 bg-transparent text-3xl drop-shadow-[0_0_14px_rgba(251,191,36,.35)]">
          <span role="img" aria-label="cat" className="breath-slow inline-block transition-transform duration-200 hover:scale-125 hover:rotate-12">🐱</span>
        </button>
      )}
      {songAssistantOpen && (
        <SongAssistant
          audience={audienceVisible}
          query={query}
          displayMode={songDisplayMode}
          barrageMode={barrageMode}
          intimateMode={intimateMode}
          fillMode={fillMode}
          onQueryChange={(value) => { setQuery(value); setActiveSection('playlists'); setSelectedArtist(null); setSelectedSong(null); }}
          onResetSearch={() => setQuery('')}
          onDisplayModeChange={(mode) => { setSongDisplayMode(mode); setActiveSection('playlists'); setSelectedArtist(null); setSelectedSong(null); }}
          onBarrageModeChange={(enabled) => setBarragePreferences((current) => setBarragePreference(current, 'immersive', enabled))}
          onIntimateModeChange={(enabled) => setBarragePreferences((current) => setBarragePreference(current, 'intimate', enabled))}
          onFillModeChange={(enabled) => setBarragePreferences((current) => setBarragePreference(current, 'fill', enabled))}
          onShowPopular={() => openSongShowcase('playlists')}
          onSwitchShowcase={() => openSongShowcase(audienceVisible ? 'playlists' : 'audience')}
          onShuffleAudience={audienceVisible && (audienceSongs?.length ?? 0) > 1 ? shuffleAudienceSongs : undefined}
          audienceSongFilter={audienceSongFilter}
          onToggleAudienceSongFilter={toggleAudienceSongFilter}
          onManageAudience={audienceVisible && canManageFeaturedSongs && audienceSongIds !== null
            ? () => { setSongAssistantOpen(false); setAudienceEditorOpen(true); } : undefined}
          onClose={() => setSongAssistantOpen(false)}
        />
      )}
      {popularImmersive ? (
        <section data-popular-immersive className="fixed inset-0 z-10 overflow-hidden bg-transparent">
          <PopularSongBarrage songs={barrageSongs} intimate={intimateMode} fill={fillMode} onSelectSong={setPopularActionSong} immersive />
          {!barrageMode && (
            <p className="pointer-events-none fixed bottom-5 left-1/2 z-30 -translate-x-1/2 whitespace-nowrap text-[11px] text-white/35">{barrageSongs.length} 首 · 点击歌名查看详情</p>
          )}
        </section>
      ) : (
      <div className="relative mx-auto w-full max-w-6xl">
        {!audienceVisible && <header className="mb-8 flex items-center justify-between gap-4">
          {showBackButton && <button type="button" onClick={goBack} className="inline-flex h-11 items-center gap-2 rounded-full border border-white/10 bg-black/35 px-4 text-sm font-semibold text-white/70 backdrop-blur-xl transition hover:text-white">
            <ArrowLeft className="h-4 w-4" /> {tagDirectoryOpen || inquiriesOpen ? '返回' : selectedSong ? detailBackLabel : activeSection === null ? '宇宙' : selectedArtist ? sectionTitle : '点歌台'}
          </button>}
          <div className="relative z-50 ml-auto">
            {accountMenuOpen && <button type="button" aria-label="关闭账户菜单" className="fixed inset-0 z-40 cursor-default bg-transparent" onClick={() => setAccountMenuOpen(false)} />}
            <button
              type="button"
              aria-label={songRecordSession ? `打开账户菜单，当前账号 ${maskSongRecordAccount(songRecordSession.alias)}` : '打开账户菜单，当前为游客浏览'}
              aria-expanded={accountMenuOpen}
              onClick={() => setAccountMenuOpen((open) => !open)}
              className="relative z-50 grid h-11 w-11 place-items-center bg-transparent text-white/80 transition hover:text-orange-100"
            >
              <Menu className="h-6 w-6" />
            </button>
            {accountMenuOpen && (
              <div className="absolute right-0 top-full z-50 mt-3 w-56 overflow-hidden rounded-[1.35rem] border border-orange-200/15 bg-[#fbf7ef]/95 text-slate-900 shadow-[0_26px_80px_rgba(0,0,0,0.45)] backdrop-blur-2xl">
                <div className="px-5 py-4">
                  <p className="flex items-center gap-2 text-xs font-bold text-slate-500"><UserRound className="h-3.5 w-3.5" />当前账号</p>
                  <p className="mt-2 break-all text-base font-black tracking-tight text-slate-950">{songRecordSession?.alias ?? '游客浏览'}</p>
                </div>
                {songRecordSession && <div className={`grid border-t border-slate-900/10 p-1.5 ${canManageFeaturedSongs ? 'grid-cols-2' : 'grid-cols-1'}`}>
                  <button
                    type="button"
                    aria-pressed={practiceMode}
                    onClick={() => {
                      setPracticeMode(!practiceMode);
                      setAccountMenuOpen(false);
                      toast.info(practiceMode ? '练习模式已关闭' : `练习模式已开启，前台停留满 ${PRACTICE_STAY_MINUTES} 分钟会自动记录`);
                    }}
                    className={`flex min-w-0 items-center gap-2 whitespace-nowrap rounded-lg px-2.5 py-3 text-left text-sm font-bold transition ${practiceMode ? 'bg-orange-100 text-orange-800' : 'text-slate-700 hover:bg-orange-100/80 hover:text-orange-700'}`}
                  >
                    <Guitar className={`h-4 w-4 shrink-0 ${practiceMode ? 'text-orange-700' : 'text-amber-600'}`} />练习模式
                  </button>
                  {canManageFeaturedSongs && <>
                  <button
                    type="button"
                    onClick={openCardDrawProject}
                    title="打开抽卡网站"
                    className="flex items-center gap-2 rounded-lg px-2.5 py-3 text-left text-sm font-bold text-slate-700 transition hover:bg-orange-100/80 hover:text-orange-700"
                  >
                    <Sparkles className="h-4 w-4 text-emerald-600" />抽卡
                  </button>
                  <button type="button" onClick={() => { setAccountMenuOpen(false); setInquiriesOpen(false); setTagDirectoryOpen(true); window.scrollTo(0, 0); }} className="flex items-center gap-2 rounded-lg px-2.5 py-3 text-left text-sm font-bold text-slate-700 transition hover:bg-orange-100/80 hover:text-orange-700">
                    <Tag className="h-4 w-4 text-amber-600" />标签
                  </button>
                  <button type="button" onClick={() => { setAccountMenuOpen(false); setInquiriesOpen(true); window.scrollTo(0, 0); }} className="flex items-center gap-2 rounded-lg px-2.5 py-3 text-left text-sm font-bold text-slate-700 transition hover:bg-orange-100/80 hover:text-orange-700"><MessageCircle className="h-4 w-4 text-sky-600" />请教</button>
                  </>}
                </div>}
                <div className="border-t border-slate-900/10 py-1.5">
                  {songRecordSession ? <button
                    type="button"
                    onClick={logoutSongRecordSession}
                    className="flex w-full items-center gap-3 px-5 py-3 text-left text-sm font-bold text-red-500 transition hover:bg-red-50"
                  >
                    <LogOut className="h-4 w-4" />退出登录
                  </button> : <button
                    type="button"
                    onClick={() => { setAccountMenuOpen(false); setLoginDialogOpen(true); }}
                    className="flex w-full items-center gap-3 px-5 py-3 text-left text-sm font-bold text-orange-700 transition hover:bg-orange-100/80"
                  >
                    <LogIn className="h-4 w-4" />登录账号
                  </button>}
                </div>
              </div>
            )}
          </div>
        </header>}

        {inquiriesOpen && canManageFeaturedSongs && songRecordSession ? <InquiryPage session={songRecordSession} /> : tagDirectoryOpen && canManageFeaturedSongs ? <TagDirectory songs={catalogSongs} session={songRecordSession} /> : selectedSong ? (
          <SongDetailPanel
            key={selectedSong.id}
            song={selectedSong}
            records={songRecords}
            roadshows={roadshowArchives}
            session={songRecordSession}
            syncStatus={recordSyncStatus}
            quizLevel={quizAssignments[selectedSong.id]}
            quizCounts={quizCounts}
            canManageQuiz={canManageFeaturedSongs}
            quizBusy={quizBusyId === selectedSong.id}
            score={songScores.find((score) => score.songId === selectedSong.id) ?? null}
            scoreBusy={scoreBusy}
            scoreSyncStatus={scoreSyncStatus}
            onQuizLevelChange={(level) => void updateQuizLevel(selectedSong, level)}
            onRecordsChange={commitSongRecords}
            onAddPracticeDay={() => { void addSongToPracticeCalendar(selectedSong, 'manual'); }}
            onScoreChange={commitSongScore}
            onOpenPrivateSpace={openPrivateSpace}
            onOpenPracticeRanking={() => {
              setPracticeRankingReturnSongId(selectedSong.id);
              setRecordingRankingReturn(null);
              setSelectedSong(null);
              setSelectedArtist(null);
              setPersonalRankingArtist(null);
              setRankingView('personal');
              setActiveSection('ranking');
              window.scrollTo({ top: 0, behavior: 'auto' });
            }}
            initialRecordingTarget={recordingTrimTarget ?? undefined}
            recordingsRef={recordingsRef}
            showScoreInitially={activeRecordingTrim?.song.id === selectedSong.id}
            onOpenTrim={(target, replace) => openRecordingTrim(selectedSong, target, replace)}
            onResumeTrim={resumeRecordingTrim}
            onStartRecordingPlayback={() => trimDialogRef.current?.stopPlayback()}
            roadshowSingState={{ roadshowSingCounts, roadshowSingCountsByLocation }}
            roadshowSingCountsReady={roadshowSingCountsReady}
            onRoadshowRecorded={(state) => { ++roadshowSingSyncVersionRef.current; applyRoadshowSingState(state); }}
          />
        ) : audienceVisible ? (
          <AudienceSongBoard
            songs={displayedAudienceSongs}
            taggedSongIds={audienceTaggedSongIds}
            start={audienceSongOffset}
            loadFailed={audienceLoadFailed}
            canManage={canManageFeaturedSongs}
            filterLabel={audienceSongFilter ? AUDIENCE_SONG_TAGS[audienceSongFilter].label : undefined}
            onRetry={() => setAudienceLoadAttempt(attempt => attempt + 1)}
            onManage={() => setAudienceEditorOpen(true)}
            onChangeBatch={goToAudienceBatch}
            onSelect={setPopularActionSong}
          />
        ) : activeSection === null ? (
          <>
            <section className="mx-auto max-w-3xl py-5 text-center sm:py-10">
              <span className="inline-flex items-center gap-2 text-xs font-black tracking-[0.25em] text-orange-300"><Guitar className="h-4 w-4" /> LIVE SONGBOOK</span>
              <h1 className="mt-4 font-serif text-5xl font-black tracking-[-0.05em] sm:text-7xl">点歌台</h1>
              <p className="mx-auto mt-4 max-w-xl text-sm leading-7 text-white/45">选一个方向，再慢慢找你想听的歌。</p>
            </section>
            <nav className="mx-auto mt-5 grid max-w-4xl gap-4 sm:grid-cols-2" aria-label="点歌台功能">
              {HUB_DIRECTIONS.map(direction => {
                const sharedSlot = direction.id === 'playlists';
                const { id, label, eyebrow, description, icon: Icon, tone } = sharedSlot && songShowcase === 'audience' ? AUDIENCE_DIRECTION : direction;
                return (
                  <div key={direction.id} className="relative">
                    <button type="button" onClick={() => {
                      if (sharedSlot) { openSongShowcase(songShowcase); return; }
                      if (id === 'ranking') {
                        setRankingView('personal');
                        setPersonalRankingBoard('chorus');
                        setPersonalRankingArtist(null);
                        setPracticeRankingReturnSongId(null);
                        setRecordingRankingReturn(null);
                        setPersonalRankingPage(1);
                        setPersonalRankingSelectMode(false);
                        setSelectedPersonalRankingSongIds([]);
                      }
                      setActiveSection(id);
                    }}
                      className={`group h-full min-h-48 w-full rounded-[2rem] border border-white/10 bg-gradient-to-br ${tone} p-7 text-left backdrop-blur-xl transition duration-300 hover:-translate-y-1 hover:border-white/25 sm:min-h-56 sm:p-9`}>
                      <div className="flex items-start justify-between"><span className="grid h-14 w-14 place-items-center rounded-2xl border border-white/15 bg-black/20"><Icon className="h-7 w-7" /></span>{!sharedSlot && <ChevronRight className="h-5 w-5 text-white/25 transition group-hover:translate-x-1 group-hover:text-white/70" />}</div>
                      <p className="mt-8 text-[10px] font-black tracking-[0.28em] text-white/35">{eyebrow}</p>
                      <h2 className="mt-1 font-serif text-3xl font-black">{label}</h2>
                      <p className="mt-2 text-sm text-white/45">{description}</p>
                    </button>
                    {sharedSlot && <button type="button" aria-label={`切换到${otherShowcaseLabel}`} onClick={() => setSongShowcase(otherShowcase)}
                      className="absolute right-7 top-7 inline-flex min-h-10 items-center gap-2 rounded-full border border-white/15 bg-black/25 px-3 text-xs font-bold text-white/75 transition hover:border-white/35 hover:bg-white/10 hover:text-white sm:right-9 sm:top-9">
                      <ArrowLeftRight aria-hidden="true" className="h-3.5 w-3.5" />{otherShowcaseLabel}
                    </button>}
                  </div>
                );
              })}
              <button type="button" onClick={() => setActiveSection('quiz')}
                className="group relative min-h-36 overflow-hidden rounded-[2rem] border border-sky-200/15 bg-[radial-gradient(circle_at_12%_50%,rgba(56,189,248,.18),transparent_32%),linear-gradient(105deg,rgba(14,116,144,.16),rgba(88,28,135,.10),rgba(159,18,57,.10))] p-7 text-left backdrop-blur-xl transition duration-300 hover:-translate-y-1 hover:border-sky-100/30 sm:col-span-2 sm:p-8">
                <div className="relative flex flex-col gap-6 sm:flex-row sm:items-center">
                  <span className="grid h-14 w-14 shrink-0 place-items-center rounded-2xl border border-sky-100/20 bg-black/25 text-sky-100"><Disc3 className="h-7 w-7 transition duration-500 group-hover:rotate-180" /></span>
                  <span className="min-w-0 flex-1">
                    <span className="block text-[10px] font-black tracking-[0.28em] text-sky-100/45">QUIZ LIBRARY</span>
                    <h2 className="mt-1 font-serif text-3xl font-black">听歌识曲</h2>
                    <span className="mt-2 block text-sm text-white/45">四档题库 · 已采购 {quizCounts.total} 首</span>
                  </span>
                  <span className="flex flex-wrap gap-2 sm:justify-end">
                    {QUIZ_LEVELS.map((level) => <span key={level.id} className={`rounded-full border px-3 py-1.5 text-[10px] font-black ${QUIZ_LEVEL_STYLES[level.id].badge}`}>{level.symbol} {quizCounts[level.id]}</span>)}
                  </span>
                  <ChevronRight className="absolute right-0 top-0 h-5 w-5 text-white/25 transition group-hover:translate-x-1 group-hover:text-white/70" />
                </div>
              </button>
            </nav>
          </>
        ) : (
          <section>
            {activeSection !== 'roadshows' && (
            <div className="mb-7 flex items-end justify-between gap-4">
              <div><p className="text-[10px] font-black tracking-[0.28em] text-orange-300/65">SONG REQUEST</p>
                <div className="flex items-end gap-3">
                  <h1 className="mt-1 font-serif text-4xl font-black sm:text-5xl">{selectedArtist || (activeSection === 'ranking' ? rankingHeading : sectionTitle)}</h1>
                  {selectedArtist && <button type="button" aria-label={`查看${selectedArtist}的歌手标签`} title="歌手标签" onClick={() => setTagsArtist(selectedArtist)} className="mb-0.5 grid h-9 w-9 shrink-0 place-items-center rounded-full border border-orange-200/20 bg-orange-300/5 text-orange-200/65 transition hover:bg-orange-300/15 hover:text-orange-100"><Tag className="h-4 w-4" /></button>}
                </div>
              </div>
              {activeSection === 'ranking' && !nonOwnerSession && (
                <div role="tablist" aria-label="排行榜切换" className="flex shrink-0 gap-1 rounded-full border border-white/10 bg-black/35 p-1">
                  <button type="button" aria-label="切换到点歌榜" aria-pressed={rankingView === 'requests'} onClick={() => setRankingView('requests')}
                    className={`grid h-10 w-10 place-items-center rounded-full transition ${rankingView === 'requests' ? 'bg-orange-300 text-black' : 'text-white/45 hover:text-white'}`}>
                    <Trophy className="h-4 w-4" />
                  </button>
                  <button type="button" aria-label="切换到练习榜" aria-pressed={rankingView === 'personal'} onClick={() => setRankingView('personal')}
                    className={`grid h-10 w-10 place-items-center rounded-full transition ${rankingView === 'personal' ? 'bg-orange-300 text-black' : 'text-white/45 hover:text-white'}`}>
                    <Target className="h-4 w-4" />
                  </button>
                  <button type="button" aria-label="切换到猜歌榜" aria-pressed={rankingView === 'quiz'} onClick={() => setRankingView('quiz')}
                    className={`grid h-10 w-10 place-items-center rounded-full transition ${rankingView === 'quiz' ? 'bg-orange-300 text-black' : 'text-white/45 hover:text-white'}`}>
                    <Disc3 className="h-4 w-4" />
                  </button>
                </div>
              )}
              {activeSection === 'quiz' && (
                <div className="flex shrink-0 flex-wrap items-center gap-2">
                <button type="button" onClick={() => { void replaceLatestRoadshowQuizBatch(); }} disabled={Boolean(roadshowBusyId)}
                  title="替换最新路演的普通识曲题目（简单6 · 常规10 · 较难10 · 很难4）" aria-label="一键选歌，替换最新路演的普通识曲题目"
                  className="inline-flex shrink-0 items-center gap-2 rounded-full border border-sky-200/25 bg-sky-300/10 px-4 py-2.5 text-xs font-black text-sky-100 shadow-[0_10px_30px_rgba(56,189,248,.08)] transition hover:border-sky-100/45 hover:bg-sky-300/20 disabled:cursor-wait disabled:opacity-45">
                  <Sparkles className="h-4 w-4" />{roadshowBusyId === 'quiz-batch' ? '选取中' : '一键选歌'}
                </button>
                <button type="button" onClick={() => setGameOpen(true)} className="inline-flex shrink-0 items-center gap-2 rounded-full border border-orange-200/30 bg-orange-200/10 px-4 py-2.5 text-xs font-black text-orange-100 transition hover:border-orange-100/50 hover:bg-orange-200/20">
                  <Play className="h-4 w-4" />开始游戏
                </button>
                </div>
              )}
            </div>
            )}

            {activeSection === 'ranking' && (
              <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_22rem]">
                <div data-request-ranking-panel className="relative flex h-[calc(100svh-14rem)] min-h-[28rem] flex-col overflow-hidden rounded-[1.75rem] border border-white/10 bg-black/35 p-5 sm:p-7">
                  {visibleRankingView === 'requests' ? (
                    <div className="flex min-h-0 flex-1 flex-col gap-4">
                      {requestVoteView === 'pending' ? (
                        displayRanking.length ? <>
                          <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain pr-2">
                            <ol className="space-y-3">{displayRanking.map(({ song, count, requesters }, index) => (
                              <li key={song.id} className="flex items-center gap-4 rounded-2xl border border-white/10 bg-white/[.035] p-4">
                                <span className={`grid h-10 w-10 shrink-0 place-items-center rounded-full font-serif font-black ${RANKING_MEDAL_CLASSES[getRankingMedalTone(index, 3)]}`}>{index + 1}</span>
                                 <button type="button" onClick={() => openSongDetail(song)} className="min-w-0 flex-1 text-left">
                                   <p className="truncate font-bold hover:text-orange-100">{song.title}</p>
                                  <p className="truncate text-xs text-white/40">
                                    <span>{song.artist}</span>
                                    {requesters.length > 0 && <span className="ml-2 font-semibold text-orange-100/55">点歌：{requesters.join('、')}</span>}
                                  </p>
                                 </button>
                                {(() => {
                                  const included = latestRoadshow && prepareLatestRoadshowPerformanceSong([latestRoadshow], song).kind === 'duplicate';
                                  return <div className="flex shrink-0 flex-col items-center gap-1.5" title={latestRoadshow ? `最新路演：${latestRoadshow.title} · ${latestRoadshow.date} · 路演歌曲` : undefined}>
                                    <span className={`text-[10px] font-bold ${included ? 'text-emerald-200/80' : 'text-white/35'}`}>{!songRecordSession ? '解锁后查看' : !latestRoadshow ? '暂无路演数据' : included ? '已加入最新路演' : '未加入最新路演'}</span>
                                    {!included && <button type="button" disabled={!songRecordSession || !latestRoadshow || Boolean(roadshowBusyId)} onClick={() => void addSongToLatestRoadshowPerformance(song)} aria-label={`将${song.title}加入最新路演`} className="inline-flex items-center gap-1 rounded-full border border-orange-200/25 bg-orange-300/10 px-2.5 py-1 text-[10px] font-black text-orange-100 transition hover:bg-orange-300/20 disabled:cursor-not-allowed disabled:opacity-30"><Plus className="h-3 w-3" />{roadshowBusyId === song.id ? '加入中…' : '加入'}</button>}
                                  </div>;
                                })()}
                                {(() => {
                                  const sungCount = requestSungCounts[song.id] ?? 0;
                                  return <div className="flex shrink-0 items-center gap-1.5">
                                    <button type="button" aria-label={`${song.title}点歌已唱次数减1`} title="撤回1次点歌已唱" disabled={!canManageFeaturedSongs || sungCount <= 0} onClick={() => void adjustRequestSungCount(song.id, -1)} className="grid h-7 w-7 place-items-center rounded-full border border-orange-200/20 bg-orange-300/10 text-sm font-bold text-orange-200 transition enabled:hover:bg-orange-300/20 disabled:cursor-default disabled:opacity-25">−</button>
                                    <button type="button" aria-label={`${song.title}点歌已唱次数加1`} disabled={!canManageFeaturedSongs} onClick={() => void adjustRequestSungCount(song.id)} title="把这首游客已点歌曲记入点歌已唱" className="shrink-0 rounded-xl border border-orange-200/20 bg-orange-300/10 px-3 py-1.5 text-xs font-black text-orange-200 transition hover:bg-orange-300/20 hover:text-orange-100 disabled:cursor-not-allowed disabled:opacity-35">已唱{sungCount}次</button>
                                  </div>;
                                })()}
                              </li>
                            ))}</ol>
                          </div>
                          {canManageFeaturedSongs && displayRanking.length > 0 && (
                            <div className="flex shrink-0 justify-center pt-4">
                              <button type="button" disabled={finishingVotes || clearingVotes} onClick={() => void finishAllRequestedSongs()} className="inline-flex items-center justify-center gap-2 rounded-full border border-orange-200/35 bg-orange-300 px-7 py-3 text-sm font-black text-black transition hover:bg-orange-200 disabled:cursor-wait disabled:opacity-55">
                                <Check className="h-4 w-4" /><span>唱完</span>{finishingVotes && <small className="font-normal">处理中…</small>}
                              </button>
                            </div>
                          )}
                        </> : <div className="grid min-h-64 place-items-center text-center text-white/40"><div><Trophy className="mx-auto h-9 w-9 opacity-40" /><p className="mt-3">还没有待唱歌曲</p><p className="mx-auto mt-2 max-w-52 text-xs leading-5 text-white/25">{rankingLocation === '总榜' ? '刚点过歌却看不到？可尝试切换上方其他地点查看，或确认点歌时页面右上角提示。' : `当前「${rankingLocation}」暂无待唱歌曲，可切回"总榜"查看全部点歌。`}</p></div></div>
                      ) : sungRankingMode === 'artists' ? (
                        sungArtistRanking.length ? <div className={sungArtistRanking.length > REQUEST_RANKING_SCROLL_THRESHOLD ? 'max-h-[42rem] overflow-y-auto overscroll-contain pr-2' : ''}><ol className="space-y-3">{sungArtistRanking.map(({ artist, count, songCount }, index) => (
                          <li key={artist} className="flex items-center gap-4 rounded-2xl border border-white/10 bg-white/[.035] p-4">
                            <span className={`grid h-10 w-10 shrink-0 place-items-center rounded-full font-serif font-black ${RANKING_MEDAL_CLASSES[getRankingMedalTone(index, 3)]}`}>{index + 1}</span>
                            <span className="min-w-0 flex-1"><strong className="block truncate font-bold">{artist}</strong><small className="block truncate text-xs text-white/40">{songCount} 首歌进入{sungStatsSource === 'roadshow' ? '路演演唱' : '点歌已唱'}</small></span>
                            <strong className="font-serif text-xl text-orange-200">{count}<small className="ml-1 font-sans text-[10px] font-normal text-white/30">次</small></strong>
                          </li>
                        ))}</ol></div> : <div className="grid min-h-64 place-items-center text-center text-white/40"><div><Mic2 className="mx-auto h-9 w-9 opacity-40" /><p className="mt-3">{sungStatsSource === 'roadshow' ? '还没有路演演唱歌手记录' : '还没有点歌已唱歌手记录'}</p></div></div>
                      ) : (
                        sungSongRanking.length ? <div className={sungSongRanking.length > REQUEST_RANKING_SCROLL_THRESHOLD ? 'max-h-[42rem] overflow-y-auto overscroll-contain pr-2' : ''}><ol className="space-y-3">{sungSongRanking.map(({ song, count }, index) => (
                          <li key={song.id} className="flex items-center gap-4 rounded-2xl border border-white/10 bg-white/[.035] p-4">
                            <span className={`grid h-10 w-10 shrink-0 place-items-center rounded-full font-serif font-black ${RANKING_MEDAL_CLASSES[getRankingMedalTone(index, 3)]}`}>{index + 1}</span>
                            <button type="button" onClick={() => openSongDetail(song)} className="min-w-0 flex-1 text-left"><p className="truncate font-bold hover:text-orange-100">{song.title}</p><p className="truncate text-xs text-white/40">{song.artist}</p></button>
                            <strong className="font-serif text-xl text-orange-200">{count}<small className="ml-1 font-sans text-[10px] font-normal text-white/30">次</small></strong>
                          </li>
                        ))}</ol></div> : <div className="grid min-h-64 place-items-center text-center text-white/40"><div><Trophy className="mx-auto h-9 w-9 opacity-40" /><p className="mt-3">{sungStatsSource === 'roadshow' ? '还没有路演演唱歌曲记录' : '还没有点歌已唱歌曲记录'}</p></div></div>
                      )}
                    </div>
                  ) : visibleRankingView === 'personal' ? (
                    <>
                      {visiblePersonalRanking.length ? (
                      <ol
                        key={`practice-ranking-${personalRankingBoard}-${personalRankingMode}-${personalRankingRecordingsOnly}-${revivalFilterActive}-${paginatedPersonalRanking.page}`}
                        tabIndex={canScrollPersonalRanking ? 0 : undefined}
                        aria-label={canScrollPersonalRanking ? `${personalRankingArtist ?? '总榜'}${personalBoardLabel}${personalRankingBoard !== 'practice' ? `按${personalBoardNoun}指数` : personalRankingReversed ? '倒序' : '按匹配指数'}排行，可上下滚动` : undefined}
                        className={`space-y-3 ${canScrollPersonalRanking ? 'min-h-0 max-h-[42rem] overflow-y-auto overscroll-contain pr-2' : ''}`}
                      >{paginatedPersonalRanking.items.map(({ song, score, chorusScore, strumScore, strumBpm, stoolScore, practiceCount, recordingScore, recordingCount, recordingScores, segmentScores, originalRank }) => {
                      const quality = getMatchQuality(Math.round(score));
                      const chorusQuality = chorusScore ? getMatchQuality(chorusScore) : null;
                      const strumQuality = strumScore ? getMatchQuality(strumScore) : null;
                      const stoolQuality = stoolScore ? getMatchQuality(stoolScore) : null;
                      const recordingQuality = recordingScore ? getMatchQuality(recordingScore) : null;
                      const isInLatestRoadshow = Boolean(latestRoadshow && prepareLatestRoadshowPerformanceSong([latestRoadshow], song).kind === 'duplicate');
                      const isSelectedForRoadshow = selectedPersonalRankingSongIds.includes(song.id);
                      const segmentExpanded = expandedSegmentSongId === song.id;
                      const segmentDetailsId = `segment-ratings-${encodeURIComponent(song.id)}`;
                      return (
                        <li key={song.id} className={`flex items-center gap-4 rounded-2xl border p-4 transition ${segmentScores ? 'flex-wrap' : ''} ${isSelectedForRoadshow ? 'border-orange-200/45 bg-orange-300/[.08] shadow-[0_0_18px_rgba(253,186,116,.08)]' : 'border-white/10 bg-white/[.035]'}`}>
                          <span className={`grid h-10 w-10 shrink-0 place-items-center rounded-full font-serif font-black ${RANKING_MEDAL_CLASSES[getRankingMedalTone(originalRank - 1, personalRankingPodiumSize)]}`}>{originalRank}</span>
                          <button type="button" disabled={!canOpenPracticeDetails} onClick={() => openPracticeSongDetail(song)} title={canOpenPracticeDetails ? '查看我的私人练习档案' : '登录本人私有空间后可查看详情'} className={`min-w-0 flex-1 text-left ${canOpenPracticeDetails ? '' : 'cursor-default'}`}>
                            <span className="flex min-w-0 items-center gap-2">
                              <strong className={`min-w-0 truncate font-bold ${canOpenPracticeDetails ? 'hover:text-orange-100' : ''}`}>{song.title}</strong>
                              {songRecordSession && uploadedRecordingSongIds.has(song.id) && (
                                <span role="img" aria-label="已上传录音" title="已上传录音" className="grid h-5 w-5 shrink-0 place-items-center rounded-full border border-amber-200/20 bg-amber-300/10 text-amber-200">
                                  <Mic2 aria-hidden="true" className="h-3 w-3" />
                                </span>
                              )}
                            </span>
                            <span className="block truncate text-xs text-white/40">{segmentScores
                              ? `${song.artist} · ${segmentScores.length} 条评价`
                              : canOpenPracticeDetails
                              ? personalRankingBoard === 'recording'
                                ? `${song.artist} · 录音 ${recordingCount ?? 1} 段`
                                : `${song.artist} · 练习 ${practiceCount ?? 0} 次`
                              : song.artist}</span>
                          </button>
                          <span className="flex shrink-0 items-center gap-3">
                            {canManageFeaturedSongs && personalRankingSelectMode && (
                              <button type="button" aria-pressed={isSelectedForRoadshow} aria-label={isSelectedForRoadshow ? `取消选择${song.title}` : `选择${song.title}`} title={isInLatestRoadshow ? '已加入最新路演' : isSelectedForRoadshow ? '取消选择' : '选择后批量加入'} disabled={isInLatestRoadshow || Boolean(roadshowBusyId)} onClick={(event) => {
                                event.stopPropagation();
                                setSelectedPersonalRankingSongIds((current) => (
                                  current.includes(song.id) ? current.filter((songId) => songId !== song.id) : [...current, song.id]
                                ));
                              }} className={`grid h-8 w-8 shrink-0 place-items-center rounded-full border transition disabled:cursor-default disabled:opacity-45 ${isInLatestRoadshow ? 'border-orange-200/25 bg-orange-300/15 text-orange-100' : isSelectedForRoadshow ? 'border-orange-200/55 bg-orange-300 text-black' : 'border-orange-200/20 bg-orange-300/10 text-orange-100 hover:bg-orange-300/20'}`}>
                                {isInLatestRoadshow || isSelectedForRoadshow ? <Check className="h-3.5 w-3.5" /> : <Plus className="h-3.5 w-3.5" />}
                              </button>
                            )}
                            {segmentScores ? (
                              <button type="button" aria-expanded={segmentExpanded}
                                aria-controls={segmentExpanded ? segmentDetailsId : undefined}
                                aria-label={`${segmentExpanded ? '收起' : '展开'}《${song.title}》的${personalBoardNoun}评价，最高 ${segmentScores[0].score} 分`}
                                onClick={() => setExpandedSegmentSongId(current => current === song.id ? null : song.id)}
                                className="inline-flex min-h-10 items-center gap-1.5 rounded-lg px-1.5 text-right transition hover:bg-violet-300/10 aria-expanded:bg-violet-300/10">
                                <strong className="font-serif text-xl" style={{ color: getSegmentQuality(segmentScores[0].score)?.color }}>
                                  {segmentScores[0].score}<small className="ml-1 font-sans text-[10px] font-normal text-white/50">最高分</small>
                                </strong>
                                <ChevronDown aria-hidden="true" className={`h-4 w-4 text-white/55 transition-transform ${segmentExpanded ? 'rotate-180' : ''}`} />
                              </button>
                            ) : personalRankingBoard === 'chorus' ? (
                              chorusScore ? (
                                <>
                                  <em className={`practice-quality ${chorusQuality?.tone ?? 'white'}`}>{chorusQuality?.label ?? '—'}</em>
                                  <strong className="font-serif text-xl text-orange-200">{chorusScore}<small className="ml-1 font-sans text-[10px] font-normal text-white/30">合唱指数</small></strong>
                                </>
                              ) : (
                                <span className="text-sm leading-none text-white/25" title="还没评过合唱指数" aria-label="还没评过合唱指数">—</span>
                              )
                            ) : personalRankingBoard === 'strum' ? (
                              strumScore ? (
                                <>
                                  <em className={`practice-quality ${strumQuality?.tone ?? 'white'}`}>{strumQuality?.label ?? '—'}</em>
                                  {strumBpm ? <span title="狂扫速度" aria-label={`狂扫速度 ${strumBpm} BPM`} className="text-[11px] font-black tabular-nums text-white/40">{strumBpm}<small className="ml-0.5 font-sans text-[10px] font-normal text-white/25">BPM</small></span> : null}
                                  <strong className="font-serif text-xl text-orange-200">{strumScore}<small className="ml-1 font-sans text-[10px] font-normal text-white/30">狂扫指数</small></strong>
                                </>
                              ) : (
                                <span className="text-sm leading-none text-white/25" title="还没评过狂扫指数" aria-label="还没评过狂扫指数">—</span>
                              )
                            ) : personalRankingBoard === 'stool' ? (
                              stoolScore ? (
                                <>
                                  <em className={`practice-quality ${stoolQuality?.tone ?? 'white'}`}>{stoolQuality?.label ?? '—'}</em>
                                  <strong className="font-serif text-xl text-orange-200">{stoolScore}<small className="ml-1 font-sans text-[10px] font-normal text-white/30">板凳指数</small></strong>
                                </>
                              ) : (
                                <span className="text-sm leading-none text-white/25" title="还没评过板凳指数" aria-label="还没评过板凳指数">—</span>
                              )
                            ) : personalRankingBoard === 'recording' ? (
                              recordingScore ? (
                                <>
                                  <em className={`practice-quality ${recordingQuality?.tone ?? 'white'}`}>{recordingQuality?.label ?? '—'}</em>
                                  <strong
                                    title={`这首歌评过 ${recordingCount ?? 1} 段录音：${(recordingScores ?? [recordingScore]).join(' / ')}（榜上按最高的一段排名）`}
                                    className="font-serif text-xl text-orange-200"
                                  >
                                    {recordingScore}<small className="ml-1 font-sans text-[10px] font-normal text-white/30">录音指数</small>
                                  </strong>
                                </>
                              ) : (
                                <span className="text-sm leading-none text-white/25" title="这段还没评过录音指数" aria-label="这段还没评过录音指数">—</span>
                              )
                            ) : score > 0 ? (
                              <>
                                <em className={`practice-quality ${quality?.tone ?? 'white'}`}>{quality?.label ?? '—'}</em>
                                <strong className="font-serif text-xl text-orange-200">{score}<small className="ml-1 font-sans text-[10px] font-normal text-white/30">匹配指数</small></strong>
                              </>
                            ) : (
                              <span className="text-sm leading-none text-white/25" title="还没评过匹配指数" aria-label="还没评过匹配指数">—</span>
                            )}
                          </span>
                          {segmentScores && segmentExpanded && (
                            <ul id={segmentDetailsId} aria-label={`${song.title}的${personalBoardNoun}评价`} className="w-full space-y-1.5 sm:pl-14">
                              {segmentScores.map(rating => {
                                const quality = getSegmentQuality(rating.score);
                                return (
                                  <li key={`${rating.recordingId}-${rating.start}`}>
                                    <button type="button" onClick={() => openSegmentRating(song, rating)}
                                      className="flex min-h-10 w-full items-center gap-2 rounded-lg border border-white/10 bg-black/25 px-2.5 py-1.5 text-left text-xs hover:border-violet-200/35 hover:bg-violet-300/10">
                                      <span className="min-w-0 flex-1">
                                        {rating.topic && <strong className="block truncate text-white/90">{rating.topic}</strong>}
                                        <span className="block truncate text-white/60">{rating.recordingTitle} · <span className="font-mono tabular-nums">{formatMarkerTime(rating.start)}–{formatMarkerTime(rating.end)}</span></span>
                                      </span>
                                      <strong className="shrink-0 tabular-nums" style={{ color: quality?.color }}>{rating.score}/{SEGMENT_SCORE_MAX} {quality?.label}</strong>
                                      <ChevronRight aria-hidden="true" className="h-3.5 w-3.5 shrink-0 text-white/45" />
                                    </button>
                                  </li>
                                );
                              })}
                            </ul>
                          )}
                        </li>
                      );
                      })}</ol>
                      ) : <div className="grid min-h-64 place-items-center text-center text-white/40"><div><Target className="mx-auto h-9 w-9 opacity-40" /><p className="mt-3">{isSegmentBoard ? `还没有${personalBoardNoun}评分` : revivalFilterActive ? '当前筛选没有「妙手回春」的歌曲' : personalRankingRecordingsOnly ? '当前榜单没有上传过录音的歌曲' : songRecordSession ? personalRankingArtist ? `${personalRankingArtist}还没有${personalBoardNoun}记录` : `还没有${personalBoardNoun}记录` : publicRankingStatus || (personalRankingArtist ? `${personalRankingArtist}暂无公开排行` : '暂无公开排行')}</p></div></div>}
                        <nav aria-label="练习榜分页" className="mt-5 flex shrink-0 flex-wrap items-center justify-center gap-3 text-xs text-white/45">
                          {songRecordSession && !isSegmentBoard && (<>
                            <button type="button" aria-pressed={revivalFilterActive}
                              onClick={() => setPersonalRankingRevivalOnly(current => !current)}
                              className="h-9 whitespace-nowrap rounded-full border border-amber-200/20 bg-amber-300/10 px-3 font-bold text-amber-200 hover:bg-amber-300/20 aria-pressed:border-amber-200/60 aria-pressed:bg-amber-300 aria-pressed:text-black">
                              妙手回春
                            </button>
                            <button type="button" aria-label="只看已上传录音的歌曲" title="只看已上传录音的歌曲：没评分的也留着，排在后面" aria-pressed={personalRankingRecordingsOnly}
                              onClick={() => setPersonalRankingRecordingsOnly(current => !current)}
                              className="grid h-9 w-9 place-items-center rounded-full border border-amber-200/20 bg-amber-300/10 text-amber-200 hover:bg-amber-300/20 aria-pressed:border-amber-200/60 aria-pressed:bg-amber-300 aria-pressed:text-black">
                              <Mic2 aria-hidden="true" className="h-4 w-4" />
                            </button>
                          </>)}
                          {(songRecordSession || paginatedPersonalRanking.pageCount > 1) && <>
                          <span>共 {paginatedPersonalRanking.total} 首</span>
                          <span className="flex items-center gap-2 rounded-full border border-white/10 bg-black/30 p-1">
                            <button type="button" aria-label="上一页练习榜" disabled={paginatedPersonalRanking.page === 1} onClick={() => setPersonalRankingPage((current) => Math.max(1, current - 1))} className="grid h-8 w-8 place-items-center rounded-full text-white/60 transition hover:bg-white/10 hover:text-white disabled:cursor-not-allowed disabled:opacity-20"><ChevronLeft className="h-4 w-4" /></button>
                            <strong className="min-w-14 text-center font-bold text-white/70">{paginatedPersonalRanking.page} / {paginatedPersonalRanking.pageCount}</strong>
                            <button type="button" aria-label="下一页练习榜" disabled={paginatedPersonalRanking.page === paginatedPersonalRanking.pageCount} onClick={() => setPersonalRankingPage((current) => Math.min(paginatedPersonalRanking.pageCount, current + 1))} className="grid h-8 w-8 place-items-center rounded-full text-white/60 transition hover:bg-white/10 hover:text-white disabled:cursor-not-allowed disabled:opacity-20"><ChevronRight className="h-4 w-4" /></button>
                          </span>
                          </>}
                          {canManageFeaturedSongs && visiblePersonalRanking.length > 0 && (
                            <span className="flex items-center gap-2 rounded-full border border-orange-200/15 bg-orange-300/10 p-1">
                              {personalRankingSelectMode && (
                                <>
                                  <button type="button" aria-label="退出练习榜多选" onClick={() => { setPersonalRankingSelectMode(false); setSelectedPersonalRankingSongIds([]); }} className="grid h-8 w-8 place-items-center rounded-full text-white/55 transition hover:bg-white/10 hover:text-white"><X className="h-3.5 w-3.5" /></button>
                                  <strong className="min-w-6 text-center text-[11px] font-black tabular-nums text-orange-100">{selectedPersonalRankingSongIds.length}</strong>
                                </>
                              )}
                              <button type="button" aria-pressed={personalRankingSelectMode} aria-label={personalRankingSelectMode ? '将选中的练习榜歌曲加入最新路演' : '练习榜多选加入最新路演'} title={personalRankingSelectMode ? '加入所选歌曲' : latestRoadshow ? '多选加入最新路演' : '尚未创建路演'} disabled={!latestRoadshow || Boolean(roadshowBusyId)} onClick={() => {
                                if (!personalRankingSelectMode) {
                                  setPersonalRankingSelectMode(true);
                                  return;
                                }
                                void addSelectedPersonalRankingSongsToLatestRoadshow();
                              }} className={`grid h-8 w-8 place-items-center rounded-full border transition disabled:cursor-not-allowed disabled:opacity-35 ${personalRankingSelectMode ? 'border-orange-200/55 bg-orange-300 text-black hover:bg-orange-200' : 'border-orange-200/20 bg-black/25 text-orange-100 hover:bg-orange-300/20'}`}>
                                {personalRankingSelectMode ? <Plus className="h-3.5 w-3.5" /> : <ListOrdered className="h-3.5 w-3.5" />}
                              </button>
                            </span>
                          )}
                          <button type="button" aria-label="切换练习榜正倒序" aria-pressed={personalRankingReversed}
                            onClick={() => { setPersonalRankingMode(togglePersonalRankingReverse); setPersonalRankingPage(1); }}
                            className={`inline-flex h-9 shrink-0 items-center gap-1.5 rounded-full border px-3 text-xs font-black transition ${personalRankingReversed ? 'border-orange-200/40 bg-orange-300 text-black' : 'border-white/10 bg-black/30 text-white/55 hover:text-white'}`}>
                            <ArrowUpDown aria-hidden="true" className="h-4 w-4" />{personalRankingReversed ? '倒序' : '正序'}
                          </button>
                        </nav>
                    </>
                  ) : (
                    quizRankingMode === 'participants' ? (
                      publicQuizParticipantRanking.length ? <div className={publicQuizParticipantRanking.length > REQUEST_RANKING_SCROLL_THRESHOLD ? 'max-h-[42rem] overflow-y-auto overscroll-contain pr-2' : ''}><ol className="space-y-3">{publicQuizParticipantRanking.map((entry, index) => (
                        <li key={entry.participantName.toLocaleLowerCase()} className="flex items-center gap-4 rounded-2xl border border-white/10 bg-white/[.035] p-4">
                          <span className={`grid h-10 w-10 shrink-0 place-items-center rounded-full font-serif font-black ${RANKING_MEDAL_CLASSES[getRankingMedalTone(index, 3)]}`}>{index + 1}</span>
                          <span className="min-w-0 flex-1"><strong className="block truncate font-bold">{entry.participantName}</strong><small className="block truncate text-xs text-white/40">答题 {entry.answerCount} 次 · 答对 {entry.correctCount} 次 · 正确率 {entry.accuracy}%</small></span>
                          <strong className="shrink-0 font-serif text-xl text-orange-200">{entry.score}<small className="ml-1 font-sans text-[10px] font-normal text-white/30">分</small></strong>
                        </li>
                      ))}</ol></div> : <div className="grid min-h-64 place-items-center text-center text-white/40"><div><Disc3 className="mx-auto h-9 w-9 opacity-40" /><p className="mt-3">{publicQuizRankingStatus || '还没有实名参与记录'}</p></div></div>
                    ) : (
                      publicQuizRanking.length ? <div className={publicQuizRanking.length > REQUEST_RANKING_SCROLL_THRESHOLD ? 'max-h-[42rem] overflow-y-auto overscroll-contain pr-2' : ''}><ol className="space-y-3">{publicQuizRanking.map((entry, index) => (
                        <li key={entry.songId} className="flex items-center gap-4 rounded-2xl border border-white/10 bg-white/[.035] p-4">
                          <span className={`grid h-10 w-10 shrink-0 place-items-center rounded-full font-serif font-black ${RANKING_MEDAL_CLASSES[getRankingMedalTone(index, 3)]}`}>{index + 1}</span>
                          <span className="min-w-0 flex-1"><strong className="block truncate font-bold">{entry.songTitle}</strong><small className="block truncate text-xs text-white/40">{entry.songArtist || '未填写歌手'} · 演唱 {entry.playCount ?? entry.answerCount} 次 · 答题 {entry.answerCount} 次 · 答对 {entry.correctCount} 次</small></span>
                          <strong className="shrink-0 font-serif text-xl text-orange-200">{entry.answerCount ? entry.accuracy : '—'}<small className="ml-1 font-sans text-[10px] font-normal text-white/30">{entry.answerCount ? '% 正确率' : '待判定'}</small></strong>
                        </li>
                      ))}</ol></div> : <div className="grid min-h-64 place-items-center text-center text-white/40"><div><Disc3 className="mx-auto h-9 w-9 opacity-40" /><p className="mt-3">{publicQuizRankingStatus || '还没有识曲作答记录'}</p></div></div>
                    )
                  )}
                </div>
                {visibleRankingView === 'requests' ? (
                  <aside data-request-ranking-controls className="h-fit rounded-[1.75rem] border border-orange-200/15 bg-orange-950/20 p-4 sm:p-5">
                    <div role="tablist" aria-label="点歌状态切换" className="grid grid-cols-2 gap-2">
                      <button type="button" role="tab" aria-selected={requestVoteView === 'pending'} onClick={() => setRequestVoteView('pending')} className={`rounded-xl border px-4 py-3 text-sm font-black transition ${requestVoteView === 'pending' ? 'border-orange-300/45 bg-orange-300 text-black' : 'border-white/10 bg-black/25 text-white/65 hover:text-white'}`}>已点</button>
                      <button type="button" role="tab" aria-selected={requestVoteView === 'sung'} onClick={() => { setRequestVoteView('sung'); setSungRankingMode('songs'); }} className={`rounded-xl border px-4 py-3 text-sm font-black transition ${requestVoteView === 'sung' ? 'border-orange-300/45 bg-orange-300 text-black' : 'border-white/10 bg-black/25 text-white/65 hover:text-white'}`}>已唱</button>
                    </div>
                    {requestVoteView === 'sung' && (
                      <div role="tablist" aria-label="已唱数据来源切换" className="mt-2 grid grid-cols-2 gap-2">
                        <button type="button" role="tab" aria-selected={sungStatsSource === 'requests'} onClick={() => setSungStatsSource('requests')} className={`rounded-xl border px-3 py-2.5 text-xs font-black transition ${sungStatsSource === 'requests' ? 'border-orange-300/45 bg-orange-300 text-black' : 'border-white/10 bg-black/25 text-white/65 hover:text-white'}`}>点歌已唱</button>
                        <button type="button" role="tab" aria-selected={sungStatsSource === 'roadshow'} onClick={() => setSungStatsSource('roadshow')} className={`rounded-xl border px-3 py-2.5 text-xs font-black transition ${sungStatsSource === 'roadshow' ? 'border-orange-300/45 bg-orange-300 text-black' : 'border-white/10 bg-black/25 text-white/65 hover:text-white'}`}>路演演唱</button>
                      </div>
                    )}
                    <div role="tablist" aria-label="已唱排行类型切换" className={`mt-2 grid grid-cols-2 gap-2 transition ${requestVoteView === 'pending' ? 'pointer-events-none opacity-35' : ''}`}>
                      <button type="button" role="tab" aria-selected={sungRankingMode === 'songs'} onClick={() => setSungRankingMode('songs')} className={`rounded-xl border px-4 py-3 text-sm font-black transition ${sungRankingMode === 'songs' ? 'border-orange-300/45 bg-orange-300 text-black' : 'border-white/10 bg-black/25 text-white/65 hover:text-white'}`}>歌曲</button>
                      <button type="button" role="tab" aria-selected={sungRankingMode === 'artists'} onClick={() => setSungRankingMode('artists')} className={`rounded-xl border px-4 py-3 text-sm font-black transition ${sungRankingMode === 'artists' ? 'border-orange-300/45 bg-orange-300 text-black' : 'border-white/10 bg-black/25 text-white/65 hover:text-white'}`}>歌手</button>
                    </div>
                    <div className="mt-2 grid grid-cols-2 gap-2">
                      <button type="button" disabled={!canManageFeaturedSongs || clearingVotes || finishingVotes} onClick={() => void (requestVoteView === 'sung' && sungStatsSource === 'roadshow' ? clearRoadshowSings() : clearRequestedVotes(requestVoteView))} className="inline-flex items-center justify-center gap-2 rounded-xl border border-red-300/25 bg-red-300/10 px-3 py-2.5 text-xs font-black text-red-200 transition hover:bg-red-300/20 hover:text-red-100 disabled:cursor-not-allowed disabled:opacity-40">
                        <Trash2 className="h-3.5 w-3.5" />{requestVoteView === 'pending' ? '清空已点' : sungStatsSource === 'requests' ? '清空点歌已唱' : '清空路演演唱'}
                      </button>
                      <button type="button" disabled={requestVoteView !== 'pending'} onClick={() => { setPendingRandomActive(true); setShuffleTick((t) => t + 1); }} className={`inline-flex items-center justify-center gap-2 rounded-xl border px-3 py-2.5 text-xs font-black transition disabled:cursor-not-allowed disabled:opacity-30 ${pendingRandomActive && requestVoteView === 'pending' ? 'border-orange-300/45 bg-orange-300 text-black' : 'border-white/10 bg-black/25 text-white/65 hover:text-white'}`}>
                        <Sparkles className="h-3.5 w-3.5" />随机
                      </button>
                    </div>
                    {requestVoteView === 'pending' && canManageFeaturedSongs && (
                      <div className="mt-2">
                        <button type="button" disabled={ranking.length === 0 || roadshowBusyId === 'import-pending'} onClick={async () => {
                          if (!songRecordSession || ranking.length === 0) return;
                          setRoadshowBusyId('import-pending');
                          showSyncMessage('');
                          try {
                            const records = await pullRoadshows(songRecordSession);
                            const latest = records.sort((a, b) => b.date.localeCompare(a.date) || b.updatedAt.localeCompare(a.updatedAt))[0];
                            if (!latest) {
                              showSyncMessage('还没有路演，请先在私人记录中创建一场路演');
                              return;
                            }
                            const additions = ranking.map(({ song }) => createRoadshowSong(song));
                            if (additions.length === 0) {
                              showSyncMessage('已点列表为空，无可导入的歌曲');
                              return;
                            }
                            const performanceSongs = deduplicateRoadshowSongs([...latest.performanceSongs, ...additions]);
                            const addedCount = performanceSongs.length - deduplicateRoadshowSongs(latest.performanceSongs).length;
                            const updated: RoadshowRecord = { ...latest, performanceSongs, updatedAt: new Date().toISOString() };
                            const saved = await saveRoadshow(songRecordSession, updated);
                            rememberRoadshowUpdate(records, saved);
                            // 通知 RoadshowPanel 刷新编辑缓存，确保用户切回时看到新数据
                            window.dispatchEvent(new CustomEvent('jieyou-roadshow-imported', { detail: { recordId: saved.id } }));
                            showSyncMessage(addedCount > 0 ? `已将 ${addedCount} 首已点歌曲导入「${saved.title}」的路演歌曲` : '这些歌曲已在本场路演中，无需重复导入');
                          } catch {
                            showSyncMessage('导入失败，请检查网络后重试');
                          } finally {
                            setRoadshowBusyId(null);
                          }
                        }} className="inline-flex w-full items-center justify-center gap-2 rounded-xl border border-orange-200/25 bg-orange-300/10 px-3 py-2.5 text-xs font-black text-orange-100 transition hover:bg-orange-300/20 disabled:cursor-not-allowed disabled:opacity-30">
                          <Upload className="h-3.5 w-3.5" />{roadshowBusyId === 'import-pending' ? '导入中…' : '一键导入'}
                        </button>
                      </div>
                    )}
                    {canManageFeaturedSongs && (
                      <div role="group" aria-label="点歌榜地点筛选" className="mt-4 grid grid-cols-2 gap-2 border-t border-white/10 pt-4">
                        {ROADSHOW_RANKING_LOCATIONS.map((location) => (
                          <button key={location} type="button" aria-pressed={rankingLocation === location} onClick={() => setRankingLocation(location)} className={`min-h-11 rounded-xl border px-2 text-xs font-black transition ${rankingLocation === location ? 'border-orange-300/45 bg-orange-300 text-black' : 'border-white/10 bg-black/25 text-white/60 hover:text-white'}`}>{location}</button>
                        ))}
                      </div>
                    )}
                    <p className="mt-4 text-sm leading-7 text-white/45">{requestVoteView === 'pending' ? '“已点”显示当前待唱歌曲；站主点击“唱完”后会一次性转入“点歌已唱”。' : sungStatsSource === 'roadshow' ? '“路演演唱”按实际路演地点累计演唱次数，可查看总榜或各地点。' : '“点歌已唱”长期累计游客点歌后完成演唱的次数，可按地点查看。'}</p>
                  </aside>
                ) : visibleRankingView === 'personal' ? (
                  <aside aria-label="练习榜歌手筛选" className="h-fit overflow-hidden rounded-[1.75rem] border border-orange-200/15 bg-orange-950/20 p-4 sm:p-5">
                    <div role="group" aria-label="练习榜分类" className="grid grid-cols-4 gap-1.5">
                      <button type="button" aria-pressed={personalRankingBoard === 'practice' && personalRankingArtist === null} onClick={() => { setPersonalRankingBoard('practice'); setPersonalRankingArtist(null); setPersonalRankingPage(1); }} className={`rounded-xl border px-1 py-3 text-sm font-black transition ${personalRankingBoard === 'practice' && personalRankingArtist === null ? 'border-orange-300/45 bg-orange-300 text-black' : 'border-white/10 bg-black/25 text-white/65 hover:border-orange-200/25 hover:text-white'}`}>总榜</button>
                      <button type="button" aria-pressed={personalRankingBoard === 'chorus'} onClick={() => { setPersonalRankingBoard((current) => (current === 'chorus' ? 'practice' : 'chorus')); setPersonalRankingPage(1); }} className={`rounded-xl border px-1 py-3 text-sm font-black transition ${personalRankingBoard === 'chorus' ? 'border-orange-300/45 bg-orange-300 text-black' : 'border-white/10 bg-black/25 text-white/65 hover:border-orange-200/25 hover:text-white'}`}>合唱榜</button>
                      <button type="button" aria-pressed={personalRankingBoard === 'strum'} onClick={() => { setPersonalRankingBoard((current) => (current === 'strum' ? 'practice' : 'strum')); setPersonalRankingPage(1); }} className={`rounded-xl border px-1 py-3 text-sm font-black transition ${personalRankingBoard === 'strum' ? 'border-orange-300/45 bg-orange-300 text-black' : 'border-white/10 bg-black/25 text-white/65 hover:border-orange-200/25 hover:text-white'}`}>狂扫榜</button>
                      <button type="button" aria-pressed={personalRankingBoard === 'stool'} onClick={() => { setPersonalRankingBoard((current) => (current === 'stool' ? 'practice' : 'stool')); setPersonalRankingPage(1); }} className={`rounded-xl border px-1 py-3 text-sm font-black transition ${personalRankingBoard === 'stool' ? 'border-orange-300/45 bg-orange-300 text-black' : 'border-white/10 bg-black/25 text-white/65 hover:border-orange-200/25 hover:text-white'}`}>板凳榜</button>
                    </div>
                    {(songRecordSession || rankingReturnLabel) && <div role="group" aria-label="录音相关榜单" className="mt-3 grid grid-cols-4 items-center gap-1.5">
                      {songRecordSession && <>
                        <button
                          type="button"
                          aria-label={RECORDING_BOARD_LABELS.recording}
                          aria-pressed={personalRankingBoard === 'recording'}
                          title="按录音指数排行（每首歌取最高的那一段）"
                          onClick={() => { setPersonalRankingBoard((current) => (current === 'recording' ? 'practice' : 'recording')); setPersonalRankingPage(1); }}
                          className={`rounded-xl border px-1 py-3 text-sm font-black transition ${personalRankingBoard === 'recording' ? 'border-orange-300/45 bg-orange-300 text-black' : 'border-white/10 bg-black/25 text-white/65 hover:border-orange-200/25 hover:text-white'}`}
                        >{RECORDING_BOARD_LABELS.recording}</button>
                        <button type="button" aria-pressed={personalRankingBoard === 'falsetto'}
                          onClick={() => { setPersonalRankingBoard('falsetto'); setPersonalRankingArtist(null); setPersonalRankingPage(1); }}
                          className={`rounded-xl border px-1 py-3 text-sm font-black transition ${personalRankingBoard === 'falsetto' ? 'border-violet-200/45 bg-violet-200 text-black' : 'border-white/10 bg-black/25 text-white/65 hover:border-violet-200/25 hover:text-white'}`}>{RECORDING_BOARD_LABELS.falsetto}</button>
                        <button type="button" aria-pressed={personalRankingBoard === 'highlight'}
                          onClick={() => { setPersonalRankingBoard('highlight'); setPersonalRankingArtist(null); setPersonalRankingPage(1); }}
                          className={`rounded-xl border px-1 py-3 text-sm font-black transition ${personalRankingBoard === 'highlight' ? 'border-emerald-200/45 bg-emerald-200 text-black' : 'border-white/10 bg-black/25 text-white/65 hover:border-emerald-200/25 hover:text-white'}`}>{RECORDING_BOARD_LABELS.highlight}</button>
                      </>}
                      {rankingReturnLabel && (
                        <button
                          type="button"
                          aria-label={rankingReturnLabel}
                          title={rankingReturnLabel}
                          onClick={returnFromRanking}
                          className="col-start-4 grid h-11 w-11 max-w-full place-items-center justify-self-end rounded-xl border border-orange-200/25 bg-orange-300/10 text-orange-100 transition hover:border-orange-200/45 hover:bg-orange-300/20"
                        >
                          <ArrowLeft className="h-4 w-4" />
                        </button>
                      )}
                    </div>}
                    <div className="mt-3 grid max-h-[34rem] grid-cols-2 gap-2 overflow-y-auto overscroll-contain pr-1">
                      {personalRankingArtists.map(({ artist, songs }) => {
                        const avatar = getArtistAvatar(artist);
                        const avatarStyle = getAvatarStyle(artist);
                        return (
                          <button key={artist} type="button" aria-pressed={personalRankingArtist === artist} onClick={() => setPersonalRankingArtist(artist)} className={`flex min-w-0 items-center gap-2 rounded-xl border p-2.5 text-left transition ${personalRankingArtist === artist ? 'border-orange-300/50 bg-orange-300/12' : 'border-white/10 bg-black/25 hover:border-orange-200/25'}`}>
                            <span className="relative grid h-8 w-8 shrink-0 place-items-center overflow-hidden rounded-full border border-orange-200/15 bg-orange-300/10">
                              {avatar && avatarStyle ? <ArtistAvatarImage avatar={avatar} adjustment={avatarStyle} /> : <Mic2 className="h-4 w-4 text-orange-200/70" />}
                            </span>
                            <span className="min-w-0 flex-1"><strong className="block truncate text-xs text-white/85">{artist}</strong><small className="text-[10px] text-white/35">{songs.length} 首</small></span>
                            <ChevronRight className="h-3.5 w-3.5 shrink-0 text-white/25" />
                          </button>
                        );
                      })}
                      {!personalRankingArtists.length && <p className="col-span-2 py-8 text-center text-xs text-white/35">没有找到歌手</p>}
                    </div>
                  </aside>
                ) : (
                  <aside data-quiz-ranking-controls className="h-fit rounded-[1.75rem] border border-sky-200/15 bg-sky-950/20 p-4 sm:p-5">
                    <div className="flex gap-2">
                      <button type="button" aria-pressed={quizRankingMode === 'songs'} onClick={() => setQuizRankingMode('songs')} className={`flex-1 rounded-xl border px-4 py-3 text-sm font-black transition ${quizRankingMode === 'songs' ? 'border-orange-300/45 bg-orange-300 text-black' : 'border-white/10 bg-black/25 text-white/65 hover:border-orange-200/25 hover:text-white'}`}>歌曲榜</button>
                      <button type="button" aria-pressed={quizRankingMode === 'participants'} onClick={() => setQuizRankingMode('participants')} className={`flex-1 rounded-xl border px-4 py-3 text-sm font-black transition ${quizRankingMode === 'participants' ? 'border-orange-300/45 bg-orange-300 text-black' : 'border-white/10 bg-black/25 text-white/65 hover:border-orange-200/25 hover:text-white'}`}>用户榜</button>
                    </div>
                    {canManageFeaturedSongs && (
                      <div className="mt-2">
                        <button type="button" disabled={clearingQuizRanking} onClick={() => void clearQuizRanking()} className="inline-flex w-full items-center justify-center gap-2 rounded-xl border border-red-300/25 bg-red-300/10 px-3 py-2.5 text-xs font-black text-red-200 transition hover:bg-red-300/20 hover:text-red-100 disabled:cursor-not-allowed disabled:opacity-40">
                          <Trash2 className="h-3.5 w-3.5" />{clearingQuizRanking ? '清空中…' : '清空猜歌榜'}
                        </button>
                      </div>
                    )}
                    {canManageFeaturedSongs && (
                      <div role="group" aria-label="猜歌榜地点筛选" className="mt-4 grid grid-cols-2 gap-2 border-t border-white/10 pt-4">
                        {ROADSHOW_RANKING_LOCATIONS.map((location) => (
                          <button key={location} type="button" disabled={clearingQuizRanking} aria-pressed={rankingLocation === location} onClick={() => setRankingLocation(location)} className={`min-h-11 rounded-xl border px-2 text-xs font-black transition disabled:cursor-not-allowed disabled:opacity-40 ${rankingLocation === location ? 'border-orange-300/45 bg-orange-300 text-black' : 'border-white/10 bg-black/25 text-white/60 hover:text-white'}`}>{location}</button>
                        ))}
                      </div>
                    )}
                    <p className="mt-4 text-sm leading-7 text-white/45">{quizRankingMode === 'participants' ? '按用户得分、正确率和答题数依次排名。' : '按歌曲正确率排名，正确率相同时答题次数更多的歌曲在前。'}</p>
                  </aside>
                )}
              </div>
            )}

            {activeSection === 'quiz' && (
              <div className="grid gap-4 lg:grid-cols-2">
                {QUIZ_LEVELS.map((level) => {
                  const levelSongs = quizGroups[level.id];
                  return (
                    <section key={level.id} className={`flex h-[22rem] flex-col rounded-[1.75rem] border p-5 sm:p-6 ${QUIZ_LEVEL_STYLES[level.id].panel}`}>
                      <header className="mb-4 flex items-center justify-between gap-3">
                        <div className="flex items-center gap-3">
                          <span className={`grid h-10 w-10 place-items-center rounded-full border font-serif font-black ${QUIZ_LEVEL_STYLES[level.id].badge}`}>{level.symbol}</span>
                          <div><p className={`text-[10px] font-black tracking-[0.22em] ${QUIZ_LEVEL_STYLES[level.id].accent}`}>LEVEL {level.symbol}</p><h2 className="font-serif text-2xl font-black">{level.label}</h2></div>
                        </div>
                        <strong className="text-sm text-white/45">{levelSongs.length} 首</strong>
                      </header>
                      {levelSongs.length ? (
                        <div className="min-h-0 flex-1 grid grid-cols-1 gap-2 overflow-y-auto overscroll-contain sm:grid-cols-2 pr-1 content-start">
                          {levelSongs.map((song) => {
                            const used = usedRecognitionSongIds.has(song.id);
                            return (
                              <article key={song.id} className="flex items-center gap-2 rounded-2xl border border-white/10 bg-black/25 p-3">
                                <button type="button" onClick={() => openSongDetail(song)} className="min-w-0 flex-1 text-left">
                                  <strong className="block truncate text-sm">{song.title}</strong><small className="mt-1 block truncate text-white/35">{song.artist}</small>
                                </button>
                                {used && (
                                  <span title="已用于往期路演，不参与下次一键选歌" className="inline-flex shrink-0 items-center gap-1 rounded-full border border-white/10 bg-white/[.055] px-2 py-1 text-[10px] font-bold text-white/40">
                                    <Check className="h-3 w-3" /><span>已用</span>
                                  </span>
                                )}
                                {canManageFeaturedSongs && (
                                  <button type="button" aria-label={`将${song.title}加入最新路演听歌识曲`} title="加入最新路演 · 听歌识曲"
                                    disabled={Boolean(roadshowBusyId)} onClick={() => { void addSongToLatestRoadshow(song); }}
                                    className="grid h-8 w-8 shrink-0 place-items-center rounded-full border border-orange-200/20 bg-orange-300/10 text-orange-100 transition hover:bg-orange-300/20 disabled:opacity-40">
                                    <Plus className="h-3.5 w-3.5" />
                                  </button>
                                )}
                              </article>
                            );
                          })}
                        </div>
                      ) : <div className="grid min-h-0 flex-1 place-items-center rounded-2xl border border-dashed border-white/10 bg-black/15 px-4 text-center text-xs leading-6 text-white/30">这个档位还没有歌曲<br />去歌手页点击唱片按钮采购</div>}
                    </section>
                  );
                })}
              </div>
            )}

            {activeSection === 'artists' && (
              <div className="space-y-5">
                <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:gap-4">
                  <div className="min-w-0 flex-1">
                    <SearchBox query={query} setQuery={setQuery} />
                  </div>
                  {canManageCatalog && (
                    <div className="flex shrink-0 flex-wrap gap-2 lg:ml-auto lg:justify-end">
                      {!selectedArtist && <>
                        <button type="button" aria-pressed={artistOrderMode} onClick={() => { if (artistOrderMode) syncCurrentArtistSettings(); clearArtistDragState(); setArtistOrderMode((current) => !current); setAvatarAdjustMode(false); setAdjustingArtist(null); }} className={`inline-flex items-center gap-1.5 rounded-full border px-3.5 py-2 text-xs font-bold transition ${artistOrderMode ? 'border-orange-200/40 bg-orange-300 text-black' : 'border-white/10 bg-black/30 text-white/55 hover:text-white'}`}>
                          <ListOrdered className="h-4 w-4" />排序
                        </button>
                        <button type="button" aria-pressed={avatarAdjustMode} onClick={() => { if (avatarAdjustMode) syncCurrentArtistSettings(); clearArtistDragState(); setAvatarAdjustMode((current) => !current); setArtistOrderMode(false); setAdjustingArtist(null); }} className={`inline-flex items-center gap-1.5 rounded-full border px-3.5 py-2 text-xs font-bold transition ${avatarAdjustMode ? 'border-orange-200/40 bg-orange-300 text-black' : 'border-white/10 bg-black/30 text-white/55 hover:text-white'}`}>
                          <SlidersHorizontal className="h-4 w-4" />头像
                        </button>
                      </>}
                      {selectedArtist && (
                        <button type="button" aria-pressed={songEditMode} title="编辑和排序歌曲" onClick={() => { clearSongDragState(); setSongEditMode(current => !current); }} className={`inline-flex items-center gap-1.5 rounded-full border px-3.5 py-2 text-xs font-bold transition ${songEditMode ? 'border-orange-200/40 bg-orange-300 text-black' : 'border-white/10 bg-black/30 text-white/55 hover:text-white'}`}>
                          <PenLine className="h-4 w-4" />编辑
                        </button>
                      )}
                      {selectedArtist && canManageFeaturedSongs && !songEditMode && (
                        <button type="button" aria-label={`当前标记为${songMarkerLabel}，切换到${markingAudience ? '热门歌曲' : '观众选歌'}`}
                          onClick={() => {
                            setSongMarkerShowcase(markingAudience ? 'playlists' : 'audience');
                            if (!markingAudience && audienceLoadFailed) setAudienceLoadAttempt(attempt => attempt + 1);
                          }}
                          className="inline-flex items-center gap-1.5 rounded-full border border-amber-200/20 bg-amber-300/[.075] px-3.5 py-2 text-xs font-bold text-amber-100/75 transition hover:border-amber-200/40 hover:text-amber-100">
                          <ArrowLeftRight aria-hidden="true" className="h-3.5 w-3.5" /><span aria-hidden="true">{songMarkerEmoji}</span>{songMarkerLabel}
                        </button>
                      )}
                      {selectedArtist && (
                        <button type="button" aria-pressed={showPracticeBadges} onClick={() => { setShowPracticeBadges((current) => { const next = !current; try { localStorage.setItem('jieyou_show_practice_badges', String(next)); } catch { /* noop */ } return next; }); }} className={`inline-flex items-center gap-1.5 rounded-full border px-3.5 py-2 text-xs font-bold transition ${showPracticeBadges ? 'border-sky-200/30 bg-sky-300/15 text-sky-100' : 'border-white/10 bg-black/30 text-white/55 hover:text-white'}`}>
                          <Eye className="h-4 w-4" />{showPracticeBadges ? '隐藏' : '显示'}
                        </button>
                      )}
                      {selectedArtist && (
                        <button type="button" onClick={handleSortByMatch} className="inline-flex items-center gap-1.5 rounded-full border border-white/10 bg-black/30 px-3.5 py-2 text-xs font-bold text-white/55 transition hover:border-orange-200/35 hover:text-orange-100">
                          <ArrowUpDown className="h-4 w-4" />匹配指数
                        </button>
                      )}
                      {!selectedArtist && (
                        <button type="button" aria-pressed={artistEditMode} onClick={() => { clearArtistDragState(); setArtistOrderMode(false); setAvatarAdjustMode(false); setAdjustingArtist(null); setArtistEditMode((current) => !current); }} className={`inline-flex items-center gap-1.5 rounded-full border px-3.5 py-2 text-xs font-bold transition ${artistEditMode ? 'border-orange-200/40 bg-orange-300 text-black' : 'border-white/10 bg-black/30 text-white/55 hover:text-white'}`}>
                          <PenLine className="h-4 w-4" />编辑
                        </button>
                      )}
                      {canManageFeaturedSongs && <button type="button" aria-label={guestRequesterName ? `当前点歌昵称：${guestRequesterName}` : '输入游客点歌昵称'} onClick={() => openRequesterDialog()} className={`inline-flex items-center gap-1.5 rounded-full border px-3.5 py-2 text-xs font-bold transition ${guestRequesterName ? 'border-orange-200/40 bg-orange-300/20 text-orange-100' : 'border-white/10 bg-black/30 text-white/55 hover:text-white'}`}>
                        <UserRound className="h-4 w-4" />点歌
                      </button>}
                      {!selectedArtist && (
                        <button type="button" onClick={handleSortByMatch} className="inline-flex items-center gap-1.5 rounded-full border border-white/10 bg-black/30 px-3.5 py-2 text-xs font-bold text-white/55 transition hover:border-orange-200/35 hover:text-orange-100">
                          <ArrowUpDown className="h-4 w-4" />匹配指数
                        </button>
                      )}
                    </div>
                  )}
                </div>
                {!selectedArtist && (
                  <div role="tablist" aria-label="歌手与歌曲视图切换" className="flex items-center gap-2 overflow-x-auto pb-1">
                    {ARTIST_LANGUAGE_FILTERS.map((item) => (
                      <button
                        key={item.value}
                        type="button"
                        role="tab"
                        aria-selected={!showHotSongs && artistLanguageFilter === item.value}
                        onClick={() => { setShowHotSongs(false); setArtistLanguageFilter(item.value); }}
                        className={`shrink-0 rounded-full border px-4 py-2 text-xs font-bold transition ${!showHotSongs && artistLanguageFilter === item.value ? 'border-orange-300/45 bg-orange-300 text-black shadow-[0_8px_24px_rgba(251,146,60,.16)]' : 'border-white/10 bg-black/30 text-white/45 hover:border-orange-200/25 hover:text-white/75'}`}
                      >
                        {item.label}
                      </button>
                    ))}
                    <button
                      type="button"
                      role="tab"
                      aria-selected={showHotSongs}
                      onClick={() => setShowHotSongs(true)}
                      className={`shrink-0 rounded-full border px-4 py-2 text-xs font-bold transition ${showHotSongs ? 'border-orange-300/45 bg-orange-300 text-black shadow-[0_8px_24px_rgba(251,146,60,.16)]' : 'border-white/10 bg-black/30 text-white/45 hover:border-orange-200/25 hover:text-white/75'}`}
                    >
                      热门歌曲
                    </button>
                  </div>
                )}
                {avatarAdjustMode && !selectedArtist && (
                  <AvatarAdjustmentPanel
                    artist={adjustingArtist}
                    avatar={adjustingArtist ? getArtistAvatar(adjustingArtist) : undefined}
                    adjustment={adjustingArtist ? getAvatarStyle(adjustingArtist) : null}
                    onUpload={(file) => { if (adjustingArtist) void handleArtistAvatarUpload(adjustingArtist, file); }}
                    onChange={(patch) => { if (adjustingArtist) updateAvatarAdjustment(adjustingArtist, patch); }}
                    onReset={() => { if (adjustingArtist) resetAvatarAdjustment(adjustingArtist); }}
                    onDone={() => { setAdjustingArtist(null); syncCurrentArtistSettings(); }}
                  />
                )}
                {selectedArtist ? (
                  <>
                    {songEditMode && (
                      <p className="flex items-center gap-2 text-xs text-orange-100/55">
                        <GripVertical className="h-4 w-4" aria-hidden="true" />拖拽把手或用箭头调整顺序，顺序会自动同步
                      </p>
                    )}
                    {renderSongRows(catalogSongs.filter((song) => song.artist === selectedArtist))}
                  </>
                ) : songSearchResults.length > 0 ? (
                  renderSongRows(songSearchResults)
                ) : showHotSongs && !query.trim() ? (
                  <>
                    {renderSongRows(paginatedHotSongs)}
                    {providedSongs.length > HOT_SONGS_PER_PAGE && (
                      <nav aria-label="热门歌曲分页" className="mt-5 flex flex-wrap items-center justify-center gap-3 text-xs text-white/45">
                        <span>共 {providedSongs.length} 首</span>
                        <span className="flex items-center gap-2 rounded-full border border-white/10 bg-black/30 p-1">
                          <button
                            type="button"
                            aria-label="上一页热门歌曲"
                            disabled={hotSongsPage === 1}
                            onClick={() => setHotSongsPage((current) => Math.max(1, current - 1))}
                            className="grid h-8 w-8 place-items-center rounded-full text-white/60 transition hover:bg-white/10 hover:text-white disabled:cursor-not-allowed disabled:opacity-20"
                          >
                            <ChevronLeft className="h-4 w-4" />
                          </button>
                          <strong className="min-w-14 text-center font-bold text-white/70">{hotSongsPage} / {hotSongsPageCount}</strong>
                          <button
                            type="button"
                            aria-label="下一页热门歌曲"
                            disabled={hotSongsPage === hotSongsPageCount}
                            onClick={() => setHotSongsPage((current) => Math.min(hotSongsPageCount, current + 1))}
                            className="grid h-8 w-8 place-items-center rounded-full text-white/60 transition hover:bg-white/10 hover:text-white disabled:cursor-not-allowed disabled:opacity-20"
                          >
                            <ChevronRight className="h-4 w-4" />
                          </button>
                        </span>
                      </nav>
                    )}
                  </>
                ) : (
                  <>
                    {artistOrderMode && (
                      <p className="flex items-center gap-2 text-xs text-orange-100/55">
                        <GripVertical className="h-4 w-4" aria-hidden="true" />拖拽歌手到任意位置，或使用箭头微调
                      </p>
                    )}
                    <div className={`grid content-start gap-3 sm:grid-cols-2 lg:grid-cols-4 ${artistOrderMode ? '' : 'lg:min-h-[34.5rem]'}`}>{paginatedArtistGroups.map(({ artist, songs }, index) => {
                        const avatar = getArtistAvatar(artist);
                        const avatarStyle = getAvatarStyle(artist);
                        const isDragged = draggedArtist === artist;
                        const dropPlacement = artistDropTarget?.artist === artist ? artistDropTarget.placement : null;
                        const cardClass = `relative flex min-w-0 items-center gap-4 rounded-2xl border bg-black/30 p-4 text-left transition ${adjustingArtist === artist ? 'border-orange-300/70 ring-2 ring-orange-300/15' : 'border-white/10 hover:border-rose-300/35'}`;
                        const cardContent = <>
                          <span className="relative grid h-12 w-12 shrink-0 place-items-center overflow-hidden rounded-full border border-rose-200/20 bg-rose-300/10">
                            {avatar && avatarStyle ? (
                              <ArtistAvatarImage avatar={avatar} adjustment={avatarStyle} loading={index < 8 ? 'eager' : 'lazy'} />
                            ) : <Mic2 className="h-5 w-5 text-rose-200" />}
                          </span>
                          <span className="min-w-0 flex-1"><strong className="block truncate">{artist}</strong><small className="text-white/35">{songs.length} 首</small></span>
                        </>;
                        if (artistOrderMode) return (
                          <article
                            key={artist}
                            draggable={artistOrderMode}
                            aria-label={`${artist}，可拖拽排序`}
                            aria-grabbed={isDragged}
                            title="拖拽到任意位置，或使用箭头微调"
                            onDragStart={(event) => handleArtistDragStart(event, artist)}
                            onDragOver={(event) => handleArtistDragOver(event, artist)}
                            onDrop={(event) => handleArtistDrop(event, artist)}
                            onDragEnd={clearArtistDragState}
                            className={`${cardClass} cursor-grab select-none active:cursor-grabbing ${isDragged ? 'opacity-40' : ''} ${dropPlacement ? 'border-orange-300/60 bg-orange-300/[.055]' : ''}`}
                          >
                            {dropPlacement && (
                              <span
                                aria-hidden="true"
                                className={`pointer-events-none absolute z-20 rounded-full bg-orange-300 shadow-[0_0_18px_rgba(253,186,116,.8)] ${dropPlacement === 'before'
                                  ? '-top-1 left-2 right-2 h-1 sm:-left-1 sm:bottom-2 sm:right-auto sm:top-2 sm:h-auto sm:w-1'
                                  : '-bottom-1 left-2 right-2 h-1 sm:-right-1 sm:bottom-2 sm:left-auto sm:top-2 sm:h-auto sm:w-1'}`}
                              />
                            )}
                            <GripVertical className="h-5 w-5 shrink-0 text-orange-200/45" aria-hidden="true" />
                            {cardContent}
                            <span className="flex shrink-0 gap-1">
                              <button type="button" aria-label={`${artist}前移`} title="前移" disabled={index === 0} onClick={() => moveVisibleArtist(artist, -1)} className="grid h-8 w-8 place-items-center rounded-full border border-white/10 text-white/55 transition hover:border-orange-200/35 hover:text-orange-100 disabled:cursor-not-allowed disabled:opacity-20"><ChevronLeft className="h-4 w-4" /></button>
                              <button type="button" aria-label={`${artist}后移`} title="后移" disabled={index === artistGroups.length - 1} onClick={() => moveVisibleArtist(artist, 1)} className="grid h-8 w-8 place-items-center rounded-full border border-white/10 text-white/55 transition hover:border-orange-200/35 hover:text-orange-100 disabled:cursor-not-allowed disabled:opacity-20"><ChevronRight className="h-4 w-4" /></button>
                            </span>
                          </article>
                        );
                        return (
                          <button key={artist} type="button" onClick={() => avatarAdjustMode ? setAdjustingArtist(artist) : artistEditMode ? undefined : setSelectedArtist(artist)} className={cardClass}>
                            {cardContent}
                            {artistEditMode ? (
                              <button type="button" aria-label={`删除${artist}`} title="删除" onClick={(e) => { e.stopPropagation(); handleRemoveArtistByName(artist); }} className="grid h-8 w-8 shrink-0 place-items-center rounded-full border border-red-300/25 text-red-200/50 transition hover:border-red-300/50 hover:bg-red-300/10 hover:text-red-200">
                                <Trash2 className="h-4 w-4" />
                              </button>
                            ) : (
                              <ChevronRight className="h-4 w-4 shrink-0 text-white/25" />
                            )}
                          </button>
                        );
                      })}</div>
                      {artistEditMode && (
                        <button type="button" onClick={handleAddArtist} className="inline-flex items-center justify-center gap-2 rounded-2xl border border-dashed border-white/15 bg-black/20 p-3 text-xs font-bold text-white/45 transition hover:border-rose-200/30 hover:bg-rose-300/10 hover:text-rose-100">
                          <Plus className="h-4 w-4" />新增歌手
                        </button>
                      )}
                      {!artistOrderMode && artistGroups.length > ARTISTS_PER_PAGE && (
                        <nav aria-label="歌手分页" className="mt-5 flex flex-wrap items-center justify-center gap-3 text-xs text-white/45">
                          <span>共 {artistGroups.length} 位歌手</span>
                          <span className="flex items-center gap-2 rounded-full border border-white/10 bg-black/30 p-1">
                            <button
                              type="button"
                              aria-label="上一页歌手"
                              disabled={artistPage === 1}
                              onClick={() => setArtistPage((current) => Math.max(1, current - 1))}
                              className="grid h-8 w-8 place-items-center rounded-full text-white/60 transition hover:bg-white/10 hover:text-white disabled:cursor-not-allowed disabled:opacity-20"
                            >
                              <ChevronLeft className="h-4 w-4" />
                            </button>
                            <strong className="min-w-14 text-center font-bold text-white/70">{artistPage} / {artistPageCount}</strong>
                            <button
                              type="button"
                              aria-label="下一页歌手"
                              disabled={artistPage === artistPageCount}
                              onClick={() => setArtistPage((current) => Math.min(artistPageCount, current + 1))}
                              className="grid h-8 w-8 place-items-center rounded-full text-white/60 transition hover:bg-white/10 hover:text-white disabled:cursor-not-allowed disabled:opacity-20"
                            >
                              <ChevronRight className="h-4 w-4" />
                            </button>
                          </span>
                        </nav>
                      )}
                  </>
                )}
              </div>
            )}

            {activeSection === 'roadshows' && (
              <div>
              <RoadshowPanel
                editorTab={roadshowEditorTab}
                onEditorTabChange={setRoadshowEditorTab}
                onIncrementSingCount={(songId, delta = 1, location) => { void adjustRoadshowSingCount(songId, delta, location); }}
                pendingSingCounts={roadshowSingCounts}
                singCountsByLocation={roadshowSingCountsByLocation}
                defaultAlias={nickname}
                songs={catalogSongs}
                records={songRecords}
                syncStatus={recordSyncStatus}
                quizAssignments={quizAssignments}
                canManageFeaturedSongs={canManageFeaturedSongs}
                onRecordsChange={commitSongRecords}
                onOpenSongDetail={openSongDetail}
                onRoadshowsChange={commitRoadshowArchives}
              />
              </div>
            )}
          </section>
        )}
      </div>
      )}
      {audienceEditorOpen && canManageFeaturedSongs && audienceSongIds !== null && (
        <AudienceSongEditor
          catalog={catalog.songs}
          songIds={audienceSongIds}
          taggedSongIds={audienceTaggedSongIds}
          tagsSyncFailed={audienceTagsSyncFailed}
          onToggleTag={toggleAudienceSongTag}
          saving={audienceSaving}
          onSave={saveAudienceSongs}
          onClose={() => setAudienceEditorOpen(false)}
        />
      )}
      {requesterDialogOpen && (
        <div className="fixed inset-0 z-[85] grid place-items-center p-5">
          <button type="button" aria-label="关闭点歌昵称弹窗" onClick={() => { setRequesterDialogOpen(false); setPendingRequesterSong(null); }} className="absolute inset-0 bg-black/65 backdrop-blur-md" />
          <form onSubmit={submitRequesterName} role="dialog" aria-modal="true" aria-labelledby="song-requester-dialog-title" className="relative w-full max-w-sm overflow-hidden rounded-[1.75rem] border border-orange-200/20 bg-[#120b08]/95 p-6 shadow-[0_30px_100px_rgba(0,0,0,.72)]">
            <div className="pointer-events-none absolute -right-16 -top-20 h-44 w-44 rounded-full bg-orange-400/12 blur-3xl" />
            <button type="button" aria-label="关闭点歌昵称" onClick={() => { setRequesterDialogOpen(false); setPendingRequesterSong(null); }} className="absolute right-4 top-4 grid h-9 w-9 place-items-center rounded-full border border-white/10 text-white/40 transition hover:bg-white/10 hover:text-white"><X className="h-4 w-4" /></button>
            <span className="grid h-12 w-12 place-items-center rounded-2xl border border-orange-200/20 bg-orange-300/10 text-orange-100"><UserRound className="h-5 w-5" /></span>
            <p className="mt-5 text-[10px] font-black tracking-[.25em] text-orange-200/45">SONG REQUEST</p>
            <h2 id="song-requester-dialog-title" className="mt-2 font-serif text-3xl font-black text-white">{pendingRequesterSong ? '留下昵称再点歌' : '设置点歌昵称'}</h2>
            <p className="mt-2 text-sm leading-6 text-white/45">
              {pendingRequesterSong ? `你正在点「${pendingRequesterSong.title}」，昵称会显示在点歌榜里。` : '来参加路演的游客可以先输入昵称，再去歌单里点歌。'}
            </p>
            <label className="mt-5 block">
              <span className="text-xs font-bold text-white/45">点歌昵称</span>
              <input
                autoFocus
                value={requesterNameDraft}
                onChange={(event) => setRequesterNameDraft(event.target.value)}
                maxLength={24}
                placeholder="例如：001、小刘、阿宁"
                className="mt-2 h-12 w-full rounded-2xl border border-orange-200/20 bg-black/35 px-4 text-sm font-bold text-white outline-none transition placeholder:text-white/25 focus:border-orange-200/55"
              />
            </label>
            <button type="submit" className="mt-5 inline-flex h-12 w-full items-center justify-center gap-2 rounded-2xl bg-orange-400 text-sm font-black text-black transition hover:bg-orange-300">
              <Plus className="h-4 w-4" />{pendingRequesterSong ? '确认点歌' : '开始点歌'}
            </button>
          </form>
        </div>
      )}
      {popularActionSong && (
        <div className={`fixed inset-0 z-[80] grid place-items-center ${audienceVisible ? 'p-3 sm:p-5' : 'p-5'}`}>
          <button type="button" aria-label="关闭歌曲操作弹窗" onClick={() => setPopularActionSong(null)} className="absolute inset-0 bg-black/65 backdrop-blur-md" />
          <section role="dialog" aria-modal="true" aria-labelledby="popular-song-action-title" className={`relative w-full overflow-hidden rounded-[1.75rem] border border-orange-200/20 bg-[#0d0a0d]/95 shadow-[0_30px_100px_rgba(0,0,0,.7)] ${audienceVisible ? 'max-w-md p-4 min-[420px]:p-6' : 'max-w-sm p-6'}`}>
            <div className="pointer-events-none absolute -right-16 -top-20 h-44 w-44 rounded-full bg-orange-400/10 blur-3xl" />
            <button type="button" aria-label="关闭歌曲操作" onClick={() => setPopularActionSong(null)} className="absolute right-4 top-4 grid h-9 w-9 place-items-center rounded-full border border-white/10 text-white/40 transition hover:bg-white/10 hover:text-white"><X className="h-4 w-4" /></button>
            {activeSection !== 'audience' && <p className="text-[10px] font-black tracking-[.25em] text-orange-200/45">HOT SONG · QUICK ACTION</p>}
            <h2 id="popular-song-action-title" className="mt-3 pr-10 font-serif text-3xl font-black text-white">{popularActionSong.title}</h2>
            <p className="mt-1 text-sm text-white/40">{popularActionSong.artist}</p>
            <div className={`mt-6 grid ${audienceVisible ? 'grid-cols-4 gap-1.5 min-[420px]:gap-2' : 'grid-cols-2 gap-3'}`}>
              <button type="button" disabled={requestedId === popularActionSong.id} onClick={() => { void requestSong(popularActionSong); }} className="inline-flex h-12 items-center justify-center gap-2 rounded-xl border border-orange-200/25 bg-orange-400 text-sm font-black text-black transition hover:bg-orange-300 disabled:border-emerald-200/20 disabled:bg-emerald-300/15 disabled:text-emerald-100">
                {requestedId === popularActionSong.id ? <><Check className="h-4 w-4" /><span>已点</span></> : <><Plus className="h-4 w-4" /><span>点歌</span></>}
              </button>
              <button type="button" onClick={() => { const song = popularActionSong; setPopularActionSong(null); openSongDetail(song); }} className="inline-flex h-12 items-center justify-center gap-2 rounded-xl border border-white/12 bg-white/[.055] text-sm font-black text-white/80 transition hover:border-orange-200/30 hover:bg-white/10 hover:text-white">
                <Eye className={audienceVisible ? 'hidden h-4 w-4 min-[420px]:block' : 'h-4 w-4'} /><span>歌曲详情</span>
              </button>
              {audienceVisible && audienceSongTags.map(tag => {
                const { label, icon: Icon, pressedClass } = AUDIENCE_SONG_TAGS[tag];
                const pressed = audienceTaggedSongIds[tag].has(popularActionSong.id);
                return (
                  <button
                    key={tag}
                    type="button"
                    aria-pressed={pressed}
                    onClick={() => toggleAudienceSongTag(tag, popularActionSong.id)}
                    className={`inline-flex h-12 items-center justify-center gap-1.5 rounded-xl border border-white/12 bg-white/[.055] text-sm font-black text-white/80 transition hover:border-white/30 hover:bg-white/10 ${pressedClass}`}
                  >
                    {pressed ? <Check className="h-4 w-4" /> : <Icon className="h-4 w-4" />}<span>{label}</span>
                  </button>
                );
              })}
            </div>
          </section>
        </div>
      )}
      <p className="sr-only" aria-live="polite">{requestedId ? `已点歌曲 ${catalogSongs.find((song) => song.id === requestedId)?.title ?? ''}` : syncMessage}</p>
      {syncMessage && (
        <div className="fixed bottom-5 left-1/2 flex -translate-x-1/2 items-center gap-2 rounded-full border border-red-200/15 bg-black/85 py-2 pl-4 pr-2 text-xs text-red-100 shadow-xl">
          <span>{syncMessage}</span>
          <button
            type="button"
            aria-label="关闭提示"
            onClick={() => {
              if (syncMessageTimerRef.current) clearTimeout(syncMessageTimerRef.current);
              setSyncMessage('');
            }}
            className="grid h-6 w-6 shrink-0 place-items-center rounded-full text-white/50 transition hover:bg-white/10 hover:text-white"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}
    </main>
  );
  return <>{recordingTrimOverlay}{stationPage}</>;
};

const SongAssistant = ({ audience, query, displayMode, barrageMode, intimateMode, fillMode, onQueryChange, onResetSearch, onDisplayModeChange, onBarrageModeChange, onIntimateModeChange, onFillModeChange, onShowPopular, onSwitchShowcase, onShuffleAudience, onManageAudience, audienceSongFilter, onToggleAudienceSongFilter, onClose }: {
  audience: boolean;
  query: string;
  displayMode: SongDisplayMode;
  barrageMode: boolean;
  intimateMode: boolean;
  fillMode: boolean;
  onQueryChange: (value: string) => void;
  onResetSearch: () => void;
  onDisplayModeChange: (mode: SongDisplayMode) => void;
  onBarrageModeChange: (enabled: boolean) => void;
  onIntimateModeChange: (enabled: boolean) => void;
  onFillModeChange: (enabled: boolean) => void;
  onShowPopular: () => void;
  onSwitchShowcase: () => void;
  onShuffleAudience?: () => void;
  onManageAudience?: () => void;
  audienceSongFilter: AudienceSongTag | null;
  onToggleAudienceSongFilter: (tag: AudienceSongTag) => void;
  onClose: () => void;
}) => (
  <>
    <button type="button" aria-label="关闭歌曲助手" onClick={onClose} className="fixed inset-0 z-40 bg-black/30 backdrop-blur-[2px]" />
    <aside aria-label="歌曲助手栏" className="fixed right-0 top-0 z-50 h-full w-[min(24rem,88vw)] overflow-y-auto border-l border-white/10 bg-[#09070d]/88 p-5 text-white shadow-[-24px_0_80px_rgba(0,0,0,.45)] backdrop-blur-2xl">
      <header className="flex items-center justify-between border-b border-white/10 pb-5">
        <div><p className="text-[10px] font-black tracking-[0.25em] text-orange-200/55">JIEYOU ASSISTANT</p><h2 className="mt-1 text-2xl font-black">💪 助手栏</h2></div>
        <button type="button" onClick={onClose} className="grid h-10 w-10 place-items-center rounded-full border border-white/10 text-white/55 transition hover:bg-white/10 hover:text-white"><X className="h-4 w-4" /></button>
      </header>
      <div className="mt-6 space-y-4">
        {!audience && <>
        <details className="group overflow-hidden rounded-2xl border border-white/10 bg-white/[.035]">
          <summary className="flex cursor-pointer list-none items-center justify-between px-4 py-4"><span className="text-lg font-bold">🔎 检索</span><ChevronRight className="h-4 w-4 text-white/45 transition group-open:rotate-90" /></summary>
          <div className="space-y-3 border-t border-white/[.06] p-3">
            <label className="flex items-center rounded-xl bg-white/[.055] px-3 py-2.5 focus-within:ring-1 focus-within:ring-cyan-200/45">
              <Search className="mr-2 h-4 w-4 text-cyan-100/70" />
              <input value={query} onChange={(event) => onQueryChange(event.target.value)} placeholder="搜索歌名或歌手" className="min-w-0 flex-1 bg-transparent text-sm text-white outline-none placeholder:text-white/35" />
            </label>
            <button type="button" onClick={onResetSearch} className="w-full rounded-xl bg-white/[.07] px-3 py-2 text-xs font-bold text-white/70 transition hover:bg-white/[.12] hover:text-white">重置</button>
          </div>
        </details>

        <details className="group overflow-hidden rounded-2xl border border-white/10 bg-white/[.035]">
          <summary className="flex cursor-pointer list-none items-center justify-between px-4 py-4"><span className="text-lg font-bold">⭐ 歌曲展示</span><ChevronRight className="h-4 w-4 text-white/45 transition group-open:rotate-90" /></summary>
          <div className="space-y-3 border-t border-white/[.06] p-3">
            <div className="flex items-center justify-between gap-3 rounded-xl bg-white/[.055] px-3 py-2.5">
              <span className="text-sm text-white/90">随机部分（60首，刷新重置）</span>
              <label className="inline-flex shrink-0 items-center gap-2"><input type="checkbox" checked={displayMode === 'random'} onChange={(event) => onDisplayModeChange(event.target.checked ? 'random' : 'full')} className="accent-cyan-300" /><span className="text-xs text-white/70">{displayMode === 'random' ? '开启' : '关闭'}</span></label>
            </div>
            <div className="flex items-center justify-between gap-3 rounded-xl bg-white/[.055] px-3 py-2.5">
              <span className="text-sm text-white/90">完全展示（全部歌曲）</span>
              <label className="inline-flex shrink-0 items-center gap-2"><input type="checkbox" checked={displayMode === 'full'} onChange={(event) => onDisplayModeChange(event.target.checked ? 'full' : 'random')} className="accent-cyan-300" /><span className="text-xs text-white/70">{displayMode === 'full' ? '开启' : '关闭'}</span></label>
            </div>
            <p className="px-1 text-xs leading-5 text-white/45">提示：使用“检索”时总是展示所有匹配歌曲。</p>
          </div>
        </details>

        <details className="group overflow-hidden rounded-2xl border border-white/10 bg-white/[.035]">
          <summary className="flex cursor-pointer list-none items-center justify-between px-4 py-4"><span className="text-lg font-bold">💬 弹幕</span><ChevronRight className="h-4 w-4 text-white/45 transition group-open:rotate-90" /></summary>
          <div className="space-y-3 border-t border-white/[.06] p-3">
            <div className="flex items-center justify-between rounded-xl bg-white/[.055] px-3 py-3">
              <div><div className="text-sm text-white/90">弹幕模式</div><div className="mt-1 text-xs text-white/55">只保留星空与歌曲</div></div>
              <button type="button" role="switch" aria-checked={barrageMode} aria-label="弹幕模式" onClick={() => onBarrageModeChange(!barrageMode)} className={`relative h-7 w-12 rounded-full border transition-colors duration-200 ${barrageMode ? 'border-emerald-300/60 bg-emerald-400/80' : 'border-white/20 bg-white/10'}`}>
                <span className={`absolute left-0 top-1 h-5 w-5 rounded-full bg-white shadow-md transition-transform duration-200 ${barrageMode ? 'translate-x-6' : 'translate-x-1'}`} />
              </button>
            </div>
            <div className="flex items-center justify-between rounded-xl bg-white/[.055] px-3 py-3">
              <div><div className="text-sm text-white/90">亲密模式</div><div className="mt-1 text-xs text-white/55">弹幕横纵间距减半</div></div>
              <button type="button" role="switch" aria-checked={intimateMode} aria-label="亲密模式" onClick={() => onIntimateModeChange(!intimateMode)} className={`relative h-7 w-12 rounded-full border transition-colors duration-200 ${intimateMode ? 'border-emerald-300/60 bg-emerald-400/80' : 'border-white/20 bg-white/10'}`}>
                <span className={`absolute left-0 top-1 h-5 w-5 rounded-full bg-white shadow-md transition-transform duration-200 ${intimateMode ? 'translate-x-6' : 'translate-x-1'}`} />
              </button>
            </div>
            <div className="flex items-center justify-between rounded-xl bg-white/[.055] px-3 py-3">
              <div><div className="text-sm text-white/90">填充模式</div><div className="mt-1 text-xs text-white/55">循环补齐弹幕，减少屏幕空白</div></div>
              <button type="button" role="switch" aria-checked={fillMode} aria-label="填充模式" onClick={() => onFillModeChange(!fillMode)} className={`relative h-7 w-12 rounded-full border transition-colors duration-200 ${fillMode ? 'border-emerald-300/60 bg-emerald-400/80' : 'border-white/20 bg-white/10'}`}>
                <span className={`absolute left-0 top-1 h-5 w-5 rounded-full bg-white shadow-md transition-transform duration-200 ${fillMode ? 'translate-x-6' : 'translate-x-1'}`} />
              </button>
            </div>
          </div>
        </details>

        <button type="button" onClick={onShowPopular} className="flex w-full items-center justify-between rounded-2xl border border-violet-200/15 bg-violet-300/[.06] p-4 text-left transition hover:border-violet-200/35"><span><strong className="block">查看热门歌曲</strong><small className="mt-1 block text-white/40">回到全屏彩色弹幕</small></span><ChevronRight className="h-5 w-5 text-violet-200/55" /></button>
        </>}
        {audience && <button type="button" onClick={onShuffleAudience} disabled={!onShuffleAudience} className="flex w-full items-center rounded-2xl border border-white/15 bg-white/5 p-4 text-left font-bold text-white/80 transition enabled:hover:bg-white/10 disabled:opacity-40">歌曲随机</button>}
        {onManageAudience && <button type="button" onClick={onManageAudience} className="flex w-full items-center gap-3 rounded-2xl border border-amber-200/20 bg-amber-200/10 p-4 text-left font-bold text-amber-100 transition hover:bg-amber-200/15"><ListMusic className="h-5 w-5" />管理观众点歌<ChevronRight className="ml-auto h-5 w-5" /></button>}
        {audience && audienceSongTags.map(tag => {
          const { label, icon: Icon, pressedClass } = AUDIENCE_SONG_TAGS[tag];
          const pressed = audienceSongFilter === tag;
          return <button key={tag} type="button" aria-pressed={pressed} onClick={() => onToggleAudienceSongFilter(tag)} className={`flex w-full items-center gap-3 rounded-2xl border border-white/15 bg-white/5 p-4 text-left font-bold text-white/80 transition hover:bg-white/10 ${pressedClass}`}><Icon className="h-5 w-5" />{label}{pressed && <Check className="ml-auto h-5 w-5" />}</button>;
        })}
        <button type="button" onClick={onSwitchShowcase} className="flex w-full items-center gap-3 rounded-2xl border border-white/15 bg-white/5 p-4 text-left font-bold text-white/80 transition hover:bg-white/10"><ArrowLeftRight className="h-5 w-5" />切换到{audience ? '热门歌曲' : '观众点歌'}</button>
      </div>
    </aside>
  </>
);

const AvatarAdjustmentPanel = ({ artist, avatar, adjustment, onUpload, onChange, onReset, onDone }: {
  artist: string | null;
  avatar?: ArtistAvatar;
  adjustment: AvatarAdjustment | null;
  onUpload: (file: File) => void;
  onChange: (patch: Partial<AvatarAdjustment>) => void;
  onReset: () => void;
  onDone: () => void;
}) => {
  if (!artist) {
    return <div className="rounded-2xl border border-dashed border-orange-200/20 bg-orange-950/10 px-5 py-4 text-sm text-white/45">点击任一歌手卡片，即可上传或手动调整头像。</div>;
  }

  const currentAdjustment = adjustment ?? { x: 50, y: 50, scale: 1, rotation: 0 };
  const controls = [
    { label: '左右', key: 'x', min: 0, max: 100, step: 1, value: currentAdjustment.x },
    { label: '上下', key: 'y', min: 0, max: 100, step: 1, value: currentAdjustment.y },
    { label: '缩放', key: 'scale', min: 1, max: 4, step: 0.05, value: currentAdjustment.scale },
    { label: '旋转', key: 'rotation', min: -30, max: 30, step: 1, value: currentAdjustment.rotation },
  ] as const;

  return (
    <section className="rounded-[1.5rem] border border-orange-200/20 bg-black/45 p-4 sm:p-5">
      <div className="flex flex-col gap-5 sm:flex-row sm:items-center">
        <span className="relative mx-auto grid h-24 w-24 shrink-0 place-items-center overflow-hidden rounded-full border border-orange-200/30 bg-black sm:mx-0">
          {avatar && adjustment ? <ArtistAvatarImage avatar={avatar} adjustment={adjustment} alt={`${artist}头像预览`} /> : <Mic2 className="h-8 w-8 text-orange-200/55" />}
        </span>
        <div className="min-w-0 flex-1">
          <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
            <div><p className="text-[10px] font-black tracking-[0.2em] text-orange-300/65">头像设置</p><h2 className="mt-1 font-bold">{artist}</h2></div>
            <div className="flex flex-wrap gap-2">
              <label className="inline-flex cursor-pointer items-center gap-1 rounded-full border border-orange-200/25 bg-orange-300/10 px-3 py-2 text-xs font-bold text-orange-100 transition hover:bg-orange-300/20"><Upload className="h-3.5 w-3.5" />{avatar ? '更换头像' : '上传头像'}<input type="file" accept="image/*" className="sr-only" onChange={(event) => { const file = event.target.files?.[0]; if (file) onUpload(file); event.target.value = ''; }} /></label>
              {avatar && <button type="button" onClick={onReset} className="inline-flex items-center gap-1 rounded-full border border-white/10 px-3 py-2 text-xs text-white/55 hover:text-white"><RotateCcw className="h-3.5 w-3.5" />重置</button>}
              <button type="button" onClick={onDone} className="rounded-full bg-orange-300 px-4 py-2 text-xs font-bold text-black">完成</button>
            </div>
          </div>
          {avatar ? <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            {controls.map(({ label, key, min, max, step, value }) => (
              <label key={key} className="text-xs text-white/50"><span className="mb-2 flex justify-between"><b className="text-white/75">{label}</b><span>{Number(value).toFixed(key === 'scale' ? 2 : 0)}</span></span><input type="range" min={min} max={max} step={step} value={value} onChange={(event) => onChange({ [key]: Number(event.target.value) })} className="w-full accent-orange-300" /></label>
            ))}
          </div> : <p className="rounded-xl border border-dashed border-white/10 bg-white/[.025] px-4 py-3 text-sm text-white/40">该歌手还没有头像，请先上传图片；上传后即可调整位置、缩放和旋转。</p>}
        </div>
      </div>
    </section>
  );
};

const SearchBox = ({ query, setQuery }: { query: string; setQuery: (value: string) => void }) => (
  <label className="flex h-13 items-center gap-3 rounded-2xl border border-white/10 bg-black/30 px-4 focus-within:border-orange-300/45">
    <Search className="h-5 w-5 text-orange-200/55" /><input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="搜索歌名或歌手" className="h-13 min-w-0 flex-1 bg-transparent text-base outline-none placeholder:text-white/30" />
  </label>
);

const AccountSongRequestStation = (props: SongRequestStationProps) => {
  const [account, setAccount] = useState(() => readBrowserSongRecordSession()?.alias.trim().toLowerCase() || '');
  const [loaded, setLoaded] = useState<{ account: string; storage: ArtistSettingsStorage } | null>(null);
  const [storageError, setStorageError] = useState('');
  const [storageRetry, setStorageRetry] = useState(0);
  useEffect(() => {
    const refresh = () => setAccount(readBrowserSongRecordSession()?.alias.trim().toLowerCase() || '');
    window.addEventListener(SONG_REQUEST_SESSION_EVENT, refresh);
    return () => window.removeEventListener(SONG_REQUEST_SESSION_EVENT, refresh);
  }, []);
  useEffect(() => {
    let active = true;
    setStorageError('');
    const scope = account && !isFeaturedSongManager(account) ? `account:${account}` : 'shared';
    openArtistSettingsStorage(scope, window.localStorage).then((storage) => {
      if (active) setLoaded({ account, storage });
    }).catch((error) => { if (active) setStorageError(artistSettingsStorageError(error)); });
    return () => { active = false; };
  }, [account, storageRetry]);
  if (storageError || !loaded || loaded.account !== account) {
    return <div className="grid min-h-screen place-items-center bg-black px-6 text-center text-white/70">
      <div>
        <p role={storageError ? 'alert' : 'status'}>{storageError || '正在读取歌单和头像…'}</p>
        {storageError && <button type="button" onClick={() => setStorageRetry((value) => value + 1)} className="mt-4 rounded-full border border-orange-200/30 px-5 py-2 text-orange-100">重试</button>}
        {props.canReturnToUniverse && <button type="button" onClick={props.onBack} className="ml-3 mt-4 rounded-full border border-white/20 px-5 py-2">宇宙</button>}
      </div>
    </div>;
  }
  return <SongRequestStation key={account} {...props} settingsStorage={loaded.storage} />;
};
export default AccountSongRequestStation;

