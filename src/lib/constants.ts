import type { MediaItem, MediaStatus, MediaType } from '@shared/types';

export interface MediaTypeMeta {
  key: MediaType;
  label: string;
  enLabel: string;
  unitLabel: string;
  actionLabel: string;
  watchingLabel: string;
  completedLabel: string;
  plannedLabel: string;
  accentFrom: string;
  accentTo: string;
  badgeClass: string;
  aspectClass: string;
}

export const MEDIA_TYPE_META: Record<MediaType, MediaTypeMeta> = {
  anime: {
    key: 'anime',
    label: '动画',
    enLabel: 'ANIME',
    unitLabel: '话',
    actionLabel: '播放',
    watchingLabel: '在看',
    completedLabel: '看过',
    plannedLabel: '想看',
    accentFrom: 'from-indigo-500',
    accentTo: 'to-fuchsia-500',
    badgeClass: 'bg-indigo-500/20 text-indigo-300 border-indigo-400/30',
    aspectClass: 'aspect-[2/3]',
  },
  comic: {
    key: 'comic',
    label: '漫画',
    enLabel: 'COMIC',
    unitLabel: '话',
    actionLabel: '阅读',
    watchingLabel: '在读',
    completedLabel: '读过',
    plannedLabel: '想读',
    accentFrom: 'from-rose-500',
    accentTo: 'to-orange-400',
    badgeClass: 'bg-rose-500/20 text-rose-300 border-rose-400/30',
    aspectClass: 'aspect-[2/3]',
  },
  music: {
    key: 'music',
    label: '音乐',
    enLabel: 'MUSIC',
    unitLabel: '首',
    actionLabel: '播放',
    watchingLabel: '循环中',
    completedLabel: '听过',
    plannedLabel: '想听',
    accentFrom: 'from-emerald-400',
    accentTo: 'to-cyan-500',
    badgeClass: 'bg-emerald-500/20 text-emerald-300 border-emerald-400/30',
    aspectClass: 'aspect-square',
  },
  novel: {
    key: 'novel',
    label: '小说',
    enLabel: 'NOVEL',
    unitLabel: '卷',
    actionLabel: '阅读',
    watchingLabel: '在读',
    completedLabel: '读过',
    plannedLabel: '想读',
    accentFrom: 'from-amber-400',
    accentTo: 'to-pink-500',
    badgeClass: 'bg-amber-500/20 text-amber-300 border-amber-400/30',
    aspectClass: 'aspect-[2/3]',
  },
};

export const STATUS_OPTIONS: Array<{ value: MediaStatus; label: string; dotClass: string; pillClass: string }> = [
  { value: 'watching', label: '在看', dotClass: 'bg-sky-400', pillClass: 'bg-sky-500/20 text-sky-300 border-sky-400/30' },
  { value: 'completed', label: '看过', dotClass: 'bg-emerald-400', pillClass: 'bg-emerald-500/20 text-emerald-300 border-emerald-400/30' },
  { value: 'planned', label: '想看', dotClass: 'bg-violet-400', pillClass: 'bg-violet-500/20 text-violet-300 border-violet-400/30' },
  { value: 'on_hold', label: '搁置', dotClass: 'bg-amber-400', pillClass: 'bg-amber-500/20 text-amber-300 border-amber-400/30' },
  { value: 'dropped', label: '抛弃', dotClass: 'bg-slate-400', pillClass: 'bg-slate-500/20 text-slate-300 border-slate-400/30' },
];

export function getStatusLabel(status: MediaStatus, mediaType: MediaType): string {
  const meta = MEDIA_TYPE_META[mediaType];
  if (status === 'watching') return meta.watchingLabel;
  if (status === 'completed') return meta.completedLabel;
  if (status === 'planned') return meta.plannedLabel;
  if (status === 'on_hold') return '搁置';
  return '抛弃';
}

export function getStatusMeta(status: MediaStatus) {
  return STATUS_OPTIONS.find((s) => s.value === status) ?? STATUS_OPTIONS[2];
}

export function resolveCoverSrc(item: Pick<MediaItem, 'localCoverPath' | 'coverUrl'>): string | null {
  if (item.localCoverPath && window.kizuna) {
    return window.kizuna.toMediaUrl(item.localCoverPath);
  }
  return item.coverUrl || null;
}

export function resolveThumbSrc(item: Pick<MediaItem, 'localCoverPath' | 'coverUrl'>, width = 360): string | null {
  if (item.localCoverPath && window.kizuna?.toThumbUrl) {
    return window.kizuna.toThumbUrl(item.localCoverPath, width);
  }
  return item.coverUrl || null;
}

export function formatTime(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds < 0) return '00:00';
  const total = Math.floor(seconds);
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  const pad = (n: number) => String(n).padStart(2, '0');
  return h > 0 ? `${h}:${pad(m)}:${pad(s)}` : `${pad(m)}:${pad(s)}`;
}
