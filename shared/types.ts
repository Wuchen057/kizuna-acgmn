export type MediaType = 'anime' | 'comic' | 'music' | 'novel';

export type MediaStatus = 'watching' | 'completed' | 'planned' | 'on_hold' | 'dropped';

export interface StaffMember {
  role: string;
  name: string;
}

export interface CharacterInfo {
  id: number;
  name: string;
  nameCn: string;
  role: string;
  avatar: string;
  cv: string;
}

export interface AnimePlayState {
  kind: 'anime';
  episodeId: number | null;
  episodeNumber: number;
  episodeTitle: string;
  sourceMode: 'local' | 'online_episode' | 'online_override';
  streamUrl?: string | null;
  overrideTitle?: string | null;
  positionSec: number;
  durationSec?: number;
  updatedAt: string;
}

export interface ComicSavedChapter {
  id: string;
  title: string;
  source: 'local' | 'online';
  localPath?: string | null;
  onlineChapterId?: string | null;
  episodeDbId?: number | null;
}

export interface ComicPlayState {
  kind: 'comic';
  sourceMode: 'local' | 'online';
  chapters: ComicSavedChapter[];
  chapterIndex: number;
  chapterTitle: string;
  pageIndex: number;
  scrollTop: number;
  readMode: 'webtoon' | 'single' | 'double_rtl';
  updatedAt: string;
}

export interface NovelPlayState {
  kind: 'novel';
  filePath: string;
  volumeTitle: string;
  badge?: string;
  chapterIndex: number;
  chapterTitle: string;
  scrollTop: number;
  updatedAt: string;
}

export type LastPlayState = AnimePlayState | ComicPlayState | NovelPlayState;

export interface MediaItem {
  id: number;
  mediaType: MediaType;
  title: string;
  originalTitle: string;
  coverUrl: string;
  localCoverPath: string | null;
  releaseDate: string;
  releaseYear: number | null;
  releaseSeason: string | null;
  ratingExternal: number | null;
  ratingPersonal: number | null;
  status: MediaStatus;
  progress: number;
  totalUnits: number | null;
  synopsis: string;
  tags: string[];
  staff: StaffMember[];
  characters: CharacterInfo[];
  bangumiId: number | null;
  imdbId?: string | null;
  imdbSeason?: number | null;
  localFolderPath: string | null;
  lastPlayState: LastPlayState | null;
  addedAt: string;
  updatedAt: string;
  finishedAt: string | null;
}

export interface MediaEpisode {
  id: number;
  mediaId: number;
  number: number;
  sort: number;
  title: string;
  titleCn: string;
  airDate: string;
  duration: string;
  watched: boolean;
  lastPositionSec: number;
  localPath: string | null;
  streamUrl: string | null;
  imdbEpisodeId?: string | null;
  imdbRating?: number | null;
  imdbVotes?: number | null;
}

export interface MediaRelation {
  id: number;
  sourceMediaId: number;
  targetBangumiId: number | null;
  targetMediaId: number | null;
  relationType: string;
  title: string;
  mediaType: MediaType;
  coverUrl: string;
}

export interface MediaNote {
  id: number;
  mediaId: number;
  episodeNumber: number | null;
  content: string;
  imagePath: string | null;
  timestampSec: number | null;
  createdAt: string;
}

export interface ContentSource {
  id: number;
  name: string;
  mediaType: MediaType;
  kind: 'local' | 'stream' | 'plugin';
  baseUrl: string;
  enabled: boolean;
  configJson: string;
  createdAt: string;
}

export interface BangumiSearchResult {
  id: number;
  bgmType: number;
  mediaType: MediaType;
  name: string;
  nameCn: string;
  summary: string;
  date: string;
  score: number | null;
  rank: number | null;
  coverUrl: string;
  tags: string[];
  eps: number | null;
}

export interface MediaDetailBundle {
  item: MediaItem;
  episodes: MediaEpisode[];
  relations: MediaRelation[];
  notes: MediaNote[];
}

export interface DashboardStats {
  totalByType: Record<MediaType, number>;
  completedByType: Record<MediaType, number>;
  watchingCount: number;
  totalEpisodesWatched: number;
  totalNotes: number;
  averageScore: number | null;
  recentItems: MediaItem[];
  continueWatching: Array<{
    media: MediaItem;
    nextEpisode: MediaEpisode | null;
  }>;
}

// ---------- Online Anime Source Engine ----------
export interface OnlineAnimeEpisode {
  title: string;
  url: string;
  isDirectStream: boolean;
}

export interface OnlineAnimeLine {
  lineName: string;
  isM3u8: boolean;
  verified?: boolean;
  episodes: OnlineAnimeEpisode[];
}

export interface OnlineAnimeResult {
  sourceId: number;
  sourceName: string;
  vodId: string;
  title: string;
  pic: string;
  remarks: string;
  year: string;
  typeName: string;
  matchScore: number;
  verifiedPlayable: boolean;
  resolutionHeight?: number;
  bitrateKbps?: number;
  resolutionLabel?: string;
  lines: OnlineAnimeLine[];
}

// ---------- Danmaku System ----------
export type DanmakuMode = 'scroll' | 'top' | 'bottom';

export interface DanmakuItem {
  id: string;
  time: number;
  mode: DanmakuMode;
  color: string;
  text: string;
  source: 'local' | 'bilibili' | 'dandan' | 'xml';
}

// ---------- Comic Reader (Local + MangaDex Online) ----------
export interface OnlineComicResult {
  id: string;
  title: string;
  altTitle: string;
  coverUrl: string;
  status: string;
  year: number | null;
  tags: string[];
  description: string;
}

export interface OnlineComicChapter {
  id: string;
  chapter: string;
  volume: string;
  title: string;
  language: string;
  pages: number;
  publishAt: string;
}

// ---------- Novel Reader (Local EPUB / TXT + Online Search) ----------
export interface NovelChapter {
  index: number;
  title: string;
  paragraphs: string[];
  images: string[];
}

export interface NovelBook {
  title: string;
  format: 'epub' | 'txt' | 'online';
  chapters: NovelChapter[];
  illustrations: string[];
}

export interface OnlineNovelResult {
  id: string;
  source: 'novelia';
  sourceLabel: string;
  title: string;
  originalTitle: string;
  author: string;
  artist: string;
  coverUrl: string;
  description: string;
}

export interface OnlineNovelVolume {
  id: string;
  novelId: string;
  volumeFile: string;
  title: string;
  downloadUrl: string;
  cachedLocalPath: string | null;
}

export interface BiliQrGenerateResult {
  url: string;
  qrcodeKey: string;
}

export interface BiliQrPollResult {
  status: 'waiting' | 'scanned' | 'expired' | 'success' | 'error';
  message: string;
  userName?: string;
  userAvatar?: string;
}

export interface BiliCommentItem {
  rpid: string;
  root: string;
  parent: string;
  uname: string;
  avatar: string;
  level: number;
  isVip: boolean;
  isPinned: boolean;
  message: string;
  ctime: number;
  likeCount: number;
  liked: boolean;
  subReplyCount: number;
  location: string;
  previewReplies: BiliCommentItem[];
}

export interface BiliCommentsPage {
  bvid: string;
  aid: number;
  totalCount: number;
  page: number;
  hasMore: boolean;
  canPost: boolean;
  loginHint?: string;
  items: BiliCommentItem[];
}

// ---------- Dedicated ACG Music Player ----------
export interface MusicTrack {
  id: string;
  mediaId?: number;
  title: string;
  artist: string;
  album: string;
  coverUrl: string;
  durationSec: number;
  audioUrl: string;
  bvid?: string | null;
  localPath?: string | null;
  lrcText?: string | null;
  releaseDate?: string;
  source: 'local' | 'online';
}

export interface OnlineMusicResult {
  id: string;
  source: 'bilibili' | 'itunes';
  sourceLabel: string;
  title: string;
  artist: string;
  album: string;
  coverUrl: string;
  bvid?: string;
  previewUrl?: string;
  durationSec: number;
  durationLabel: string;
  releaseDate?: string;
}

export interface MusicPlaylistSummary {
  id: number;
  name: string;
  description: string;
  coverUrl: string;
  isDefault: boolean;
  trackCount: number;
  createdAt: string;
  updatedAt: string;
}

export interface MusicPlaylistTrack {
  id: number;
  playlistId: number;
  trackKey: string;
  title: string;
  artist: string;
  album: string;
  coverUrl: string;
  durationSec: number;
  source: 'local' | 'online';
  bvid: string | null;
  audioUrl: string;
  localPath: string | null;
  sourceLabel: string;
  releaseDate: string;
  addedAt: string;
}

export interface MusicPlaylistDetail extends MusicPlaylistSummary {
  tracks: MusicPlaylistTrack[];
}

export interface AddPlaylistTrackInput {
  trackKey: string;
  title: string;
  artist?: string;
  album?: string;
  coverUrl?: string;
  durationSec?: number;
  source?: 'local' | 'online';
  bvid?: string | null;
  audioUrl?: string;
  localPath?: string | null;
  sourceLabel?: string;
  releaseDate?: string;
}

// ---------- Personalization & Annual Analytics ----------
export interface UserPreferences {
  dynamicTheme: boolean;
  accentPreset: string;
  wallpaperMode: 'builtin' | 'custom';
  wallpaperBuiltin: string;
  wallpaperCustomPath: string | null;
  wallpaperOpacity: number;
  wallpaperBlur: number;
  dandanAppId: string;
  dandanAppSecret: string;
  customDanmakuApi: string;
  biliSessdata: string;
  biliJct: string;
  biliUserName: string;
  biliUserAvatar: string;
  mpvPath: string;
  preferMpvForLocal: boolean;
  mpvHardwareDecode: boolean;
  mpvAnime4K: boolean;
  autoCheckUpdate: boolean;
  updateMirrorUrl: string;
}

export type AppUpdateStatus =
  | 'idle'
  | 'checking'
  | 'up-to-date'
  | 'available'
  | 'downloading'
  | 'downloaded'
  | 'error';

export interface AppUpdateReleaseInfo {
  version: string;
  tagName: string;
  name: string;
  publishedAt: string;
  releaseNotes: string;
  htmlUrl: string;
  assetName: string | null;
  assetSize: number;
  downloadUrl: string | null;
  assetKind: 'exe' | 'msi' | 'zip' | 'none';
}

export interface AppUpdateState {
  status: AppUpdateStatus;
  currentVersion: string;
  repo: string;
  isPackaged: boolean;
  checkedAt: string | null;
  release: AppUpdateReleaseInfo | null;
  downloadedBytes: number;
  totalBytes: number;
  percent: number;
  speedBytesPerSec: number;
  downloadedFilePath: string | null;
  message: string;
  error: string | null;
}

export interface MpvStatusInfo {
  installed: boolean;
  resolvedPath: string | null;
  version: string | null;
  shaderDir: string;
  shaderCount: number;
}

export type AnnualReportDimension = 'watched' | 'release';

export interface AnnualTopImdbEpisode {
  episodeId: number;
  mediaId: number;
  mediaTitle: string;
  coverUrl: string;
  localCoverPath: string | null;
  releaseYear: number | null;
  episodeNumber: number;
  episodeTitle: string;
  imdbEpisodeId: string | null;
  imdbRating: number;
  imdbVotes: number;
}

export interface AnnualReportData {
  year: number | 'all';
  dimension: AnnualReportDimension;
  availableYears: number[];
  totalAdded: number;
  totalCompleted: number;
  totalEpisodesWatched: number;
  totalNotes: number;
  averagePersonalScore: number | null;
  animeBangumiCount: number;
  animeBangumiAverage: number | null;
  animeBangumiDistribution: Array<{ label: string; min: number; max: number; count: number }>;
  byType: Record<MediaType, number>;
  monthlyActivity: Array<{ month: number; added: number; completed: number; released: number }>;
  scoreDistribution: Array<{ score: number; count: number }>;
  topTags: Array<{ tag: string; count: number }>;
  topPeople: Array<{ name: string; role: string; count: number }>;
  heatmap: Array<{ date: string; count: number }>;
  topRatedItems: MediaItem[];
  topBangumiWorks: MediaItem[];
  topImdbEpisodes: AnnualTopImdbEpisode[];
}

export interface AppSettings {
  dataDir: string;
  dbPath: string;
  dbEngine: string;
  cacheDir: string;
  thumbsDir: string;
  thumbCount: number;
  thumbSizeMB: number;
  screenshotsDir: string;
  preferences: UserPreferences;
}

export interface CreateManualMediaInput {
  mediaType: MediaType;
  title: string;
  originalTitle?: string;
  coverUrl?: string;
  releaseDate?: string;
  totalUnits?: number | null;
  status?: MediaStatus;
  synopsis?: string;
  tags?: string[];
}

export interface UpdateMediaInput {
  id: number;
  title?: string;
  originalTitle?: string;
  coverUrl?: string;
  releaseDate?: string;
  status?: MediaStatus;
  ratingPersonal?: number | null;
  ratingExternal?: number | null;
  progress?: number;
  totalUnits?: number | null;
  synopsis?: string;
  tags?: string[];
  localFolderPath?: string | null;
  finishedAt?: string | null;
}

export interface UpdateEpisodeInput {
  id: number;
  watched?: boolean;
  lastPositionSec?: number;
  localPath?: string | null;
  streamUrl?: string | null;
}

export interface ImdbTitleCandidate {
  id: string;
  title: string;
  year: number | null;
  kind: string;
  posterUrl: string;
}

export interface ImdbSyncProgress {
  stage: 'matching' | 'downloading' | 'parsing' | 'saving' | 'done';
  message: string;
  percent: number;
}

export interface ImdbImportResult {
  imdbId: string;
  imdbTitle: string;
  season: number;
  availableSeasons: number[];
  showRating: number | null;
  showVotes: number | null;
  matchedCount: number;
  totalImdbEpisodesInSeason: number;
}

export interface ImdbCacheStatus {
  cached: boolean;
  updatedAt: string | null;
  totalSizeMb: number;
}

// ---------- Character Guessr (角色猜猜) ----------
export type GuessrPresetId = 'beginner' | 'veteran' | 'classic' | 'strict' | 'my_library' | 'custom';

export interface GuessrConfig {
  preset: GuessrPresetId;
  poolSource: 'bangumi' | 'my_library';
  yearStart: number;
  yearEnd: number;
  topN: number;
  onlyProtagonists: boolean;
  maxGuesses: number;
  allowWorkSearch: boolean;
  textHintThresholds: number[];
  imageHintThreshold: number | null;
  turnTimeLimitSec: number;
}

export interface GuessrCharacterSearchHit {
  id: number;
  name: string;
  nameCn: string;
  avatar: string;
  gender: string;
  collects: number;
}

export interface GuessrWorkSearchHit {
  id: number;
  name: string;
  nameCn: string;
  cover: string;
  date: string;
  score: number | null;
}

export interface GuessrWorkCharacter {
  id: number;
  name: string;
  nameCn: string;
  avatar: string;
  relation: string;
}

export interface GuessrCharacterProfile {
  id: number;
  name: string;
  nameCn: string;
  avatar: string;
  gender: 'female' | 'male' | 'unknown';
  genderLabel: string;
  collects: number;
  animeCount: number;
  maxScore: number | null;
  earliestYear: number | null;
  latestYear: number | null;
  cvs: string[];
  tags: string[];
  animeWorks: Array<{
    id: number;
    name: string;
    date: string;
    score: number | null;
    role: string;
  }>;
  summary: string;
}

export type GuessrCellMatch = 'correct' | 'partial' | 'wrong';

export interface GuessrNumericFeedback {
  value: number | null;
  match: GuessrCellMatch;
  direction: 'up' | 'down' | 'exact' | 'none';
}

export interface GuessrGuessFeedback {
  character: GuessrCharacterProfile;
  isTarget: boolean;
  genderMatch: GuessrCellMatch;
  popularity: GuessrNumericFeedback;
  animeCount: GuessrNumericFeedback;
  maxScore: GuessrNumericFeedback;
  earliestYear: GuessrNumericFeedback;
  latestYear: GuessrNumericFeedback;
  tags: Array<{ text: string; kind: 'cv' | 'tag'; matched: boolean }>;
  sharedWorks: string[];
}

export interface GuessrRoundStartResult {
  roundId: string;
  poolInfo: string;
  maxGuesses: number;
  fallbackNotice?: string;
}

export interface GuessrHintResult {
  textHints: string[];
  imageDataUrl: string | null;
}

export interface GuessrRoundReveal {
  target: GuessrCharacterProfile;
  sourceWorkTitle: string;
}

export interface CreateNoteInput {
  mediaId: number;
  episodeNumber?: number | null;
  content: string;
  imageDataUrl?: string | null;
  timestampSec?: number | null;
}

export interface KizunaAPI {
  // Library & Dashboard
  getDashboardStats: () => Promise<DashboardStats>;
  getAnnualReport: (year?: number | 'all', dimension?: AnnualReportDimension) => Promise<AnnualReportData>;
  listMedia: (filter?: { mediaType?: MediaType; status?: MediaStatus | 'all'; query?: string }) => Promise<MediaItem[]>;
  getMediaDetail: (id: number) => Promise<MediaDetailBundle | null>;
  createManualMedia: (input: CreateManualMediaInput) => Promise<MediaItem>;
  updateMedia: (input: UpdateMediaInput) => Promise<MediaItem>;
  batchUpdateMediaStatus: (ids: number[], status: MediaStatus) => Promise<number>;
  batchDeleteMedia: (ids: number[]) => Promise<number>;
  savePlayState: (mediaId: number, state: LastPlayState) => Promise<void>;
  deleteMedia: (id: number) => Promise<void>;

  // Bangumi Metadata Scraper
  searchBangumi: (query: string, mediaType: MediaType) => Promise<BangumiSearchResult[]>;
  importFromBangumi: (bangumiId: number, mediaType: MediaType, initialStatus?: MediaStatus) => Promise<MediaItem>;
  refreshBangumiMetadata: (mediaId: number) => Promise<MediaDetailBundle>;
  syncBangumiRelations: (mediaId: number) => Promise<MediaRelation[]>;

  // IMDb Official Episode Ratings (datasets.imdbws.com)
  searchImdbTitles: (query: string) => Promise<ImdbTitleCandidate[]>;
  getImdbCacheStatus: () => Promise<ImdbCacheStatus>;
  importImdbEpisodeRatings: (
    mediaId: number,
    options?: { imdbId?: string; season?: number; forceRefreshDataset?: boolean },
  ) => Promise<ImdbImportResult>;
  onImdbProgress: (cb: (progress: ImdbSyncProgress) => void) => () => void;

  // Episodes & Local File Binding
  updateEpisode: (input: UpdateEpisodeInput) => Promise<MediaEpisode>;
  addEpisode: (mediaId: number, title: string, localPath?: string | null, streamUrl?: string | null) => Promise<MediaEpisode>;
  pickVideoFile: (episodeId: number) => Promise<MediaEpisode | null>;
  bindLocalFolder: (mediaId: number) => Promise<{ matchedCount: number; folderPath: string } | null>;

  // Online Anime Search & Stream Binding
  searchOnlineAnime: (keyword: string) => Promise<OnlineAnimeResult[]>;
  bindOnlineAnimeLine: (mediaId: number, episodes: OnlineAnimeEpisode[]) => Promise<number>;

  // Danmaku Engine
  getLocalDanmaku: (mediaId: number, episodeNumber: number) => Promise<DanmakuItem[]>;
  sendDanmaku: (input: {
    mediaId: number;
    episodeNumber: number;
    time: number;
    mode: DanmakuMode;
    color: string;
    text: string;
  }) => Promise<DanmakuItem>;
  fetchBilibiliDanmaku: (cid: string) => Promise<DanmakuItem[]>;
  fetchOnlineDanmaku: (
    keyword: string,
    episodeNumber: number,
    bangumiId?: number | null,
    originalTitle?: string,
  ) => Promise<{ source: string; items: DanmakuItem[] }>;
  pickDanmakuFile: () => Promise<DanmakuItem[] | null>;

  // Comic Reader (Local CBZ/Folder + Online MangaDex)
  bindComicLocalSource: (mediaId: number, mode: 'folder' | 'archive') => Promise<{ addedCount: number } | null>;
  loadLocalComicPages: (localPath: string) => Promise<string[]>;
  searchOnlineComic: (keyword: string) => Promise<OnlineComicResult[]>;
  getOnlineComicChapters: (mangaId: string) => Promise<OnlineComicChapter[]>;
  getOnlineComicPages: (chapterId: string, dataSaver?: boolean) => Promise<string[]>;

  // Light Novel Reader (Local EPUB/TXT + Original Japanese Light Novel Wenku EPUB)
  pickNovelFiles: (mediaId: number) => Promise<{ addedCount: number } | null>;
  loadLocalNovel: (filePath: string) => Promise<NovelBook>;
  searchOnlineNovel: (keyword: string) => Promise<OnlineNovelResult[]>;
  getOnlineNovelVolumes: (novelId: string) => Promise<{
    title: string;
    authors: string[];
    artists: string[];
    introduction: string;
    volumes: OnlineNovelVolume[];
  }>;
  downloadOnlineNovelVolume: (novelId: string, volumeFile: string) => Promise<string>;

  // Bilibili Account QR Login (Optional Hi-Res Audio & Fast CDN)
  generateBiliLoginQr: () => Promise<BiliQrGenerateResult>;
  pollBiliLoginQr: (qrcodeKey: string) => Promise<BiliQrPollResult>;
  logoutBiliAccount: () => Promise<UserPreferences>;

  // Bilibili Video Comments (View / Sub-Replies / Post Reply / Like)
  getBiliVideoComments: (bvid: string, sort?: 'hot' | 'time', page?: number) => Promise<BiliCommentsPage>;
  getBiliSubComments: (
    bvid: string,
    rootRpid: string,
    page?: number,
  ) => Promise<{ items: BiliCommentItem[]; totalCount: number; page: number; hasMore: boolean }>;
  postBiliComment: (input: {
    bvid: string;
    message: string;
    rootRpid?: string;
    parentRpid?: string;
  }) => Promise<{ item: BiliCommentItem; message: string }>;
  toggleBiliCommentLike: (bvid: string, rpid: string, like: boolean) => Promise<{ ok: boolean; liked: boolean }>;

  // Dedicated ACG Music Player (Local + Full-length Bilibili Audio + Bilingual Lyrics)
  bindMusicLocalSource: (mediaId: number, mode: 'folder' | 'files') => Promise<{ addedCount: number } | null>;
  readLocalLyrics: (audioPath: string) => Promise<string | null>;
  searchOnlineMusic: (keyword: string) => Promise<OnlineMusicResult[]>;
  resolveOnlineMusicStream: (track: OnlineMusicResult) => Promise<{ audioUrl: string; backupUrls: string[]; durationSec: number; qualityLabel: string }>;
  fetchOnlineLyrics: (title: string, artist?: string) => Promise<string | null>;

  // Music Playlists (Custom Playlists + Default "我喜欢")
  listMusicPlaylists: () => Promise<MusicPlaylistSummary[]>;
  getMusicPlaylistDetail: (playlistId: number) => Promise<MusicPlaylistDetail | null>;
  createMusicPlaylist: (name: string, description?: string) => Promise<MusicPlaylistSummary>;
  updateMusicPlaylist: (id: number, name: string, description?: string) => Promise<MusicPlaylistSummary>;
  deleteMusicPlaylist: (id: number) => Promise<void>;
  addTrackToMusicPlaylist: (
    playlistId: number,
    track: AddPlaylistTrackInput,
  ) => Promise<{ added: boolean; trackCount: number }>;
  removeTrackFromMusicPlaylist: (playlistId: number, trackId: number) => Promise<void>;
  batchRemoveTracksFromMusicPlaylist: (playlistId: number, trackIds: number[]) => Promise<number>;
  batchCopyTracksToMusicPlaylist: (
    sourcePlaylistId: number,
    targetPlaylistId: number,
    trackIds: number[],
  ) => Promise<{ addedCount: number }>;

  // Notes & Screenshots
  createNote: (input: CreateNoteInput) => Promise<MediaNote>;
  deleteNote: (noteId: number) => Promise<void>;

  // Content Sources
  listSources: () => Promise<ContentSource[]>;
  addSource: (source: Omit<ContentSource, 'id' | 'createdAt'>) => Promise<ContentSource>;
  toggleSource: (id: number, enabled: boolean) => Promise<void>;
  deleteSource: (id: number) => Promise<void>;

  // Performance, MPV Engine & Thumbnails
  getMpvStatus: () => Promise<MpvStatusInfo>;
  pickMpvExecutable: () => Promise<string | null>;
  openShadersFolder: () => Promise<void>;
  launchMpvPlayback: (input: {
    mediaId: number;
    episodeId: number | null;
    episodeNumber: number;
    title: string;
    target: string;
    startSec: number;
  }) => Promise<{ launched: boolean; message: string }>;
  onMpvProgress: (
    cb: (payload: { mediaId: number; episodeNumber: number; positionSec: number; durationSec: number; finished: boolean }) => void,
  ) => () => void;
  clearThumbCache: () => Promise<{ cleared: number }>;

  // Personalization, Settings & System
  getSettings: () => Promise<AppSettings>;
  updatePreferences: (patch: Partial<UserPreferences>) => Promise<UserPreferences>;
  pickWallpaperImage: () => Promise<string | null>;
  openDataFolder: () => Promise<void>;
  openExternalUrl: (url: string) => Promise<void>;
  toMediaUrl: (localPath: string | null) => string | null;
  toThumbUrl: (localPath: string | null, width?: number) => string | null;

  // App Auto-Updater (GitHub Releases)
  getUpdateState: () => Promise<AppUpdateState>;
  checkForUpdates: () => Promise<AppUpdateState>;
  downloadUpdate: () => Promise<AppUpdateState>;
  cancelUpdateDownload: () => Promise<AppUpdateState>;
  installDownloadedUpdate: () => Promise<{ ok: boolean; message: string }>;
  openUpdatesFolder: () => Promise<void>;
  onUpdateStateChange: (cb: (state: AppUpdateState) => void) => () => void;

  // Character Guessr (角色猜猜 - 单人趣味游戏)
  startGuessrRound: (config: GuessrConfig) => Promise<GuessrRoundStartResult>;
  searchGuessrCharacters: (query: string) => Promise<GuessrCharacterSearchHit[]>;
  searchGuessrWorks: (query: string) => Promise<GuessrWorkSearchHit[]>;
  getGuessrWorkCharacters: (subjectId: number) => Promise<GuessrWorkCharacter[]>;
  submitGuessrGuess: (roundId: string, characterId: number) => Promise<GuessrGuessFeedback>;
  getGuessrHint: (roundId: string, includeImage: boolean, count: number) => Promise<GuessrHintResult>;
  revealGuessrRound: (roundId: string) => Promise<GuessrRoundReveal>;
}

declare global {
  interface Window {
    kizuna: KizunaAPI;
  }
}
