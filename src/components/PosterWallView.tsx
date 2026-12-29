import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Calendar, Edit3, Play, Plus, Search, SlidersHorizontal, Sparkles, Star, Trash2 } from 'lucide-react';
import type { MediaItem, MediaStatus, MediaType } from '@shared/types';
import {
  getStatusLabel,
  getStatusMeta,
  MEDIA_TYPE_META,
  resolveThumbSrc,
  STATUS_OPTIONS,
} from '@/lib/constants';
import { EditMediaModal } from '@/components/EditMediaModal';

type SortMode = 'timeline' | 'added' | 'personal_rating' | 'external_rating';

interface PosterWallViewProps {
  mediaType: MediaType;
  items: MediaItem[];
  onSelectMedia: (id: number) => void;
  onOpenAddModal: (defaultType: MediaType) => void;
  onResumeMedia: (item: MediaItem) => void;
  onLibraryChanged: () => Promise<void>;
}

type VirtualRow =
  | { key: string; kind: 'header'; label: string; count: number; top: number; height: number }
  | { key: string; kind: 'cards'; items: MediaItem[]; top: number; height: number };

const GAP_PX = 20;

function computeColumns(width: number): number {
  if (width >= 1260) return 6;
  if (width >= 1020) return 5;
  if (width >= 780) return 4;
  if (width >= 560) return 3;
  return 2;
}

export const PosterWallView: React.FC<PosterWallViewProps> = ({
  mediaType,
  items,
  onSelectMedia,
  onOpenAddModal,
  onResumeMedia,
  onLibraryChanged,
}) => {
  const meta = MEDIA_TYPE_META[mediaType];
  const [statusFilter, setStatusFilter] = useState<MediaStatus | 'all'>('all');
  const [query, setQuery] = useState('');
  const [sortMode, setSortMode] = useState<SortMode>('timeline');

  const [editingItem, setEditingItem] = useState<MediaItem | null>(null);
  const [deletingItem, setDeletingItem] = useState<MediaItem | null>(null);

  // Virtualization measurements
  const listRootRef = useRef<HTMLDivElement | null>(null);
  const [containerWidth, setContainerWidth] = useState(1100);
  const [viewportState, setViewportState] = useState({ top: 0, height: 900 });

  useEffect(() => {
    const el = listRootRef.current;
    if (!el) return;

    const ro = new ResizeObserver((entries) => {
      const w = entries[0]?.contentRect.width;
      if (w && w > 0) setContainerWidth(w);
    });
    ro.observe(el);

    const scrollParent = el.closest('main') as HTMLElement | null;
    if (!scrollParent) return () => ro.disconnect();

    let rafId = 0;
    const updateScroll = () => {
      rafId = 0;
      const listTopInScroll = el.offsetTop;
      const relTop = Math.max(0, scrollParent.scrollTop - listTopInScroll);
      setViewportState({ top: relTop, height: scrollParent.clientHeight || 900 });
    };

    const onScroll = () => {
      if (!rafId) rafId = requestAnimationFrame(updateScroll);
    };

    updateScroll();
    scrollParent.addEventListener('scroll', onScroll, { passive: true });
    window.addEventListener('resize', onScroll, { passive: true });

    return () => {
      ro.disconnect();
      scrollParent.removeEventListener('scroll', onScroll);
      window.removeEventListener('resize', onScroll);
      if (rafId) cancelAnimationFrame(rafId);
    };
  }, []);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    const list = items.filter((item) => {
      if (statusFilter !== 'all' && item.status !== statusFilter) return false;
      if (q) {
        const hay = `${item.title} ${item.originalTitle} ${item.tags.join(' ')}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });

    const sorted = [...list];
    if (sortMode === 'timeline') {
      sorted.sort((a, b) => (b.releaseDate || '0000').localeCompare(a.releaseDate || '0000'));
    } else if (sortMode === 'added') {
      sorted.sort((a, b) => b.addedAt.localeCompare(a.addedAt));
    } else if (sortMode === 'personal_rating') {
      sorted.sort((a, b) => (b.ratingPersonal ?? -1) - (a.ratingPersonal ?? -1));
    } else if (sortMode === 'external_rating') {
      sorted.sort((a, b) => (b.ratingExternal ?? -1) - (a.ratingExternal ?? -1));
    }
    return sorted;
  }, [items, statusFilter, query, sortMode]);

  const groupedSections = useMemo(() => {
    if (sortMode !== 'timeline') {
      return [{ label: '全部收藏', items: filtered }];
    }
    const groups = new Map<string, MediaItem[]>();
    for (const item of filtered) {
      const key =
        mediaType === 'anime'
          ? item.releaseSeason || (item.releaseYear ? `${item.releaseYear}` : '时间未知')
          : item.releaseYear
            ? `${item.releaseYear} 年`
            : '时间未知';
      const arr = groups.get(key) ?? [];
      arr.push(item);
      groups.set(key, arr);
    }
    return Array.from(groups.entries()).map(([label, groupItems]) => ({ label, items: groupItems }));
  }, [filtered, sortMode, mediaType]);

  // Flatten timeline sections + responsive card rows with exact vertical offsets for 60fps virtual scrolling
  const columns = computeColumns(containerWidth);
  const { virtualRows, totalHeight } = useMemo(() => {
    const cardWidth = Math.max(120, (containerWidth - GAP_PX * (columns - 1)) / columns);
    const posterHeight = mediaType === 'music' ? cardWidth : cardWidth * 1.5;
    const rowHeight = Math.ceil(posterHeight + 56 + GAP_PX);
    const headerHeight = 46;

    const rows: VirtualRow[] = [];
    let cursor = 0;

    groupedSections.forEach((section, sIdx) => {
      if (sortMode === 'timeline') {
        if (sIdx > 0) cursor += 14;
        rows.push({
          key: `hdr_${section.label}_${sIdx}`,
          kind: 'header',
          label: section.label,
          count: section.items.length,
          top: cursor,
          height: headerHeight,
        });
        cursor += headerHeight;
      }

      for (let i = 0; i < section.items.length; i += columns) {
        const slice = section.items.slice(i, i + columns);
        rows.push({
          key: `row_${sIdx}_${i}_${slice[0]?.id ?? 0}`,
          kind: 'cards',
          items: slice,
          top: cursor,
          height: rowHeight,
        });
        cursor += rowHeight;
      }
    });

    return { virtualRows: rows, totalHeight: cursor };
  }, [groupedSections, containerWidth, columns, mediaType, sortMode]);

  // Only render rows within visible viewport + generous overscan buffer (650px above & below)
  const visibleRows = useMemo(() => {
    const overscan = 650;
    const minY = Math.max(0, viewportState.top - overscan);
    const maxY = viewportState.top + viewportState.height + overscan;
    return virtualRows.filter((r) => r.top + r.height >= minY && r.top <= maxY);
  }, [virtualRows, viewportState]);

  const handleConfirmDelete = async () => {
    if (!deletingItem) return;
    await window.kizuna.deleteMedia(deletingItem.id);
    setDeletingItem(null);
    await onLibraryChanged();
  };

  return (
    <div className="p-7 max-w-[1600px] mx-auto space-y-6">
      {/* Header Bar */}
      <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-4">
        <div>
          <div className="flex items-center gap-2.5">
            <h1 className="text-2xl font-bold text-white tracking-tight">{meta.label}海报墙</h1>
            <span className={`text-[11px] px-2.5 py-0.5 rounded-full border ${meta.badgeClass}`}>
              {items.length} 部馆藏
            </span>
          </div>
          <p className="text-xs text-slate-400 mt-1">
            {sortMode === 'timeline'
              ? `虚拟滚动加速 · 自动缩略图缓存 · 按${mediaType === 'anime' ? '放送季度' : '发售年份'}时间轴排布`
              : '虚拟滚动加速 · 支持按个人评分、Bangumi 评分或入库时间排列'}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <div className="relative">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder={`搜索${meta.label}名称、原名或标签...`}
              className="w-64 pl-9 pr-3 py-2 rounded-xl bg-[#131724]/85 border border-white/[0.08] text-sm text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-indigo-500/60"
            />
          </div>

          <div className="flex items-center gap-1.5 bg-[#131724]/85 border border-white/[0.08] rounded-xl px-2.5 py-1.5 text-xs">
            <SlidersHorizontal className="w-3.5 h-3.5 text-slate-400" />
            <select
              value={sortMode}
              onChange={(e) => setSortMode(e.target.value as SortMode)}
              className="bg-transparent text-slate-200 focus:outline-none cursor-pointer"
            >
              <option value="timeline" className="bg-[#131724]">时间轴分组</option>
              <option value="added" className="bg-[#131724]">最近添加</option>
              <option value="personal_rating" className="bg-[#131724]">个人评分最高</option>
              <option value="external_rating" className="bg-[#131724]">Bangumi 评分最高</option>
            </select>
          </div>

          <button
            onClick={() => onOpenAddModal(mediaType)}
            className={`px-4 py-2 rounded-xl bg-gradient-to-r ${meta.accentFrom} ${meta.accentTo} text-white text-sm font-medium flex items-center gap-1.5 shadow-lg shadow-indigo-500/15 hover:brightness-110 transition cursor-pointer`}
          >
            <Plus className="w-4 h-4" />
            刮削添加{meta.label}
          </button>
        </div>
      </div>

      {/* Status Filter Pills */}
      <div className="flex flex-wrap items-center gap-2">
        <button
          onClick={() => setStatusFilter('all')}
          className={`px-3.5 py-1.5 rounded-full text-xs font-medium transition cursor-pointer border ${
            statusFilter === 'all'
              ? 'bg-white text-slate-950 border-white'
              : 'bg-white/[0.04] text-slate-300 border-white/[0.07] hover:bg-white/[0.08]'
          }`}
        >
          全部 ({items.length})
        </button>
        {STATUS_OPTIONS.map((opt) => {
          const count = items.filter((i) => i.status === opt.value).length;
          const active = statusFilter === opt.value;
          return (
            <button
              key={opt.value}
              onClick={() => setStatusFilter(opt.value)}
              className={`px-3.5 py-1.5 rounded-full text-xs font-medium transition cursor-pointer border flex items-center gap-1.5 ${
                active
                  ? opt.pillClass
                  : 'bg-white/[0.04] text-slate-300 border-white/[0.07] hover:bg-white/[0.08]'
              }`}
            >
              <span className={`w-1.5 h-1.5 rounded-full ${opt.dotClass}`} />
              {getStatusLabel(opt.value, mediaType)} ({count})
            </button>
          );
        })}
      </div>

      {/* Virtualized Poster Wall Container */}
      <div ref={listRootRef} className="w-full">
        {filtered.length === 0 ? (
          <div className="rounded-3xl border border-dashed border-white/[0.12] bg-[#111420]/60 py-20 px-6 text-center space-y-3">
            <Sparkles className="w-10 h-10 text-indigo-400/70 mx-auto" />
            <div className="text-base font-medium text-slate-200">
              {items.length === 0 ? `还没有收藏任何${meta.label}` : '当前筛选条件下没有匹配的作品'}
            </div>
            <p className="text-xs text-slate-400 max-w-md mx-auto">
              点击右上角「刮削添加{meta.label}」，直接从 Bangumi 搜索并拉取高清海报、评分、CV 列表和剧集目录。
            </p>
            {items.length === 0 && (
              <button
                onClick={() => onOpenAddModal(mediaType)}
                className="mt-2 inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-accent hover:brightness-110 text-white text-sm font-medium transition cursor-pointer"
              >
                <Plus className="w-4 h-4" />
                立即从 Bangumi 刮削
              </button>
            )}
          </div>
        ) : (
          <div className="relative w-full" style={{ height: `${totalHeight}px` }}>
            {visibleRows.map((row) =>
              row.kind === 'header' ? (
                <div
                  key={row.key}
                  className="absolute inset-x-0 flex items-center gap-3"
                  style={{ top: `${row.top}px`, height: `${row.height}px` }}
                >
                  <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-white/[0.07] border border-white/[0.09] text-xs font-semibold text-slate-200">
                    <Calendar className="w-3.5 h-3.5 text-accent" />
                    <span>{row.label}</span>
                    <span className="text-slate-400 font-normal">· {row.count}</span>
                  </div>
                  <div className="h-px flex-1 bg-gradient-to-r from-white/[0.09] to-transparent" />
                </div>
              ) : (
                <div
                  key={row.key}
                  className="absolute inset-x-0 grid"
                  style={{
                    top: `${row.top}px`,
                    gridTemplateColumns: `repeat(${columns}, minmax(0, 1fr))`,
                    gap: `${GAP_PX}px`,
                  }}
                >
                  {row.items.map((item) => {
                    const thumb = resolveThumbSrc(item, 360);
                    const statusMeta = getStatusMeta(item.status);
                    const pct =
                      item.totalUnits && item.totalUnits > 0
                        ? Math.min(100, Math.round((item.progress / item.totalUnits) * 100))
                        : 0;
                    const hasResume = Boolean(item.lastPlayState);

                    return (
                      <div
                        key={item.id}
                        onClick={() => onSelectMedia(item.id)}
                        className="text-left group cursor-pointer focus:outline-none"
                      >
                        <div
                          className={`relative ${meta.aspectClass} rounded-2xl overflow-hidden bg-[#151929] border border-white/[0.08] group-hover:border-accent transition duration-300`}
                        >
                          {thumb ? (
                            <img
                              src={thumb}
                              alt={item.title}
                              loading="lazy"
                              decoding="async"
                              className="w-full h-full object-cover group-hover:scale-105 transition duration-500"
                            />
                          ) : (
                            <div className="w-full h-full flex items-center justify-center p-4 text-center text-xs text-slate-500">
                              {item.title}
                            </div>
                          )}

                          <div className="absolute inset-x-0 bottom-0 h-28 bg-gradient-to-t from-black/95 via-black/45 to-transparent pointer-events-none" />

                          <div className="absolute top-2.5 left-2.5 flex items-center gap-1.5 px-2 py-0.5 rounded-lg bg-black/70 backdrop-blur-md text-[10px] font-medium text-slate-100 border border-white/10">
                            <span className={`w-1.5 h-1.5 rounded-full ${statusMeta.dotClass}`} />
                            {getStatusLabel(item.status, mediaType)}
                          </div>

                          <div className="absolute top-2.5 right-2.5 flex flex-col items-end gap-1 group-hover:opacity-0 transition-opacity duration-200 pointer-events-none">
                            {item.ratingPersonal != null && (
                              <div className="flex items-center gap-0.5 px-1.5 py-0.5 rounded-md bg-accent backdrop-blur text-[10px] font-bold text-white shadow">
                                <Star className="w-2.5 h-2.5 fill-current" />
                                {item.ratingPersonal.toFixed(1)}
                              </div>
                            )}
                            {item.ratingExternal != null && (
                              <div className="px-1.5 py-0.5 rounded-md bg-black/70 backdrop-blur text-[10px] font-semibold text-amber-300 border border-white/10">
                                BGM {item.ratingExternal.toFixed(1)}
                              </div>
                            )}
                          </div>

                          <div className="absolute top-2 right-2 flex items-center gap-1 opacity-0 group-hover:opacity-100 transition-opacity duration-200 z-10">
                            <button
                              type="button"
                              title="编辑作品信息"
                              onClick={(e) => {
                                e.stopPropagation();
                                setEditingItem(item);
                              }}
                              className="w-7 h-7 rounded-lg bg-black/75 hover:bg-accent text-white flex items-center justify-center border border-white/15 cursor-pointer transition"
                            >
                              <Edit3 className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              title="删除作品"
                              onClick={(e) => {
                                e.stopPropagation();
                                setDeletingItem(item);
                              }}
                              className="w-7 h-7 rounded-lg bg-black/75 hover:bg-rose-500 text-rose-200 hover:text-white flex items-center justify-center border border-white/15 cursor-pointer transition"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>

                          {hasResume && (
                            <button
                              type="button"
                              title="按上次观看源与进度一键续播"
                              onClick={(e) => {
                                e.stopPropagation();
                                onResumeMedia(item);
                              }}
                              className="absolute inset-0 m-auto w-11 h-11 rounded-full bg-accent/90 hover:bg-accent text-white flex items-center justify-center shadow-xl opacity-0 group-hover:opacity-100 scale-90 group-hover:scale-100 transition cursor-pointer z-10"
                            >
                              <Play className="w-5 h-5 fill-current ml-0.5" />
                            </button>
                          )}

                          <div className="absolute inset-x-2.5 bottom-2.5 space-y-1.5">
                            <div className="flex items-center justify-between text-[10px] text-slate-200/90">
                              <span>{item.releaseDate ? item.releaseDate.slice(0, 7) : ''}</span>
                              <span className="tabular-nums">
                                {item.progress}/{item.totalUnits ?? '?'} {meta.unitLabel}
                              </span>
                            </div>
                            {item.totalUnits && item.totalUnits > 0 && (
                              <div className="h-1 w-full rounded-full bg-white/20 overflow-hidden">
                                <div
                                  className={`h-full rounded-full bg-gradient-to-r ${meta.accentFrom} ${meta.accentTo}`}
                                  style={{ width: `${pct}%` }}
                                />
                              </div>
                            )}
                          </div>
                        </div>

                        <div className="mt-2.5 px-0.5">
                          <div className="text-sm font-medium text-slate-100 group-hover:text-accent transition line-clamp-1">
                            {item.title}
                          </div>
                          {item.originalTitle && item.originalTitle !== item.title && (
                            <div className="text-[11px] text-slate-500 line-clamp-1 mt-0.5">
                              {item.originalTitle}
                            </div>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              ),
            )}
          </div>
        )}
      </div>

      {editingItem && (
        <EditMediaModal
          item={editingItem}
          onClose={() => setEditingItem(null)}
          onSaved={onLibraryChanged}
        />
      )}

      {deletingItem && (
        <div
          onClick={() => setDeletingItem(null)}
          className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-md rounded-3xl bg-[#121624] border border-white/15 p-6 space-y-4 shadow-2xl"
          >
            <h3 className="text-base font-bold text-white">确认移出收藏？</h3>
            <p className="text-xs text-slate-300 leading-relaxed">
              确定要将《<span className="text-white font-semibold">{deletingItem.title}</span>》从本地馆藏中删除吗？此操作不会删除你硬盘里的原始视频、漫画或电子书文件。
            </p>
            <div className="flex justify-end gap-2.5 pt-2">
              <button
                type="button"
                onClick={() => setDeletingItem(null)}
                className="px-4 py-2 rounded-xl bg-white/[0.07] hover:bg-white/12 text-xs text-slate-200 cursor-pointer"
              >
                取消
              </button>
              <button
                type="button"
                onClick={handleConfirmDelete}
                className="px-4 py-2 rounded-xl bg-rose-500 hover:bg-rose-400 text-xs text-white font-medium cursor-pointer"
              >
                确认删除
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
