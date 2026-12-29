import crypto from 'node:crypto';
import fs from 'node:fs';
import type { DanmakuItem, DanmakuMode, UserPreferences } from '../../shared/types';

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

  const res = await fetch(`https://api.bilibili.com/x/v1/dm/list.so?oid=${cleanCid}`, {
    headers: {
      'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36',
    },
  });
  if (!res.ok) {
    throw new Error(`拉取 B站弹幕失败 (HTTP ${res.status})`);
  }
  const xml = await res.text();
  return parseXmlDanmaku(xml, 'bilibili');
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
 * Search and pull online danmaku from either user's custom compatible DanDanPlay API
 * or official DanDanPlay API (when AppId/AppSecret configured in settings).
 */
export async function fetchOnlineDanmakuAuto(
  keyword: string,
  episodeNumber: number,
  prefs: UserPreferences,
): Promise<{ source: string; items: DanmakuItem[] }> {
  const base = (prefs.customDanmakuApi?.trim() || 'https://api.dandanplay.net').replace(/\/+$/, '');
  const useSignature = Boolean(prefs.dandanAppId?.trim() && prefs.dandanAppSecret?.trim());

  const searchPath = '/api/v2/search/episodes';
  const searchUrl = `${base}${searchPath}?anime=${encodeURIComponent(keyword)}&episode=${encodeURIComponent(String(episodeNumber))}`;
  const headers: Record<string, string> = useSignature
    ? buildDanDanHeaders(searchPath, prefs.dandanAppId.trim(), prefs.dandanAppSecret.trim())
    : { Accept: 'application/json', 'User-Agent': 'Kizuna-ACGMN-Desktop/0.2.0' };

  const searchRes = await fetch(searchUrl, { headers });
  if (!searchRes.ok) {
    if (searchRes.status === 403) {
      throw new Error(
        '弹弹play 官方接口现在需要 AppId 签名（可在「内容源与设置」配置免费 AppId 或填入自定义弹幕 API；也可直接使用 B站 CID 或导入本地 XML 弹幕）',
      );
    }
    throw new Error(`弹幕搜索失败 (HTTP ${searchRes.status})`);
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
    : { Accept: 'application/json', 'User-Agent': 'Kizuna-ACGMN-Desktop/0.2.0' };

  const commentRes = await fetch(`${base}${commentPath}?withRelated=true`, { headers: commentHeaders });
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
