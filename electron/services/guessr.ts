import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import type {
  GuessrCellMatch,
  GuessrCharacterProfile,
  GuessrCharacterSearchHit,
  GuessrConfig,
  GuessrGuessFeedback,
  GuessrHintResult,
  GuessrNumericFeedback,
  GuessrRoundReveal,
  GuessrRoundStartResult,
  GuessrWorkCharacter,
  GuessrWorkSearchHit,
} from '../../shared/types';

const BGM_API = 'https://api.bgm.tv';
const USER_AGENT = 'Kizuna-ACGMN-Desktop/0.5.0 (https://github.com/Wuchen057/kizuna-acgmn)';

async function smartFetch(url: string, init?: RequestInit, timeoutMs = 9000): Promise<Response> {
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
      // Outside Electron (CLI test)
    }
    return await fetchFn(url, {
      ...init,
      headers: {
        'User-Agent': USER_AGENT,
        Accept: 'application/json',
        ...(init?.body ? { 'Content-Type': 'application/json' } : {}),
        ...(init?.headers ?? {}),
      },
      signal: controller.signal,
    });
  } finally {
    clearTimeout(timer);
  }
}

async function bgmJson<T>(endpoint: string, init?: RequestInit, timeoutMs = 9000): Promise<T> {
  const res = await smartFetch(`${BGM_API}${endpoint}`, init, timeoutMs);
  if (!res.ok) {
    throw new Error(`Bangumi 接口请求失败 (${res.status})`);
  }
  return (await res.json()) as T;
}

// =========================================================================
// PERSISTENT DISK CACHE + BACKGROUND PRE-WARM QUEUE (Instant <10ms Rounds!)
// =========================================================================

interface CachedSubjectMeta {
  id: number;
  name: string;
  date: string;
  year: number | null;
  score: number | null;
  tags: string[];
}

interface PoolWorkEntry {
  id: number;
  name: string;
  date: string;
  score: number | null;
}

interface PrefetchedTarget {
  target: GuessrCharacterProfile;
  sourceWorkTitle: string;
  poolInfo: string;
}

interface PersistedGuessrCacheFile {
  version: number;
  savedAt: number;
  subjects: Array<[number, CachedSubjectMeta]>;
  characters: Array<[number, GuessrCharacterProfile]>;
  hotPools: Array<[string, { updatedAt: number; works: PoolWorkEntry[] }]>;
  workChars: Array<[number, Array<{ id: number; relation: string }>]>;
  prefetched: Array<[string, PrefetchedTarget[]]>;
}

const subjectMetaCache = new Map<number, CachedSubjectMeta>();
const characterProfileCache = new Map<number, GuessrCharacterProfile>();
const hotPoolCache = new Map<string, { updatedAt: number; works: PoolWorkEntry[] }>();
const workCharsCache = new Map<number, Array<{ id: number; relation: string }>>();
const prefetchedQueue = new Map<string, PrefetchedTarget[]>();
const prefetchInFlight = new Set<string>();
const recentTargetIds: number[] = [];

const activeRounds = new Map<
  string,
  {
    target: GuessrCharacterProfile;
    sourceWorkTitle: string;
    config: GuessrConfig;
    createdAt: number;
  }
>();

let cacheFilePath: string | null = null;
let cacheLoaded = false;
let saveTimer: ReturnType<typeof setTimeout> | null = null;

export function initGuessrCacheDir(cacheDir: string): void {
  cacheFilePath = path.join(cacheDir, 'guessr-cache.json');
  if (cacheLoaded) return;
  cacheLoaded = true;
  if (!fs.existsSync(cacheFilePath)) return;

  try {
    const raw = JSON.parse(fs.readFileSync(cacheFilePath, 'utf8')) as PersistedGuessrCacheFile;
    if (raw?.version !== 1) return;
    const now = Date.now();
    const maxPoolAgeMs = 14 * 24 * 60 * 60 * 1000;

    for (const [id, meta] of raw.subjects ?? []) subjectMetaCache.set(id, meta);
    for (const [id, prof] of raw.characters ?? []) characterProfileCache.set(id, prof);
    for (const [key, entry] of raw.hotPools ?? []) {
      if (now - entry.updatedAt < maxPoolAgeMs && entry.works.length > 0) {
        hotPoolCache.set(key, entry);
      }
    }
    for (const [id, list] of raw.workChars ?? []) workCharsCache.set(id, list);
    for (const [key, list] of raw.prefetched ?? []) {
      if (Array.isArray(list) && list.length > 0) {
        prefetchedQueue.set(key, list.slice(0, 4));
      }
    }
  } catch {
    // ignore corrupted cache file
  }
}

function saveCacheNow(): void {
  if (!cacheFilePath) return;
  if (saveTimer) {
    clearTimeout(saveTimer);
    saveTimer = null;
  }
  try {
    const payload: PersistedGuessrCacheFile = {
      version: 1,
      savedAt: Date.now(),
      subjects: Array.from(subjectMetaCache.entries()).slice(-800),
      characters: Array.from(characterProfileCache.entries()).slice(-500),
      hotPools: Array.from(hotPoolCache.entries()).slice(-16),
      workChars: Array.from(workCharsCache.entries()).slice(-400),
      prefetched: Array.from(prefetchedQueue.entries()).slice(-12),
    };
    fs.mkdirSync(path.dirname(cacheFilePath), { recursive: true });
    const tmp = `${cacheFilePath}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(payload), 'utf8');
    fs.renameSync(tmp, cacheFilePath);
  } catch {
    // ignore disk write failure
  }
}

function scheduleSaveCache(): void {
  if (!cacheFilePath) return;
  if (saveTimer) clearTimeout(saveTimer);
  saveTimer = setTimeout(saveCacheNow, 400);
}

const NOISE_TAGS = new Set([
  '日本',
  '日本动画',
  '动画',
  'TV',
  'WEB',
  'OVA',
  '剧场版',
  '2026',
  '2025',
  '2024',
  '2023',
  '2022',
  '2021',
  '2020',
  '2019',
  '2018',
  '2017',
  '2016',
  '2015',
  '2014',
  '2013',
  '2012',
  '2011',
  '2010',
]);

function extractCnNameFromInfobox(infobox: any): string {
  if (!Array.isArray(infobox)) return '';
  for (const row of infobox) {
    const key = String(row?.key ?? '');
    if (key === '简体中文名' || key === '中文名') {
      if (typeof row.value === 'string' && row.value.trim()) return row.value.trim();
      if (Array.isArray(row.value) && row.value[0]?.v) return String(row.value[0].v).trim();
    }
  }
  return '';
}

function normalizeGender(raw: unknown): { gender: 'female' | 'male' | 'unknown'; label: string } {
  const s = String(raw ?? '').toLowerCase().trim();
  if (s === 'female' || s === '女' || s === '女性') return { gender: 'female', label: '女' };
  if (s === 'male' || s === '男' || s === '男性') return { gender: 'male', label: '男' };
  return { gender: 'unknown', label: '未知' };
}

function parseYear(dateStr: string): number | null {
  const m = String(dateStr || '').match(/^(\d{4})/);
  return m ? Number(m[1]) : null;
}

async function fetchSubjectMeta(subjectId: number): Promise<CachedSubjectMeta | null> {
  const cached = subjectMetaCache.get(subjectId);
  if (cached) return cached;
  try {
    const sub = await bgmJson<any>(`/v0/subjects/${subjectId}`, undefined, 6500);
    const date = String(sub?.date ?? '');
    const tags: string[] = Array.isArray(sub?.tags)
      ? sub.tags
          .slice(0, 12)
          .map((t: any) => String(t?.name ?? '').trim())
          .filter((t: string) => t && !/^\d{4}年?(\d{1,2}月)?$/.test(t) && !NOISE_TAGS.has(t))
      : [];
    const meta: CachedSubjectMeta = {
      id: subjectId,
      name: String(sub?.name_cn || sub?.name || `Subject #${subjectId}`),
      date,
      year: parseYear(date),
      score: sub?.rating?.score ? Number(sub.rating.score) : null,
      tags,
    };
    subjectMetaCache.set(subjectId, meta);
    scheduleSaveCache();
    return meta;
  } catch {
    return null;
  }
}

export async function fetchEnrichedCharacterProfile(characterId: number): Promise<GuessrCharacterProfile> {
  const cached = characterProfileCache.get(characterId);
  if (cached) return cached;

  const [detail, subjectsRaw, personsRaw] = await Promise.all([
    bgmJson<any>(`/v0/characters/${characterId}`, undefined, 8000),
    bgmJson<any[]>(`/v0/characters/${characterId}/subjects`, undefined, 8000).catch(() => []),
    bgmJson<any[]>(`/v0/characters/${characterId}/persons`, undefined, 8000).catch(() => []),
  ]);

  const name = String(detail?.name ?? `Character #${characterId}`);
  const nameCn = extractCnNameFromInfobox(detail?.infobox) || name;
  const avatar = String(detail?.images?.medium || detail?.images?.grid || detail?.images?.large || '');

  let rawGender = detail?.gender;
  if (!rawGender && Array.isArray(detail?.infobox)) {
    const gRow = detail.infobox.find((x: any) => x?.key === '性别');
    if (gRow?.value) rawGender = gRow.value;
  }
  const { gender, label: genderLabel } = normalizeGender(rawGender);
  const collects = Number(detail?.stat?.collects ?? 0);
  const summary = String(detail?.summary ?? '').trim();

  const animeSubsRaw = (Array.isArray(subjectsRaw) ? subjectsRaw : []).filter((s) => Number(s?.type) === 2);
  const uniqueSubMap = new Map<number, { id: number; name: string; role: string }>();
  for (const s of animeSubsRaw) {
    const id = Number(s.id);
    if (!id || uniqueSubMap.has(id)) continue;
    uniqueSubMap.set(id, {
      id,
      name: String(s.name_cn || s.name || ''),
      role: String(s.staff || ''),
    });
  }

  // Enrich at most 2 uncached anime subjects (first + last) to avoid Bangumi API rate-limit spikes!
  // Any already-cached subjects (including the source work from hotPool!) resolve in 0ms.
  const uniqueSubs = Array.from(uniqueSubMap.values());
  const uncachedIds: number[] = [];
  if (uniqueSubs.length > 0 && !subjectMetaCache.has(uniqueSubs[0].id)) {
    uncachedIds.push(uniqueSubs[0].id);
  }
  if (uniqueSubs.length > 1) {
    const lastId = uniqueSubs[uniqueSubs.length - 1].id;
    if (!subjectMetaCache.has(lastId) && !uncachedIds.includes(lastId)) {
      uncachedIds.push(lastId);
    }
  }
  if (uncachedIds.length > 0) {
    await Promise.all(uncachedIds.map((id) => fetchSubjectMeta(id)));
  }

  const animeWorks: GuessrCharacterProfile['animeWorks'] = [];
  const years: number[] = [];
  let maxScore: number | null = null;
  const tagFreq = new Map<string, number>();

  for (let i = 0; i < uniqueSubs.length; i++) {
    const base = uniqueSubs[i];
    const meta = subjectMetaCache.get(base.id) ?? null;
    const date = meta?.date ?? '';
    const score = meta?.score ?? null;
    animeWorks.push({
      id: base.id,
      name: meta?.name || base.name,
      date,
      score,
      role: base.role,
    });
    if (meta?.year) years.push(meta.year);
    if (score != null && (maxScore == null || score > maxScore)) {
      maxScore = score;
    }
    if (meta?.tags) {
      for (const t of meta.tags.slice(0, 6)) {
        tagFreq.set(t, (tagFreq.get(t) ?? 0) + 1);
      }
    }
  }

  const cvSet = new Set<string>();
  for (const p of Array.isArray(personsRaw) ? personsRaw : []) {
    if (Number(p?.subject_type) === 2 && p?.name) {
      cvSet.add(String(p.name).trim());
    }
  }
  if (cvSet.size === 0 && Array.isArray(personsRaw)) {
    for (const p of personsRaw.slice(0, 2)) {
      if (p?.name) cvSet.add(String(p.name).trim());
    }
  }
  const cvs = Array.from(cvSet).slice(0, 3);

  const tags = Array.from(tagFreq.entries())
    .sort((a, b) => b[1] - a[1])
    .slice(0, 6)
    .map(([t]) => t);

  const profile: GuessrCharacterProfile = {
    id: characterId,
    name,
    nameCn,
    avatar,
    gender,
    genderLabel,
    collects,
    animeCount: uniqueSubs.length,
    maxScore: maxScore != null ? Number(maxScore.toFixed(1)) : null,
    earliestYear: years.length > 0 ? Math.min(...years) : null,
    latestYear: years.length > 0 ? Math.max(...years) : null,
    cvs,
    tags,
    animeWorks,
    summary,
  };

  characterProfileCache.set(characterId, profile);
  scheduleSaveCache();
  return profile;
}

async function fetchSingleHotPage(
  yearStart: number,
  yearEnd: number,
  offset: number,
  limit: number,
): Promise<PoolWorkEntry[]> {
  const res = await bgmJson<{ data?: any[] }>(`/v0/search/subjects?limit=${limit}&offset=${offset}`, {
    method: 'POST',
    body: JSON.stringify({
      keyword: '',
      sort: 'heat',
      filter: {
        type: [2],
        air_date: [`>=${yearStart}-01-01`, `<=${yearEnd}-12-31`],
      },
    }),
  });
  const list: PoolWorkEntry[] = [];
  for (const s of res?.data ?? []) {
    const id = Number(s.id);
    if (!id) continue;
    const date = String(s.date ?? '');
    const score = s.rating?.score ? Number(s.rating.score) : null;
    const name = String(s.name_cn || s.name || '');
    list.push({ id, name, date, score });
    if (!subjectMetaCache.has(id)) {
      const tags: string[] = Array.isArray(s.tags)
        ? s.tags
            .slice(0, 10)
            .map((t: any) => String(t?.name ?? '').trim())
            .filter((t: string) => t && !/^\d{4}年?(\d{1,2}月)?$/.test(t) && !NOISE_TAGS.has(t))
        : [];
      subjectMetaCache.set(id, { id, name, date, year: parseYear(date), score, tags });
    }
  }
  return list;
}

async function fetchHotAnimePool(
  yearStart: number,
  yearEnd: number,
  topN: number,
  fastSinglePageIfUncached = false,
): Promise<PoolWorkEntry[]> {
  const safeTopN = Math.max(10, Math.min(200, topN));
  const cacheKey = `${yearStart}_${yearEnd}_${safeTopN}`;
  const cached = hotPoolCache.get(cacheKey);
  if (cached && cached.works.length > 0) return cached.works;

  const pageSize = 20;
  const pages = Math.min(10, Math.ceil(safeTopN / pageSize));

  if (fastSinglePageIfUncached && pages > 1) {
    // Fast-path for cold first round: fetch 1 random page immediately (~400ms) without flooding Bangumi API!
    const randomPage = Math.floor(Math.random() * pages);
    const firstBatch = await fetchSingleHotPage(
      yearStart,
      yearEnd,
      randomPage * pageSize,
      Math.min(pageSize, safeTopN - randomPage * pageSize),
    );
    if (firstBatch.length > 0) {
      // Cache this initial page right away so subsequent draws are instant, then top up later
      hotPoolCache.set(cacheKey, { updatedAt: Date.now(), works: firstBatch });
      scheduleSaveCache();
      return firstBatch;
    }
  }

  const collected: PoolWorkEntry[] = [];
  const seen = new Set<number>();
  await Promise.all(
    Array.from({ length: pages }, (_, idx) => {
      const offset = idx * pageSize;
      const limit = Math.min(pageSize, safeTopN - offset);
      return fetchSingleHotPage(yearStart, yearEnd, offset, limit)
        .then((batch) => {
          for (const item of batch) {
            if (!seen.has(item.id)) {
              seen.add(item.id);
              collected.push(item);
            }
          }
        })
        .catch(() => {});
    }),
  );

  if (collected.length > 0) {
    hotPoolCache.set(cacheKey, { updatedAt: Date.now(), works: collected });
    scheduleSaveCache();
  }
  return collected;
}

function buildConfigQueueKey(config: GuessrConfig, libraryCount: number): string {
  if (config.poolSource === 'my_library' && libraryCount >= 2) {
    return `lib_${libraryCount}_${config.onlyProtagonists ? 'p' : 'a'}`;
  }
  return `bgm_${config.yearStart}_${config.yearEnd}_${config.topN}_${config.onlyProtagonists ? 'p' : 'a'}`;
}

async function fetchWorkCharacterIds(subjectId: number): Promise<Array<{ id: number; relation: string }>> {
  const cached = workCharsCache.get(subjectId);
  if (cached && cached.length > 0) return cached;
  const chars = await bgmJson<any[]>(`/v0/subjects/${subjectId}/characters`, undefined, 7500);
  if (!Array.isArray(chars) || chars.length === 0) return [];
  const mapped = chars
    .filter((c) => Number(c?.id) > 0)
    .slice(0, 20)
    .map((c) => ({ id: Number(c.id), relation: String(c?.relation ?? '') }));
  if (mapped.length > 0) {
    workCharsCache.set(subjectId, mapped);
    scheduleSaveCache();
  }
  return mapped;
}

async function drawOneTarget(
  config: GuessrConfig,
  libraryAnime: Array<{ bangumiId: number; title: string }>,
  fastMode = false,
): Promise<{ picked: PrefetchedTarget; fallbackNotice?: string }> {
  let candidateWorks: Array<{ id: number; name: string }> = [];
  let poolInfo = '';
  let fallbackNotice: string | undefined;

  if (config.poolSource === 'my_library') {
    const valid = libraryAnime.filter((a) => a.bangumiId > 0);
    if (valid.length >= 2) {
      candidateWorks = valid.map((a) => ({ id: a.bangumiId, name: a.title }));
      poolInfo = `我的追番库（${valid.length} 部动画 · ${config.onlyProtagonists ? '仅主角' : '主角+配角'}）`;
    } else {
      fallbackNotice = '你的追番库中绑定 Bangumi ID 的动画不足 2 部，已自动切换为热门动画池';
    }
  }

  if (candidateWorks.length === 0) {
    const hot = await fetchHotAnimePool(config.yearStart, config.yearEnd, config.topN, fastMode);
    candidateWorks = hot.map((h) => ({ id: h.id, name: h.name }));
    poolInfo = `${config.yearStart}–${config.yearEnd} 热门动画前 ${Math.max(candidateWorks.length, config.topN)} 部 · ${
      config.onlyProtagonists ? '仅主角' : '主角+配角'
    }`;
  }

  if (candidateWorks.length === 0) {
    throw new Error('未能从 Bangumi 拉取到符合条件的作品池，请检查网络连接或放宽年份范围');
  }

  for (let attempt = 0; attempt < 6; attempt++) {
    const pickWork = candidateWorks[Math.floor(Math.random() * candidateWorks.length)];
    try {
      const chars = await fetchWorkCharacterIds(pickWork.id);
      if (chars.length === 0) continue;

      let pool = config.onlyProtagonists
        ? chars.filter((c) => c.relation === '主角')
        : chars.filter((c) => c.relation === '主角' || c.relation === '配角').slice(0, 12);

      if (pool.length === 0) pool = chars.slice(0, 6);
      // Avoid repeating very recent targets when possible
      const freshPool = pool.filter((c) => !recentTargetIds.includes(c.id));
      const finalPool = freshPool.length > 0 ? freshPool : pool;
      const pickedChar = finalPool[Math.floor(Math.random() * finalPool.length)];
      if (!pickedChar?.id) continue;

      const profile = await fetchEnrichedCharacterProfile(pickedChar.id);
      if (!profile.avatar && attempt < 4) continue;

      return {
        picked: { target: profile, sourceWorkTitle: pickWork.name, poolInfo },
        fallbackNotice,
      };
    } catch {
      // retry next work
    }
  }

  throw new Error('抽题多次超时，请点击重试');
}

/**
 * Quietly refills the background prefetch queue (up to 4 ready-to-play mystery targets)
 * one-by-one so Bangumi never throttles us and every subsequent round / cold restart starts in < 5ms!
 */
function refillPrefetchQueueInBackground(
  queueKey: string,
  config: GuessrConfig,
  libraryAnime: Array<{ bangumiId: number; title: string }>,
): void {
  const existing = prefetchedQueue.get(queueKey) ?? [];
  if (existing.length >= 4 || prefetchInFlight.has(queueKey)) return;

  prefetchInFlight.add(queueKey);
  (async () => {
    try {
      // Expand hotPool in background if we only cached the first fast page so far
      const safeTopN = Math.max(10, Math.min(200, config.topN));
      const poolKey = `${config.yearStart}_${config.yearEnd}_${safeTopN}`;
      const existingPool = hotPoolCache.get(poolKey);
      if (config.poolSource === 'bangumi' && (!existingPool || existingPool.works.length < Math.min(safeTopN, 40))) {
        const extraOffset = existingPool ? existingPool.works.length : 0;
        if (extraOffset < safeTopN) {
          try {
            const extra = await fetchSingleHotPage(
              config.yearStart,
              config.yearEnd,
              extraOffset,
              Math.min(20, safeTopN - extraOffset),
            );
            if (extra.length > 0) {
              const merged = [...(existingPool?.works ?? [])];
              const seen = new Set(merged.map((w) => w.id));
              for (const w of extra) {
                if (!seen.has(w.id)) merged.push(w);
              }
              hotPoolCache.set(poolKey, { updatedAt: Date.now(), works: merged });
              saveCacheNow();
            }
          } catch {
            // ignore
          }
        }
      }

      const needed = 4 - (prefetchedQueue.get(queueKey)?.length ?? 0);
      for (let i = 0; i < needed; i++) {
        const { picked } = await drawOneTarget(config, libraryAnime, false);
        const list = prefetchedQueue.get(queueKey) ?? [];
        if (!list.some((x) => x.target.id === picked.target.id)) {
          list.push(picked);
          prefetchedQueue.set(queueKey, list);
          saveCacheNow();
        }
        await new Promise((r) => setTimeout(r, 250));
      }
    } catch {
      // background prefetch failure is silent
    } finally {
      prefetchInFlight.delete(queueKey);
    }
  })();
}

export async function startGuessrRound(
  config: GuessrConfig,
  libraryAnime: Array<{ bangumiId: number; title: string }>,
): Promise<GuessrRoundStartResult> {
  const now = Date.now();
  for (const [k, v] of activeRounds.entries()) {
    if (now - v.createdAt > 2 * 60 * 60 * 1000) activeRounds.delete(k);
  }

  const validLibCount = libraryAnime.filter((a) => a.bangumiId > 0).length;
  const queueKey = buildConfigQueueKey(config, validLibCount);

  // Instant 0ms hit from persistent pre-warmed queue!
  const queued = prefetchedQueue.get(queueKey);
  let chosen: PrefetchedTarget | null = null;
  let fallbackNotice: string | undefined;

  if (queued && queued.length > 0) {
    chosen = queued.shift()!;
    prefetchedQueue.set(queueKey, queued);
    scheduleSaveCache();
    if (config.poolSource === 'my_library' && validLibCount < 2) {
      fallbackNotice = '你的追番库中绑定 Bangumi ID 的动画不足 2 部，已自动切换为热门动画池';
    }
  } else {
    // Cold miss: use fast single-page draw so even the very first round ever is snappy!
    const drawn = await drawOneTarget(config, libraryAnime, true);
    chosen = drawn.picked;
    fallbackNotice = drawn.fallbackNotice;
  }

  recentTargetIds.push(chosen.target.id);
  if (recentTargetIds.length > 25) recentTargetIds.shift();

  const roundId = crypto.randomUUID();
  activeRounds.set(roundId, {
    target: chosen.target,
    sourceWorkTitle: chosen.sourceWorkTitle,
    config,
    createdAt: Date.now(),
  });

  // Immediately pre-warm the next 3 rounds silently in the background!
  refillPrefetchQueueInBackground(queueKey, config, libraryAnime);

  return {
    roundId,
    poolInfo: chosen.poolInfo,
    maxGuesses: config.maxGuesses,
    fallbackNotice,
  };
}

export async function searchGuessrCharacters(query: string): Promise<GuessrCharacterSearchHit[]> {
  const kw = query.trim();
  if (!kw) return [];

  const res = await bgmJson<{ data?: any[] }>('/v0/search/characters?limit=12', {
    method: 'POST',
    body: JSON.stringify({ keyword: kw }),
  });

  return (res?.data ?? []).map((c: any) => {
    const name = String(c?.name ?? '');
    const nameCn = extractCnNameFromInfobox(c?.infobox) || name;
    const { label } = normalizeGender(c?.gender);
    return {
      id: Number(c.id),
      name,
      nameCn,
      avatar: String(c?.images?.medium || c?.images?.grid || c?.images?.small || ''),
      gender: label,
      collects: Number(c?.stat?.collects ?? 0),
    };
  });
}

export async function searchGuessrWorks(query: string): Promise<GuessrWorkSearchHit[]> {
  const kw = query.trim();
  if (!kw) return [];

  const res = await bgmJson<{ data?: any[] }>('/v0/search/subjects?limit=12', {
    method: 'POST',
    body: JSON.stringify({
      keyword: kw,
      sort: 'match',
      filter: { type: [2] },
    }),
  });

  return (res?.data ?? []).map((s: any) => ({
    id: Number(s.id),
    name: String(s?.name ?? ''),
    nameCn: String(s?.name_cn || s?.name || ''),
    cover: String(s?.images?.medium || s?.images?.common || s?.images?.small || ''),
    date: String(s?.date ?? ''),
    score: s?.rating?.score ? Number(s.rating.score) : null,
  }));
}

export async function getGuessrWorkCharacters(subjectId: number): Promise<GuessrWorkCharacter[]> {
  const list = await bgmJson<any[]>(`/v0/subjects/${subjectId}/characters`, undefined, 9000);
  if (!Array.isArray(list)) return [];
  return list.slice(0, 40).map((c: any) => ({
    id: Number(c.id),
    name: String(c?.name ?? ''),
    nameCn: String(c?.name_cn || c?.name || ''),
    avatar: String(c?.images?.medium || c?.images?.grid || c?.images?.small || ''),
    relation: String(c?.relation ?? ''),
  }));
}

function compareNumber(
  guessVal: number | null,
  targetVal: number | null,
  exactTol: number,
  partialTol: number,
  useRelative = false,
): GuessrNumericFeedback {
  if (guessVal == null || targetVal == null) {
    return { value: guessVal, match: 'wrong', direction: 'none' };
  }
  const diff = Math.abs(guessVal - targetVal);
  const effectiveExact = useRelative ? Math.max(exactTol, targetVal * 0.1) : exactTol;
  const effectivePartial = useRelative ? Math.max(partialTol, targetVal * 0.35) : partialTol;

  const direction: GuessrNumericFeedback['direction'] =
    diff <= 0.0001 ? 'exact' : guessVal < targetVal ? 'up' : 'down';

  let match: GuessrCellMatch = 'wrong';
  if (diff <= effectiveExact) match = 'correct';
  else if (diff <= effectivePartial) match = 'partial';

  return { value: guessVal, match, direction };
}

export async function submitGuessrGuess(roundId: string, characterId: number): Promise<GuessrGuessFeedback> {
  const round = activeRounds.get(roundId);
  if (!round) throw new Error('当前对局已过期，请点击「重新开局」');

  const target = round.target;
  const guess = await fetchEnrichedCharacterProfile(characterId);
  const isTarget = guess.id === target.id;

  const genderMatch: GuessrCellMatch =
    guess.gender === target.gender && guess.gender !== 'unknown' ? 'correct' : 'wrong';

  const popularity = compareNumber(guess.collects, target.collects, 20, 100, true);
  const animeCount = compareNumber(guess.animeCount, target.animeCount, 0, 2, false);
  const maxScore = compareNumber(guess.maxScore, target.maxScore, 0.1, 0.4, false);
  const earliestYear = compareNumber(guess.earliestYear, target.earliestYear, 0, 2, false);
  const latestYear = compareNumber(guess.latestYear, target.latestYear, 0, 2, false);

  const targetTagSet = new Set(target.tags);
  const targetCvSet = new Set(target.cvs);

  const tags: GuessrGuessFeedback['tags'] = [
    ...guess.cvs.map((cv) => ({
      text: `CV:${cv}`,
      kind: 'cv' as const,
      matched: targetCvSet.has(cv),
    })),
    ...guess.tags.map((t) => ({
      text: t,
      kind: 'tag' as const,
      matched: targetTagSet.has(t),
    })),
  ];

  const targetWorkIds = new Set(target.animeWorks.map((w) => w.id));
  const sharedWorks = guess.animeWorks.filter((w) => targetWorkIds.has(w.id)).map((w) => w.name);

  return {
    character: guess,
    isTarget,
    genderMatch,
    popularity,
    animeCount,
    maxScore,
    earliestYear,
    latestYear,
    tags,
    sharedWorks,
  };
}

function maskCharacterNames(text: string, target: GuessrCharacterProfile): string {
  let out = text
    .replace(/\[mask\][\s\S]*?\[\/mask\]/gi, '███')
    .replace(/\r?\n+/g, ' ')
    .trim();

  const namesToMask = [target.nameCn, target.name, ...target.nameCn.split(/[\s・·]/), ...target.name.split(/[\s・·]/)]
    .map((s) => s.trim())
    .filter((s) => s.length >= 2);

  for (const n of namesToMask) {
    const escaped = n.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    out = out.replace(new RegExp(escaped, 'gi'), '███');
  }
  return out;
}

export async function getGuessrHint(
  roundId: string,
  includeImage: boolean,
  count: number,
): Promise<GuessrHintResult> {
  const round = activeRounds.get(roundId);
  if (!round) throw new Error('当前对局已过期');

  const { target } = round;
  const candidates: string[] = [];

  if (target.summary) {
    const masked = maskCharacterNames(target.summary, target);
    const sentences = masked
      .split(/(?<=[。！？!?])/)
      .map((s) => s.trim())
      .filter((s) => s.length >= 8 && s.length <= 140);
    for (const s of sentences) {
      candidates.push(`简介节选：「${s}」`);
    }
  }

  if (target.tags.length > 0) {
    candidates.push(`所属作品核心标签包含：${target.tags.slice(0, 3).join(' / ')}`);
  }
  if (target.cvs.length > 0) {
    candidates.push(`该角色的配音演员（CV）是：${target.cvs[0]}`);
  }
  if (target.earliestYear) {
    candidates.push(
      `首次登场于 ${target.earliestYear} 年的动画，代表作品在 Bangumi 最高评分 ${target.maxScore?.toFixed(1) ?? '未知'} 分`,
    );
  }
  if (target.nameCn.length > 0) {
    candidates.push(`简体中文名共 ${target.nameCn.length} 个字，首字为「${target.nameCn[0]}」`);
  }

  const textHints = candidates.slice(0, Math.max(1, count));

  let imageDataUrl: string | null = null;
  if (includeImage && target.avatar) {
    try {
      const res = await smartFetch(target.avatar, { headers: { Accept: 'image/*' } }, 8000);
      if (res.ok) {
        const buf = Buffer.from(await res.arrayBuffer());
        const mime = res.headers.get('content-type') || 'image/jpeg';
        imageDataUrl = `data:${mime};base64,${buf.toString('base64')}`;
      }
    } catch {
      imageDataUrl = null;
    }
  }

  return { textHints, imageDataUrl };
}

export function revealGuessrRound(roundId: string): GuessrRoundReveal {
  const round = activeRounds.get(roundId);
  if (!round) throw new Error('当前对局已过期');
  return {
    target: round.target,
    sourceWorkTitle: round.sourceWorkTitle,
  };
}
