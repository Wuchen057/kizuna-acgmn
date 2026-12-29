import React from 'react';
import {
  BookOpen,
  BookText,
  Film,
  Music2,
  Play,
  Plus,
  Sparkles,
  Star,
  StickyNote,
  Tv,
} from 'lucide-react';
import type { DashboardStats, LastPlayState, MediaEpisode, MediaItem, MediaType } from '@shared/types';
import { formatTime, MEDIA_TYPE_META, resolveThumbSrc } from '@/lib/constants';

function describePlayState(ps: LastPlayState | null): string | null {
  if (!ps) return null;
  if (ps.kind === 'anime') {
    const pos = ps.positionSec > 3 ? ` · ${formatTime(ps.positionSec)}` : '';
    const srcTag = ps.sourceMode === 'local' ? '本地' : '在线源';
    return `上次看到：${ps.episodeTitle}${pos} (${srcTag})`;
  }
  if (ps.kind === 'comic') {
    const srcTag = ps.sourceMode === 'online' ? 'MangaDex' : '本地';
    return `上次读到：${ps.chapterTitle} · 第 ${ps.pageIndex + 1} 页 (${srcTag})`;
  }
  if (ps.kind === 'novel') {
    return `上次读到：${ps.volumeTitle} · ${ps.chapterTitle}`;
  }
  return null;
}

interface DashboardViewProps {
  stats: DashboardStats | null;
  onSelectMedia: (id: number) => void;
  onNavigateType: (type: MediaType) => void;
  onOpenAddModal: (defaultType?: MediaType) => void;
  onQuickPlay: (media: MediaItem, episode: MediaEpisode | null) => void;
}

const PILLARS: Array<{
  type: MediaType;
  icon: React.ComponentType<{ className?: string }>;
  glow: string;
}> = [
  { type: 'anime', icon: Film, glow: 'from-indigo-500/20 to-fuchsia-500/10 border-indigo-500/25' },
  { type: 'comic', icon: BookOpen, glow: 'from-rose-500/20 to-orange-500/10 border-rose-500/25' },
  { type: 'music', icon: Music2, glow: 'from-emerald-500/20 to-cyan-500/10 border-emerald-500/25' },
  { type: 'novel', icon: BookText, glow: 'from-amber-500/20 to-pink-500/10 border-amber-500/25' },
];

export const DashboardView: React.FC<DashboardViewProps> = ({
  stats,
  onSelectMedia,
  onNavigateType,
  onOpenAddModal,
  onQuickPlay,
}) => {
  const totalAll = stats
    ? stats.totalByType.anime +
      stats.totalByType.comic +
      stats.totalByType.music +
      stats.totalByType.novel
    : 0;

  return (
    <div className="p-7 max-w-7xl mx-auto space-y-8">
      {/* Hero Banner */}
      <section className="relative overflow-hidden rounded-3xl bg-[#131724]/75 backdrop-blur-xl border border-white/[0.09] p-7">
        <div
          className="absolute -right-24 -top-24 w-72 h-72 rounded-full blur-3xl opacity-25 pointer-events-none transition-colors duration-700"
          style={{ backgroundColor: 'var(--accent-hex)' }}
        />
        <div className="absolute right-24 -bottom-24 w-60 h-60 rounded-full bg-fuchsia-500/15 blur-3xl pointer-events-none" />

        <div className="relative flex flex-col md:flex-row md:items-center justify-between gap-6">
          <div className="space-y-2 max-w-2xl">
            <div className="inline-flex items-center gap-2 text-xs px-3 py-1 rounded-full bg-accent/20 text-white border border-accent/40">
              <Sparkles className="w-3.5 h-3.5 text-accent" />
              <span>Kizuna 私人 ACGMN 文化基地 · 完整鉴赏版</span>
            </div>
            <h1 className="text-2xl md:text-3xl font-bold text-white tracking-tight">
              欢迎回到你的二次元收藏空间
            </h1>
            <p className="text-sm text-slate-300/85 leading-relaxed">
              内置聚合在线搜番 + 60fps 滚动弹幕、MangaDex/CBZ 专属漫画阅读器、EPUB 插画轻小说阅读器、黑胶频谱双语歌词音乐播放器与年度数据看板。
            </p>
          </div>

          <div className="flex flex-wrap gap-3 shrink-0">
            <button
              onClick={() => onOpenAddModal('anime')}
              className="px-4 py-2.5 rounded-xl bg-accent hover:brightness-110 text-white text-sm font-medium flex items-center gap-2 shadow-accent transition cursor-pointer"
            >
              <Plus className="w-4 h-4" />
              从 Bangumi 刮削入库
            </button>
            <button
              onClick={() => onNavigateType('anime')}
              className="px-4 py-2.5 rounded-xl bg-white/[0.08] hover:bg-white/[0.14] border border-white/[0.1] text-slate-100 text-sm font-medium transition cursor-pointer"
            >
              打开动画海报墙
            </button>
          </div>
        </div>

        {/* Summary KPI Strip */}
        <div className="relative mt-6 pt-5 border-t border-white/[0.07] grid grid-cols-2 md:grid-cols-4 gap-4">
          <div className="flex items-center gap-3">
            <div className="w-9 h-9 rounded-xl bg-white/[0.06] flex items-center justify-center text-indigo-300">
              <Tv className="w-4 h-4" />
            </div>
            <div>
              <div className="text-xs text-slate-400">馆藏总数</div>
              <div className="text-lg font-bold text-white tabular-nums">{totalAll}</div>
            </div>
          </div>
          <div className="flex items-center gap-3">
            <div className="w-9 h-9 rounded-xl bg-white/[0.06] flex items-center justify-center text-sky-300">
              <Play className="w-4 h-4" />
            </div>
            <div>
              <div className="text-xs text-slate-400">已看集数</div>
              <div className="text-lg font-bold text-white tabular-nums">{stats?.totalEpisodesWatched ?? 0}</div>
            </div>
          </div>
          <div className="flex items-center gap-3">
            <div className="w-9 h-9 rounded-xl bg-white/[0.06] flex items-center justify-center text-amber-300">
              <Star className="w-4 h-4" />
            </div>
            <div>
              <div className="text-xs text-slate-400">个人均分</div>
              <div className="text-lg font-bold text-white tabular-nums">
                {stats?.averageScore != null ? stats.averageScore.toFixed(1) : '—'}
              </div>
            </div>
          </div>
          <div className="flex items-center gap-3">
            <div className="w-9 h-9 rounded-xl bg-white/[0.06] flex items-center justify-center text-pink-300">
              <StickyNote className="w-4 h-4" />
            </div>
            <div>
              <div className="text-xs text-slate-400">鉴赏笔记</div>
              <div className="text-lg font-bold text-white tabular-nums">{stats?.totalNotes ?? 0}</div>
            </div>
          </div>
        </div>
      </section>

      {/* Four ACGMN Pillar Cards */}
      <section className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        {PILLARS.map(({ type, icon: Icon, glow }) => {
          const meta = MEDIA_TYPE_META[type];
          const total = stats?.totalByType[type] ?? 0;
          const completed = stats?.completedByType[type] ?? 0;
          return (
            <button
              key={type}
              onClick={() => onNavigateType(type)}
              className={`text-left p-5 rounded-2xl bg-gradient-to-br ${glow} border hover:scale-[1.01] transition cursor-pointer group`}
            >
              <div className="flex items-center justify-between mb-4">
                <div className="w-10 h-10 rounded-xl bg-black/30 flex items-center justify-center text-white">
                  <Icon className="w-5 h-5" />
                </div>
                <span className="text-[10px] font-semibold tracking-widest text-slate-300/70 uppercase">
                  {meta.enLabel}
                </span>
              </div>
              <div className="text-lg font-bold text-white">{meta.label}</div>
              <div className="mt-1 flex items-baseline justify-between text-xs text-slate-300/80">
                <span>收藏 {total} 部</span>
                <span>已完成 {completed}</span>
              </div>
            </button>
          );
        })}
      </section>

      {/* Continue Watching */}
      {stats && stats.continueWatching.length > 0 && (
        <section className="space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="text-lg font-semibold text-white">正在追更 · 继续鉴赏</h2>
            <span className="text-xs text-slate-400">{stats.watchingCount} 部进行中</span>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
            {stats.continueWatching.map(({ media, nextEpisode }) => {
              const cover = resolveThumbSrc(media, 280);
              const meta = MEDIA_TYPE_META[media.mediaType];
              const resumeText = describePlayState(media.lastPlayState);
              const canResume = Boolean(media.lastPlayState) || Boolean(nextEpisode && (nextEpisode.localPath || nextEpisode.streamUrl));
              return (
                <div
                  key={media.id}
                  onClick={() => onSelectMedia(media.id)}
                  className="flex gap-4 p-3.5 rounded-2xl bg-[#131724]/85 backdrop-blur border border-white/[0.06] hover:border-accent/50 transition cursor-pointer group"
                >
                  <div className="w-20 h-28 rounded-xl overflow-hidden bg-slate-800 shrink-0">
                    {cover ? (
                      <img src={cover} alt={media.title} className="w-full h-full object-cover group-hover:scale-105 transition duration-300" />
                    ) : (
                      <div className="w-full h-full flex items-center justify-center text-slate-500 text-xs">无封面</div>
                    )}
                  </div>
                  <div className="flex-1 min-w-0 flex flex-col justify-between py-0.5">
                    <div>
                      <span className={`inline-block text-[10px] px-2 py-0.5 rounded-md border mb-1.5 ${meta.badgeClass}`}>
                        {meta.label}
                      </span>
                      <div className="font-semibold text-sm text-white truncate">{media.title}</div>
                      <div className="text-xs text-slate-400 mt-1">
                        进度：{media.progress} / {media.totalUnits ?? '?'} {meta.unitLabel}
                      </div>
                    </div>
                    <div className="flex items-center justify-between gap-2 pt-2">
                      <span className="text-xs text-indigo-300 truncate">
                        {resumeText || (nextEpisode ? `下一话：第 ${nextEpisode.number} ${meta.unitLabel}` : '点击查看详情')}
                      </span>
                      {canResume && (
                        <button
                          onClick={(e) => {
                            e.stopPropagation();
                            onQuickPlay(media, nextEpisode);
                          }}
                          className="px-2.5 py-1 rounded-lg bg-accent hover:brightness-110 text-white text-xs font-medium flex items-center gap-1 shrink-0 cursor-pointer"
                        >
                          <Play className="w-3 h-3 fill-current" />
                          {media.mediaType === 'anime' ? '继续看' : '继续读'}
                        </button>
                      )}
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        </section>
      )}

      {/* Recently Added / Updated */}
      <section className="space-y-4">
        <div className="flex items-center justify-between">
          <h2 className="text-lg font-semibold text-white">最近活跃的收藏</h2>
        </div>

        {!stats || stats.recentItems.length === 0 ? (
          <div className="rounded-2xl border border-dashed border-white/[0.12] bg-[#111420]/70 p-12 text-center space-y-3">
            <div className="text-slate-300 font-medium">你的二次元基地还是空的</div>
            <p className="text-xs text-slate-400 max-w-md mx-auto">
              点击上方「从 Bangumi 刮削番剧」搜索你喜欢的动画、漫画、音乐或轻小说，一键拉取海报、评分、CV 列表和跨媒介关联作品！
            </p>
            <button
              onClick={() => onOpenAddModal('anime')}
              className="mt-2 inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-indigo-500 hover:bg-indigo-400 text-white text-sm font-medium transition cursor-pointer"
            >
              <Plus className="w-4 h-4" />
              添加第一部作品
            </button>
          </div>
        ) : (
          <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-6 gap-4">
            {stats.recentItems.map((item) => {
              const cover = resolveThumbSrc(item, 320);
              const meta = MEDIA_TYPE_META[item.mediaType];
              return (
                <button
                  key={item.id}
                  onClick={() => onSelectMedia(item.id)}
                  className="text-left group cursor-pointer"
                >
                  <div className="relative aspect-[2/3] rounded-xl overflow-hidden bg-slate-800 border border-white/[0.06] group-hover:border-indigo-400/50 transition">
                    {cover ? (
                      <img
                        src={cover}
                        alt={item.title}
                        className="w-full h-full object-cover group-hover:scale-105 transition duration-300"
                      />
                    ) : (
                      <div className="w-full h-full flex items-center justify-center text-slate-500 text-xs p-2 text-center">
                        {item.title}
                      </div>
                    )}
                    <div className="absolute top-2 left-2 text-[10px] px-1.5 py-0.5 rounded bg-black/70 backdrop-blur text-slate-200">
                      {meta.label}
                    </div>
                    {item.ratingExternal != null && (
                      <div className="absolute top-2 right-2 text-[10px] px-1.5 py-0.5 rounded bg-black/70 backdrop-blur text-amber-300 font-semibold">
                        ★ {item.ratingExternal.toFixed(1)}
                      </div>
                    )}
                  </div>
                  <div className="mt-2 text-xs font-medium text-slate-200 group-hover:text-white line-clamp-2">
                    {item.title}
                  </div>
                  <div className="text-[11px] text-slate-500 mt-0.5">{item.releaseSeason || item.releaseDate || '时间未知'}</div>
                </button>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
};
