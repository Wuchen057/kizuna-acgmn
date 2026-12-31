import fs from 'node:fs';
import path from 'node:path';
import type {
  BiliCommentItem,
  BiliCommentsPage,
  BiliQrGenerateResult,
  BiliQrPollResult,
  ContentSource,
  OnlineAnimeEpisode,
  OnlineAnimeLine,
  OnlineAnimeResult,
  OnlineComicChapter,
  OnlineComicResult,
  OnlineMusicResult,
  OnlineNovelResult,
  OnlineNovelVolume,
} from '../../shared/types';

const APP_UA = 'Kizuna-ACGMN-Desktop/0.3.0';
const BROWSER_UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36';

export function buildProxyUrl(targetUrl: string, referer?: string, userAgent?: string): string {
  const params = new URLSearchParams({ url: targetUrl });
  if (referer) params.set('ref', referer);
  if (userAgent) params.set('ua', userAgent);
  return `kizuna-media://proxy?${params.toString()}`;
}

function getRuntimeFetch(): typeof fetch {
  try {
    // Inside Electron main process, net.fetch automatically respects Windows system proxy & HTTP/2 pooling!
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const electronMod = require('electron');
    if (electronMod?.net?.fetch) {
      return electronMod.net.fetch.bind(electronMod.net) as typeof fetch;
    }
  } catch {
    // Running outside Electron (e.g., CLI tests)
  }
  return fetch;
}

async function fetchWithRetry(
  url: string,
  init: RequestInit = {},
  timeoutMs = 10000,
  retries = 1,
): Promise<Response> {
  const runtimeFetch = getRuntimeFetch();
  let lastErr: unknown;
  for (let attempt = 0; attempt <= retries; attempt++) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const res = await runtimeFetch(url, {
        ...init,
        signal: controller.signal,
        headers: {
          'User-Agent': APP_UA,
          ...(init.headers ?? {}),
        },
      });
      clearTimeout(timer);
      return res;
    } catch (err) {
      clearTimeout(timer);
      lastErr = err;
      if (attempt < retries) {
        await new Promise((r) => setTimeout(r, 350));
      }
    }
  }
  throw lastErr;
}

// =========================================================================
// 1. ONLINE ANIME ENGINE (Accurate Ranking + Live M3U8 Health Verification)
// =========================================================================

function normalizeForMatch(s: string): string {
  return s
    .toLowerCase()
    .replace(/[：:·・\-—_\s!！?？,，.。()（）\[\]【】「」『』]/g, '')
    .replace(/第[一二三四五六七八九十0-9]+[季部期]/g, '')
    .replace(/season\s*\d+|part\s*\d+|tv版?|ova|oad|剧场版|中字|日配|国语/gi, '');
}

function scoreAnimeMatch(query: string, vodName: string, typeName: string): number {
  const qRaw = query.trim().toLowerCase();
  const tRaw = vodName.trim().toLowerCase();
  const qNorm = normalizeForMatch(query);
  const tNorm = normalizeForMatch(vodName);

  let score = 0;
  if (tRaw === qRaw) score += 120;
  else if (tNorm && qNorm && tNorm === qNorm) score += 105;
  else if (tRaw.includes(qRaw)) score += 85;
  else if (tNorm && qNorm && tNorm.includes(qNorm)) score += 75;
  else if (tNorm && qNorm && qNorm.includes(tNorm) && tNorm.length >= 2) score += 60;
  else {
    // Character overlap ratio
    const chars = [...new Set(qNorm.split(''))];
    const hits = chars.filter((c) => tNorm.includes(c)).length;
    score += chars.length > 0 ? Math.round((hits / chars.length) * 45) : 0;
  }

  // Strongly prioritize anime / donghua categories
  if (/动漫|动画|番剧|日漫|国漫|新番/.test(typeName)) score += 35;
  else if (/电影|剧场/.test(typeName)) score += 5;
  else if (/解说|短剧|伦理|综艺/.test(typeName)) score -= 50;

  return score;
}

function parseMacCmsLines(playFromRaw: string, playUrlRaw: string): OnlineAnimeLine[] {
  const fromList = (playFromRaw || '').split('$$$');
  const urlGroups = (playUrlRaw || '').split('$$$');
  const lines: OnlineAnimeLine[] = [];

  for (let i = 0; i < urlGroups.length; i++) {
    const lineName = (fromList[i] || `线路 ${i + 1}`).trim();
    const rawGroup = (urlGroups[i] || '').trim();
    if (!rawGroup) continue;

    const episodes: OnlineAnimeEpisode[] = [];
    const pairs = rawGroup.split('#');
    for (const pair of pairs) {
      if (!pair.trim()) continue;
      const dollarIdx = pair.indexOf('$');
      let title = '';
      let url = '';
      if (dollarIdx >= 0) {
        title = pair.slice(0, dollarIdx).trim();
        url = pair.slice(dollarIdx + 1).trim();
      } else {
        title = `第 ${episodes.length + 1} 集`;
        url = pair.trim();
      }
      if (!url || !/^https?:\/\//i.test(url)) continue;
      const isDirectStream = /\.(m3u8|mp4|webm|mkv)(\?|$)/i.test(url);
      episodes.push({ title: title || `第 ${episodes.length + 1} 集`, url, isDirectStream });
    }

    if (episodes.length === 0) continue;
    const isM3u8 = episodes.some((e) => /\.m3u8(\?|$)/i.test(e.url)) || /m3u8/i.test(lineName);
    // Keep only lines that actually have direct playable streams (m3u8/mp4)
    if (!episodes.some((e) => e.isDirectStream)) continue;
    lines.push({ lineName, isM3u8, episodes });
  }

  lines.sort((a, b) => Number(b.isM3u8) - Number(a.isM3u8));
  return lines;
}

interface M3u8ProbeInfo {
  playable: boolean;
  height: number;
  bitrateKbps: number;
  label: string;
}

async function probeM3u8Quality(url: string): Promise<M3u8ProbeInfo> {
  try {
    const res = await fetchWithRetry(url, { headers: { 'User-Agent': BROWSER_UA } }, 4200, 0);
    if (!res.ok) return { playable: false, height: 0, bitrateKbps: 0, label: '' };
    const text = await res.text();
    if (!text.includes('#EXTM3U')) return { playable: false, height: 0, bitrateKbps: 0, label: '' };

    let maxHeight = 0;
    let maxBitrate = 0;

    for (const m of text.matchAll(/RESOLUTION=(\d+)x(\d+)/gi)) {
      const h = Number(m[2]);
      if (Number.isFinite(h) && h > maxHeight) maxHeight = h;
    }
    for (const m of text.matchAll(/BANDWIDTH=(\d+)/gi)) {
      const bw = Math.round(Number(m[1]) / 1000);
      if (Number.isFinite(bw) && bw > maxBitrate) maxBitrate = bw;
    }

    // Heuristic hints for single-level playlists that omit EXT-X-STREAM-INF header
    if (maxHeight === 0) {
      if (/1080p/i.test(url)) maxHeight = 1080;
      else if (/720p/i.test(url)) maxHeight = 720;
    }

    let label = '单路流';
    if (maxHeight >= 2000) label = '4K';
    else if (maxHeight >= 1000) label = '1080P';
    else if (maxHeight >= 700) label = '720P';
    else if (maxHeight > 0) label = `${maxHeight}P`;

    if (maxBitrate >= 1000) {
      label += ` · ${(maxBitrate / 1000).toFixed(1)}M`;
    } else if (maxBitrate > 0) {
      label += ` · ${maxBitrate}k`;
    }

    return { playable: true, height: maxHeight, bitrateKbps: maxBitrate, label };
  } catch {
    return { playable: false, height: 0, bitrateKbps: 0, label: '' };
  }
}

export async function searchOnlineAnimeAcrossSources(
  keyword: string,
  sources: ContentSource[],
): Promise<OnlineAnimeResult[]> {
  const rawQ = keyword.trim();
  if (!rawQ) return [];

  // Build smart search keyword: strip season/punctuation noise if full query is long
  const cleanedQ = rawQ
    .replace(/\s*第[一二三四五六七八九十0-9]+[季部期].*$/, '')
    .replace(/\s*Season\s*\d+.*$/i, '')
    .trim();
  const queryTerms = cleanedQ && cleanedQ !== rawQ && cleanedQ.length >= 2 ? [rawQ, cleanedQ] : [rawQ];

  const activeSources = sources.filter(
    (s) => s.enabled && s.mediaType === 'anime' && s.kind === 'stream' && /^https?:\/\//i.test(s.baseUrl),
  );

  const rawCandidates: OnlineAnimeResult[] = [];
  const seenKeys = new Set<string>();

  await Promise.all(
    activeSources.map(async (src) => {
      for (const term of queryTerms) {
        try {
          const sep = src.baseUrl.includes('?') ? '&' : '?';
          const url = `${src.baseUrl}${sep}ac=detail&wd=${encodeURIComponent(term)}`;
          const res = await fetchWithRetry(url, { headers: { Accept: 'application/json' } }, 6500, 1);
          if (!res.ok) continue;
          const text = await res.text();
          if (!text.trim().startsWith('{')) continue;
          const json: any = JSON.parse(text);
          const list = Array.isArray(json?.list) ? json.list : [];

          for (const vod of list.slice(0, 15)) {
            const vodId = String(vod.vod_id ?? '');
            const dedupKey = `${src.id}_${vodId}`;
            if (seenKeys.has(dedupKey)) continue;

            const vodName = String(vod.vod_name ?? '').trim();
            const typeName = String(vod.type_name ?? '');
            const lines = parseMacCmsLines(String(vod.vod_play_from ?? ''), String(vod.vod_play_url ?? ''));
            if (lines.length === 0) continue;

            const matchScore = scoreAnimeMatch(rawQ, vodName, typeName);
            if (matchScore < 30) continue; // drop completely irrelevant noise

            seenKeys.add(dedupKey);
            rawCandidates.push({
              sourceId: src.id,
              sourceName: src.name,
              vodId,
              title: vodName,
              pic: String(vod.vod_pic ?? ''),
              remarks: String(vod.vod_remarks ?? ''),
              year: String(vod.vod_year ?? ''),
              typeName,
              matchScore,
              verifiedPlayable: false,
              lines,
            });
          }
          if (list.length > 0) break; // got matches for primary term
        } catch {
          // ignore individual source timeout
        }
      }
    }),
  );

  // Rank by matchScore first
  rawCandidates.sort((a, b) => b.matchScore - a.matchScore);

  // Live-verify top 14 candidates' M3U8 streams & detect real resolution / bitrate!
  const topSlice = rawCandidates.slice(0, 14);
  await Promise.all(
    topSlice.map(async (cand) => {
      const firstLine = cand.lines[0];
      const testEp = firstLine?.episodes[0];
      if (testEp && /\.m3u8(\?|$)/i.test(testEp.url)) {
        const info = await probeM3u8Quality(testEp.url);
        firstLine.verified = info.playable;
        cand.verifiedPlayable = info.playable;
        cand.resolutionHeight = info.height;
        cand.bitrateKbps = info.bitrateKbps;
        cand.resolutionLabel = info.label;
      }
    }),
  );

  // Rank strictly: Verified Playable -> True 1080P -> Higher Match Score -> Higher Bitrate
  topSlice.sort((a, b) => {
    if (a.verifiedPlayable !== b.verifiedPlayable) return a.verifiedPlayable ? -1 : 1;
    const a1080 = (a.resolutionHeight ?? 0) >= 1000 ? 1 : 0;
    const b1080 = (b.resolutionHeight ?? 0) >= 1000 ? 1 : 0;
    if (a1080 !== b1080 && Math.abs(a.matchScore - b.matchScore) < 35) return b1080 - a1080;
    if (b.matchScore !== a.matchScore) return b.matchScore - a.matchScore;
    return (b.bitrateKbps ?? 0) - (a.bitrateKbps ?? 0);
  });

  const verified = topSlice.filter((c) => c.verifiedPlayable);
  return verified.length > 0 ? verified : topSlice;
}

// =========================================================================
// 2. ONLINE COMIC ENGINE (MangaDex + Main-Process Image Proxy = 100% Display)
// =========================================================================

const MANGADEX_API = 'https://api.mangadex.org';

function pickLocalizedText(obj: Record<string, string> | undefined): string {
  if (!obj) return '';
  return obj['zh'] || obj['zh-hk'] || obj['zh-ro'] || obj['ja'] || obj['en'] || Object.values(obj)[0] || '';
}

export async function searchMangaDex(keyword: string): Promise<OnlineComicResult[]> {
  const q = keyword.trim();
  if (!q) return [];
  const url = `${MANGADEX_API}/manga?title=${encodeURIComponent(q)}&limit=16&includes[]=cover_art&order[relevance]=desc`;
  const res = await fetchWithRetry(url, { headers: { 'User-Agent': APP_UA, Accept: 'application/json' } }, 9000, 1);
  if (!res.ok) throw new Error(`MangaDex 搜索失败 (${res.status})`);
  const json: any = await res.json();

  return (json.data ?? []).map((item: any) => {
    const attrs = item.attributes ?? {};
    const title = pickLocalizedText(attrs.title);
    const altObj = Array.isArray(attrs.altTitles)
      ? attrs.altTitles.find((t: any) => t.zh || t['zh-hk'] || t.ja)
      : null;
    const altTitle = altObj ? pickLocalizedText(altObj) : '';
    const coverRel = (item.relationships ?? []).find((r: any) => r.type === 'cover_art');
    const fileName = coverRel?.attributes?.fileName;
    const rawCover = fileName ? `https://uploads.mangadex.org/covers/${item.id}/${fileName}.256.jpg` : '';
    // Proxy cover through Electron main process so MangaDex never 403s on Referer!
    const coverUrl = rawCover ? buildProxyUrl(rawCover, '', APP_UA) : '';
    const tags: string[] = (attrs.tags ?? [])
      .slice(0, 6)
      .map((t: any) => pickLocalizedText(t.attributes?.name))
      .filter(Boolean);

    return {
      id: String(item.id),
      title: altTitle && /[\u4e00-\u9fa5]/.test(altTitle) ? altTitle : title,
      altTitle: title,
      coverUrl,
      status: String(attrs.status ?? ''),
      year: attrs.year ? Number(attrs.year) : null,
      tags,
      description: pickLocalizedText(attrs.description),
    };
  });
}

export async function getMangaDexChapters(mangaId: string): Promise<OnlineComicChapter[]> {
  const langs = ['zh', 'zh-hk', 'ja', 'en'];
  const langQuery = langs.map((l) => `translatedLanguage[]=${l}`).join('&');
  const url = `${MANGADEX_API}/manga/${mangaId}/feed?limit=100&${langQuery}&order[chapter]=asc&includeEmptyPages=0`;
  const res = await fetchWithRetry(url, { headers: { 'User-Agent': APP_UA, Accept: 'application/json' } }, 9000, 1);
  if (!res.ok) throw new Error(`获取漫画章节失败 (${res.status})`);
  const json: any = await res.json();

  const raw: OnlineComicChapter[] = (json.data ?? [])
    .filter((ch: any) => Number(ch.attributes?.pages ?? 0) > 0)
    .map((ch: any) => ({
      id: String(ch.id),
      chapter: String(ch.attributes?.chapter ?? ''),
      volume: String(ch.attributes?.volume ?? ''),
      title: String(ch.attributes?.title ?? ''),
      language: String(ch.attributes?.translatedLanguage ?? ''),
      pages: Number(ch.attributes?.pages ?? 0),
      publishAt: String(ch.attributes?.publishAt ?? ''),
    }));

  const langRank: Record<string, number> = { zh: 0, 'zh-hk': 1, ja: 2, en: 3 };
  raw.sort((a, b) => {
    const la = langRank[a.language] ?? 9;
    const lb = langRank[b.language] ?? 9;
    if (la !== lb) return la - lb;
    return Number(a.chapter || 0) - Number(b.chapter || 0);
  });

  return raw;
}

export async function getMangaDexChapterPages(chapterId: string, preferDataSaver = true): Promise<string[]> {
  const res = await fetchWithRetry(
    `${MANGADEX_API}/at-home/server/${chapterId}`,
    { headers: { 'User-Agent': APP_UA, Accept: 'application/json' } },
    9000,
    1,
  );
  if (!res.ok) throw new Error(`获取漫画图源失败 (${res.status})`);
  const json: any = await res.json();
  const baseUrl = String(json.baseUrl ?? '');
  const hash = String(json.chapter?.hash ?? '');
  const dataSaver: string[] = Array.isArray(json.chapter?.dataSaver) ? json.chapter.dataSaver : [];
  const data: string[] = Array.isArray(json.chapter?.data) ? json.chapter.data : [];

  // Use data-saver by default for fast reliable loading, or full data if requested
  const chosen = preferDataSaver && dataSaver.length > 0 ? dataSaver : data.length > 0 ? data : dataSaver;
  const folder = preferDataSaver && dataSaver.length > 0 ? 'data-saver' : data.length > 0 ? 'data' : 'data-saver';

  // Wrap EVERY page URL through kizuna-media://proxy so MangaDex@Home never rejects Referer/CORS!
  return chosen.map((file) => buildProxyUrl(`${baseUrl}/${folder}/${hash}/${file}`, '', APP_UA));
}

// =========================================================================
// 3. FULL-LENGTH ACG MUSIC ENGINE (Bilibili Full DASH Audio + Netease Bilingual Lyrics)
// =========================================================================

let cachedBiliCookie = '';
let cachedBiliCookieAt = 0;

async function getBiliHeaders(sessdata = '', biliJct = ''): Promise<Record<string, string>> {
  if (!cachedBiliCookie || Date.now() - cachedBiliCookieAt > 20 * 60 * 1000) {
    try {
      const res = await fetchWithRetry(
        'https://api.bilibili.com/x/frontend/finger/spi',
        { headers: { 'User-Agent': BROWSER_UA } },
        6000,
        1,
      );
      if (res.ok) {
        const json: any = await res.json();
        const b3 = json?.data?.b_3 ?? '';
        const b4 = json?.data?.b_4 ?? '';
        if (b3) {
          cachedBiliCookie = `buvid3=${b3}; buvid4=${b4}`;
          cachedBiliCookieAt = Date.now();
        }
      }
    } catch {
      // ignore
    }
  }
  const cookieParts = [cachedBiliCookie];
  if (sessdata.trim()) {
    cookieParts.push(`SESSDATA=${sessdata.trim()}`);
  }
  if (biliJct.trim()) {
    cookieParts.push(`bili_jct=${biliJct.trim()}`);
  }
  const fullCookie = cookieParts.filter(Boolean).join('; ');
  return {
    'User-Agent': BROWSER_UA,
    Referer: 'https://www.bilibili.com/',
    ...(fullCookie ? { Cookie: fullCookie } : {}),
  };
}

export async function generateBiliLoginQr(): Promise<BiliQrGenerateResult> {
  const res = await fetchWithRetry(
    'https://passport.bilibili.com/x/passport-login/web/qrcode/generate',
    { headers: { 'User-Agent': BROWSER_UA } },
    7000,
    1,
  );
  if (!res.ok) throw new Error(`生成 B站二维码失败 (${res.status})`);
  const json: any = await res.json();
  if (json.code !== 0 || !json.data?.url) {
    throw new Error(json.message || 'B站二维码接口返回异常');
  }
  return {
    url: String(json.data.url),
    qrcodeKey: String(json.data.qrcode_key),
  };
}

export async function pollBiliLoginQr(
  qrcodeKey: string,
): Promise<BiliQrPollResult & { sessdata?: string; biliJct?: string }> {
  const res = await fetchWithRetry(
    `https://passport.bilibili.com/x/passport-login/web/qrcode/poll?qrcode_key=${encodeURIComponent(qrcodeKey)}`,
    { headers: { 'User-Agent': BROWSER_UA } },
    7000,
    0,
  );
  if (!res.ok) return { status: 'error', message: `轮询失败 (${res.status})` };
  const json: any = await res.json();
  const code = Number(json?.data?.code ?? -1);

  if (code === 86101) return { status: 'waiting', message: '请使用哔哩哔哩 App 扫码登录' };
  if (code === 86090) return { status: 'scanned', message: '已扫码，请在手机上点击确认登录' };
  if (code === 86038) return { status: 'expired', message: '二维码已过期，请重新生成' };

  if (code === 0) {
    // Extract SESSDATA & bili_jct (CSRF token for posting comments/likes) from Set-Cookie or redirect URL
    const setCookies: string[] = (res.headers as any).getSetCookie?.() ?? [];
    let sessdata = '';
    let biliJct = '';
    for (const c of setCookies) {
      if (!sessdata) {
        const m = c.match(/SESSDATA=([^;]+)/);
        if (m?.[1]) sessdata = m[1];
      }
      if (!biliJct) {
        const m = c.match(/bili_jct=([^;]+)/);
        if (m?.[1]) biliJct = m[1];
      }
    }
    if (typeof json.data?.url === 'string') {
      if (!sessdata) {
        const m = json.data.url.match(/SESSDATA=([^&]+)/);
        if (m?.[1]) sessdata = decodeURIComponent(m[1]);
      }
      if (!biliJct) {
        const m = json.data.url.match(/bili_jct=([^&]+)/);
        if (m?.[1]) biliJct = decodeURIComponent(m[1]);
      }
    }
    if (!sessdata) {
      return { status: 'error', message: '登录成功但未提取到 SESSDATA 凭证' };
    }

    // Fetch user nickname & avatar
    let userName = 'B站用户';
    let userAvatar = '';
    try {
      const navRes = await fetchWithRetry(
        'https://api.bilibili.com/x/web-interface/nav',
        { headers: await getBiliHeaders(sessdata, biliJct) },
        6000,
        0,
      );
      if (navRes.ok) {
        const nav: any = await navRes.json();
        if (nav?.data?.uname) userName = String(nav.data.uname);
        if (nav?.data?.face) userAvatar = buildProxyUrl(String(nav.data.face), 'https://www.bilibili.com/', BROWSER_UA);
      }
    } catch {
      // ignore
    }

    return {
      status: 'success',
      message: `欢迎回来，${userName}！已解锁高音质音频流与评论区互动`,
      sessdata,
      biliJct,
      userName,
      userAvatar,
    };
  }

  return { status: 'error', message: String(json?.data?.message || '未知状态') };
}

// =========================================================================
// 3.1 BILIBILI VIDEO COMMENTS ENGINE (View / Sub-Replies / Reply / Like)
// =========================================================================

const BV_XOR = 23442827791579n;
const BV_MASK = 2251799813685247n;
const BV_ALPHABET = 'FcwAPNKTMug3GV5Lj7EJnHpWsx4tb8haYeviqBz6rkCy12mUSDQX9RdoZf';

export function bvidToAid(rawBvid: string): number {
  const bvid = String(rawBvid || '').trim();
  if (/^av\d+$/i.test(bvid)) return Number(bvid.slice(2));
  if (/^\d+$/.test(bvid)) return Number(bvid);
  const chars = bvid.split('');
  if (chars.length !== 12 || chars[0] !== 'B' || chars[1] !== 'V') {
    throw new Error(`无效的 B站视频 BV 号：${rawBvid}`);
  }
  [chars[3], chars[9]] = [chars[9], chars[3]];
  [chars[4], chars[7]] = [chars[7], chars[4]];
  let tmp = 0n;
  for (let i = 3; i < chars.length; i++) {
    const idx = BV_ALPHABET.indexOf(chars[i]);
    if (idx < 0) throw new Error(`无效的 BV 号字符：${chars[i]}`);
    tmp = tmp * 58n + BigInt(idx);
  }
  return Number((tmp & BV_MASK) ^ BV_XOR);
}

function mapBiliComment(raw: any, isPinned = false): BiliCommentItem {
  const rawAvatar = String(raw?.member?.avatar || '');
  const normalizedAvatar = rawAvatar
    ? buildProxyUrl(rawAvatar.startsWith('//') ? `https:${rawAvatar}` : rawAvatar, 'https://www.bilibili.com/', BROWSER_UA)
    : '';
  const previewRaw: any[] = Array.isArray(raw?.replies) ? raw.replies : [];
  const locationRaw = String(raw?.reply_control?.location || '').replace(/^IP属地：/, '').trim();

  return {
    rpid: String(raw?.rpid_str || raw?.rpid || ''),
    root: String(raw?.root_str || raw?.root || '0'),
    parent: String(raw?.parent_str || raw?.parent || '0'),
    uname: String(raw?.member?.uname || 'B站用户'),
    avatar: normalizedAvatar,
    level: Number(raw?.member?.level_info?.current_level ?? 0),
    isVip: Number(raw?.member?.vip?.vipStatus ?? 0) === 1,
    isPinned,
    message: String(raw?.content?.message || ''),
    ctime: Number(raw?.ctime ?? 0),
    likeCount: Number(raw?.like ?? 0),
    liked: Number(raw?.action ?? 0) === 1,
    subReplyCount: Number(raw?.rcount ?? raw?.count ?? 0),
    location: locationRaw,
    previewReplies: previewRaw.slice(0, 3).map((sub) => mapBiliComment(sub, false)),
  };
}

function getBiliPostLoginHint(sessdata: string, biliJct: string): { canPost: boolean; loginHint?: string } {
  const hasSess = Boolean(sessdata.trim());
  const hasJct = Boolean(biliJct.trim());
  if (hasSess && hasJct) return { canPost: true };
  if (!hasSess) {
    return {
      canPost: false,
      loginHint: '当前未登录 B站账号，可自由浏览评论；前往「内容源与设置」扫码登录后即可发表评论、回复与点赞。',
    };
  }
  return {
    canPost: false,
    loginHint: '检测到您此前已登录 B站，但缺少新版发评凭证 (bili_jct)；请到「内容源与设置」先点「退出登录」再重新扫码一次，即可解锁发表评论与点赞。',
  };
}

export async function getBiliVideoComments(
  bvid: string,
  sort: 'hot' | 'time' = 'hot',
  page = 1,
  sessdata = '',
  biliJct = '',
): Promise<BiliCommentsPage> {
  const aid = bvidToAid(bvid);
  const safePage = Math.max(1, Math.floor(page));
  const sortCode = sort === 'time' ? 0 : 2;
  const headers = await getBiliHeaders(sessdata, biliJct);

  const isGuestTimeMode = !sessdata.trim() && sort === 'time';
  const apiUrl = isGuestTimeMode
    ? `https://api.bilibili.com/x/v2/reply/main?type=1&oid=${aid}&mode=2&next=0&ps=20`
    : `https://api.bilibili.com/x/v2/reply?type=1&oid=${aid}&pn=${safePage}&ps=20&sort=${sortCode}`;

  const res = await fetchWithRetry(
    apiUrl,
    {
      headers: {
        ...headers,
        Referer: `https://www.bilibili.com/video/${encodeURIComponent(bvid)}/`,
      },
    },
    9000,
    1,
  );
  if (!res.ok) throw new Error(`拉取 B站评论失败 (HTTP ${res.status})`);
  const json: any = await res.json();
  if (json.code !== 0) {
    if (json.code === 12002) {
      return {
        bvid,
        aid,
        totalCount: 0,
        page: safePage,
        hasMore: false,
        canPost: false,
        loginHint: '该视频评论区已被 UP 主关闭',
        items: [],
      };
    }
    throw new Error(json.message || `B站评论接口返回异常 (${json.code})`);
  }

  const data = json.data || {};
  const seen = new Set<string>();
  const items: BiliCommentItem[] = [];

  if (safePage === 1) {
    const pinnedCandidates: any[] = [];
    if (data.upper?.top) pinnedCandidates.push(data.upper.top);
    if (Array.isArray(data.top_replies)) pinnedCandidates.push(...data.top_replies);
    for (const p of pinnedCandidates) {
      const mapped = mapBiliComment(p, true);
      if (mapped.rpid && !seen.has(mapped.rpid)) {
        seen.add(mapped.rpid);
        items.push(mapped);
      }
    }
  }

  const rawReplies: any[] = Array.isArray(data.replies) ? data.replies : [];
  for (const r of rawReplies) {
    const mapped = mapBiliComment(r, false);
    if (mapped.rpid && !seen.has(mapped.rpid)) {
      seen.add(mapped.rpid);
      items.push(mapped);
    }
  }

  const rootCount = Number(data.page?.count ?? data.cursor?.all_count ?? items.length);
  const allCount = Number(data.page?.acount ?? data.cursor?.all_count ?? rootCount);
  const hasMore = !isGuestTimeMode && rawReplies.length >= 20 && safePage * 20 < rootCount;
  const { canPost, loginHint } = getBiliPostLoginHint(sessdata, biliJct);

  return {
    bvid,
    aid,
    totalCount: allCount,
    page: safePage,
    hasMore,
    canPost,
    loginHint,
    items,
  };
}

export async function getBiliSubComments(
  bvid: string,
  rootRpid: string,
  page = 1,
  sessdata = '',
  biliJct = '',
): Promise<{ items: BiliCommentItem[]; totalCount: number; page: number; hasMore: boolean }> {
  const aid = bvidToAid(bvid);
  const safePage = Math.max(1, Math.floor(page));
  const headers = await getBiliHeaders(sessdata, biliJct);

  const res = await fetchWithRetry(
    `https://api.bilibili.com/x/v2/reply/reply?type=1&oid=${aid}&root=${encodeURIComponent(rootRpid)}&pn=${safePage}&ps=10`,
    {
      headers: {
        ...headers,
        Referer: `https://www.bilibili.com/video/${encodeURIComponent(bvid)}/`,
      },
    },
    9000,
    1,
  );
  if (!res.ok) throw new Error(`拉取楼中楼回复失败 (HTTP ${res.status})`);
  const json: any = await res.json();
  if (json.code !== 0) {
    throw new Error(json.message || `拉取回复失败 (${json.code})`);
  }

  const data = json.data || {};
  const rawReplies: any[] = Array.isArray(data.replies) ? data.replies : [];
  const totalCount = Number(data.page?.count ?? rawReplies.length);
  return {
    items: rawReplies.map((r) => mapBiliComment(r, false)),
    totalCount,
    page: safePage,
    hasMore: safePage * 10 < totalCount && rawReplies.length > 0,
  };
}

export async function postBiliComment(
  input: { bvid: string; message: string; rootRpid?: string; parentRpid?: string },
  sessdata = '',
  biliJct = '',
): Promise<{ item: BiliCommentItem; message: string }> {
  const trimmed = String(input.message || '').trim();
  if (!trimmed) throw new Error('评论内容不能为空');
  if (trimmed.length > 1000) throw new Error('评论内容不能超过 1000 字');
  if (!sessdata.trim() || !biliJct.trim()) {
    throw new Error('请先在「内容源与设置」中重新扫码登录 B站账号，获取发评凭证后再回复');
  }

  const aid = bvidToAid(input.bvid);
  const headers = await getBiliHeaders(sessdata, biliJct);
  const body = new URLSearchParams({
    type: '1',
    oid: String(aid),
    message: trimmed,
    plat: '1',
    csrf: biliJct.trim(),
  });
  if (input.rootRpid && input.rootRpid !== '0') {
    body.set('root', input.rootRpid);
    body.set('parent', input.parentRpid && input.parentRpid !== '0' ? input.parentRpid : input.rootRpid);
  }

  const res = await fetchWithRetry(
    'https://api.bilibili.com/x/v2/reply/add',
    {
      method: 'POST',
      headers: {
        ...headers,
        'Content-Type': 'application/x-www-form-urlencoded; charset=UTF-8',
        Origin: 'https://www.bilibili.com',
        Referer: `https://www.bilibili.com/video/${encodeURIComponent(input.bvid)}/`,
      },
      body: body.toString(),
    },
    10000,
    0,
  );
  if (!res.ok) throw new Error(`发送评论请求失败 (HTTP ${res.status})`);
  const json: any = await res.json();
  if (json.code !== 0) {
    const codeMsgMap: Record<number, string> = {
      [-101]: 'B站登录已过期，请前往「内容源与设置」重新扫码登录',
      [-111]: 'CSRF 校验失败，请前往「内容源与设置」退出后重新扫码登录 B站',
      12002: '该视频评论区已关闭',
      12015: '需要 B站人机验证，请稍后重试或前往原视频页面回复',
      12016: '评论内容包含敏感词，无法发送',
      12025: '评论字数过多',
      12035: '发送过于频繁或账号权限受限，请稍后再试',
    };
    throw new Error(codeMsgMap[json.code] || json.message || `发送评论失败 (${json.code})`);
  }

  const replyObj = json.data?.reply;
  const item: BiliCommentItem = replyObj
    ? mapBiliComment(replyObj, false)
    : {
        rpid: String(json.data?.rpid_str || json.data?.rpid || Date.now()),
        root: input.rootRpid || '0',
        parent: input.parentRpid || input.rootRpid || '0',
        uname: '我',
        avatar: '',
        level: 0,
        isVip: false,
        isPinned: false,
        message: trimmed,
        ctime: Math.floor(Date.now() / 1000),
        likeCount: 0,
        liked: false,
        subReplyCount: 0,
        location: '',
        previewReplies: [],
      };

  return {
    item,
    message: String(json.data?.success_toast || '评论发送成功'),
  };
}

export async function toggleBiliCommentLike(
  bvid: string,
  rpid: string,
  like: boolean,
  sessdata = '',
  biliJct = '',
): Promise<{ ok: boolean; liked: boolean }> {
  if (!sessdata.trim() || !biliJct.trim()) {
    throw new Error('请先在「内容源与设置」中重新扫码登录 B站账号后再点赞');
  }
  const aid = bvidToAid(bvid);
  const headers = await getBiliHeaders(sessdata, biliJct);
  const body = new URLSearchParams({
    type: '1',
    oid: String(aid),
    rpid: String(rpid),
    action: like ? '1' : '0',
    csrf: biliJct.trim(),
  });

  const res = await fetchWithRetry(
    'https://api.bilibili.com/x/v2/reply/action',
    {
      method: 'POST',
      headers: {
        ...headers,
        'Content-Type': 'application/x-www-form-urlencoded; charset=UTF-8',
        Origin: 'https://www.bilibili.com',
        Referer: `https://www.bilibili.com/video/${encodeURIComponent(bvid)}/`,
      },
      body: body.toString(),
    },
    8000,
    0,
  );
  if (!res.ok) throw new Error(`点赞请求失败 (HTTP ${res.status})`);
  const json: any = await res.json();
  if (json.code !== 0) {
    throw new Error(json.message || `操作失败 (${json.code})`);
  }
  return { ok: true, liked: like };
}

function parseBiliDuration(raw: string): number {
  const parts = String(raw || '0:00')
    .split(':')
    .map(Number);
  if (parts.length === 2) return parts[0] * 60 + parts[1];
  if (parts.length === 3) return parts[0] * 3600 + parts[1] * 60 + parts[2];
  return 0;
}

function stripHtmlTags(s: string): string {
  return s
    .replace(/<[^>]+>/g, '')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .trim();
}

export async function searchOnlineMusicTracks(keyword: string, sessdata = ''): Promise<OnlineMusicResult[]> {
  const q = keyword.trim();
  if (!q) return [];

  const results: OnlineMusicResult[] = [];

  // Primary: Bilibili Full-Length Audio Search (has nearly every ACG OP/ED/OST/Vocaloid full 3~5min song!)
  try {
    const bh = await getBiliHeaders(sessdata);
    const url = `https://api.bilibili.com/x/web-interface/search/type?search_type=video&order=totalrank&keyword=${encodeURIComponent(q)}`;
    const res = await fetchWithRetry(url, { headers: bh }, 7000, 1);
    if (res.ok) {
      const json: any = await res.json();
      const list: any[] = json?.data?.result ?? [];
      for (const item of list.slice(0, 18)) {
        const durSec = parseBiliDuration(item.duration);
        if (durSec < 40 || durSec > 1800) continue;
        const rawPic = String(item.pic ?? '');
        const fullPic = rawPic.startsWith('//') ? `https:${rawPic}` : rawPic;
        const pubSec = Number(item.pubdate || item.senddate || 0);
        const releaseDate =
          Number.isFinite(pubSec) && pubSec > 946684800
            ? new Date(pubSec * 1000).toISOString().slice(0, 10)
            : '';
        results.push({
          id: `bili_${item.bvid}`,
          source: 'bilibili',
          sourceLabel: sessdata ? 'B站高音质全曲' : 'B站完整版',
          title: stripHtmlTags(String(item.title ?? '')),
          artist: String(item.author ?? 'UP主'),
          album: String(item.typename ?? 'ACG 音乐'),
          coverUrl: fullPic ? buildProxyUrl(fullPic, 'https://www.bilibili.com/', BROWSER_UA) : '',
          bvid: String(item.bvid),
          durationSec: durSec,
          durationLabel: String(item.duration ?? '0:00'),
          releaseDate,
        });
      }
    }
  } catch {
    // fallback below
  }

  if (results.length < 4) {
    try {
      const url = `https://itunes.apple.com/search?term=${encodeURIComponent(q)}&media=music&entity=song&limit=10`;
      const res = await fetchWithRetry(url, {}, 6000, 0);
      if (res.ok) {
        const json: any = await res.json();
        for (const r of (json.results ?? []).filter((x: any) => Boolean(x.previewUrl))) {
          results.push({
            id: `itunes_${r.trackId}`,
            source: 'itunes',
            sourceLabel: 'iTunes 试听',
            title: String(r.trackName ?? ''),
            artist: String(r.artistName ?? ''),
            album: String(r.collectionName ?? ''),
            coverUrl: String(r.artworkUrl100 ?? '').replace('100x100bb', '600x600bb'),
            previewUrl: String(r.previewUrl ?? ''),
            durationSec: 30,
            durationLabel: '0:30 试听',
            releaseDate: typeof r.releaseDate === 'string' ? r.releaseDate.slice(0, 10) : '',
          });
        }
      }
    } catch {
      // ignore
    }
  }

  return results;
}

const biliAudioStreamCache = new Map<
  string,
  { audioUrl: string; backupUrls: string[]; durationSec: number; qualityLabel: string; ts: number }
>();

/**
 * Fast-resolve a Bilibili track's full-length DASH audio stream (direct Chromium CDN with Referer injection!)
 */
export async function resolveOnlineMusicStreamUrl(
  track: OnlineMusicResult,
  sessdata = '',
): Promise<{ audioUrl: string; backupUrls: string[]; durationSec: number; qualityLabel: string }> {
  if (track.source === 'itunes' && track.previewUrl) {
    return { audioUrl: track.previewUrl, backupUrls: [], durationSec: 30, qualityLabel: '试听 30s' };
  }
  if (!track.bvid) {
    throw new Error('缺少曲目播放 ID');
  }

  const cacheKey = `${track.bvid}_${sessdata ? 'auth' : 'anon'}`;
  const cached = biliAudioStreamCache.get(cacheKey);
  if (cached && Date.now() - cached.ts < 20 * 60 * 1000) {
    return {
      audioUrl: cached.audioUrl,
      backupUrls: cached.backupUrls,
      durationSec: cached.durationSec,
      qualityLabel: cached.qualityLabel,
    };
  }

  const bh = await getBiliHeaders(sessdata);
  const plRes = await fetchWithRetry(
    `https://api.bilibili.com/x/player/pagelist?bvid=${encodeURIComponent(track.bvid)}`,
    { headers: bh },
    6000,
    1,
  );
  if (!plRes.ok) throw new Error(`获取曲目音频信息失败 (${plRes.status})`);
  const plJson: any = await plRes.json();
  const firstPage = plJson?.data?.[0];
  const cid = firstPage?.cid;
  if (!cid) throw new Error('未获取到该音频的 CID');

  // fnval=4048 requests DASH + FLAC/Hi-Res when logged in!
  const puRes = await fetchWithRetry(
    `https://api.bilibili.com/x/player/playurl?bvid=${encodeURIComponent(track.bvid)}&cid=${cid}&fnval=4048`,
    { headers: bh },
    6000,
    1,
  );
  if (!puRes.ok) throw new Error(`解析音频流失败 (${puRes.status})`);
  const puJson: any = await puRes.json();

  const dash = puJson?.data?.dash;
  const flacAudio = dash?.flac?.audio;
  const audioList: any[] = [...(dash?.audio ?? [])];
  audioList.sort((a, b) => Number(b.bandwidth ?? 0) - Number(a.bandwidth ?? 0));

  const chosen = flacAudio || audioList[0];
  const qualityLabel = flacAudio
    ? 'Hi-Res 无损 FLAC'
    : Number(chosen?.id) === 30280
      ? '192K 高品质 AAC'
      : Number(chosen?.id) === 30232
        ? '132K 标准 AAC'
        : '完整版 AAC';

  const rawCandidates: string[] = [
    chosen?.baseUrl || chosen?.base_url,
    ...(Array.isArray(chosen?.backupUrl) ? chosen.backupUrl : []),
    ...(Array.isArray(chosen?.backup_url) ? chosen.backup_url : []),
    puJson?.data?.durl?.[0]?.url,
  ].filter((u): u is string => typeof u === 'string' && /^https?:\/\//i.test(u));

  if (rawCandidates.length === 0) {
    throw new Error('未能解析出完整音频流地址');
  }

  // Sort fast bilivideo.com CDN mirrors ahead of akamaized.net!
  const sortedUrls = [...new Set(rawCandidates)].sort((a, b) => {
    const score = (u: string) =>
      u.includes('bilivideo.com') && !u.includes('ov.') ? 0 : u.includes('bilivideo.com') ? 1 : 2;
    return score(a) - score(b);
  });

  // Return direct HTTPS URLs (Electron main injects Referer + CORS headers automatically so <audio> streams directly via HTTP/2 with zero proxy hop!)
  // Also append a net.fetch proxy fallback at the end just in case.
  const proxyFallback = buildProxyUrl(sortedUrls[0], 'https://www.bilibili.com/', BROWSER_UA);
  const result = {
    audioUrl: sortedUrls[0],
    backupUrls: [...sortedUrls.slice(1), proxyFallback],
    durationSec: Number(firstPage?.duration ?? track.durationSec ?? 0),
    qualityLabel,
  };

  biliAudioStreamCache.set(cacheKey, { ...result, ts: Date.now() });
  return result;
}

const LYRIC_NOISE_SEG_RE =
  /^(?:百万级?录音棚.*|.*录音棚试听.*|省流.*|完整版|官方MV|MV|4K|Hi-?Res|无损|纯享版?|歌词版?|高音质|字幕)$/i;
const LYRIC_FRANCHISE_NOISE_RE =
  /完整版|官方|MV|4K|Hi-?Res|无损|主题曲|片头曲|片尾曲|OP|ED|OST|纯享|高音质|字幕|录音棚|试听|省流/i;

function parseMusicTitleForLyrics(raw: string): { song: string; franchise: string } {
  let franchise = '';
  // Leading 《Franchise》 or 【Franchise】 followed by more content is almost always the game/anime name (e.g. 《绝区零》, 《原神》)
  const leadFranchise = raw.match(/(?:^|～|~|\s|听)[《【]([^》】]{2,20})[》】](?=.{2,})/);
  if (leadFranchise && !LYRIC_FRANCHISE_NOISE_RE.test(leadFranchise[1])) {
    franchise = leadFranchise[1].trim();
  }

  let song = '';

  // Rule 1: Split by | / 丨 / ｜ — e.g. "《绝区零》艾莲EP丨BITE! 咬合力" -> "BITE! 咬合力"
  const pipeParts = raw
    .split(/[|丨｜]/)
    .map((s) => s.trim())
    .filter(Boolean);
  if (pipeParts.length >= 2) {
    const candidates = pipeParts
      .slice(1)
      .filter((p) => !LYRIC_NOISE_SEG_RE.test(p) && !/录音棚|试听|省流/.test(p));
    if (candidates.length > 0) {
      song = candidates[0];
    }
  }

  // Rule 2: Look for quoted song title 「...」 / 『...』 / 《...》 AFTER removing the franchise prefix
  if (!song) {
    const afterFranchise = franchise
      ? raw.replace(new RegExp(`[《【]${franchise.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}[》】]`), ' ')
      : raw;
    const quotes = [...afterFranchise.matchAll(/[「『《]([^」』》]{1,40})[」』》]/g)]
      .map((m) => m[1].trim())
      .filter((s) => s && !LYRIC_FRANCHISE_NOISE_RE.test(s));
    if (quotes.length > 0) {
      // Last quoted segment is almost always the actual song title (e.g. 「耀嘉音」角色曲《乐园游梦记》 -> 乐园游梦记)
      song = quotes[quotes.length - 1];
    }
  }

  // Rule 3: Fallback cleanup when no pipes or quotes matched
  if (!song) {
    song = raw
      .replace(/【[^】]*】/g, ' ')
      .replace(/\[[^\]]*\]/g, ' ')
      .replace(/\([^\)]*\)/g, ' ')
      .replace(/[《][^》]*[》]/g, ' ')
      .replace(
        /百万级?录音棚试?听?|省流[：:]?[^～~]*[～~]?|完整版|官方MV|MV|EP|4K|Hi-?Res|无损|主题曲|片头曲|片尾曲|纯享版?|歌词版?/gi,
        ' ',
      )
      .replace(/\s+/g, ' ')
      .trim();
  }

  // Clean trailing decorations
  song = song
    .replace(/\s*[-–—]\s*(完整版|官方.*|纯享.*|天琴座.*|录音棚.*)$/i, '')
    .replace(/【[^】]*】/g, '')
    .replace(/\s+/g, ' ')
    .trim();

  return { song, franchise };
}

function normLyricKey(s: string): string {
  return String(s || '')
    .toLowerCase()
    .replace(/[\s\-_·・:：!！?？~～「」『』《》()（）\[\]【】.,，。'"`’‘+]/g, '');
}

function buildSongSubTokens(song: string): string[] {
  const tokens = new Set<string>();
  const full = normLyricKey(song);
  if (full) tokens.add(full);
  const cjk = (song.match(/[\u4e00-\u9fff\u3040-\u30ff]+/g) || []).join('');
  const latin = (song.match(/[a-zA-Z0-9%]+/g) || []).join('');
  if (cjk.length >= 1) tokens.add(normLyricKey(cjk));
  if (latin.length >= 3) tokens.add(normLyricKey(latin));
  return [...tokens].filter(Boolean);
}

function scoreNeteaseLyricCandidate(s: any, song: string, franchise: string, artistHint: string): number {
  const sName = normLyricKey(s?.name ?? '');
  const sAlia = (Array.isArray(s?.alia) ? s.alia : []).map(normLyricKey).join(' ');
  const sAlbum = normLyricKey(s?.al?.name ?? '');
  const sArtists = (Array.isArray(s?.ar) ? s.ar : []).map((a: any) => normLyricKey(a?.name ?? '')).join(' ');
  const tokens = buildSongSubTokens(song);
  const franNorm = normLyricKey(franchise);
  const artNorm = normLyricKey(artistHint);

  let score = 0;
  for (const tok of tokens) {
    if (!tok) continue;
    if (sName === tok) score = Math.max(score, 100);
    else if (tok.length >= 2 && (sName.includes(tok) || tok.includes(sName))) score = Math.max(score, 78);
    else if (tok.length >= 2 && sAlia.includes(tok)) score = Math.max(score, 72);
    else if (tok.length === 1 && sName === tok) score = Math.max(score, 90);
  }
  if (score === 0) return 0; // Never accept a song whose title doesn't match!

  if (franNorm) {
    const isHoyo = /绝区零|原神|星穹铁道|崩坏/.test(franchise);
    if (
      sAlbum.includes(franNorm) ||
      sArtists.includes(franNorm) ||
      sName.includes(franNorm) ||
      sAlia.includes(franNorm)
    ) {
      score += 35;
    } else if (isHoyo && /hoyomix|三zstudio|mihoyo|塞壬/.test(sArtists + sAlbum)) {
      score += 35;
    }
  }
  if (artNorm && artNorm.length >= 2 && sArtists.includes(artNorm)) {
    score += 20;
  }
  return score;
}

function mergeBilingualLrc(orig: string, trans: string): string {
  if (!trans.trim()) return orig;
  return `${orig.trim()}\n${trans.trim()}`;
}

/**
 * Fetch synchronized bilingual (Japanese/English + Chinese) lyrics via Netease Cloud Music with strict title matching,
 * falling back to LrcLib only when the title matches accurately.
 */
export async function fetchSyncedLyricsOnline(title: string, artist = ''): Promise<string | null> {
  const { song, franchise } = parseMusicTitleForLyrics(title);
  if (!song) return null;

  const queries = [
    franchise ? `${song} ${franchise}` : song,
    song,
    ...buildSongSubTokens(song)
      .filter((tk) => tk.length >= 2)
      .map((tk) => (franchise ? `${tk} ${franchise}` : tk)),
  ]
    .filter((q, idx, arr) => q && arr.indexOf(q) === idx)
    .slice(0, 3);

  // 1. Try Netease Cloud Music (scored candidates — prevents matching unrelated songs!)
  try {
    const candidateMap = new Map<number, { songObj: any; score: number }>();
    for (const q of queries) {
      const searchUrl = `https://music.163.com/api/cloudsearch/pc?s=${encodeURIComponent(q)}&type=1&limit=8`;
      const sr = await fetchWithRetry(
        searchUrl,
        { headers: { 'User-Agent': BROWSER_UA, Referer: 'https://music.163.com' } },
        5500,
        0,
      );
      if (!sr.ok) continue;
      const sj: any = await sr.json();
      const songs: any[] = sj?.result?.songs ?? [];
      for (const s of songs) {
        const sc = scoreNeteaseLyricCandidate(s, song, franchise, artist);
        if (sc >= 65) {
          const prev = candidateMap.get(Number(s.id));
          if (!prev || sc > prev.score) {
            candidateMap.set(Number(s.id), { songObj: s, score: sc });
          }
        }
      }
      if ([...candidateMap.values()].some((c) => c.score >= 100)) break;
    }

    const ranked = [...candidateMap.values()].sort((a, b) => b.score - a.score);
    for (const cand of ranked.slice(0, 4)) {
      const lr = await fetchWithRetry(
        `https://music.163.com/api/song/lyric?id=${cand.songObj.id}&lv=1&tv=1`,
        { headers: { 'User-Agent': BROWSER_UA, Referer: 'https://music.163.com' } },
        5000,
        0,
      );
      if (!lr.ok) continue;
      const lj: any = await lr.json();
      const origLrc = String(lj?.lrc?.lyric ?? '');
      const transLrc = String(lj?.tlyric?.lyric ?? '');
      if (origLrc.trim()) {
        return mergeBilingualLrc(origLrc, transLrc);
      }
    }
  } catch {
    // fallback to LrcLib
  }

  // 2. Fallback: LrcLib (strict title match check!)
  try {
    const q = franchise ? `${song} ${franchise}` : song;
    const res = await fetchWithRetry(`https://lrclib.net/api/search?q=${encodeURIComponent(q)}`, {}, 5500, 0);
    if (!res.ok) return null;
    const list: any[] = await res.json();
    if (!Array.isArray(list) || list.length === 0) return null;
    const subTokens = buildSongSubTokens(song);
    const matching = list.filter((item) => {
      const tn = normLyricKey(item?.trackName ?? '');
      return subTokens.some((tok) => tok.length >= 2 && (tn.includes(tok) || tok.includes(tn)));
    });
    const synced = matching.find((item) => typeof item.syncedLyrics === 'string' && item.syncedLyrics.trim());
    if (synced) return synced.syncedLyrics;
    const plain = matching.find((item) => typeof item.plainLyrics === 'string' && item.plainLyrics.trim());
    return plain ? plain.plainLyrics : null;
  } catch {
    return null;
  }
}

// =========================================================================
// 4. ORIGINAL JAPANESE LIGHT NOVEL WENKU ENGINE (Novelia Official Published EPUBs!)
// =========================================================================

const NOVELIA_MIRRORS = ['https://books.fishhawk.top', 'https://n.novelia.cc'];

async function fetchNoveliaJson<T>(apiPath: string): Promise<T> {
  let lastErr: unknown;
  for (const base of NOVELIA_MIRRORS) {
    try {
      const res = await fetchWithRetry(
        `${base}${apiPath}`,
        { headers: { 'User-Agent': BROWSER_UA, Accept: 'application/json' } },
        8000,
        1,
      );
      if (res.ok) return (await res.json()) as T;
      lastErr = new Error(`HTTP ${res.status}`);
    } catch (err) {
      lastErr = err;
    }
  }
  throw new Error(`原版轻小说文库连接失败：${String(lastErr)}`);
}

function sanitizeFileName(name: string): string {
  return name.replace(/[<>:"/\\|?*\x00-\x1f]/g, '_').slice(0, 140);
}

export async function searchOnlineNovels(keyword: string): Promise<OnlineNovelResult[]> {
  const q = keyword.trim();
  if (!q) return [];

  const json = await fetchNoveliaJson<{ items?: Array<Record<string, any>> }>(
    `/api/wenku?page=0&pageSize=24&query=${encodeURIComponent(q)}`,
  );

  return (json.items ?? []).map((item) => {
    const rawCover = String(item.cover ?? '');
    return {
      id: String(item.id),
      source: 'novelia',
      sourceLabel: '原版日轻文库 (台版 EPUB)',
      title: String(item.titleZh || item.title || ''),
      originalTitle: String(item.title || ''),
      author: '',
      artist: '',
      coverUrl: rawCover ? buildProxyUrl(rawCover, '', BROWSER_UA) : '',
      description: '',
    };
  });
}

export async function getOnlineNovelVolumes(
  novelId: string,
  novelsCacheDir: string,
): Promise<{
  title: string;
  authors: string[];
  artists: string[];
  introduction: string;
  volumes: OnlineNovelVolume[];
}> {
  const det = await fetchNoveliaJson<Record<string, any>>(`/api/wenku/${encodeURIComponent(novelId)}`);
  const volumeZh: string[] = Array.isArray(det.volumeZh) ? det.volumeZh : [];

  const sorted = [...volumeZh].sort((a, b) =>
    a.localeCompare(b, undefined, { numeric: true, sensitivity: 'base' }),
  );

  const novelDir = path.join(novelsCacheDir, sanitizeFileName(novelId));
  const volumes: OnlineNovelVolume[] = sorted
    .filter((file) => /\.(epub|txt)$/i.test(file))
    .map((file, idx) => {
      const localCandidate = path.join(novelDir, sanitizeFileName(file));
      const cachedLocalPath = fs.existsSync(localCandidate) ? localCandidate : null;
      return {
        id: `${novelId}_vol_${idx}`,
        novelId,
        volumeFile: file,
        title: file.replace(/\.(epub|txt)$/i, ''),
        downloadUrl: `${NOVELIA_MIRRORS[0]}/files-wenku/${encodeURIComponent(novelId)}/${encodeURIComponent(file)}`,
        cachedLocalPath,
      };
    });

  return {
    title: String(det.titleZh || det.title || ''),
    authors: Array.isArray(det.authors) ? det.authors.map(String) : [],
    artists: Array.isArray(det.artists) ? det.artists.map(String) : [],
    introduction: String(det.introduction || ''),
    volumes,
  };
}

export async function downloadOnlineNovelVolume(
  novelId: string,
  volumeFile: string,
  novelsCacheDir: string,
): Promise<string> {
  const novelDir = path.join(novelsCacheDir, sanitizeFileName(novelId));
  fs.mkdirSync(novelDir, { recursive: true });
  const destPath = path.join(novelDir, sanitizeFileName(volumeFile));

  if (fs.existsSync(destPath) && fs.statSync(destPath).size > 1024) {
    return destPath;
  }

  let lastErr: unknown;
  for (const base of NOVELIA_MIRRORS) {
    const url = `${base}/files-wenku/${encodeURIComponent(novelId)}/${encodeURIComponent(volumeFile)}`;
    try {
      const res = await fetchWithRetry(url, { headers: { 'User-Agent': BROWSER_UA } }, 30000, 1);
      if (!res.ok) {
        lastErr = new Error(`下载分卷失败 (HTTP ${res.status})`);
        continue;
      }
      const buf = Buffer.from(await res.arrayBuffer());
      if (buf.length < 512) {
        lastErr = new Error('下载的文件体积异常');
        continue;
      }
      const tmp = `${destPath}.tmp`;
      fs.writeFileSync(tmp, buf);
      fs.renameSync(tmp, destPath);
      return destPath;
    } catch (err) {
      lastErr = err;
    }
  }
  throw new Error(`下载轻小说 EPUB 失败：${String(lastErr)}`);
}
