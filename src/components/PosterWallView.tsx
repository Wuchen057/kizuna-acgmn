import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowUp,
  Calendar,
  Check,
  CheckSquare,
  Edit3,
  Play,
  Plus,
  Search,
  SlidersHorizontal,
  Sparkles,
  Square,
  Star,
  Trash2,
  X,
} from 'lucide-react';
import type { MediaItem, MediaStatus, MediaType, MusicTrack } from '@shared/types';
import {
  getStatusLabel,
  getStatusMeta,
  MEDIA_TYPE_META,
  resolveThumbSrc,
  STATUS_OPTIONS,
} from '@/lib/constants';
import { EditMediaModal } from '@/components/EditMediaModal';
import { MusicPlaylistsPanel } from '@/components/MusicPlaylistsPanel';

type SortMode = 'timeline' | 'added' | 'personal_rating' | 'external_rating';

interface PosterWallViewProps {
  mediaType: MediaType;
  items: MediaItem[];
  onSelectMedia: (id: number) => void;
  onOpenAddModal: (defaultType: MediaType) => void;
  onResumeMedia: (item: MediaItem) => void;
  onPlayMusicQueue?: (tracks: MusicTrack[], startIndex: number) => void;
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
  onPlayMusicQueue,
  onLibraryChanged,
}) => {
  const meta = MEDIA_TYPE_META[mediaType];
  const [statusFilter, setStatusFilter] = useState<MediaStatus | 'all'>('all');
  const [query, setQuery] = useState('');
  const [sortMode, setSortMode] = useState<SortMode>('timeline');

  const [editingItem, setEditingItem] = useState<MediaItem | null>(null);
  const [deletingItem, setDeletingItem] = useState<MediaItem | null>(null);

  // Multi-select batch editing state
  const [batchMode, setBatchMode] = useState(false);
  const [selectedIds, setSelectedIds] = useState<Set<number>>(new Set());
  const [lastSelectedIdx, setLastSelectedIdx] = useState<number | null>(null);
  const [confirmBatchDelete, setConfirmBatchDelete] = useState(false);
  const [batchBusy, setBatchBusy] = useState(false);
  const [batchToast, setBatchToast] = useState<string | null>(null);

  // Virtualization, Back-to-Top & Interactive Right Scrubber states
  const listRootRef = useRef<HTMLDivElement | null>(null);
  const scrollParentRef = useRef<HTMLElement | null>(null);
  const railRef = useRef<HTMLDivElement | null>(null);
  const scrollIdleTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const [containerWidth, setContainerWidth] = useState(1100);
  const [viewportState, setViewportState] = useState({ top: 0, height: 900 });
  const [scrollMetrics, setScrollMetrics] = useState({
    scrollTop: 0,
    scrollHeight: 0,
    clientHeight: 900,
    listOffsetTop: 0,
  });
  const [isScrolling, setIsScrolling] = useState(false);
  const [isHoveringRail, setIsHoveringRail] = useState(false);
  const [isDraggingRail, setIsDraggingRail] = useState(false);

  const showBatchToast = (msg: string) => {
    setBatchToast(msg);
    setTimeout(() => setBatchToast(null), 2800);
  };

  // Reset multi-select when switching between Anime/Comic/Music/Novel tabs
  useEffect(() => {
    setBatchMode(false);
    setSelectedIds(new Set());
    setLastSelectedIdx(null);
    setConfirmBatchDelete(false);
  }, [mediaType]);

  // Esc exits batch mode cleanly
  useEffect(() => {
    if (!batchMode) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.code === 'Escape' && !confirmBatchDelete) {
        setBatchMode(false);
        setSelectedIds(new Set());
        setLastSelectedIdx(null);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [batchMode, confirmBatchDelete]);

  // Track container width & parent scroll container metrics
  useEffect(() => {
    const el = listRootRef.current;
    if (!el) return;

    const ro = new ResizeObserver((entries) => {
      const w = entries[0]?.contentRect.width;
      if (w && w > 0) setContainerWidth(w);
    });
    ro.observe(el);

    const scrollParent = el.closest('main') as HTMLElement | null;
    scrollParentRef.current = scrollParent;
    if (!scrollParent) return () => ro.disconnect();

    let rafId = 0;
    const readMetrics = (markScrolling: boolean) => {
      rafId = 0;
      const listTopInScroll = el.offsetTop;
      const st = scrollParent.scrollTop;
      const ch = scrollParent.clientHeight || 900;
      const sh = scrollParent.scrollHeight || ch;
      const relTop = Math.max(0, st - listTopInScroll);

      setViewportState({ top: relTop, height: ch });
      setScrollMetrics({
        scrollTop: st,
        scrollHeight: sh,
        clientHeight: ch,
        listOffsetTop: listTopInScroll,
      });

      if (markScrolling) {
        setIsScrolling(true);
        if (scrollIdleTimerRef.current) clearTimeout(scrollIdleTimerRef.current);
        scrollIdleTimerRef.current = setTimeout(() => setIsScrolling(false), 1600);
      }
    };

    const onScroll = () => {
      if (!rafId) rafId = requestAnimationFrame(() => readMetrics(true));
    };
    const onResize = () => {
      if (!rafId) rafId = requestAnimationFrame(() => readMetrics(false));
    };

    readMetrics(false);
    scrollParent.addEventListener('scroll', onScroll, { passive: true });
    window.addEventListener('resize', onResize, { passive: true });

    return () => {
      ro.disconnect();
      scrollParent.removeEventListener('scroll', onScroll);
      window.removeEventListener('resize', onResize);
      if (rafId) cancelAnimationFrame(rafId);
      if (scrollIdleTimerRef.current) clearTimeout(scrollIdleTimerRef.current);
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

  // Flat index map for Shift+Click range selection
  const itemIndexMap = useMemo(() => {
    const map = new Map<number, number>();
    filtered.forEach((it, idx) => map.set(it.id, idx));
    return map;
  }, [filtered]);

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

  // Flatten timeline sections + responsive card rows for 60fps virtual scrolling
  const columns = computeColumns(containerWidth);
  const { virtualRows, totalHeight, headerAnchors } = useMemo(() => {
    const cardWidth = Math.max(120, (containerWidth - GAP_PX * (columns - 1)) / columns);
    const posterHeight = mediaType === 'music' ? cardWidth : cardWidth * 1.5;
    const rowHeight = Math.ceil(posterHeight + 56 + GAP_PX);
    const headerHeight = 46;

    const rows: VirtualRow[] = [];
    const anchors: Array<{ label: string; top: number }> = [];
    let cursor = 0;

    groupedSections.forEach((section, sIdx) => {
      if (sortMode === 'timeline') {
        if (sIdx > 0) cursor += 14;
        anchors.push({ label: section.label, top: cursor });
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

    return { virtualRows: rows, totalHeight: cursor, headerAnchors: anchors };
  }, [groupedSections, containerWidth, columns, mediaType, sortMode]);

  // Refresh scrollHeight whenever virtual totalHeight changes
  useEffect(() => {
    const sp = scrollParentRef.current;
    const el = listRootRef.current;
    if (!sp || !el) return;
    const id = requestAnimationFrame(() => {
      setScrollMetrics({
        scrollTop: sp.scrollTop,
        scrollHeight: sp.scrollHeight,
        clientHeight: sp.clientHeight || 900,
        listOffsetTop: el.offsetTop,
      });
    });
    return () => cancelAnimationFrame(id);
  }, [totalHeight, filtered.length]);

  const visibleRows = useMemo(() => {
    const overscan = 650;
    const minY = Math.max(0, viewportState.top - overscan);
    const maxY = viewportState.top + viewportState.height + overscan;
    return virtualRows.filter((r) => r.top + r.height >= minY && r.top <= maxY);
  }, [virtualRows, viewportState]);

  // ---------- Multi-Select Helpers ----------
  const toggleSelectItem = (itemId: number, shiftKey: boolean) => {
    const currentIdx = itemIndexMap.get(itemId) ?? null;
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (shiftKey && lastSelectedIdx != null && currentIdx != null) {
        const start = Math.min(lastSelectedIdx, currentIdx);
        const end = Math.max(lastSelectedIdx, currentIdx);
        for (let i = start; i <= end; i++) {
          const id = filtered[i]?.id;
          if (id != null) next.add(id);
        }
      } else {
        if (next.has(itemId)) next.delete(itemId);
        else next.add(itemId);
      }
      return next;
    });
    if (currentIdx != null) setLastSelectedIdx(currentIdx);
  };

  const enterBatchModeWith = (itemId: number) => {
    setBatchMode(true);
    setSelectedIds(new Set([itemId]));
    setLastSelectedIdx(itemIndexMap.get(itemId) ?? null);
  };

  const handleToggleBatchMode = () => {
    if (batchMode) {
      setBatchMode(false);
      setSelectedIds(new Set());
      setLastSelectedIdx(null);
    } else {
      setBatchMode(true);
    }
  };

  const handleSelectAllFiltered = () => {
    if (selectedIds.size === filtered.length && filtered.length > 0) {
      setSelectedIds(new Set());
    } else {
      setSelectedIds(new Set(filtered.map((i) => i.id)));
    }
  };

  const handleBatchUpdateStatus = async (nextStatus: MediaStatus) => {
    const ids = Array.from(selectedIds);
    if (ids.length === 0) return;
    setBatchBusy(true);
    try {
      const updated = await window.kizuna.batchUpdateMediaStatus(ids, nextStatus);
      await onLibraryChanged();
      showBatchToast(`已将 ${updated} 部${meta.label}的状态修改为「${getStatusLabel(nextStatus, mediaType)}」`);
      setSelectedIds(new Set());
      setBatchMode(false);
    } finally {
      setBatchBusy(false);
    }
  };

  const handleConfirmBatchDelete = async () => {
    const ids = Array.from(selectedIds);
    if (ids.length === 0) return;
    setBatchBusy(true);
    try {
      const deleted = await window.kizuna.batchDeleteMedia(ids);
      setConfirmBatchDelete(false);
      setSelectedIds(new Set());
      setBatchMode(false);
      await onLibraryChanged();
      showBatchToast(`已批量移出 ${deleted} 部${meta.label}`);
    } finally {
      setBatchBusy(false);
    }
  };

  const handleConfirmSingleDelete = async () => {
    if (!deletingItem) return;
    await window.kizuna.deleteMedia(deletingItem.id);
    setDeletingItem(null);
    await onLibraryChanged();
  };

  // ---------- Back-to-Top & Right Fast Scrubber ----------
  const maxScroll = Math.max(0, scrollMetrics.scrollHeight - scrollMetrics.clientHeight);
  const isScrollable = maxScroll > 60;
  const scrollProgress = isScrollable ? Math.max(0, Math.min(1, scrollMetrics.scrollTop / maxScroll)) : 0;
  const showBackToTop = scrollMetrics.scrollTop > 260;
  const showScrubber = isScrollable && (isScrolling || isHoveringRail || isDraggingRail);

  const currentSectionLabel = useMemo(() => {
    if (sortMode !== 'timeline' || headerAnchors.length === 0) {
      return `${Math.round(scrollProgress * 100)}%`;
    }
    const relY = Math.max(0, scrollMetrics.scrollTop - scrollMetrics.listOffsetTop + 60);
    let label = headerAnchors[0].label;
    for (const a of headerAnchors) {
      if (a.top <= relY) label = a.label;
      else break;
    }
    return label;
  }, [sortMode, headerAnchors, scrollMetrics.scrollTop, scrollMetrics.listOffsetTop, scrollProgress]);

  const scrubToClientY = (clientY: number) => {
    const rail = railRef.current;
    const sp = scrollParentRef.current;
    if (!rail || !sp) return;
    const rect = rail.getBoundingClientRect();
    const ratio = Math.max(0, Math.min(1, (clientY - rect.top) / Math.max(1, rect.height)));
    const targetMax = Math.max(0, sp.scrollHeight - sp.clientHeight);
    sp.scrollTop = ratio * targetMax;
  };

  const handleRailPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    e.preventDefault();
    e.currentTarget.setPointerCapture(e.pointerId);
    setIsDraggingRail(true);
    scrubToClientY(e.clientY);
  };

  const handleRailPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!isDraggingRail) return;
    scrubToClientY(e.clientY);
  };

  const handleRailPointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!isDraggingRail) return;
    try {
      e.currentTarget.releasePointerCapture(e.pointerId);
    } catch {
      // ignore
    }
    setIsDraggingRail(false);
  };

  const scrollToTop = () => {
    scrollParentRef.current?.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const thumbHeightPct = isScrollable
    ? Math.max(8, Math.min(35, (scrollMetrics.clientHeight / Math.max(1, scrollMetrics.scrollHeight)) * 100))
    : 20;
  const thumbTopPct = scrollProgress * (100 - thumbHeightPct);

  const allFilteredSelected = filtered.length > 0 && selectedIds.size === filtered.length;

  return (
    <div className={`p-7 pr-10 max-w-[1600px] mx-auto space-y-6 ${batchMode ? 'pb-28' : 'pb-16'}`}>
      {/* Batch feedback toast */}
      {batchToast && (
        <div className="fixed top-14 left-1/2 -translate-x-1/2 z-50 px-4 py-2 rounded-xl bg-accent text-white text-xs font-medium shadow-2xl">
          {batchToast}
        </div>
      )}

      {/* Music Playlists Module (Default "我喜欢" + Custom Playlists + Quick Search & Play) */}
      {mediaType === 'music' && onPlayMusicQueue && (
        <MusicPlaylistsPanel onPlayQueue={onPlayMusicQueue} />
      )}

      {/* Header Bar */}
      <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-4">
        <div>
          <div className="flex items-center gap-2.5">
            <h1 className="text-2xl font-bold text-white tracking-tight">{meta.label}海报墙</h1>
            <span className={`text-[11px] px-2.5 py-0.5 rounded-full border ${meta.badgeClass}`}>
              {items.length} 部馆藏
            </span>
            {batchMode && (
              <span className="text-[11px] px-2.5 py-0.5 rounded-full bg-accent/25 text-white border border-accent/40 font-medium">
                多选模式 · 已选 {selectedIds.size} 部（支持 Shift 连选）
              </span>
            )}
          </div>
          <p className="text-xs text-slate-400 mt-1">
            {batchMode
              ? '点击海报选中/取消，按住 Shift 可批量连选，按 Esc 退出多选模式'
              : sortMode === 'timeline'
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
              className="w-60 pl-9 pr-3 py-2 rounded-xl bg-[#131724]/85 border border-white/[0.08] text-sm text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-indigo-500/60"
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

          {items.length > 0 && (
            <button
              type="button"
              onClick={handleToggleBatchMode}
              className={`px-3.5 py-2 rounded-xl text-sm font-medium flex items-center gap-1.5 border transition cursor-pointer ${
                batchMode
                  ? 'bg-accent text-white border-accent shadow-accent'
                  : 'bg-[#131724]/85 hover:bg-white/[0.08] text-slate-200 border-white/[0.08]'
              }`}
            >
              <CheckSquare className="w-4 h-4" />
              {batchMode ? '退出多选' : '批量多选'}
            </button>
          )}

          <button
            onClick={() => onOpenAddModal(mediaType)}
            className={`px-4 py-2 rounded-xl bg-gradient-to-r ${meta.accentFrom} ${meta.accentTo} text-white text-sm font-medium flex items-center gap-1.5 shadow-lg shadow-indigo-500/15 hover:brightness-110 transition cursor-pointer`}
          >
            <Plus className="w-4 h-4" />
            刮削添加{meta.label}
          </button>
        </div>
      </div>

      {/* Status Filter Pills + Batch Select-All shortcut */}
      <div className="flex flex-wrap items-center justify-between gap-2">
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

        {batchMode && filtered.length > 0 && (
          <button
            type="button"
            onClick={handleSelectAllFiltered}
            className="px-3 py-1.5 rounded-xl bg-white/[0.07] hover:bg-white/15 border border-white/10 text-xs text-slate-200 flex items-center gap-1.5 cursor-pointer"
          >
            {allFilteredSelected ? <CheckSquare className="w-3.5 h-3.5 text-accent" /> : <Square className="w-3.5 h-3.5" />}
            {allFilteredSelected ? '取消全选' : `全选当前 (${filtered.length})`}
          </button>
        )}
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
                    const isSelected = selectedIds.has(item.id);

                    return (
                      <div
                        key={item.id}
                        onClick={(e) => {
                          if (batchMode) {
                            toggleSelectItem(item.id, e.shiftKey);
                          } else {
                            onSelectMedia(item.id);
                          }
                        }}
                        className="text-left group cursor-pointer focus:outline-none select-none"
                      >
                        <div
                          className={`relative ${meta.aspectClass} rounded-2xl overflow-hidden bg-[#151929] border transition duration-200 ${
                            isSelected
                              ? 'border-accent ring-2 ring-indigo-400/80 shadow-xl shadow-indigo-500/25 scale-[0.98]'
                              : 'border-white/[0.08] group-hover:border-accent'
                          }`}
                        >
                          {thumb ? (
                            <img
                              src={thumb}
                              alt={item.title}
                              loading="lazy"
                              decoding="async"
                              className={`w-full h-full object-cover transition duration-500 ${
                                isSelected ? 'brightness-75' : 'group-hover:scale-105'
                              }`}
                            />
                          ) : (
                            <div className="w-full h-full flex items-center justify-center p-4 text-center text-xs text-slate-500">
                              {item.title}
                            </div>
                          )}

                          <div className="absolute inset-x-0 bottom-0 h-28 bg-gradient-to-t from-black/95 via-black/45 to-transparent pointer-events-none" />

                          {/* Multi-Select Checkbox (Always visible in batchMode, appears on hover in normal mode!) */}
                          <button
                            type="button"
                            title={isSelected ? '取消选中' : '选中此作品'}
                            onClick={(e) => {
                              e.stopPropagation();
                              if (!batchMode) {
                                enterBatchModeWith(item.id);
                              } else {
                                toggleSelectItem(item.id, e.shiftKey);
                              }
                            }}
                            className={`absolute top-2.5 left-2.5 z-20 w-6 h-6 rounded-lg flex items-center justify-center border transition cursor-pointer ${
                              isSelected
                                ? 'bg-accent border-white text-white shadow-lg opacity-100'
                                : batchMode
                                  ? 'bg-black/65 border-white/40 text-transparent hover:border-white opacity-100'
                                  : 'bg-black/65 border-white/30 text-transparent hover:border-white opacity-0 group-hover:opacity-100'
                            }`}
                          >
                            <Check className="w-3.5 h-3.5 stroke-[3]" />
                          </button>

                          {/* Status pill top-left (shifts right when checkbox is shown) */}
                          <div
                            className={`absolute top-2.5 flex items-center gap-1.5 px-2 py-0.5 rounded-lg bg-black/70 backdrop-blur-md text-[10px] font-medium text-slate-100 border border-white/10 transition-all ${
                              batchMode ? 'left-10' : 'left-2.5 group-hover:left-10'
                            }`}
                          >
                            <span className={`w-1.5 h-1.5 rounded-full ${statusMeta.dotClass}`} />
                            {getStatusLabel(item.status, mediaType)}
                          </div>

                          {/* Scores top-right */}
                          <div
                            className={`absolute top-2.5 right-2.5 flex flex-col items-end gap-1 transition-opacity duration-200 pointer-events-none ${
                              batchMode ? 'opacity-100' : 'group-hover:opacity-0'
                            }`}
                          >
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

                          {/* Single-card hover actions (hidden during batchMode to keep selection clean) */}
                          {!batchMode && (
                            <>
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
                            </>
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

      {/* Floating Batch Action Dock */}
      {batchMode && (
        <div className="fixed bottom-6 left-1/2 -translate-x-1/2 lg:ml-28 z-40 max-w-[92vw] px-5 py-3 rounded-2xl bg-[#131829]/95 backdrop-blur-xl border border-white/15 shadow-2xl flex flex-wrap items-center gap-3 text-xs">
          <div className="flex items-center gap-2 pr-2 border-r border-white/10">
            <span className="font-bold text-white tabular-nums">已选 {selectedIds.size} 部</span>
            <button
              type="button"
              onClick={handleSelectAllFiltered}
              className="px-2 py-1 rounded-lg bg-white/[0.08] hover:bg-white/15 text-slate-200 cursor-pointer"
            >
              {allFilteredSelected ? '全不选' : '全选'}
            </button>
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            <span className="text-slate-400 mr-0.5">批量设为：</span>
            {STATUS_OPTIONS.map((opt) => (
              <button
                key={opt.value}
                type="button"
                disabled={selectedIds.size === 0 || batchBusy}
                onClick={() => handleBatchUpdateStatus(opt.value)}
                className="px-2.5 py-1.5 rounded-lg bg-white/[0.06] hover:bg-accent hover:text-white disabled:opacity-35 text-slate-200 transition flex items-center gap-1.5 cursor-pointer"
              >
                <span className={`w-1.5 h-1.5 rounded-full ${opt.dotClass}`} />
                {getStatusLabel(opt.value, mediaType)}
              </button>
            ))}
          </div>

          <div className="flex items-center gap-2 pl-2 border-l border-white/10">
            <button
              type="button"
              disabled={selectedIds.size === 0 || batchBusy}
              onClick={() => setConfirmBatchDelete(true)}
              className="px-3 py-1.5 rounded-lg bg-rose-500/20 hover:bg-rose-500 border border-rose-500/40 disabled:opacity-35 text-rose-200 hover:text-white font-medium flex items-center gap-1 transition cursor-pointer"
            >
              <Trash2 className="w-3.5 h-3.5" />
              批量删除
            </button>
            <button
              type="button"
              onClick={handleToggleBatchMode}
              title="退出多选模式 (Esc)"
              className="p-1.5 rounded-lg bg-white/[0.07] hover:bg-white/15 text-slate-300 hover:text-white cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>
      )}

      {/* Floating Quick Back-to-Top Button */}
      <button
        type="button"
        onClick={scrollToTop}
        title="快速返回顶部"
        className={`fixed right-12 ${batchMode ? 'bottom-24' : 'bottom-20'} z-30 w-11 h-11 rounded-2xl bg-[#161c2e]/90 hover:bg-accent backdrop-blur-xl border border-white/15 text-white shadow-2xl flex items-center justify-center transition-all duration-300 cursor-pointer ${
          showBackToTop
            ? 'opacity-100 translate-y-0 pointer-events-auto'
            : 'opacity-0 translate-y-4 pointer-events-none'
        }`}
      >
        <ArrowUp className="w-5 h-5" />
      </button>

      {/* Right-Edge Interactive Fast-Scrubbing Scrollbar Rail */}
      {isScrollable && (
        <div
          onMouseEnter={() => setIsHoveringRail(true)}
          onMouseLeave={() => setIsHoveringRail(false)}
          className="fixed right-0 top-[46px] bottom-20 w-8 z-30 flex items-center justify-center select-none"
        >
          <div
            ref={railRef}
            onPointerDown={handleRailPointerDown}
            onPointerMove={handleRailPointerMove}
            onPointerUp={handleRailPointerUp}
            onPointerCancel={handleRailPointerUp}
            title="拖动滑块或点击轨道快速定位"
            className={`relative h-[88%] w-5 flex items-center justify-center cursor-ns-resize transition-opacity duration-300 ${
              showScrubber ? 'opacity-100' : 'opacity-0'
            }`}
          >
            {/* Track background */}
            <div className="w-1.5 h-full rounded-full bg-white/[0.12] relative overflow-visible">
              {/* Subtle timeline section ticks along the rail */}
              {sortMode === 'timeline' &&
                headerAnchors.length > 1 &&
                headerAnchors.slice(0, 30).map((a, idx) => {
                  const pct = Math.max(
                    0,
                    Math.min(100, ((a.top + scrollMetrics.listOffsetTop) / Math.max(1, scrollMetrics.scrollHeight)) * 100),
                  );
                  return (
                    <div
                      key={`${a.label}_${idx}`}
                      className="absolute left-1/2 -translate-x-1/2 w-1.5 h-0.5 rounded-full bg-white/30 pointer-events-none"
                      style={{ top: `${pct}%` }}
                    />
                  );
                })}

              {/* Draggable Accent Thumb */}
              <div
                className={`absolute left-1/2 -translate-x-1/2 rounded-full bg-accent shadow-accent transition-[width] duration-150 ${
                  isDraggingRail || isHoveringRail ? 'w-3 ring-2 ring-white/40' : 'w-2'
                }`}
                style={{
                  top: `${thumbTopPct}%`,
                  height: `${thumbHeightPct}%`,
                  minHeight: '36px',
                }}
              >
                {/* Live Floating Timeline / Percentage Pill beside Thumb */}
                <div
                  className={`absolute right-5 top-1/2 -translate-y-1/2 px-2.5 py-1 rounded-xl bg-[#131829]/95 backdrop-blur-xl border border-white/15 shadow-2xl whitespace-nowrap text-[11px] font-semibold text-white pointer-events-none transition-opacity duration-150 flex items-center gap-1.5 ${
                    isDraggingRail || isScrolling || isHoveringRail ? 'opacity-100' : 'opacity-0'
                  }`}
                >
                  <span className="w-1.5 h-1.5 rounded-full bg-accent" />
                  <span>{currentSectionLabel}</span>
                  {sortMode === 'timeline' && (
                    <span className="text-[10px] text-slate-400 font-normal tabular-nums">
                      {Math.round(scrollProgress * 100)}%
                    </span>
                  )}
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Single Edit Modal */}
      {editingItem && (
        <EditMediaModal
          item={editingItem}
          onClose={() => setEditingItem(null)}
          onSaved={onLibraryChanged}
        />
      )}

      {/* Single Delete Confirmation */}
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
                onClick={handleConfirmSingleDelete}
                className="px-4 py-2 rounded-xl bg-rose-500 hover:bg-rose-400 text-xs text-white font-medium cursor-pointer"
              >
                确认删除
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Batch Delete Confirmation */}
      {confirmBatchDelete && (
        <div
          onClick={() => setConfirmBatchDelete(false)}
          className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-md rounded-3xl bg-[#121624] border border-rose-500/30 p-6 space-y-4 shadow-2xl"
          >
            <h3 className="text-base font-bold text-white">确认批量移出 {selectedIds.size} 部作品？</h3>
            <p className="text-xs text-slate-300 leading-relaxed">
              即将从本地馆藏批量删除所选的 <span className="text-rose-300 font-semibold">{selectedIds.size}</span> 部{meta.label}记录及其鉴赏笔记（不会删除硬盘里的本地视频/漫画/电子书原文件）。
            </p>
            <div className="max-h-28 overflow-y-auto rounded-xl bg-black/30 p-3 space-y-1 text-[11px] text-slate-400">
              {filtered
                .filter((i) => selectedIds.has(i.id))
                .slice(0, 8)
                .map((i) => (
                  <div key={i.id} className="truncate">
                    · {i.title}
                  </div>
                ))}
              {selectedIds.size > 8 && <div>…… 以及其余 {selectedIds.size - 8} 部作品</div>}
            </div>
            <div className="flex justify-end gap-2.5 pt-2">
              <button
                type="button"
                onClick={() => setConfirmBatchDelete(false)}
                className="px-4 py-2 rounded-xl bg-white/[0.07] hover:bg-white/12 text-xs text-slate-200 cursor-pointer"
              >
                取消
              </button>
              <button
                type="button"
                disabled={batchBusy}
                onClick={handleConfirmBatchDelete}
                className="px-4 py-2 rounded-xl bg-rose-500 hover:bg-rose-400 text-xs text-white font-medium cursor-pointer"
              >
                {batchBusy ? '删除中...' : `确认删除 (${selectedIds.size})`}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
