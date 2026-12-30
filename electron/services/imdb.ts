import fs from 'node:fs';
import path from 'node:path';
import readline from 'node:readline';
import zlib from 'node:zlib';
import type { ImdbCacheStatus, ImdbSyncProgress, ImdbTitleCandidate } from '../../shared/types';

const IMDB_RATINGS_URL = 'https://datasets.imdbws.com/title.ratings.tsv.gz';
const IMDB_EPISODES_URL = 'https://datasets.imdbws.com/title.episode.tsv.gz';
const APP_UA = 'Kizuna-ACGMN-Desktop/0.5.0';

async function smartFetch(url: string, init?: RequestInit, timeoutMs = 15000): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    let fetchFn: typeof fetch = globalThis.fetch;
    try {
      // eslint-disable-next-line @typescript-eslint/no-require-imports
      const electron = require('electron');
      if (electron?.net?.fetch) {
        fetchFn = electron.net.fetch.bind(electron.net);
      }
    } catch {
      // Running outside Electron (CLI test)
    }
    return await fetchFn(url, {
      ...init,
      headers: { 'User-Agent': APP_UA, ...(init?.headers ?? {}) },
      signal: controller.signal,
    });
  } finally {
    clearTimeout(timer);
  }
}

const CN_NUM_MAP: Record<string, number> = {
  一: 1,
  二: 2,
  三: 3,
  四: 4,
  五: 5,
  六: 6,
  七: 7,
  八: 8,
  九: 9,
  十: 10,
};

/**
 * Parse season number & base series title from anime titles like:
 * - "葬送のフリーレン 第2期" -> { baseTitle: "葬送のフリーレン", season: 2 }
 * - "进击的巨人 第三季" -> { baseTitle: "进击的巨人", season: 3 }
 * - "Bocchi the Rock! Season 2" -> { baseTitle: "Bocchi the Rock!", season: 2 }
 */
export function extractSeasonAndBaseTitle(rawTitle: string): { baseTitle: string; season: number | null } {
  let title = rawTitle.trim();
  let season: number | null = null;

  const patterns: Array<{ re: RegExp; extract: (m: RegExpMatchArray) => number }> = [
    { re: /\s*第\s*([0-9]{1,2})\s*[季期部]\s*.*$/i, extract: (m) => Number(m[1]) },
    { re: /\s*第\s*([一二三四五六七八九十])\s*[季期部]\s*.*$/, extract: (m) => CN_NUM_MAP[m[1]] ?? 1 },
    { re: /\s*Season\s*([0-9]{1,2})\s*.*$/i, extract: (m) => Number(m[1]) },
    { re: /\s*([0-9]{1,2})(?:nd|rd|th)\s+Season\s*.*$/i, extract: (m) => Number(m[1]) },
    { re: /\s*S([0-9]{1,2})\s*$/i, extract: (m) => Number(m[1]) },
    { re: /\s+([2-9])\s*$/, extract: (m) => Number(m[1]) },
  ];

  for (const p of patterns) {
    const m = title.match(p.re);
    if (m) {
      const parsed = p.extract(m);
      if (parsed >= 1 && parsed <= 20) {
        season = parsed;
        title = title.replace(p.re, '').trim();
        break;
      }
    }
  }

  return { baseTitle: title, season };
}

/**
 * Search IMDb official suggestion CDN (`v3.sg.media-imdb.com`) — fast, open, supports Japanese & English titles!
 */
export async function searchImdbTitles(query: string): Promise<ImdbTitleCandidate[]> {
  const cleaned = query
    .replace(/[！!？?☆★♪・：:「」『』()（）\[\]【】]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (!cleaned) return [];

  // Direct tt ID passthrough
  if (/^tt\d{5,}$/i.test(cleaned)) {
    return [{ id: cleaned.toLowerCase(), title: cleaned.toLowerCase(), year: null, kind: 'tvSeries', posterUrl: '' }];
  }

  const url = `https://v3.sg.media-imdb.com/suggestion/x/${encodeURIComponent(cleaned)}.json`;
  const res = await smartFetch(url, { headers: { Accept: 'application/json' } }, 9000);
  if (!res.ok) return [];
  const json: any = await res.json();
  const list = Array.isArray(json?.d) ? json.d : [];

  return list
    .filter((item: any) => typeof item?.id === 'string' && item.id.startsWith('tt'))
    .map((item: any) => ({
      id: String(item.id),
      title: String(item.l ?? ''),
      year: typeof item.y === 'number' ? item.y : null,
      kind: String(item.qid || item.q || ''),
      posterUrl: String(item.i?.imageUrl ?? ''),
    }));
}

export async function autoMatchImdbSeries(
  title: string,
  originalTitle: string,
  releaseYear: number | null,
): Promise<{ candidate: ImdbTitleCandidate; detectedSeason: number } | null> {
  const origParsed = extractSeasonAndBaseTitle(originalTitle || '');
  const cnParsed = extractSeasonAndBaseTitle(title || '');
  const detectedSeason = origParsed.season ?? cnParsed.season ?? 1;

  const queries = [origParsed.baseTitle, cnParsed.baseTitle, originalTitle, title]
    .map((q) => q.trim())
    .filter((q, idx, arr) => q.length >= 2 && arr.indexOf(q) === idx);

  let allCandidates: ImdbTitleCandidate[] = [];
  for (const q of queries) {
    try {
      const hits = await searchImdbTitles(q);
      if (hits.length > 0) {
        allCandidates = hits;
        // Prefer immediately if a TV series hit exists
        if (hits.some((h) => h.kind === 'tvSeries' || h.kind === 'tvMiniSeries')) {
          break;
        }
      }
    } catch {
      // try next query variant
    }
  }

  if (allCandidates.length === 0) return null;

  const scored = allCandidates.map((cand, index) => {
    let score = 100 - index * 8;
    if (cand.kind === 'tvSeries') score += 60;
    else if (cand.kind === 'tvMiniSeries') score += 50;
    else if (cand.kind === 'movie' || cand.kind === 'tvMovie') score -= 25;

    if (releaseYear && cand.year) {
      const diff = Math.abs(cand.year - releaseYear);
      if (detectedSeason === 1) {
        if (diff === 0) score += 40;
        else if (diff === 1) score += 20;
        else score -= Math.min(40, diff * 4);
      } else {
        // For Season 2+, IMDb parent series start year is usually earlier than or equal to this season's release year
        if (cand.year <= releaseYear && releaseYear - cand.year <= 15) score += 25;
        else if (cand.year > releaseYear) score -= 35;
      }
    }
    return { cand, score };
  });

  scored.sort((a, b) => b.score - a.score);
  return { candidate: scored[0].cand, detectedSeason };
}

export function getImdbCacheStatus(imdbCacheDir: string): ImdbCacheStatus {
  const ratingsPath = path.join(imdbCacheDir, 'title.ratings.tsv.gz');
  const episodesPath = path.join(imdbCacheDir, 'title.episode.tsv.gz');
  if (!fs.existsSync(ratingsPath) || !fs.existsSync(episodesPath)) {
    return { cached: false, updatedAt: null, totalSizeMb: 0 };
  }
  const s1 = fs.statSync(ratingsPath);
  const s2 = fs.statSync(episodesPath);
  const totalSizeMb = Number(((s1.size + s2.size) / (1024 * 1024)).toFixed(1));
  const updatedAt = new Date(Math.max(s1.mtimeMs, s2.mtimeMs)).toISOString();
  return { cached: true, updatedAt, totalSizeMb };
}

async function downloadFileWithProgress(
  url: string,
  destPath: string,
  label: string,
  basePercent: number,
  spanPercent: number,
  onProgress?: (p: ImdbSyncProgress) => void,
): Promise<void> {
  fs.mkdirSync(path.dirname(destPath), { recursive: true });
  const partPath = `${destPath}.part`;

  const res = await smartFetch(url, {}, 300_000);
  if (!res.ok || !res.body) {
    throw new Error(`下载 IMDb 官方数据包失败 (${res.status}): ${url}`);
  }

  const totalBytes = Number(res.headers.get('content-length') || 0);
  const writer = fs.createWriteStream(partPath);
  const reader = res.body.getReader();

  let loadedBytes = 0;
  let lastEmit = 0;

  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (value) {
        writer.write(Buffer.from(value));
        loadedBytes += value.byteLength;
        const now = Date.now();
        if (onProgress && now - lastEmit >= 200) {
          lastEmit = now;
          const ratio = totalBytes > 0 ? Math.min(1, loadedBytes / totalBytes) : 0.5;
          const loadedMb = (loadedBytes / (1024 * 1024)).toFixed(1);
          const totalMb = totalBytes > 0 ? (totalBytes / (1024 * 1024)).toFixed(1) : '?';
          onProgress({
            stage: 'downloading',
            percent: Math.round(basePercent + ratio * spanPercent),
            message: `正在首次同步 IMDb 官方公开数据包（${label}：${loadedMb} / ${totalMb} MB）...`,
          });
        }
      }
    }
    await new Promise<void>((resolve, reject) => {
      writer.on('finish', resolve);
      writer.on('error', reject);
      writer.end();
    });
    fs.renameSync(partPath, destPath);
  } catch (err) {
    writer.destroy();
    try {
      if (fs.existsSync(partPath)) fs.unlinkSync(partPath);
    } catch {
      // ignore cleanup error
    }
    throw err;
  }
}

export async function ensureImdbDatasets(
  imdbCacheDir: string,
  forceRefresh = false,
  onProgress?: (p: ImdbSyncProgress) => void,
): Promise<{ ratingsPath: string; episodesPath: string }> {
  const ratingsPath = path.join(imdbCacheDir, 'title.ratings.tsv.gz');
  const episodesPath = path.join(imdbCacheDir, 'title.episode.tsv.gz');

  const needRatings = forceRefresh || !fs.existsSync(ratingsPath) || fs.statSync(ratingsPath).size < 1_000_000;
  const needEpisodes = forceRefresh || !fs.existsSync(episodesPath) || fs.statSync(episodesPath).size < 5_000_000;

  if (needRatings) {
    await downloadFileWithProgress(IMDB_RATINGS_URL, ratingsPath, '1/2 评分库', 5, 15, onProgress);
  }
  if (needEpisodes) {
    await downloadFileWithProgress(IMDB_EPISODES_URL, episodesPath, '2/2 分集索引', 20, 62, onProgress);
  }

  return { ratingsPath, episodesPath };
}

export interface ParsedImdbEpisodeRating {
  imdbEpisodeId: string;
  season: number;
  episodeNumber: number;
  rating: number;
  votes: number;
}

export interface ParsedImdbSeriesRatings {
  imdbId: string;
  showRating: number | null;
  showVotes: number | null;
  availableSeasons: number[];
  episodesBySeason: Map<number, ParsedImdbEpisodeRating[]>;
}

/**
 * Stream-parses the official compressed IMDb `.tsv.gz` files with tiny memory footprint (~20MB)
 * to extract every episode's rating & vote count for a given IMDb parent series (`tt...`).
 */
export async function queryImdbSeriesEpisodeRatings(
  parentImdbId: string,
  imdbCacheDir: string,
  forceRefresh = false,
  onProgress?: (p: ImdbSyncProgress) => void,
): Promise<ParsedImdbSeriesRatings> {
  const { ratingsPath, episodesPath } = await ensureImdbDatasets(imdbCacheDir, forceRefresh, onProgress);

  // Pass 1: Find all episode tconst IDs belonging to parentImdbId in title.episode.tsv.gz
  onProgress?.({
    stage: 'parsing',
    percent: 85,
    message: `正在从 IMDb 官方分集索引检索 ${parentImdbId} 的分集...`,
  });

  const epMetaMap = new Map<string, { season: number; episodeNumber: number }>();
  const needle = `\t${parentImdbId}\t`;

  await new Promise<void>((resolve, reject) => {
    const gunzip = zlib.createGunzip();
    const input = fs.createReadStream(episodesPath);
    const rl = readline.createInterface({ input: input.pipe(gunzip), crlfDelay: Infinity });

    rl.on('line', (line) => {
      // Fast substring pre-filter skips 99.999% of lines without allocating arrays!
      if (!line.includes(needle)) return;
      const parts = line.split('\t');
      if (parts.length < 4 || parts[1] !== parentImdbId) return;
      const tconst = parts[0];
      const season = parts[2] === '\\N' ? 0 : Number(parts[2]);
      const epNum = parts[3] === '\\N' ? 0 : Number(parts[3]);
      if (Number.isFinite(season) && Number.isFinite(epNum) && epNum > 0) {
        epMetaMap.set(tconst, { season, episodeNumber: epNum });
      }
    });
    rl.on('close', resolve);
    rl.on('error', reject);
    input.on('error', reject);
    gunzip.on('error', reject);
  });

  // Pass 2: Look up ratings & votes for those exact tconst IDs (+ parentImdbId) in title.ratings.tsv.gz
  onProgress?.({
    stage: 'parsing',
    percent: 93,
    message: `已找到 ${epMetaMap.size} 条分集记录，正在匹配 IMDb 评分与投票数...`,
  });

  let showRating: number | null = null;
  let showVotes: number | null = null;
  const episodesBySeason = new Map<number, ParsedImdbEpisodeRating[]>();

  await new Promise<void>((resolve, reject) => {
    const gunzip = zlib.createGunzip();
    const input = fs.createReadStream(ratingsPath);
    const rl = readline.createInterface({ input: input.pipe(gunzip), crlfDelay: Infinity });

    rl.on('line', (line) => {
      const tab1 = line.indexOf('\t');
      if (tab1 <= 0) return;
      const tconst = line.slice(0, tab1);
      if (tconst !== parentImdbId && !epMetaMap.has(tconst)) return;

      const tab2 = line.indexOf('\t', tab1 + 1);
      if (tab2 <= tab1) return;
      const rating = Number(line.slice(tab1 + 1, tab2));
      const votes = Number(line.slice(tab2 + 1));
      if (!Number.isFinite(rating) || !Number.isFinite(votes)) return;

      if (tconst === parentImdbId) {
        showRating = rating;
        showVotes = votes;
      } else {
        const meta = epMetaMap.get(tconst)!;
        const list = episodesBySeason.get(meta.season) ?? [];
        list.push({
          imdbEpisodeId: tconst,
          season: meta.season,
          episodeNumber: meta.episodeNumber,
          rating,
          votes,
        });
        episodesBySeason.set(meta.season, list);
      }
    });
    rl.on('close', resolve);
    rl.on('error', reject);
    input.on('error', reject);
    gunzip.on('error', reject);
  });

  const availableSeasons = Array.from(episodesBySeason.keys())
    .filter((s) => s > 0)
    .sort((a, b) => a - b);

  for (const list of episodesBySeason.values()) {
    list.sort((a, b) => a.episodeNumber - b.episodeNumber);
  }

  return {
    imdbId: parentImdbId,
    showRating,
    showVotes,
    availableSeasons,
    episodesBySeason,
  };
}
