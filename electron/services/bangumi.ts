import fs from 'node:fs';
import path from 'node:path';
import type { BangumiSearchResult, CharacterInfo, MediaType, StaffMember } from '../../shared/types';

const BGM_API_BASE = 'https://api.bgm.tv';
const USER_AGENT = 'Kizuna-ACGMN-Desktop/0.1.0 (https://github.com/kizuna-local/acgmn)';

function mediaTypeToBgmType(mediaType: MediaType): number {
  switch (mediaType) {
    case 'anime':
      return 2;
    case 'comic':
    case 'novel':
      return 1;
    case 'music':
      return 3;
    default:
      return 2;
  }
}

function bgmTypeToMediaType(bgmType: number, fallback: MediaType = 'anime', tags: string[] = []): MediaType {
  if (bgmType === 2) return 'anime';
  if (bgmType === 3) return 'music';
  if (bgmType === 1) {
    const joined = tags.join(' ').toLowerCase();
    if (joined.includes('轻小说') || joined.includes('小说') || joined.includes('novel')) return 'novel';
    if (joined.includes('漫画') || joined.includes('manga') || joined.includes('comic')) return 'comic';
    return fallback === 'novel' ? 'novel' : 'comic';
  }
  return fallback;
}

async function bgmFetch<T>(endpoint: string, init?: RequestInit): Promise<T> {
  const res = await fetch(`${BGM_API_BASE}${endpoint}`, {
    ...init,
    headers: {
      'User-Agent': USER_AGENT,
      Accept: 'application/json',
      ...(init?.body ? { 'Content-Type': 'application/json' } : {}),
      ...(init?.headers ?? {}),
    },
  });

  if (!res.ok) {
    const text = await res.text().catch(() => '');
    throw new Error(`Bangumi API 请求失败 (${res.status}): ${text.slice(0, 160)}`);
  }
  return (await res.json()) as T;
}

export async function searchBangumiSubjects(query: string, mediaType: MediaType): Promise<BangumiSearchResult[]> {
  const keyword = query.trim();
  if (!keyword) return [];

  const bgmType = mediaTypeToBgmType(mediaType);
  const filter: Record<string, unknown> = { type: [bgmType] };
  if (mediaType === 'comic') {
    filter.meta_tags = ['漫画'];
  } else if (mediaType === 'novel') {
    filter.meta_tags = ['小说'];
  }

  let payload: { data?: Array<Record<string, any>> };
  try {
    payload = await bgmFetch('/v0/search/subjects?limit=18', {
      method: 'POST',
      body: JSON.stringify({
        keyword,
        sort: 'match',
        filter,
      }),
    });
    // Fallback without meta_tags if book search returned empty
    if ((!payload.data || payload.data.length === 0) && (mediaType === 'comic' || mediaType === 'novel')) {
      payload = await bgmFetch('/v0/search/subjects?limit=18', {
        method: 'POST',
        body: JSON.stringify({
          keyword,
          sort: 'match',
          filter: { type: [1] },
        }),
      });
    }
  } catch (err) {
    // Fallback to legacy search endpoint if v0 search fails
    const legacy = await bgmFetch<{ list?: Array<Record<string, any>> }>(
      `/search/subject/${encodeURIComponent(keyword)}?type=${bgmType}&responseGroup=large&max_results=16`,
    );
    return (legacy.list ?? []).map((item) => ({
      id: Number(item.id),
      bgmType: Number(item.type ?? bgmType),
      mediaType,
      name: String(item.name ?? ''),
      nameCn: String(item.name_cn || item.name || ''),
      summary: String(item.summary ?? ''),
      date: String(item.air_date ?? ''),
      score: item.rating?.score ? Number(item.rating.score) : null,
      rank: item.rank ? Number(item.rank) : null,
      coverUrl: String(item.images?.large || item.images?.common || item.images?.medium || ''),
      tags: [],
      eps: item.eps ? Number(item.eps) : null,
    }));
  }

  return (payload.data ?? []).map((item) => {
    const tags: string[] = Array.isArray(item.tags)
      ? item.tags.slice(0, 8).map((t: any) => String(t.name ?? '')).filter(Boolean)
      : [];
    return {
      id: Number(item.id),
      bgmType: Number(item.type ?? bgmType),
      mediaType,
      name: String(item.name ?? ''),
      nameCn: String(item.name_cn || item.name || ''),
      summary: String(item.summary ?? ''),
      date: String(item.date ?? ''),
      score: item.rating?.score ? Number(item.rating.score) : null,
      rank: item.rating?.rank ? Number(item.rating.rank) : null,
      coverUrl: String(item.images?.large || item.images?.common || item.images?.medium || ''),
      tags,
      eps: item.eps ? Number(item.eps) : item.total_episodes ? Number(item.total_episodes) : null,
    };
  });
}

export async function downloadCoverToCache(coverUrl: string, cacheDir: string, key: string): Promise<string | null> {
  if (!coverUrl) return null;
  try {
    fs.mkdirSync(cacheDir, { recursive: true });
    const res = await fetch(coverUrl, {
      headers: { 'User-Agent': USER_AGENT },
    });
    if (!res.ok) return null;
    const contentType = res.headers.get('content-type') ?? '';
    let ext = '.jpg';
    if (contentType.includes('png')) ext = '.png';
    else if (contentType.includes('webp')) ext = '.webp';

    const filePath = path.join(cacheDir, `${key}${ext}`);
    const arrayBuffer = await res.arrayBuffer();
    fs.writeFileSync(filePath, Buffer.from(arrayBuffer));
    return filePath;
  } catch {
    return null;
  }
}

export async function fetchBangumiFullSubject(bangumiId: number, mediaType: MediaType, cacheDir: string) {
  const [subject, epsRes, charsRes, relsRes] = await Promise.all([
    bgmFetch<Record<string, any>>(`/v0/subjects/${bangumiId}`),
    bgmFetch<{ data?: Array<Record<string, any>> }>(`/v0/episodes?subject_id=${bangumiId}&type=0&limit=100`).catch(
      () => ({ data: [] }),
    ),
    bgmFetch<Array<Record<string, any>>>(`/v0/subjects/${bangumiId}/characters`).catch(() => []),
    bgmFetch<Array<Record<string, any>>>(`/v0/subjects/${bangumiId}/relations`).catch(() => []),
  ]);

  const coverUrl = String(subject.images?.large || subject.images?.common || subject.images?.medium || '');
  const localCoverPath = await downloadCoverToCache(coverUrl, cacheDir, `bgm_${bangumiId}`);

  const tags: string[] = Array.isArray(subject.tags)
    ? subject.tags
        .slice(0, 12)
        .map((t: any) => String(t.name ?? ''))
        .filter(Boolean)
    : [];

  const staff: StaffMember[] = [];
  if (Array.isArray(subject.infobox)) {
    const keepKeys = new Set(['导演', '监督', '原作', '系列构成', '人物设定', '音乐', '动画制作', '作者', '出版社', '作画', '插图', '艺术家', '作曲', '编曲', '作词', '发售日']);
    for (const entry of subject.infobox) {
      const role = String(entry.key ?? '');
      if (!keepKeys.has(role)) continue;
      const val = Array.isArray(entry.value)
        ? entry.value.map((v: any) => v.v ?? '').filter(Boolean).join(' / ')
        : String(entry.value ?? '');
      if (val) staff.push({ role, name: val });
    }
  }

  const characters: CharacterInfo[] = (Array.isArray(charsRes) ? charsRes : []).slice(0, 12).map((c: any) => ({
    id: Number(c.id),
    name: String(c.name ?? ''),
    nameCn: String(c.name_cn || c.name || ''),
    role: String(c.relation ?? ''),
    avatar: String(c.images?.medium || c.images?.grid || c.images?.small || ''),
    cv: Array.isArray(c.actors) && c.actors.length > 0 ? String(c.actors[0].name ?? '') : '',
  }));

  const episodes = (epsRes.data ?? []).map((ep: any, index: number) => ({
    number: Number(ep.ep || ep.sort || index + 1),
    sort: Number(ep.sort || index + 1),
    title: String(ep.name ?? `Episode ${index + 1}`),
    titleCn: String(ep.name_cn || ep.name || `第 ${ep.sort || index + 1} 话`),
    airDate: String(ep.airdate ?? ''),
    duration: String(ep.duration ?? ''),
  }));

  const relations = (Array.isArray(relsRes) ? relsRes : [])
    .filter((r: any) => [1, 2, 3].includes(Number(r.type)))
    .slice(0, 14)
    .map((r: any) => ({
      targetBangumiId: Number(r.id),
      relationType: String(r.relation ?? '关联作品'),
      title: String(r.name_cn || r.name || ''),
      mediaType: bgmTypeToMediaType(Number(r.type), mediaType, [String(r.relation ?? '')]),
      coverUrl: String(r.images?.common || r.images?.medium || r.images?.large || ''),
    }));

  const totalUnits =
    Number(subject.total_episodes || subject.eps || episodes.length || 0) || null;

  return {
    mediaType,
    bangumiId,
    title: String(subject.name_cn || subject.name || `Subject #${bangumiId}`),
    originalTitle: String(subject.name ?? ''),
    coverUrl,
    localCoverPath,
    releaseDate: String(subject.date ?? ''),
    ratingExternal: subject.rating?.score ? Number(subject.rating.score) : null,
    totalUnits,
    synopsis: String(subject.summary ?? ''),
    tags,
    staff,
    characters,
    episodes,
    relations,
  };
}
