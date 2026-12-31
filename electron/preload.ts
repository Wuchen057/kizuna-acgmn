import { contextBridge, ipcRenderer } from 'electron';
import type { KizunaAPI } from '../shared/types';

const api: KizunaAPI = {
  // Library & Dashboard
  getDashboardStats: () => ipcRenderer.invoke('dashboard:stats'),
  getAnnualReport: (year, dimension) => ipcRenderer.invoke('analytics:annual', year, dimension),
  listMedia: (filter) => ipcRenderer.invoke('media:list', filter),
  getMediaDetail: (id) => ipcRenderer.invoke('media:detail', id),
  createManualMedia: (input) => ipcRenderer.invoke('media:create-manual', input),
  updateMedia: (input) => ipcRenderer.invoke('media:update', input),
  batchUpdateMediaStatus: (ids, status) => ipcRenderer.invoke('media:batch-update-status', ids, status),
  batchDeleteMedia: (ids) => ipcRenderer.invoke('media:batch-delete', ids),
  savePlayState: (mediaId, state) => ipcRenderer.invoke('media:save-play-state', mediaId, state),
  deleteMedia: (id) => ipcRenderer.invoke('media:delete', id),

  // Bangumi Metadata
  searchBangumi: (query, mediaType) => ipcRenderer.invoke('bangumi:search', query, mediaType),
  importFromBangumi: (bangumiId, mediaType, initialStatus) =>
    ipcRenderer.invoke('bangumi:import', bangumiId, mediaType, initialStatus),
  refreshBangumiMetadata: (mediaId) => ipcRenderer.invoke('bangumi:refresh', mediaId),
  syncBangumiRelations: (mediaId) => ipcRenderer.invoke('bangumi:sync-relations', mediaId),

  // IMDb Official Episode Ratings
  searchImdbTitles: (query) => ipcRenderer.invoke('imdb:search', query),
  getImdbCacheStatus: () => ipcRenderer.invoke('imdb:cache-status'),
  importImdbEpisodeRatings: (mediaId, options) => ipcRenderer.invoke('imdb:import-episodes', mediaId, options),
  onImdbProgress: (cb) => {
    const listener = (_event: Electron.IpcRendererEvent, progress: any) => cb(progress);
    ipcRenderer.on('imdb:progress', listener);
    return () => ipcRenderer.removeListener('imdb:progress', listener);
  },

  // Episodes & Local File Binding
  updateEpisode: (input) => ipcRenderer.invoke('episode:update', input),
  addEpisode: (mediaId, title, localPath, streamUrl) =>
    ipcRenderer.invoke('episode:add', mediaId, title, localPath, streamUrl),
  pickVideoFile: (episodeId) => ipcRenderer.invoke('episode:pick-video', episodeId),
  bindLocalFolder: (mediaId) => ipcRenderer.invoke('media:bind-folder', mediaId),

  // Online Anime Search & Line Binding
  searchOnlineAnime: (keyword) => ipcRenderer.invoke('online:anime-search', keyword),
  bindOnlineAnimeLine: (mediaId, episodes) => ipcRenderer.invoke('online:anime-bind-line', mediaId, episodes),

  // Danmaku Engine
  getLocalDanmaku: (mediaId, episodeNumber) => ipcRenderer.invoke('danmaku:local-list', mediaId, episodeNumber),
  sendDanmaku: (input) => ipcRenderer.invoke('danmaku:send', input),
  fetchBilibiliDanmaku: (cid) => ipcRenderer.invoke('danmaku:fetch-bili', cid),
  fetchOnlineDanmaku: (keyword, episodeNumber, bangumiId, originalTitle) =>
    ipcRenderer.invoke('danmaku:fetch-online', keyword, episodeNumber, bangumiId, originalTitle),
  pickDanmakuFile: () => ipcRenderer.invoke('danmaku:pick-file'),

  // Comic Reader
  bindComicLocalSource: (mediaId, mode) => ipcRenderer.invoke('comic:bind-local', mediaId, mode),
  loadLocalComicPages: (localPath) => ipcRenderer.invoke('comic:load-local-pages', localPath),
  searchOnlineComic: (keyword) => ipcRenderer.invoke('comic:online-search', keyword),
  getOnlineComicChapters: (mangaId) => ipcRenderer.invoke('comic:online-chapters', mangaId),
  getOnlineComicPages: (chapterId, dataSaver) => ipcRenderer.invoke('comic:online-pages', chapterId, dataSaver),

  // Novel Reader
  pickNovelFiles: (mediaId) => ipcRenderer.invoke('novel:pick-files', mediaId),
  loadLocalNovel: (filePath) => ipcRenderer.invoke('novel:load-local', filePath),
  searchOnlineNovel: (keyword) => ipcRenderer.invoke('novel:online-search', keyword),
  getOnlineNovelVolumes: (novelId) => ipcRenderer.invoke('novel:online-volumes', novelId),
  downloadOnlineNovelVolume: (novelId, volumeFile) =>
    ipcRenderer.invoke('novel:online-download-volume', novelId, volumeFile),

  // Bilibili Account QR Login
  generateBiliLoginQr: () => ipcRenderer.invoke('bili:qr-generate'),
  pollBiliLoginQr: (qrcodeKey) => ipcRenderer.invoke('bili:qr-poll', qrcodeKey),
  logoutBiliAccount: () => ipcRenderer.invoke('bili:logout'),

  // Bilibili Video Comments
  getBiliVideoComments: (bvid, sort, page) => ipcRenderer.invoke('bili:comments', bvid, sort, page),
  getBiliSubComments: (bvid, rootRpid, page) => ipcRenderer.invoke('bili:sub-comments', bvid, rootRpid, page),
  postBiliComment: (input) => ipcRenderer.invoke('bili:post-comment', input),
  toggleBiliCommentLike: (bvid, rpid, like) => ipcRenderer.invoke('bili:like-comment', bvid, rpid, like),

  // Music Player
  bindMusicLocalSource: (mediaId, mode) => ipcRenderer.invoke('music:bind-local', mediaId, mode),
  readLocalLyrics: (audioPath) => ipcRenderer.invoke('music:read-local-lrc', audioPath),
  searchOnlineMusic: (keyword) => ipcRenderer.invoke('music:online-search', keyword),
  resolveOnlineMusicStream: (track) => ipcRenderer.invoke('music:resolve-stream', track),
  fetchOnlineLyrics: (title, artist) => ipcRenderer.invoke('music:online-lyrics', title, artist),

  // Music Playlists
  listMusicPlaylists: () => ipcRenderer.invoke('playlists:list'),
  getMusicPlaylistDetail: (playlistId) => ipcRenderer.invoke('playlists:detail', playlistId),
  createMusicPlaylist: (name, description) => ipcRenderer.invoke('playlists:create', name, description),
  updateMusicPlaylist: (id, name, description) => ipcRenderer.invoke('playlists:update', id, name, description),
  deleteMusicPlaylist: (id) => ipcRenderer.invoke('playlists:delete', id),
  addTrackToMusicPlaylist: (playlistId, track) => ipcRenderer.invoke('playlists:add-track', playlistId, track),
  removeTrackFromMusicPlaylist: (playlistId, trackId) =>
    ipcRenderer.invoke('playlists:remove-track', playlistId, trackId),
  batchRemoveTracksFromMusicPlaylist: (playlistId, trackIds) =>
    ipcRenderer.invoke('playlists:batch-remove-tracks', playlistId, trackIds),
  batchCopyTracksToMusicPlaylist: (sourcePlaylistId, targetPlaylistId, trackIds) =>
    ipcRenderer.invoke('playlists:batch-copy-tracks', sourcePlaylistId, targetPlaylistId, trackIds),

  // Notes & Screenshots
  createNote: (input) => ipcRenderer.invoke('note:create', input),
  deleteNote: (noteId) => ipcRenderer.invoke('note:delete', noteId),

  // Sources
  listSources: () => ipcRenderer.invoke('sources:list'),
  addSource: (source) => ipcRenderer.invoke('sources:add', source),
  toggleSource: (id, enabled) => ipcRenderer.invoke('sources:toggle', id, enabled),
  deleteSource: (id) => ipcRenderer.invoke('sources:delete', id),

  // Performance, MPV Engine & Thumbnails
  getMpvStatus: () => ipcRenderer.invoke('mpv:status'),
  pickMpvExecutable: () => ipcRenderer.invoke('mpv:pick-exe'),
  openShadersFolder: () => ipcRenderer.invoke('mpv:open-shaders'),
  launchMpvPlayback: (input) => ipcRenderer.invoke('mpv:launch', input),
  onMpvProgress: (cb) => {
    const listener = (_event: Electron.IpcRendererEvent, payload: any) => cb(payload);
    ipcRenderer.on('mpv:progress', listener);
    return () => ipcRenderer.removeListener('mpv:progress', listener);
  },
  clearThumbCache: () => ipcRenderer.invoke('thumbs:clear'),

  // Settings & Personalization
  getSettings: () => ipcRenderer.invoke('settings:get'),
  updatePreferences: (patch) => ipcRenderer.invoke('settings:update-prefs', patch),
  pickWallpaperImage: () => ipcRenderer.invoke('settings:pick-wallpaper'),
  openDataFolder: () => ipcRenderer.invoke('settings:open-data-folder'),
  openExternalUrl: (url) => ipcRenderer.invoke('system:open-external', url),
  toMediaUrl: (localPath) => {
    if (!localPath) return null;
    return `kizuna-media://local?path=${encodeURIComponent(localPath)}`;
  },
  toThumbUrl: (localPath, width = 360) => {
    if (!localPath) return null;
    return `kizuna-media://thumb?path=${encodeURIComponent(localPath)}&w=${width}`;
  },

  // App Auto-Updater
  getUpdateState: () => ipcRenderer.invoke('updater:get-state'),
  checkForUpdates: () => ipcRenderer.invoke('updater:check'),
  downloadUpdate: () => ipcRenderer.invoke('updater:download'),
  cancelUpdateDownload: () => ipcRenderer.invoke('updater:cancel'),
  installDownloadedUpdate: () => ipcRenderer.invoke('updater:install'),
  openUpdatesFolder: () => ipcRenderer.invoke('updater:open-folder'),
  onUpdateStateChange: (cb) => {
    const listener = (_event: Electron.IpcRendererEvent, state: any) => cb(state);
    ipcRenderer.on('updater:state', listener);
    return () => ipcRenderer.removeListener('updater:state', listener);
  },

  // Character Guessr (角色猜猜)
  startGuessrRound: (config) => ipcRenderer.invoke('guessr:start', config),
  searchGuessrCharacters: (query) => ipcRenderer.invoke('guessr:search-characters', query),
  searchGuessrWorks: (query) => ipcRenderer.invoke('guessr:search-works', query),
  getGuessrWorkCharacters: (subjectId) => ipcRenderer.invoke('guessr:work-characters', subjectId),
  submitGuessrGuess: (roundId, characterId) => ipcRenderer.invoke('guessr:submit', roundId, characterId),
  getGuessrHint: (roundId, includeImage, count) => ipcRenderer.invoke('guessr:hint', roundId, includeImage, count),
  revealGuessrRound: (roundId) => ipcRenderer.invoke('guessr:reveal', roundId),
};

contextBridge.exposeInMainWorld('kizuna', api);
