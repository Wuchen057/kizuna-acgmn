import React, { useEffect, useRef, useState } from 'react';
import {
  ArrowLeft,
  BookOpen,
  ChevronLeft,
  ChevronRight,
  Columns2,
  List,
  Loader2,
  Rows3,
  Square,
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import type { MediaItem } from '@shared/types';

export interface ComicReaderChapter {
  id: string;
  title: string;
  source: 'local' | 'online';
  localPath?: string | null;
  onlineChapterId?: string | null;
  episodeDbId?: number | null;
}

interface ComicReaderModalProps {
  media: MediaItem;
  chapters: ComicReaderChapter[];
  initialIndex: number;
  initialPage?: number;
  initialReadMode?: 'webtoon' | 'single' | 'double_rtl';
  initialScrollTop?: number;
  onClose: () => void;
  onChapterFinished?: (episodeDbId: number) => Promise<void>;
  onProgressSaved?: () => Promise<void>;
}

type ReadMode = 'webtoon' | 'single' | 'double_rtl';
type BgTone = 'black' | 'zinc' | 'warm';

const BG_TONE_CLASS: Record<BgTone, string> = {
  black: 'bg-[#050609]',
  zinc: 'bg-[#181b24]',
  warm: 'bg-[#ebe4d5]',
};

export const ComicReaderModal: React.FC<ComicReaderModalProps> = ({
  media,
  chapters,
  initialIndex,
  initialPage = 0,
  initialReadMode = 'webtoon',
  initialScrollTop = 0,
  onClose,
  onChapterFinished,
  onProgressSaved,
}) => {
  const webtoonRef = useRef<HTMLDivElement | null>(null);
  const restoredInitialRef = useRef(false);

  const [chapterIdx, setChapterIdx] = useState(initialIndex);
  const [pages, setPages] = useState<string[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [readMode, setReadMode] = useState<ReadMode>(initialReadMode);
  const [bgTone, setBgTone] = useState<BgTone>('black');
  const [dataSaver, setDataSaver] = useState(true);
  const [zoom, setZoom] = useState(100);
  const [currentPage, setCurrentPage] = useState(initialPage);
  const [showDrawer, setShowDrawer] = useState(false);
  const [failedPages, setFailedPages] = useState<Record<number, number>>({});
  const [modeToast, setModeToast] = useState<string | null>(null);

  const saveComicResumeState = async (override?: { page?: number; mode?: ReadMode; scroll?: number }) => {
    const ch = chapters[chapterIdx];
    if (!ch) return;
    await window.kizuna.savePlayState(media.id, {
      kind: 'comic',
      sourceMode: ch.source,
      chapters: chapters.slice(0, 150),
      chapterIndex: chapterIdx,
      chapterTitle: ch.title,
      pageIndex: override?.page ?? currentPage,
      scrollTop: override?.scroll ?? webtoonRef.current?.scrollTop ?? 0,
      readMode: override?.mode ?? readMode,
      updatedAt: new Date().toISOString(),
    });
  };

  const handleClose = async () => {
    await saveComicResumeState();
    await onProgressSaved?.();
    onClose();
  };

  const switchReadMode = (nextMode: ReadMode) => {
    setReadMode(nextMode);
    saveComicResumeState({ mode: nextMode }).catch(() => {});
    const labelMap: Record<ReadMode, string> = {
      webtoon: '条漫无缝下拉模式',
      double_rtl: '日漫双页模式（从右向左翻页）',
      single: '单页适应精读模式',
    };
    setModeToast(`已切换为：${labelMap[nextMode]}`);
    setTimeout(() => setModeToast(null), 2000);
  };

  const chapter = chapters[chapterIdx];

  useEffect(() => {
    if (!chapter) return;
    let cancelled = false;
    setLoading(true);
    setError(null);
    setPages([]);
    setFailedPages({});
    if (!restoredInitialRef.current && chapterIdx === initialIndex) {
      setCurrentPage(initialPage);
    } else {
      setCurrentPage(0);
    }

    const load = async () => {
      try {
        let urls: string[] = [];
        if (chapter.source === 'local' && chapter.localPath) {
          urls = await window.kizuna.loadLocalComicPages(chapter.localPath);
        } else if (chapter.source === 'online' && chapter.onlineChapterId) {
          urls = await window.kizuna.getOnlineComicPages(chapter.onlineChapterId, dataSaver);
        }
        if (!cancelled) {
          setPages(urls);
          if (urls.length === 0) setError('本话未找到可显示的图片页面。');
          else {
            const safePage = !restoredInitialRef.current && chapterIdx === initialIndex
              ? Math.min(initialPage, urls.length - 1)
              : 0;
            setCurrentPage(safePage);
            if (!restoredInitialRef.current && initialScrollTop > 0 && readMode === 'webtoon') {
              setTimeout(() => {
                if (webtoonRef.current) webtoonRef.current.scrollTop = initialScrollTop;
              }, 260);
            }
            restoredInitialRef.current = true;
            saveComicResumeState({ page: safePage }).catch(() => {});
          }
        }
      } catch (err) {
        if (!cancelled) setError(err instanceof Error ? err.message : String(err));
      } finally {
        if (!cancelled) setLoading(false);
      }
    };
    load();
    return () => {
      cancelled = true;
    };
  }, [chapter?.id, dataSaver]);

  // Preload next 3 pages in single / double mode
  useEffect(() => {
    if (readMode === 'webtoon' || pages.length === 0) return;
    for (let i = 1; i <= 3; i++) {
      const url = pages[currentPage + i];
      if (url) {
        const img = new Image();
        img.src = url;
      }
    }
    // Persist page progress
    saveComicResumeState({ page: currentPage }).catch(() => {});
    // Auto-mark watched on last page
    if (currentPage >= pages.length - 1 && chapter?.episodeDbId && onChapterFinished) {
      onChapterFinished(chapter.episodeDbId).catch(() => {});
    }
  }, [currentPage, pages, readMode, chapter?.episodeDbId]);

  const step = readMode === 'double_rtl' ? 2 : 1;

  const goNextPage = () => {
    if (currentPage + step < pages.length) {
      setCurrentPage((p) => Math.min(pages.length - 1, p + step));
    } else if (chapterIdx + 1 < chapters.length) {
      setChapterIdx((c) => c + 1);
    }
  };

  const goPrevPage = () => {
    if (currentPage - step >= 0) {
      setCurrentPage((p) => Math.max(0, p - step));
    } else if (chapterIdx > 0) {
      setChapterIdx((c) => c - 1);
    }
  };

  // Keyboard navigation
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.code === 'Escape') {
        handleClose();
        return;
      }
      if (readMode === 'webtoon') return;
      if (readMode === 'double_rtl') {
        if (e.code === 'ArrowLeft') goNextPage();
        else if (e.code === 'ArrowRight') goPrevPage();
      } else {
        if (e.code === 'ArrowRight' || e.code === 'Space') goNextPage();
        else if (e.code === 'ArrowLeft') goPrevPage();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [readMode, currentPage, pages.length, chapterIdx, chapters.length]);

  return (
    <div className={`fixed inset-0 z-50 flex flex-col select-none ${BG_TONE_CLASS[bgTone]}`}>
      {/* Safe 38px Windows Titlebar Strip (eliminates top-right overlap AND unlocks header clicks!) */}
      <div className="h-[38px] shrink-0 drag-region bg-[#0b0d14] border-b border-white/[0.06] flex items-center px-4 text-[11px] text-slate-400 z-30">
        <span className="truncate pr-36">Kizuna 漫画阅读器 · {media.title}</span>
      </div>

      {/* Top Reader Toolbar (completely below native Windows titlebar!) */}
      <header className="h-14 shrink-0 px-4 bg-[#0e111b]/95 backdrop-blur-xl border-b border-white/10 flex items-center justify-between gap-3 z-20 no-drag">
        <div className="flex items-center gap-3 min-w-0">
          <button
            type="button"
            onClick={handleClose}
            className="px-3 py-1.5 rounded-xl bg-white/[0.1] hover:bg-white/20 text-xs text-white font-medium flex items-center gap-1.5 shrink-0 cursor-pointer transition no-drag"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            返回主界面
          </button>
          <div className="w-8 h-8 rounded-xl bg-rose-500/20 text-rose-300 hidden sm:flex items-center justify-center shrink-0">
            <BookOpen className="w-4 h-4" />
          </div>
          <div className="min-w-0">
            <div className="text-sm font-bold text-white truncate">{media.title}</div>
            <div className="text-[11px] text-slate-400 truncate">
              {chapter?.title} · {pages.length > 0 ? `共 ${pages.length} 页` : '加载中'}
              {chapter?.source === 'online' ? ' · MangaDex 代理直连' : ' · 本地漫画'}
            </div>
          </div>
        </div>

        {/* Reading Mode Switcher (now 100% clickable below the 38px Windows titlebar!) */}
        <div className="flex items-center gap-1 bg-black/50 p-1 rounded-xl border border-white/15 shrink-0 no-drag">
          <button
            type="button"
            onClick={() => switchReadMode('webtoon')}
            className={`px-3 py-1.5 rounded-lg text-xs font-medium flex items-center gap-1 cursor-pointer transition no-drag ${
              readMode === 'webtoon' ? 'bg-accent text-white shadow' : 'text-slate-300 hover:bg-white/10'
            }`}
          >
            <Rows3 className="w-3.5 h-3.5" />
            条漫下拉
          </button>
          <button
            type="button"
            onClick={() => switchReadMode('double_rtl')}
            className={`px-3 py-1.5 rounded-lg text-xs font-medium flex items-center gap-1 cursor-pointer transition no-drag ${
              readMode === 'double_rtl' ? 'bg-accent text-white shadow' : 'text-slate-300 hover:bg-white/10'
            }`}
          >
            <Columns2 className="w-3.5 h-3.5" />
            日漫双页 (RTL)
          </button>
          <button
            type="button"
            onClick={() => switchReadMode('single')}
            className={`px-3 py-1.5 rounded-lg text-xs font-medium flex items-center gap-1 cursor-pointer transition no-drag ${
              readMode === 'single' ? 'bg-accent text-white shadow' : 'text-slate-300 hover:bg-white/10'
            }`}
          >
            <Square className="w-3.5 h-3.5" />
            单页精读
          </button>
        </div>

        {/* Right Controls: Quality + Zoom + Tone + Chapters */}
        <div className="flex items-center gap-2 shrink-0 no-drag">
          {chapter?.source === 'online' && (
            <button
              type="button"
              onClick={() => setDataSaver((v) => !v)}
              title="切换极速省流 / 无损原图"
              className="px-2.5 py-1.5 rounded-xl bg-white/[0.08] hover:bg-white/15 text-[11px] text-slate-200 cursor-pointer"
            >
              {dataSaver ? '极速图源' : '原图高清'}
            </button>
          )}
          <div className="hidden lg:flex items-center gap-1 bg-white/[0.06] rounded-xl px-2 py-1 text-xs text-slate-200">
            <button type="button" onClick={() => setZoom((z) => Math.max(50, z - 10))} className="p-0.5 hover:text-white cursor-pointer">
              <ZoomOut className="w-3.5 h-3.5" />
            </button>
            <span className="w-10 text-center tabular-nums">{zoom}%</span>
            <button type="button" onClick={() => setZoom((z) => Math.min(180, z + 10))} className="p-0.5 hover:text-white cursor-pointer">
              <ZoomIn className="w-3.5 h-3.5" />
            </button>
          </div>

          <div className="flex items-center gap-1 bg-white/[0.06] rounded-xl p-1">
            {([
              { id: 'black', swatch: 'bg-black' },
              { id: 'zinc', swatch: 'bg-slate-700' },
              { id: 'warm', swatch: 'bg-[#e6dcc6]' },
            ] as const).map((t) => (
              <button
                type="button"
                key={t.id}
                onClick={() => setBgTone(t.id)}
                className={`w-4 h-4 rounded-full cursor-pointer border ${t.swatch} ${
                  bgTone === t.id ? 'border-indigo-400 scale-110' : 'border-white/20'
                }`}
              />
            ))}
          </div>

          <button
            type="button"
            onClick={() => setShowDrawer((v) => !v)}
            className="px-3 py-1.5 rounded-xl bg-white/[0.08] hover:bg-white/15 text-xs text-white flex items-center gap-1.5 cursor-pointer"
          >
            <List className="w-3.5 h-3.5" />
            目录 ({chapters.length})
          </button>
        </div>
      </header>

      {modeToast && (
        <div className="fixed top-28 left-1/2 -translate-x-1/2 z-40 px-4 py-2 rounded-xl bg-accent text-white text-xs font-medium shadow-xl pointer-events-none">
          {modeToast}
        </div>
      )}

      {/* Main Reading Canvas */}
      <div className="flex-1 relative overflow-hidden flex">
        {loading ? (
          <div className="flex-1 flex flex-col items-center justify-center gap-3 text-slate-300">
            <Loader2 className="w-8 h-8 animate-spin text-accent" />
            <span className="text-sm">正在加载高清漫画页面...</span>
          </div>
        ) : error ? (
          <div className="flex-1 flex flex-col items-center justify-center gap-2 text-rose-300 px-6 text-center">
            <div className="text-base font-semibold">漫画页面加载失败</div>
            <p className="text-xs text-slate-400 max-w-md">{error}</p>
          </div>
        ) : readMode === 'webtoon' ? (
          <div ref={webtoonRef} className="flex-1 overflow-y-auto py-6 px-4">
            <div className="mx-auto flex flex-col items-center gap-1" style={{ maxWidth: `${Math.round(8.2 * zoom)}px` }}>
              {pages.map((url, idx) => {
                const retryCount = failedPages[idx] ?? 0;
                const effectiveUrl = retryCount > 0 ? `${url}&_r=${retryCount}` : url;
                return (
                  <div key={`${url}_${idx}`} className="w-full">
                    <img
                      src={effectiveUrl}
                      alt={`第 ${idx + 1} 页`}
                      loading="lazy"
                      onError={() => {
                        if (retryCount < 2) {
                          setTimeout(() => {
                            setFailedPages((prev) => ({ ...prev, [idx]: (prev[idx] ?? 0) + 1 }));
                          }, 800);
                        }
                      }}
                      className="w-full h-auto block shadow-2xl min-h-[120px] bg-black/30"
                    />
                  </div>
                );
              })}

              {/* Chapter End Navigation */}
              <div className="py-10 flex items-center gap-4">
                <button
                  disabled={chapterIdx <= 0}
                  onClick={() => setChapterIdx((i) => Math.max(0, i - 1))}
                  className="px-5 py-2.5 rounded-xl bg-white/10 hover:bg-white/20 disabled:opacity-30 text-sm text-white cursor-pointer"
                >
                  上一话
                </button>
                {chapter?.episodeDbId && onChapterFinished && (
                  <button
                    onClick={() => onChapterFinished(chapter.episodeDbId!)}
                    className="px-5 py-2.5 rounded-xl bg-emerald-500/80 hover:bg-emerald-500 text-sm text-white cursor-pointer"
                  >
                    标记本话已读
                  </button>
                )}
                <button
                  disabled={chapterIdx >= chapters.length - 1}
                  onClick={() => setChapterIdx((i) => Math.min(chapters.length - 1, i + 1))}
                  className="px-5 py-2.5 rounded-xl bg-accent hover:brightness-110 disabled:opacity-30 text-sm text-white cursor-pointer"
                >
                  下一话
                </button>
              </div>
            </div>
          </div>
        ) : (
          /* Single Page or Japanese Manga Double Page (RTL) */
          <div className="flex-1 relative flex items-center justify-center overflow-auto p-4">
            {/* Click zones for natural page flipping */}
            <button
              onClick={readMode === 'double_rtl' ? goNextPage : goPrevPage}
              className="absolute left-3 top-1/2 -translate-y-1/2 z-10 w-11 h-16 rounded-2xl bg-black/50 hover:bg-black/80 text-white flex items-center justify-center cursor-pointer"
              title={readMode === 'double_rtl' ? '下一页 (←)' : '上一页 (←)'}
            >
              <ChevronLeft className="w-6 h-6" />
            </button>

            <div className="flex items-center justify-center gap-1 h-full" style={{ transform: `scale(${zoom / 100})` }}>
              {readMode === 'double_rtl' ? (
                <>
                  {pages[currentPage + 1] && (
                    <img
                      src={pages[currentPage + 1]}
                      alt={`Page ${currentPage + 2}`}
                      className="max-h-[82vh] max-w-[46vw] object-contain shadow-2xl"
                    />
                  )}
                  {pages[currentPage] && (
                    <img
                      src={pages[currentPage]}
                      alt={`Page ${currentPage + 1}`}
                      className="max-h-[82vh] max-w-[46vw] object-contain shadow-2xl"
                    />
                  )}
                </>
              ) : (
                pages[currentPage] && (
                  <img
                    src={pages[currentPage]}
                    alt={`Page ${currentPage + 1}`}
                    className="max-h-[84vh] max-w-[90vw] object-contain shadow-2xl"
                  />
                )
              )}
            </div>

            <button
              onClick={readMode === 'double_rtl' ? goPrevPage : goNextPage}
              className="absolute right-3 top-1/2 -translate-y-1/2 z-10 w-11 h-16 rounded-2xl bg-black/50 hover:bg-black/80 text-white flex items-center justify-center cursor-pointer"
              title={readMode === 'double_rtl' ? '上一页 (→)' : '下一页 (→)'}
            >
              <ChevronRight className="w-6 h-6" />
            </button>
          </div>
        )}

        {/* Chapter TOC Drawer */}
        {showDrawer && (
          <aside className="w-72 shrink-0 bg-[#101422]/95 backdrop-blur-xl border-l border-white/10 p-4 overflow-y-auto space-y-1.5 z-20">
            <div className="flex items-center justify-between pb-2 mb-2 border-b border-white/10">
              <span className="text-xs font-semibold text-white">章节目录</span>
              <button onClick={() => setShowDrawer(false)} className="text-slate-400 hover:text-white cursor-pointer">
                <X className="w-4 h-4" />
              </button>
            </div>
            {chapters.map((ch, idx) => (
              <button
                key={ch.id}
                onClick={() => {
                  setChapterIdx(idx);
                  setShowDrawer(false);
                }}
                className={`w-full text-left px-3 py-2 rounded-xl text-xs transition cursor-pointer truncate ${
                  idx === chapterIdx ? 'bg-accent text-white font-medium' : 'bg-white/[0.04] hover:bg-white/10 text-slate-300'
                }`}
              >
                {ch.title}
              </button>
            ))}
          </aside>
        )}
      </div>

      {/* Bottom Page Slider (for Single / Double Page modes) */}
      {readMode !== 'webtoon' && pages.length > 0 && (
        <footer className="h-12 shrink-0 px-6 bg-[#0e111b]/95 border-t border-white/10 flex items-center gap-4 text-xs text-slate-300">
          <span className="tabular-nums shrink-0">
            第 {currentPage + 1}
            {readMode === 'double_rtl' && currentPage + 1 < pages.length ? `-${currentPage + 2}` : ''} / {pages.length} 页
          </span>
          <input
            type="range"
            min={0}
            max={Math.max(0, pages.length - 1)}
            value={currentPage}
            onChange={(e) => setCurrentPage(Number(e.target.value))}
            className="flex-1 accent-indigo-500 h-1 cursor-pointer"
          />
          <span className="text-[11px] text-slate-500 shrink-0">
            {readMode === 'double_rtl' ? '← 下一页 / → 上一页' : '← 上一页 / → 下一页'}
          </span>
        </footer>
      )}
    </div>
  );
};
