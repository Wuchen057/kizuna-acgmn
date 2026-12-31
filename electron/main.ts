import { app, BrowserWindow, dialog, ipcMain, nativeImage, net, protocol, session, shell } from 'electron';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { Readable } from 'node:stream';
import JSZip from 'jszip';
import { KizunaDatabase } from './db/database';
import { fetchBangumiFullSubject, fetchBangumiRelations, searchBangumiSubjects } from './services/bangumi';
import {
  getGuessrHint,
  getGuessrWorkCharacters,
  initGuessrCacheDir,
  revealGuessrRound,
  searchGuessrCharacters,
  searchGuessrWorks,
  startGuessrRound,
  submitGuessrGuess,
} from './services/guessr';
import {
  autoMatchImdbSeries,
  getImdbCacheStatus,
  queryImdbSeriesEpisodeRatings,
  searchImdbTitles,
} from './services/imdb';
import {
  fetchBilibiliDanmakuByCid,
  fetchOnlineDanmakuAuto,
  loadDanmakuFromFile,
} from './services/danmaku';
import {
  AUDIO_EXTS,
  loadLocalComicPages,
  parseLocalNovel,
  readTextSmartEncoding,
  scanComicFolder,
  scanMusicFolder,
} from './services/localMedia';
import { ensureAnime4kShaders, getMpvStatus, launchMpvWithIpc } from './services/mpvPlayer';
import { KizunaUpdater } from './services/updater';
import {
  downloadOnlineNovelVolume,
  fetchSyncedLyricsOnline,
  generateBiliLoginQr,
  getBiliSubComments,
  getBiliVideoComments,
  getMangaDexChapterPages,
  getMangaDexChapters,
  getOnlineNovelVolumes,
  pollBiliLoginQr,
  postBiliComment,
  resolveOnlineMusicStreamUrl,
  searchMangaDex,
  searchOnlineAnimeAcrossSources,
  searchOnlineMusicTracks,
  searchOnlineNovels,
  toggleBiliCommentLike,
} from './services/onlineSources';
import type {
  AddPlaylistTrackInput,
  AnnualReportDimension,
  ContentSource,
  CreateManualMediaInput,
  CreateNoteInput,
  DanmakuMode,
  GuessrConfig,
  LastPlayState,
  MediaStatus,
  MediaType,
  OnlineAnimeEpisode,
  OnlineMusicResult,
  UpdateEpisodeInput,
  UpdateMediaInput,
  UserPreferences,
} from '../shared/types';

protocol.registerSchemesAsPrivileged([
  {
    scheme: 'kizuna-media',
    privileges: {
      standard: true,
      secure: true,
      supportFetchAPI: true,
      stream: true,
      bypassCSP: true,
    },
  },
]);

let mainWindow: BrowserWindow | null = null;
let db: KizunaDatabase;
let dataDir: string;
let dbPath: string;
let cacheDir: string;
let thumbsDir: string;
let screenshotsDir: string;
let wallpapersDir: string;
let novelsCacheDir: string;
let shadersDir: string;
let imdbCacheDir: string;
let updatesDir: string;
let updater: KizunaUpdater;

const VIDEO_EXTS = new Set(['.mp4', '.mkv', '.webm', '.mov', '.m4v', '.avi']);

// Small in-memory zip cache so CBZ/EPUB image streaming is instant
const zipCache = new Map<string, { zip: JSZip; lastUsed: number }>();

async function getCachedZip(archivePath: string): Promise<JSZip> {
  const existing = zipCache.get(archivePath);
  if (existing) {
    existing.lastUsed = Date.now();
    return existing.zip;
  }
  const buf = fs.readFileSync(archivePath);
  const zip = await JSZip.loadAsync(buf);
  zipCache.set(archivePath, { zip, lastUsed: Date.now() });
  if (zipCache.size > 6) {
    let oldestKey = '';
    let oldestTs = Infinity;
    for (const [k, v] of zipCache.entries()) {
      if (v.lastUsed < oldestTs) {
        oldestTs = v.lastUsed;
        oldestKey = k;
      }
    }
    if (oldestKey) zipCache.delete(oldestKey);
  }
  return zip;
}

function getMimeType(filePath: string): string {
  const ext = path.extname(filePath).toLowerCase();
  const map: Record<string, string> = {
    '.mp4': 'video/mp4',
    '.m4v': 'video/mp4',
    '.webm': 'video/webm',
    '.mkv': 'video/x-matroska',
    '.mov': 'video/quicktime',
    '.avi': 'video/x-msvideo',
    '.jpg': 'image/jpeg',
    '.jpeg': 'image/jpeg',
    '.png': 'image/png',
    '.webp': 'image/webp',
    '.gif': 'image/gif',
    '.avif': 'image/avif',
    '.bmp': 'image/bmp',
    '.mp3': 'audio/mpeg',
    '.flac': 'audio/flac',
    '.wav': 'audio/wav',
    '.m4a': 'audio/mp4',
    '.ogg': 'audio/ogg',
    '.aac': 'audio/aac',
    '.opus': 'audio/opus',
  };
  return map[ext] ?? 'application/octet-stream';
}

function extractEpisodeNumber(fileName: string): number | null {
  const cleaned = fileName
    .replace(/\[[^\]]*\]/g, ' ')
    .replace(/\([^\)]*\)/g, ' ')
    .replace(/(?:1080|720|2160|480)[pi]/gi, ' ')
    .replace(/x26[45]|h\.?26[45]|10bit|8bit|aac|flac|hevc/gi, ' ');

  const patterns = [
    /(?:S\d{1,2}E)(\d{1,3})/i,
    /(?:EP?|第)\s*0*(\d{1,3})(?:\s*[话集話])?/i,
    /(?:[-_\s])0*(\d{1,3})(?:\s*(?:v\d)?\s*\.[a-z0-9]+$)/i,
    /\b0*(\d{1,3})\b/,
  ];

  for (const re of patterns) {
    const match = cleaned.match(re);
    if (match?.[1]) {
      const num = Number(match[1]);
      if (num > 0 && num < 2000) return num;
    }
  }
  return null;
}

function registerMediaProtocol(): void {
  protocol.handle('kizuna-media', async (request) => {
    try {
      const url = new URL(request.url);

      // Mode 0: Main-process media proxy powered by Electron net.fetch (Chromium HTTP/2 + Windows system proxy!)
      if (url.hostname === 'proxy') {
        const target = url.searchParams.get('url');
        if (!target || !/^https?:\/\//i.test(target)) {
          return new Response('Invalid proxy url', { status: 400 });
        }
        const ref = url.searchParams.get('ref');
        const ua = url.searchParams.get('ua') || 'Kizuna-ACGMN-Desktop/0.4.0';
        const forwardHeaders: Record<string, string> = { 'User-Agent': ua };
        if (ref) forwardHeaders.Referer = ref;
        const rangeHeader = request.headers.get('range');
        if (rangeHeader) forwardHeaders.Range = rangeHeader;

        let upstream: Response | null = null;
        let lastErr: unknown;
        for (let attempt = 0; attempt < 2; attempt++) {
          try {
            upstream = await net.fetch(target, { headers: forwardHeaders });
            break;
          } catch (err) {
            lastErr = err;
          }
        }
        if (!upstream) {
          return new Response(`Proxy upstream error: ${String(lastErr)}`, { status: 502 });
        }

        const respHeaders = new Headers();
        const copyKeys = ['content-type', 'content-length', 'content-range', 'accept-ranges', 'cache-control'];
        for (const k of copyKeys) {
          const v = upstream.headers.get(k);
          if (v) respHeaders.set(k, v);
        }
        respHeaders.set('Access-Control-Allow-Origin', '*');

        return new Response(upstream.body, {
          status: upstream.status,
          headers: respHeaders,
        });
      }

      // Mode 0.5: Lazy native C++ Thumbnail Generator (shrinks 1MB posters into ~25KB GPU-friendly thumbnails!)
      if (url.hostname === 'thumb') {
        const rawPath = url.searchParams.get('path');
        const reqW = Math.max(120, Math.min(720, Number(url.searchParams.get('w') || 360)));
        if (!rawPath) return new Response('Missing path', { status: 400 });
        const filePath = path.resolve(rawPath);
        if (!fs.existsSync(filePath)) return new Response('File not found', { status: 404 });

        const hash = crypto.createHash('md5').update(`${filePath}_${reqW}`).digest('hex');
        const thumbPath = path.join(thumbsDir, `${hash}_${reqW}.jpg`);

        if (!fs.existsSync(thumbPath)) {
          try {
            const img = nativeImage.createFromPath(filePath);
            if (!img.isEmpty()) {
              const size = img.getSize();
              const resized = size.width > reqW ? img.resize({ width: reqW, quality: 'good' }) : img;
              const jpgBuf = resized.toJPEG(82);
              fs.mkdirSync(thumbsDir, { recursive: true });
              fs.writeFileSync(thumbPath, jpgBuf);
            }
          } catch {
            // Fallback to original file below
          }
        }

        const servePath = fs.existsSync(thumbPath) ? thumbPath : filePath;
        const buf = fs.readFileSync(servePath);
        return new Response(new Uint8Array(buf), {
          status: 200,
          headers: {
            'Content-Type': fs.existsSync(thumbPath) ? 'image/jpeg' : getMimeType(filePath),
            'Content-Length': String(buf.length),
            'Cache-Control': 'public, max-age=86400',
          },
        });
      }

      // Mode 1: Stream image/asset straight from a .cbz/.zip/.epub archive
      if (url.hostname === 'zip') {
        const archive = url.searchParams.get('archive');
        const entry = url.searchParams.get('entry');
        if (!archive || !entry) return new Response('Missing archive or entry', { status: 400 });
        const resolvedArchive = path.resolve(archive);
        if (!fs.existsSync(resolvedArchive)) return new Response('Archive not found', { status: 404 });

        const zip = await getCachedZip(resolvedArchive);
        const file = zip.file(entry) ?? zip.file(decodeURIComponent(entry));
        if (!file) return new Response('Zip entry not found', { status: 404 });

        const buf = await file.async('nodebuffer');
        return new Response(new Uint8Array(buf), {
          status: 200,
          headers: {
            'Content-Type': getMimeType(entry),
            'Content-Length': String(buf.length),
            'Cache-Control': 'public, max-age=3600',
          },
        });
      }

      // Mode 2: Local file with full HTTP Range streaming (video / audio / images)
      const rawPath = url.searchParams.get('path');
      if (!rawPath) return new Response('Missing path', { status: 400 });
      const filePath = path.resolve(rawPath);
      if (!fs.existsSync(filePath)) return new Response('File not found', { status: 404 });

      const stat = fs.statSync(filePath);
      const fileSize = stat.size;
      const mimeType = getMimeType(filePath);
      const rangeHeader = request.headers.get('range');

      if (rangeHeader) {
        const match = rangeHeader.match(/bytes=(\d*)-(\d*)/);
        const start = match?.[1] ? Number(match[1]) : 0;
        const end = match?.[2] ? Math.min(Number(match[2]), fileSize - 1) : fileSize - 1;
        if (start >= fileSize || end >= fileSize || start > end) {
          return new Response(null, {
            status: 416,
            headers: { 'Content-Range': `bytes */${fileSize}` },
          });
        }
        const chunkSize = end - start + 1;
        const nodeStream = fs.createReadStream(filePath, { start, end });
        const webStream = Readable.toWeb(nodeStream) as ReadableStream;
        return new Response(webStream, {
          status: 206,
          headers: {
            'Content-Range': `bytes ${start}-${end}/${fileSize}`,
            'Accept-Ranges': 'bytes',
            'Content-Length': String(chunkSize),
            'Content-Type': mimeType,
          },
        });
      }

      const nodeStream = fs.createReadStream(filePath);
      const webStream = Readable.toWeb(nodeStream) as ReadableStream;
      return new Response(webStream, {
        status: 200,
        headers: {
          'Content-Length': String(fileSize),
          'Accept-Ranges': 'bytes',
          'Content-Type': mimeType,
        },
      });
    } catch (err) {
      return new Response(`Media stream error: ${String(err)}`, { status: 500 });
    }
  });
}

function registerIpcHandlers(): void {
  // Dashboard & Analytics
  ipcMain.handle('dashboard:stats', () => db.getDashboardStats());
  ipcMain.handle('analytics:annual', (_e, year?: number | 'all', dimension?: AnnualReportDimension) =>
    db.getAnnualReport(year ?? 'all', dimension ?? 'watched'),
  );

  // Library CRUD
  ipcMain.handle(
    'media:list',
    (_e, filter?: { mediaType?: MediaType; status?: MediaStatus | 'all'; query?: string }) => db.listMedia(filter),
  );
  ipcMain.handle('media:detail', (_e, id: number) => db.getMediaDetail(id));
  ipcMain.handle('media:create-manual', (_e, input: CreateManualMediaInput) => db.createManualMedia(input));
  ipcMain.handle('media:update', (_e, input: UpdateMediaInput) => db.updateMedia(input));
  ipcMain.handle('media:batch-update-status', (_e, ids: number[], status: MediaStatus) =>
    db.batchUpdateMediaStatus(ids, status),
  );
  ipcMain.handle('media:batch-delete', (_e, ids: number[]) => db.batchDeleteMedia(ids));
  ipcMain.handle('media:save-play-state', (_e, mediaId: number, state: LastPlayState) =>
    db.savePlayState(mediaId, state),
  );
  ipcMain.handle('media:delete', (_e, id: number) => db.deleteMedia(id));

  // Bangumi Metadata
  ipcMain.handle('bangumi:search', (_e, query: string, mediaType: MediaType) =>
    searchBangumiSubjects(query, mediaType),
  );
  ipcMain.handle(
    'bangumi:import',
    async (_e, bangumiId: number, mediaType: MediaType, initialStatus?: MediaStatus) => {
      const full = await fetchBangumiFullSubject(bangumiId, mediaType, cacheDir);
      return db.upsertFromBangumi({ ...full, initialStatus });
    },
  );
  ipcMain.handle('bangumi:refresh', async (_e, mediaId: number) => {
    const existing = db.getMediaById(mediaId);
    if (!existing?.bangumiId) throw new Error('该作品未绑定 Bangumi 条目 ID');
    const full = await fetchBangumiFullSubject(existing.bangumiId, existing.mediaType, cacheDir);
    db.upsertFromBangumi(full);
    return db.getMediaDetail(mediaId);
  });
  ipcMain.handle('bangumi:sync-relations', async (_e, mediaId: number) => {
    const existing = db.getMediaById(mediaId);
    if (!existing?.bangumiId) throw new Error('该作品未绑定 Bangumi 条目 ID');
    const relations = await fetchBangumiRelations(existing.bangumiId, existing.mediaType);
    return db.replaceMediaRelations(mediaId, relations);
  });

  // IMDb Official Episode Ratings (datasets.imdbws.com)
  ipcMain.handle('imdb:search', (_e, query: string) => searchImdbTitles(query));
  ipcMain.handle('imdb:cache-status', () => getImdbCacheStatus(imdbCacheDir));
  ipcMain.handle(
    'imdb:import-episodes',
    async (
      _e,
      mediaId: number,
      options?: { imdbId?: string; season?: number; forceRefreshDataset?: boolean },
    ) => {
      const media = db.getMediaById(mediaId);
      if (!media) throw new Error('未找到该作品');

      const emit = (progress: { stage: 'matching' | 'downloading' | 'parsing' | 'saving' | 'done'; message: string; percent: number }) => {
        mainWindow?.webContents.send('imdb:progress', progress);
      };

      emit({ stage: 'matching', percent: 3, message: `正在匹配「${media.title}」的 IMDb 条目...` });

      let targetImdbId = options?.imdbId?.trim() || media.imdbId || '';
      let imdbTitle = media.originalTitle || media.title;
      let targetSeason = options?.season ?? media.imdbSeason ?? null;

      if (!targetImdbId) {
        const matched = await autoMatchImdbSeries(media.title, media.originalTitle, media.releaseYear);
        if (!matched) {
          throw new Error(`未在 IMDb 找到「${media.title}」对应的剧集，请点击手动输入 IMDb ID（如 tt22248376）`);
        }
        targetImdbId = matched.candidate.id;
        imdbTitle = matched.candidate.title;
        if (!targetSeason) targetSeason = matched.detectedSeason;
      } else if (!targetSeason) {
        targetSeason = 1;
      }

      const parsed = await queryImdbSeriesEpisodeRatings(
        targetImdbId,
        imdbCacheDir,
        Boolean(options?.forceRefreshDataset),
        emit,
      );

      if (parsed.availableSeasons.length === 0) {
        throw new Error(`IMDb 条目 ${targetImdbId} 暂无单集评分数据（可能为剧场版/电影或尚未收录分集）`);
      }

      const resolvedSeason = parsed.episodesBySeason.has(targetSeason)
        ? targetSeason
        : parsed.availableSeasons[0];
      const seasonEps = parsed.episodesBySeason.get(resolvedSeason) ?? [];

      emit({
        stage: 'saving',
        percent: 98,
        message: `正在写入第 ${resolvedSeason} 季 ${seasonEps.length} 集 IMDb 评分...`,
      });

      const { matchedCount } = db.saveImdbEpisodeRatings(mediaId, targetImdbId, resolvedSeason, seasonEps);

      emit({
        stage: 'done',
        percent: 100,
        message: `导入完成：匹配 ${matchedCount} 集 IMDb 评分（${targetImdbId} · S${resolvedSeason}）`,
      });

      return {
        imdbId: targetImdbId,
        imdbTitle,
        season: resolvedSeason,
        availableSeasons: parsed.availableSeasons,
        showRating: parsed.showRating,
        showVotes: parsed.showVotes,
        matchedCount,
        totalImdbEpisodesInSeason: seasonEps.length,
      };
    },
  );

  // Episodes & Anime Video Binding
  ipcMain.handle('episode:update', (_e, input: UpdateEpisodeInput) => db.updateEpisode(input));
  ipcMain.handle(
    'episode:add',
    (_e, mediaId: number, title: string, localPath?: string | null, streamUrl?: string | null) =>
      db.addEpisode(mediaId, title, localPath ?? null, streamUrl ?? null),
  );
  ipcMain.handle('episode:pick-video', async (_e, episodeId: number) => {
    const result = await dialog.showOpenDialog(mainWindow!, {
      title: '选择本地视频文件',
      properties: ['openFile'],
      filters: [
        { name: '视频文件', extensions: ['mp4', 'mkv', 'webm', 'mov', 'm4v', 'avi'] },
        { name: '所有文件', extensions: ['*'] },
      ],
    });
    if (result.canceled || result.filePaths.length === 0) return null;
    return db.updateEpisode({ id: episodeId, localPath: result.filePaths[0] });
  });

  ipcMain.handle('media:bind-folder', async (_e, mediaId: number) => {
    const result = await dialog.showOpenDialog(mainWindow!, {
      title: '选择本地动画文件夹（自动按集数匹配）',
      properties: ['openDirectory'],
    });
    if (result.canceled || result.filePaths.length === 0) return null;
    const folderPath = result.filePaths[0];
    const entries = fs.readdirSync(folderPath, { withFileTypes: true });
    const videoFiles = entries
      .filter((e) => e.isFile() && VIDEO_EXTS.has(path.extname(e.name).toLowerCase()))
      .map((e) => ({
        fileName: e.name,
        filePath: path.join(folderPath, e.name),
        episodeNumber: extractEpisodeNumber(e.name),
      }))
      .sort((a, b) => {
        if (a.episodeNumber != null && b.episodeNumber != null) return a.episodeNumber - b.episodeNumber;
        return a.fileName.localeCompare(b.fileName, undefined, { numeric: true });
      });

    const matchedCount = db.bindFilesToMedia(mediaId, folderPath, videoFiles);
    return { matchedCount, folderPath };
  });

  // Online Anime Search & Line Binding
  ipcMain.handle('online:anime-search', (_e, keyword: string) =>
    searchOnlineAnimeAcrossSources(keyword, db.listSources()),
  );
  ipcMain.handle('online:anime-bind-line', (_e, mediaId: number, episodes: OnlineAnimeEpisode[]) =>
    db.bindOnlineAnimeLine(mediaId, episodes),
  );

  // Danmaku Engine
  ipcMain.handle('danmaku:local-list', (_e, mediaId: number, episodeNumber: number) =>
    db.getLocalDanmaku(mediaId, episodeNumber),
  );
  ipcMain.handle(
    'danmaku:send',
    (
      _e,
      input: {
        mediaId: number;
        episodeNumber: number;
        time: number;
        mode: DanmakuMode;
        color: string;
        text: string;
      },
    ) => db.insertDanmaku(input),
  );
  ipcMain.handle('danmaku:fetch-bili', (_e, cid: string) => fetchBilibiliDanmakuByCid(cid));
  ipcMain.handle(
    'danmaku:fetch-online',
    (_e, keyword: string, episodeNumber: number, bangumiId?: number | null, originalTitle?: string) =>
      fetchOnlineDanmakuAuto(keyword, episodeNumber, db.getPreferences(), {
        cacheDir: path.join(dataDir, 'cache'),
        bangumiId,
        originalTitle,
      }),
  );
  ipcMain.handle('danmaku:pick-file', async () => {
    const result = await dialog.showOpenDialog(mainWindow!, {
      title: '导入本地弹幕文件（支持 B站 XML / 弹弹play JSON）',
      properties: ['openFile'],
      filters: [{ name: '弹幕文件', extensions: ['xml', 'json'] }],
    });
    if (result.canceled || result.filePaths.length === 0) return null;
    return loadDanmakuFromFile(result.filePaths[0]);
  });

  // Comic Reader (Local CBZ/Folder + Online MangaDex)
  ipcMain.handle('comic:bind-local', async (_e, mediaId: number, mode: 'folder' | 'archive') => {
    if (mode === 'folder') {
      const result = await dialog.showOpenDialog(mainWindow!, {
        title: '选择本地漫画文件夹（自动识别分话子目录或 CBZ 压缩包）',
        properties: ['openDirectory'],
      });
      if (result.canceled || result.filePaths.length === 0) return null;
      const chapters = scanComicFolder(result.filePaths[0]);
      const addedCount = db.appendMediaUnits(mediaId, chapters, result.filePaths[0]);
      return { addedCount };
    } else {
      const result = await dialog.showOpenDialog(mainWindow!, {
        title: '选择本地漫画包 (.cbz / .zip)',
        properties: ['openFile', 'multiSelections'],
        filters: [{ name: '漫画压缩包', extensions: ['cbz', 'zip'] }],
      });
      if (result.canceled || result.filePaths.length === 0) return null;
      const units = result.filePaths.map((p) => ({
        title: path.basename(p, path.extname(p)),
        localPath: p,
      }));
      const addedCount = db.appendMediaUnits(mediaId, units);
      return { addedCount };
    }
  });
  ipcMain.handle('comic:load-local-pages', (_e, localPath: string) => loadLocalComicPages(localPath));
  ipcMain.handle('comic:online-search', (_e, keyword: string) => searchMangaDex(keyword));
  ipcMain.handle('comic:online-chapters', (_e, mangaId: string) => getMangaDexChapters(mangaId));
  ipcMain.handle('comic:online-pages', (_e, chapterId: string, dataSaver?: boolean) =>
    getMangaDexChapterPages(chapterId, dataSaver ?? true),
  );

  // Light Novel Reader (Local EPUB / TXT + Online Search & Reader)
  ipcMain.handle('novel:pick-files', async (_e, mediaId: number) => {
    const result = await dialog.showOpenDialog(mainWindow!, {
      title: '导入本地轻小说文件 (.epub / .txt)',
      properties: ['openFile', 'multiSelections'],
      filters: [{ name: '轻小说 / 电子书', extensions: ['epub', 'txt'] }],
    });
    if (result.canceled || result.filePaths.length === 0) return null;
    const units = result.filePaths.map((p) => ({
      title: path.basename(p, path.extname(p)),
      localPath: p,
    }));
    const addedCount = db.appendMediaUnits(mediaId, units);
    return { addedCount };
  });
  ipcMain.handle('novel:load-local', (_e, filePath: string) => parseLocalNovel(filePath));
  ipcMain.handle('novel:online-search', (_e, keyword: string) => searchOnlineNovels(keyword));
  ipcMain.handle('novel:online-volumes', (_e, novelId: string) => getOnlineNovelVolumes(novelId, novelsCacheDir));
  ipcMain.handle('novel:online-download-volume', (_e, novelId: string, volumeFile: string) =>
    downloadOnlineNovelVolume(novelId, volumeFile, novelsCacheDir),
  );

  // Bilibili Account QR Login
  ipcMain.handle('bili:qr-generate', () => generateBiliLoginQr());
  ipcMain.handle('bili:qr-poll', async (_e, qrcodeKey: string) => {
    const res = await pollBiliLoginQr(qrcodeKey);
    if (res.status === 'success' && res.sessdata) {
      db.updatePreferences({
        biliSessdata: res.sessdata,
        biliJct: res.biliJct || '',
        biliUserName: res.userName || 'B站用户',
        biliUserAvatar: res.userAvatar || '',
      });
    }
    return {
      status: res.status,
      message: res.message,
      userName: res.userName,
      userAvatar: res.userAvatar,
    };
  });
  ipcMain.handle('bili:logout', () =>
    db.updatePreferences({ biliSessdata: '', biliJct: '', biliUserName: '', biliUserAvatar: '' }),
  );

  // Bilibili Video Comments (View / Sub-Replies / Reply / Like)
  ipcMain.handle('bili:comments', (_e, bvid: string, sort: 'hot' | 'time' = 'hot', page = 1) => {
    const prefs = db.getPreferences();
    return getBiliVideoComments(bvid, sort, page, prefs.biliSessdata, prefs.biliJct);
  });
  ipcMain.handle('bili:sub-comments', (_e, bvid: string, rootRpid: string, page = 1) => {
    const prefs = db.getPreferences();
    return getBiliSubComments(bvid, rootRpid, page, prefs.biliSessdata, prefs.biliJct);
  });
  ipcMain.handle(
    'bili:post-comment',
    (_e, input: { bvid: string; message: string; rootRpid?: string; parentRpid?: string }) => {
      const prefs = db.getPreferences();
      return postBiliComment(input, prefs.biliSessdata, prefs.biliJct);
    },
  );
  ipcMain.handle('bili:like-comment', (_e, bvid: string, rpid: string, like: boolean) => {
    const prefs = db.getPreferences();
    return toggleBiliCommentLike(bvid, rpid, like, prefs.biliSessdata, prefs.biliJct);
  });

  // Music Player (Local FLAC/MP3/LRC + Bilibili Full Audio + Netease Bilingual Lyrics)
  ipcMain.handle('music:bind-local', async (_e, mediaId: number, mode: 'folder' | 'files') => {
    if (mode === 'folder') {
      const result = await dialog.showOpenDialog(mainWindow!, {
        title: '选择本地音乐/OST 文件夹',
        properties: ['openDirectory'],
      });
      if (result.canceled || result.filePaths.length === 0) return null;
      const tracks = scanMusicFolder(result.filePaths[0]);
      const addedCount = db.appendMediaUnits(
        mediaId,
        tracks.map((t) => ({ title: t.title, localPath: t.localPath })),
        result.filePaths[0],
      );
      return { addedCount };
    } else {
      const result = await dialog.showOpenDialog(mainWindow!, {
        title: '选择本地音频文件 (.flac / .mp3 / .wav / .m4a)',
        properties: ['openFile', 'multiSelections'],
        filters: [{ name: '音频文件', extensions: ['flac', 'mp3', 'wav', 'm4a', 'ogg', 'aac', 'opus'] }],
      });
      if (result.canceled || result.filePaths.length === 0) return null;
      const units = result.filePaths
        .filter((p) => AUDIO_EXTS.has(path.extname(p).toLowerCase()))
        .map((p) => ({ title: path.basename(p, path.extname(p)), localPath: p }));
      const addedCount = db.appendMediaUnits(mediaId, units);
      return { addedCount };
    }
  });
  ipcMain.handle('music:read-local-lrc', (_e, audioPath: string) => {
    const dir = path.dirname(audioPath);
    const base = path.basename(audioPath, path.extname(audioPath));
    const lrcPath = path.join(dir, `${base}.lrc`);
    if (!fs.existsSync(lrcPath)) return null;
    return readTextSmartEncoding(lrcPath);
  });
  ipcMain.handle('music:online-search', (_e, keyword: string) =>
    searchOnlineMusicTracks(keyword, db.getPreferences().biliSessdata),
  );
  ipcMain.handle('music:resolve-stream', (_e, track: OnlineMusicResult) =>
    resolveOnlineMusicStreamUrl(track, db.getPreferences().biliSessdata),
  );
  ipcMain.handle('music:online-lyrics', (_e, title: string, artist?: string) =>
    fetchSyncedLyricsOnline(title, artist ?? ''),
  );

  // Notes & Screenshots
  ipcMain.handle('note:create', (_e, input: CreateNoteInput) => {
    let savedImagePath: string | null = null;
    if (input.imageDataUrl && input.imageDataUrl.startsWith('data:image/')) {
      fs.mkdirSync(screenshotsDir, { recursive: true });
      const match = input.imageDataUrl.match(/^data:image\/(\w+);base64,(.+)$/);
      if (match) {
        const ext = match[1] === 'jpeg' ? 'jpg' : match[1];
        const fileName = `shot_${input.mediaId}_${Date.now()}.${ext}`;
        savedImagePath = path.join(screenshotsDir, fileName);
        fs.writeFileSync(savedImagePath, Buffer.from(match[2], 'base64'));
      }
    }
    return db.createNote({
      mediaId: input.mediaId,
      episodeNumber: input.episodeNumber ?? null,
      content: input.content,
      imagePath: savedImagePath,
      timestampSec: input.timestampSec ?? null,
    });
  });
  ipcMain.handle('note:delete', (_e, noteId: number) => db.deleteNote(noteId));

  // Music Playlists (Custom Playlists + Default "我喜欢")
  ipcMain.handle('playlists:list', () => db.listMusicPlaylists());
  ipcMain.handle('playlists:detail', (_e, playlistId: number) => db.getMusicPlaylistDetail(playlistId));
  ipcMain.handle('playlists:create', (_e, name: string, description?: string) =>
    db.createMusicPlaylist(name, description),
  );
  ipcMain.handle('playlists:update', (_e, id: number, name: string, description?: string) =>
    db.updateMusicPlaylist(id, name, description),
  );
  ipcMain.handle('playlists:delete', (_e, id: number) => db.deleteMusicPlaylist(id));
  ipcMain.handle('playlists:add-track', (_e, playlistId: number, track: AddPlaylistTrackInput) =>
    db.addTrackToMusicPlaylist(playlistId, track),
  );
  ipcMain.handle('playlists:remove-track', (_e, playlistId: number, trackId: number) =>
    db.removeTrackFromMusicPlaylist(playlistId, trackId),
  );
  ipcMain.handle('playlists:batch-remove-tracks', (_e, playlistId: number, trackIds: number[]) =>
    db.batchRemoveTracksFromMusicPlaylist(playlistId, trackIds),
  );
  ipcMain.handle(
    'playlists:batch-copy-tracks',
    (_e, sourcePlaylistId: number, targetPlaylistId: number, trackIds: number[]) =>
      db.batchCopyTracksToMusicPlaylist(sourcePlaylistId, targetPlaylistId, trackIds),
  );

  // Content Sources
  ipcMain.handle('sources:list', () => db.listSources());
  ipcMain.handle('sources:add', (_e, source: Omit<ContentSource, 'id' | 'createdAt'>) => db.addSource(source));
  ipcMain.handle('sources:toggle', (_e, id: number, enabled: boolean) => db.toggleSource(id, enabled));
  ipcMain.handle('sources:delete', (_e, id: number) => db.deleteSource(id));

  // MPV External Engine & Anime4K Shaders
  ipcMain.handle('mpv:status', () => getMpvStatus(db.getPreferences(), shadersDir));
  ipcMain.handle('mpv:pick-exe', async () => {
    const result = await dialog.showOpenDialog(mainWindow!, {
      title: '选择本地 mpv.exe 可执行文件',
      properties: ['openFile'],
      filters:
        process.platform === 'win32'
          ? [{ name: 'MPV 可执行文件', extensions: ['exe'] }]
          : [{ name: 'All Files', extensions: ['*'] }],
    });
    if (result.canceled || result.filePaths.length === 0) return null;
    const chosen = result.filePaths[0];
    db.updatePreferences({ mpvPath: chosen });
    return chosen;
  });
  ipcMain.handle('mpv:open-shaders', async () => {
    ensureAnime4kShaders(shadersDir);
    await shell.openPath(shadersDir);
  });
  ipcMain.handle(
    'mpv:launch',
    (
      _e,
      input: {
        mediaId: number;
        episodeId: number | null;
        episodeNumber: number;
        title: string;
        target: string;
        startSec: number;
      },
    ) => {
      const prefs = db.getPreferences();
      let lastDbWrite = 0;
      return launchMpvWithIpc(
        {
          target: input.target,
          title: input.title,
          startSec: input.startSec,
          prefs,
          shaderDir: shadersDir,
        },
        {
          onProgress: (positionSec, durationSec, finished) => {
            const now = Date.now();
            if (!finished && now - lastDbWrite < 5000) return;
            lastDbWrite = now;
            const isOnline = /^https?:\/\//i.test(input.target);
            db.savePlayState(input.mediaId, {
              kind: 'anime',
              episodeId: input.episodeId,
              episodeNumber: input.episodeNumber,
              episodeTitle: input.title,
              sourceMode: isOnline ? 'online_override' : 'local',
              streamUrl: isOnline ? input.target : null,
              overrideTitle: isOnline ? input.title : null,
              positionSec: Math.floor(positionSec),
              durationSec: Math.floor(durationSec),
              updatedAt: new Date().toISOString(),
            });
            if (input.episodeId && input.episodeId > 0) {
              db.updateEpisode({
                id: input.episodeId,
                lastPositionSec: Math.floor(positionSec),
                ...(finished ? { watched: true } : {}),
              });
            }
            mainWindow?.webContents.send('mpv:progress', {
              mediaId: input.mediaId,
              episodeNumber: input.episodeNumber,
              positionSec: Math.floor(positionSec),
              durationSec: Math.floor(durationSec),
              finished,
            });
          },
        },
      );
    },
  );

  ipcMain.handle('thumbs:clear', () => {
    let cleared = 0;
    if (fs.existsSync(thumbsDir)) {
      for (const f of fs.readdirSync(thumbsDir)) {
        try {
          fs.rmSync(path.join(thumbsDir, f), { force: true });
          cleared++;
        } catch {
          // ignore
        }
      }
    }
    return { cleared };
  });

  // Settings & Wallpaper Personalization
  ipcMain.handle('settings:get', () => {
    let thumbCount = 0;
    let thumbBytes = 0;
    if (fs.existsSync(thumbsDir)) {
      for (const f of fs.readdirSync(thumbsDir)) {
        try {
          const st = fs.statSync(path.join(thumbsDir, f));
          if (st.isFile()) {
            thumbCount++;
            thumbBytes += st.size;
          }
        } catch {
          // ignore
        }
      }
    }
    return {
      dataDir,
      dbPath,
      dbEngine: db.engineName,
      cacheDir,
      thumbsDir,
      thumbCount,
      thumbSizeMB: Math.round((thumbBytes / (1024 * 1024)) * 100) / 100,
      screenshotsDir,
      preferences: db.getPreferences(),
    };
  });
  ipcMain.handle('settings:update-prefs', (_e, patch: Partial<UserPreferences>) => db.updatePreferences(patch));
  ipcMain.handle('settings:pick-wallpaper', async () => {
    const result = await dialog.showOpenDialog(mainWindow!, {
      title: '选择自定义二次元壁纸图片',
      properties: ['openFile'],
      filters: [{ name: '图片文件', extensions: ['png', 'jpg', 'jpeg', 'webp'] }],
    });
    if (result.canceled || result.filePaths.length === 0) return null;
    fs.mkdirSync(wallpapersDir, { recursive: true });
    const src = result.filePaths[0];
    const dest = path.join(wallpapersDir, `wallpaper_${Date.now()}${path.extname(src)}`);
    fs.copyFileSync(src, dest);
    db.updatePreferences({ wallpaperMode: 'custom', wallpaperCustomPath: dest });
    return dest;
  });

  ipcMain.handle('settings:open-data-folder', async () => {
    await shell.openPath(dataDir);
  });
  ipcMain.handle('system:open-external', async (_e, url: string) => {
    if (/^https?:\/\//i.test(url)) await shell.openExternal(url);
  });

  // App Auto-Updater (GitHub Releases)
  ipcMain.handle('updater:get-state', () => updater.getState());
  ipcMain.handle('updater:check', () => updater.checkForUpdates());
  ipcMain.handle('updater:download', () => updater.downloadUpdate(db.getPreferences().updateMirrorUrl));
  ipcMain.handle('updater:cancel', () => updater.cancelDownload());
  ipcMain.handle('updater:install', () => updater.installDownloadedUpdate());
  ipcMain.handle('updater:open-folder', async () => {
    fs.mkdirSync(updatesDir, { recursive: true });
    await shell.openPath(updatesDir);
  });

  // Character Guessr (角色猜猜 - 单人趣味游戏)
  ipcMain.handle('guessr:start', (_e, config: GuessrConfig) => {
    const libraryAnime = db
      .listMedia({ mediaType: 'anime' })
      .filter((m) => m.bangumiId != null)
      .map((m) => ({ bangumiId: m.bangumiId!, title: m.title }));
    return startGuessrRound(config, libraryAnime);
  });
  ipcMain.handle('guessr:search-characters', (_e, query: string) => searchGuessrCharacters(query));
  ipcMain.handle('guessr:search-works', (_e, query: string) => searchGuessrWorks(query));
  ipcMain.handle('guessr:work-characters', (_e, subjectId: number) => getGuessrWorkCharacters(subjectId));
  ipcMain.handle('guessr:submit', (_e, roundId: string, characterId: number) =>
    submitGuessrGuess(roundId, characterId),
  );
  ipcMain.handle('guessr:hint', (_e, roundId: string, includeImage: boolean, count: number) =>
    getGuessrHint(roundId, includeImage, count),
  );
  ipcMain.handle('guessr:reveal', (_e, roundId: string) => revealGuessrRound(roundId));
}

function createWindow(): void {
  mainWindow = new BrowserWindow({
    width: 1420,
    height: 900,
    minWidth: 1060,
    minHeight: 700,
    backgroundColor: '#0b0d14',
    title: 'Kizuna — 个人 ACGMN 二次元基地',
    titleBarStyle: 'hidden',
    titleBarOverlay: {
      color: '#0b0d14',
      symbolColor: '#cbd5e1',
      height: 38,
    },
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      webSecurity: false,
    },
  });

  const devServerUrl = process.env.VITE_DEV_SERVER_URL;
  if (devServerUrl) {
    mainWindow.loadURL(devServerUrl);
  } else {
    mainWindow.loadFile(path.join(__dirname, '../dist/index.html'));
  }

  mainWindow.on('closed', () => {
    mainWindow = null;
  });
}

app.whenReady().then(async () => {
  dataDir = path.join(app.getPath('userData'), 'kizuna-data');
  dbPath = path.join(dataDir, 'kizuna.sqlite');
  cacheDir = path.join(dataDir, 'cache', 'covers');
  thumbsDir = path.join(dataDir, 'cache', 'thumbs');
  screenshotsDir = path.join(dataDir, 'screenshots');
  wallpapersDir = path.join(dataDir, 'wallpapers');
  novelsCacheDir = path.join(dataDir, 'novels');
  shadersDir = path.join(dataDir, 'shaders');
  imdbCacheDir = path.join(dataDir, 'imdb-datasets');
  updatesDir = path.join(dataDir, 'updates');

  fs.mkdirSync(cacheDir, { recursive: true });
  fs.mkdirSync(thumbsDir, { recursive: true });
  fs.mkdirSync(screenshotsDir, { recursive: true });
  fs.mkdirSync(wallpapersDir, { recursive: true });
  fs.mkdirSync(novelsCacheDir, { recursive: true });
  fs.mkdirSync(imdbCacheDir, { recursive: true });
  fs.mkdirSync(updatesDir, { recursive: true });
  ensureAnime4kShaders(shadersDir);
  initGuessrCacheDir(path.join(dataDir, 'cache'));

  updater = new KizunaUpdater(updatesDir, (state) => {
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents.send('updater:state', state);
    }
  });

  db = new KizunaDatabase(dbPath);
  await db.init();

  registerMediaProtocol();

  // Network Header Sanitizer:
  // 1) Strip file:///localhost Origin/Referer on external M3U8 CDNs
  // 2) Inject Bilibili Referer directly on bilivideo.com / akamaized.net so <audio> streams directly with zero proxy latency!
  session.defaultSession.webRequest.onBeforeSendHeaders(
    { urls: ['http://*/*', 'https://*/*'] },
    (details, callback) => {
      const headers = { ...details.requestHeaders };
      const reqUrl = details.url;
      if (!reqUrl.startsWith('http://localhost') && !reqUrl.startsWith('http://127.0.0.1')) {
        if (
          reqUrl.includes('bilivideo.com') ||
          reqUrl.includes('bilivideo.cn') ||
          reqUrl.includes('akamaized.net') ||
          reqUrl.includes('hdslb.com') ||
          reqUrl.includes('szbdyd.com')
        ) {
          headers.Referer = 'https://www.bilibili.com/';
          headers['User-Agent'] =
            'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36';
          delete headers.Origin;
          delete headers.origin;
        } else if (reqUrl.includes('mangadex.network') || reqUrl.includes('mangadex.org')) {
          delete headers.Referer;
          delete headers.referer;
          headers['User-Agent'] = 'Kizuna-ACGMN-Desktop/0.4.0';
        } else {
          const ref = headers.Referer || headers.referer || '';
          if (ref.startsWith('file://') || ref.startsWith('http://localhost')) {
            delete headers.Referer;
            delete headers.referer;
          }
          const origin = headers.Origin || headers.origin || '';
          if (origin === 'null' || origin.startsWith('file://') || origin.startsWith('http://localhost')) {
            delete headers.Origin;
            delete headers.origin;
          }
        }
      }
      callback({ requestHeaders: headers });
    },
  );

  // Ensure CORS headers allow Web Audio API spectrum visualizer on all Bilibili / CDN / iTunes audio mirrors
  session.defaultSession.webRequest.onHeadersReceived(
    {
      urls: [
        'https://*.bilivideo.com/*',
        'https://*.bilivideo.cn/*',
        'https://*.akamaized.net/*',
        'https://*.szbdyd.com/*',
        'https://*.hdslb.com/*',
        'https://*.mzstatic.com/*',
      ],
    },
    (details, callback) => {
      const responseHeaders = { ...(details.responseHeaders ?? {}) };
      for (const key of Object.keys(responseHeaders)) {
        if (key.toLowerCase() === 'access-control-allow-origin') {
          delete responseHeaders[key];
        }
      }
      responseHeaders['Access-Control-Allow-Origin'] = ['*'];
      callback({ responseHeaders });
    },
  );

  registerIpcHandlers();
  createWindow();

  // Silent startup update check (respects user's autoCheckUpdate preference)
  setTimeout(() => {
    try {
      if (db?.getPreferences().autoCheckUpdate) {
        updater.checkForUpdates().catch(() => {});
      }
    } catch {
      // ignore
    }
  }, 4500);

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on('before-quit', () => {
  db?.close();
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});
