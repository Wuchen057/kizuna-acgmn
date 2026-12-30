import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import type { DanmakuItem, DanmakuMode, UserPreferences } from '../../shared/types';

const BILI_UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36';

const BANGUMI_DATA_MIRRORS = [
  'https://cdn.jsdelivr.net/npm/bangumi-data@0.3/dist/data.json',
  'https://fastly.jsdelivr.net/npm/bangumi-data@0.3/dist/data.json',
  'https://unpkg.com/bangumi-data@0.3/dist/data.json',
];

async function smartFetch(url: string, init?: RequestInit, timeoutMs = 12000): Promise<Response> {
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
      headers: { 'User-Agent': BILI_UA, ...(init?.headers ?? {}) },
      signal: controller.signal,
    });
  } finally {
    clearTimeout(timer);
  }
}

function decimalColorToHex(dec: number): string {
  if (!Number.isFinite(dec)) return '#ffffff';
  return `#${Math.max(0, Math.min(0xffffff, Math.floor(dec))).toString(16).padStart(6, '0')}`;
}

function mapBiliMode(num: number): DanmakuMode {
  if (num === 5) return 'top';
  if (num === 4) return 'bottom';
  return 'scroll';
}

function unescapeXml(str: string): string {
  return str
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&amp;/g, '&')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'");
}

function normalizeTitle(s: string): string {
  return s
    .toLowerCase()
    .replace(/[\s\-_·・:：!！?？~～「」『』()（）\[\]【】.,，。'"`’‘]/g, '')
    .trim();
}

/**
 * Parse standard Bilibili / DanDanPlay XML danmaku string (<d p="time,mode,size,color,...">text</d>)
 */
export function parseXmlDanmaku(xml: string, source: DanmakuItem['source'] = 'xml'): DanmakuItem[] {
  const items: DanmakuItem[] = [];
  const regex = /<d\s+p="([^"]+)"[^>]*>([\s\S]*?)<\/d>/gi;
  let match: RegExpExecArray | null;
  let idx = 0;

  while ((match = regex.exec(xml)) !== null) {
    const parts = match[1].split(',');
    const time = Number(parts[0]);
    const modeNum = Number(parts[1] ?? 1);
    const colorNum = Number(parts[3] ?? 16777215);
    const text = unescapeXml(match[2]).trim();
    if (!Number.isFinite(time) || !text) continue;

    items.push({
      id: `${source}_${idx++}`,
      time,
      mode: mapBiliMode(modeNum),
      color: decimalColorToHex(colorNum),
      text,
      source,
    });
  }

  items.sort((a, b) => a.time - b.time);
  return items;
}

/**
 * Parse DanDanPlay JSON comments ({ comments: [{ p: "time,mode,color,uid", m: "text" }] })
 */
export function parseDanDanJson(json: any, source: DanmakuItem['source'] = 'dandan'): DanmakuItem[] {
  const list = Array.isArray(json?.comments) ? json.comments : Array.isArray(json) ? json : [];
  const items: DanmakuItem[] = [];

  list.forEach((c: any, idx: number) => {
    if (typeof c?.p === 'string' && typeof c?.m === 'string') {
      const parts = c.p.split(',');
      const time = Number(parts[0]);
      const modeNum = Number(parts[1] ?? 1);
      const colorNum = Number(parts[2] ?? 16777215);
      if (!Number.isFinite(time) || !c.m.trim()) return;
      items.push({
        id: `${source}_${idx}`,
        time,
        mode: mapBiliMode(modeNum),
        color: decimalColorToHex(colorNum),
        text: c.m.trim(),
        source,
      });
    } else if (typeof c?.time === 'number' && typeof c?.text === 'string') {
      items.push({
        id: `${source}_${idx}`,
        time: c.time,
        mode: c.mode === 'top' || c.mode === 'bottom' ? c.mode : 'scroll',
        color: typeof c.color === 'string' ? c.color : '#ffffff',
        text: c.text.trim(),
        source,
      });
    }
  });

  items.sort((a, b) => a.time - b.time);
  return items;
}

export function loadDanmakuFromFile(filePath: string): DanmakuItem[] {
  const raw = fs.readFileSync(filePath, 'utf8');
  if (raw.trim().startsWith('{') || raw.trim().startsWith('[')) {
    return parseDanDanJson(JSON.parse(raw), 'xml');
  }
  return parseXmlDanmaku(raw, 'xml');
}

/**
 * Fetch real Bilibili XML danmaku directly by CID / OID
 */
export async function fetchBilibiliDanmakuByCid(cid: string): Promise<DanmakuItem[]> {
  const cleanCid = cid.replace(/\D/g, '');
  if (!cleanCid) throw new Error('请输入有效的 B站 CID（纯数字）');

  const res = await smartFetch(
    `https://api.bilibili.com/x/v1/dm/list.so?oid=${cleanCid}`,
    {
      headers: {
        Referer: 'https://www.bilibili.com/',
      },
    },
    12000,
  );
  if (!res.ok) {
    throw new Error(`拉取 B站弹幕失败 (HTTP ${res.status})`);
  }
  const xml = await res.text();
  return parseXmlDanmaku(xml, 'bilibili');
}

// =========================================================================
// ZERO-CONFIG AUTO DANMAKU MATCHER (bangumi-data + Bilibili PGC + HK/TW)
// =========================================================================

interface BangumiDataItem {
  title: string;
  titleTranslate?: Record<string, string[]>;
  sites?: Array<{ site: string; id?: string }>;
}

let bangumiDataMemCache: BangumiDataItem[] | null = null;
const biliSeasonMemCache = new Map<
  string,
  { seasonId: number; title: string; episodes: Array<{ cid: number; title: string; longTitle: string; badge: string }> }
>();

async function loadBangumiDataIndex(cacheDir?: string): Promise<BangumiDataItem[]> {
  if (bangumiDataMemCache && bangumiDataMemCache.length > 0) {
    return bangumiDataMemCache;
  }

  const diskPath = cacheDir ? path.join(cacheDir, 'bangumi-data.json') : null;
  if (diskPath && fs.existsSync(diskPath)) {
    try {
      const stat = fs.statSync(diskPath);
      const ageDays = (Date.now() - stat.mtimeMs) / (1000 * 60 * 60 * 24);
      if (stat.size > 300_000 && ageDays < 7) {
        const parsed = JSON.parse(fs.readFileSync(diskPath, 'utf8'));
        if (Array.isArray(parsed?.items) && parsed.items.length > 0) {
          bangumiDataMemCache = parsed.items;
          return bangumiDataMemCache!;
        }
      }
    } catch {
      // ignore corrupted disk cache and re-fetch
    }
  }

  for (const url of BANGUMI_DATA_MIRRORS) {
    try {
      const res = await smartFetch(url, { headers: { Accept: 'application/json' } }, 15000);
      if (!res.ok) continue;
      const text = await res.text();
      const parsed = JSON.parse(text);
      if (Array.isArray(parsed?.items) && parsed.items.length > 0) {
        bangumiDataMemCache = parsed.items;
        if (diskPath) {
          try {
            fs.mkdirSync(path.dirname(diskPath), { recursive: true });
            const tmp = `${diskPath}.tmp`;
            fs.writeFileSync(tmp, text, 'utf8');
            fs.renameSync(tmp, diskPath);
          } catch {
            // ignore disk cache write failure
          }
        }
        return bangumiDataMemCache!;
      }
    } catch {
      // try next CDN mirror
    }
  }

  // Fallback to stale disk cache if network mirrors failed
  if (diskPath && fs.existsSync(diskPath)) {
    try {
      const parsed = JSON.parse(fs.readFileSync(diskPath, 'utf8'));
      if (Array.isArray(parsed?.items)) {
        bangumiDataMemCache = parsed.items;
        return bangumiDataMemCache!;
      }
    } catch {
      // ignore
    }
  }

  return [];
}

function findBilibiliMediaCandidates(
  items: BangumiDataItem[],
  bangumiId?: number | null,
  keyword?: string,
  originalTitle?: string,
): Array<{ mediaId: string; regionLabel: string; matchedTitle: string }> {
  const candidates: Array<{ mediaId: string; regionLabel: string; matchedTitle: string }> = [];
  const seen = new Set<string>();

  const pushSitesFromItem = (it: BangumiDataItem) => {
    const sites = it.sites ?? [];
    const mainTitle = it.titleTranslate?.['zh-Hans']?.[0] || it.title;
    // Prefer mainland bilibili first, then HK/MO/TW bilibili
    for (const s of sites) {
      if (s.site === 'bilibili' && s.id && !seen.has(s.id)) {
        seen.add(s.id);
        candidates.push({ mediaId: s.id, regionLabel: 'B站正片', matchedTitle: mainTitle });
      }
    }
    for (const s of sites) {
      if (s.site === 'bilibili_hk_mo_tw' && s.id && !seen.has(s.id)) {
        seen.add(s.id);
        candidates.push({ mediaId: s.id, regionLabel: 'B站港澳台', matchedTitle: mainTitle });
      }
    }
  };

  // Priority 1: Exact Bangumi Subject ID match (zero ambiguity!)
  if (bangumiId) {
    const bgmStr = String(bangumiId);
    const exact = items.find((it) => (it.sites ?? []).some((s) => s.site === 'bangumi' && String(s.id) === bgmStr));
    if (exact) {
      pushSitesFromItem(exact);
    }
  }

  if (candidates.length > 0) return candidates;

  // Priority 2: Title matching across JP / zh-Hans / zh-Hant / en titles
  const targets = [keyword, originalTitle]
    .map((t) => (t ? normalizeTitle(t) : ''))
    .filter((t) => t.length >= 2);

  if (targets.length === 0) return [];

  const scored: Array<{ item: BangumiDataItem; score: number }> = [];
  for (const it of items) {
    const hasBili = (it.sites ?? []).some((s) => s.site === 'bilibili' || s.site === 'bilibili_hk_mo_tw');
    if (!hasBili) continue;

    const allTitles = [
      it.title,
      ...(it.titleTranslate?.['zh-Hans'] ?? []),
      ...(it.titleTranslate?.['zh-Hant'] ?? []),
      ...(it.titleTranslate?.en ?? []),
    ]
      .map(normalizeTitle)
      .filter(Boolean);

    let best = 0;
    for (const q of targets) {
      for (const t of allTitles) {
        if (t === q) best = Math.max(best, 100);
        else if (t.includes(q) || q.includes(t)) {
          const lenDiff = Math.abs(t.length - q.length);
          best = Math.max(best, Math.max(55, 88 - lenDiff * 3));
        }
      }
    }
    if (best >= 60) {
      scored.push({ item: it, score: best });
    }
  }

  scored.sort((a, b) => b.score - a.score);
  for (const entry of scored.slice(0, 3)) {
    pushSitesFromItem(entry.item);
  }
  return candidates;
}

async function resolveBiliSeasonEpisodes(mediaId: string) {
  const cached = biliSeasonMemCache.get(mediaId);
  if (cached) return cached;

  const headers = { Referer: 'https://www.bilibili.com/' };
  const r1 = await smartFetch(`https://api.bilibili.com/pgc/review/user?media_id=${mediaId}`, { headers }, 8000);
  if (!r1.ok) return null;
  const j1: any = await r1.json();
  const seasonId = Number(j1?.result?.media?.season_id || 0);
  const mediaTitle = String(j1?.result?.media?.title || '');
  if (!seasonId) return null;

  const r2 = await smartFetch(`https://api.bilibili.com/pgc/view/web/season?season_id=${seasonId}`, { headers }, 8000);
  if (!r2.ok) return null;
  const j2: any = await r2.json();
  const rawEps: any[] = Array.isArray(j2?.result?.episodes) ? j2.result.episodes : [];

  const mainEps = rawEps
    .filter((e) => {
      const badge = String(e.badge || '');
      const title = String(e.title || '');
      if (badge === '预告' || /预告|花絮|PV|CM/i.test(badge)) return false;
      if (/^(PV|CM|预告|花絮|宣传)/i.test(title)) return false;
      return Number(e.cid) > 0;
    })
    .map((e) => ({
      cid: Number(e.cid),
      title: String(e.title || ''),
      longTitle: String(e.long_title || ''),
      badge: String(e.badge || ''),
    }));

  const resolved = { seasonId, title: mediaTitle || String(j2?.result?.season_title || ''), episodes: mainEps };
  biliSeasonMemCache.set(mediaId, resolved);
  return resolved;
}

async function fetchBilibiliBangumiDanmakuAuto(
  episodeNumber: number,
  options: { cacheDir?: string; bangumiId?: number | null; keyword: string; originalTitle?: string },
): Promise<{ source: string; items: DanmakuItem[] } | null> {
  const index = await loadBangumiDataIndex(options.cacheDir);
  if (index.length === 0) return null;

  const candidates = findBilibiliMediaCandidates(
    index,
    options.bangumiId,
    options.keyword,
    options.originalTitle,
  );

  for (const cand of candidates) {
    try {
      const season = await resolveBiliSeasonEpisodes(cand.mediaId);
      if (!season || season.episodes.length === 0) continue;

      const targetNum = Math.round(episodeNumber);
      // 1) Exact episode title number match (e.g. "1", "01", "28")
      let targetEp = season.episodes.find((ep) => {
        const numMatch = ep.title.match(/^\s*0*(\d+)\s*$/);
        return numMatch ? Number(numMatch[1]) === targetNum : false;
      });
      // 2) Fallback: extract first digits from title (e.g. "第1话")
      if (!targetEp) {
        targetEp = season.episodes.find((ep) => {
          const m = ep.title.match(/(\d+)/);
          return m ? Number(m[1]) === targetNum : false;
        });
      }
      // 3) Fallback: 1-based positional index
      if (!targetEp && targetNum >= 1 && targetNum <= season.episodes.length) {
        targetEp = season.episodes[targetNum - 1];
      }
      if (!targetEp) continue;

      const items = await fetchBilibiliDanmakuByCid(String(targetEp.cid));
      if (items.length > 0) {
        const epLabel = targetEp.longTitle ? `第 ${targetEp.title} 话「${targetEp.longTitle}」` : `第 ${targetEp.title} 话`;
        return {
          source: `${cand.regionLabel} · ${season.title || cand.matchedTitle} ${epLabel}`,
          items,
        };
      }
    } catch {
      // try next candidate
    }
  }

  return null;
}

function buildDanDanHeaders(apiPath: string, appId: string, appSecret: string): Record<string, string> {
  const timestamp = Math.floor(Date.now() / 1000);
  const raw = `${appId}${timestamp}${apiPath}${appSecret}`;
  const signature = crypto.createHash('sha256').update(raw).digest('base64');
  return {
    'X-AppId': appId,
    'X-Timestamp': String(timestamp),
    'X-Signature': signature,
    Accept: 'application/json',
  };
}

/**
 * Zero-Config Auto Danmaku Engine:
 * 1) Automatic Bangumi ID / Title -> Bilibili Mainland & HK/TW Official Episode CID -> Full XML Danmaku (No API Key!)
 * 2) Fallback to DanDanPlay / Custom Compatible Danmaku API if user configured it.
 */
export async function fetchOnlineDanmakuAuto(
  keyword: string,
  episodeNumber: number,
  prefs: UserPreferences,
  options?: { cacheDir?: string; bangumiId?: number | null; originalTitle?: string },
): Promise<{ source: string; items: DanmakuItem[] }> {
  // Layer 1: Zero-Config Bilibili Official Bangumi / HK-TW Danmaku
  const biliResult = await fetchBilibiliBangumiDanmakuAuto(episodeNumber, {
    cacheDir: options?.cacheDir,
    bangumiId: options?.bangumiId,
    keyword,
    originalTitle: options?.originalTitle,
  });
  if (biliResult && biliResult.items.length > 0) {
    return biliResult;
  }

  // Layer 2: User-configured Custom Danmaku API or DanDanPlay AppId/AppSecret
  const hasCustomOrKey = Boolean(
    prefs.customDanmakuApi?.trim() || (prefs.dandanAppId?.trim() && prefs.dandanAppSecret?.trim()),
  );
  if (!hasCustomOrKey) {
    throw new Error(
      `未在 B站正片/港澳台番剧库找到「${keyword}」第 ${episodeNumber} 话的弹幕（该番可能未被 B站引进）。你也可以手动填入 B站 CID、导入本地 XML 弹幕，或在设置中配置自定义弹幕 API。`,
    );
  }

  const base = (prefs.customDanmakuApi?.trim() || 'https://api.dandanplay.net').replace(/\/+$/, '');
  const useSignature = Boolean(prefs.dandanAppId?.trim() && prefs.dandanAppSecret?.trim());

  const searchPath = '/api/v2/search/episodes';
  const searchUrl = `${base}${searchPath}?anime=${encodeURIComponent(keyword)}&episode=${encodeURIComponent(String(episodeNumber))}`;
  const headers: Record<string, string> = useSignature
    ? buildDanDanHeaders(searchPath, prefs.dandanAppId.trim(), prefs.dandanAppSecret.trim())
    : { Accept: 'application/json' };

  const searchRes = await smartFetch(searchUrl, { headers }, 10000);
  if (!searchRes.ok) {
    throw new Error(`弹幕库搜索失败 (HTTP ${searchRes.status})`);
  }

  const searchJson: any = await searchRes.json();
  const firstAnime = searchJson?.animes?.[0];
  const ep = firstAnime?.episodes?.[0];
  if (!ep?.episodeId) {
    throw new Error(`未在弹幕库匹配到「${keyword}」第 ${episodeNumber} 话`);
  }

  const commentPath = `/api/v2/comment/${ep.episodeId}`;
  const commentHeaders: Record<string, string> = useSignature
    ? buildDanDanHeaders(commentPath, prefs.dandanAppId.trim(), prefs.dandanAppSecret.trim())
    : { Accept: 'application/json' };

  const commentRes = await smartFetch(`${base}${commentPath}?withRelated=true`, { headers: commentHeaders }, 10000);
  if (!commentRes.ok) {
    throw new Error(`拉取弹幕正文失败 (HTTP ${commentRes.status})`);
  }

  const commentJson = await commentRes.json();
  const items = parseDanDanJson(commentJson, 'dandan');
  return {
    source: `${firstAnime.animeTitle} · ${ep.episodeTitle || `第${episodeNumber}话`}`,
    items,
  };
}
