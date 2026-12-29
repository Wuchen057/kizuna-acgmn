import React, { useEffect, useRef, useState } from 'react';
import {
  ArrowLeft,
  BookText,
  ChevronLeft,
  ChevronRight,
  Image as ImageIcon,
  List,
  Loader2,
  Quote,
  Type,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import type { MediaItem, NovelBook } from '@shared/types';

export interface NovelReaderSource {
  filePath: string;
  volumeTitle: string;
  badge?: string;
  initialChapterIndex?: number;
  initialScrollTop?: number;
}

interface NovelReaderModalProps {
  media: MediaItem;
  source: NovelReaderSource;
  onClose: () => void;
  onSavedQuote?: () => Promise<void>;
  onProgressSaved?: () => Promise<void>;
}

type ReaderTheme = 'night' | 'parchment' | 'oled' | 'mint';
type FontFamilyKey = 'sans' | 'serif' | 'kai';

const READER_THEMES: Record<
  ReaderTheme,
  { label: string; bg: string; surface: string; text: string; muted: string; swatch: string }
> = {
  night: {
    label: '夜蓝墨韵',
    bg: 'bg-[#0d111c]',
    surface: 'bg-[#131929]',
    text: 'text-slate-200',
    muted: 'text-slate-400',
    swatch: 'bg-[#131929]',
  },
  parchment: {
    label: '羊皮纸护眼',
    bg: 'bg-[#f3ead8]',
    surface: 'bg-[#faf4e8]',
    text: 'text-[#3b2f21]',
    muted: 'text-[#7c6a54]',
    swatch: 'bg-[#f3ead8]',
  },
  oled: {
    label: '纯粹暗黑',
    bg: 'bg-[#030305]',
    surface: 'bg-[#0b0c10]',
    text: 'text-zinc-300',
    muted: 'text-zinc-500',
    swatch: 'bg-black',
  },
  mint: {
    label: '淡青纸感',
    bg: 'bg-[#dde9df]',
    surface: 'bg-[#ebf3ec]',
    text: 'text-[#1e3326]',
    muted: 'text-[#4e6e58]',
    swatch: 'bg-[#cce0d0]',
  },
};

const FONT_FAMILIES: Record<FontFamilyKey, { label: string; css: string }> = {
  sans: { label: '现代黑体', css: '"PingFang SC", "Microsoft YaHei", sans-serif' },
  serif: { label: '书卷宋体', css: '"Songti SC", "SimSun", "Noto Serif SC", Georgia, serif' },
  kai: { label: '雅致楷体', css: '"Kaiti SC", "KaiTi", "STKaiti", serif' },
};

export const NovelReaderModal: React.FC<NovelReaderModalProps> = ({
  media,
  source,
  onClose,
  onSavedQuote,
  onProgressSaved,
}) => {
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const restoredScrollRef = useRef(false);

  const [book, setBook] = useState<NovelBook | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [chapterIdx, setChapterIdx] = useState(source.initialChapterIndex ?? 0);

  const [themeKey, setThemeKey] = useState<ReaderTheme>('night');
  const [fontKey, setFontKey] = useState<FontFamilyKey>('serif');
  const [fontSize, setFontSize] = useState(19);
  const [lineHeight, setLineHeight] = useState(1.9);
  const [maxWidth, setMaxWidth] = useState(760);

  const [showToc, setShowToc] = useState(false);
  const [showTypography, setShowTypography] = useState(false);
  const [showGallery, setShowGallery] = useState(false);
  const [lightboxImg, setLightboxImg] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const [ttsSpeaking, setTtsSpeaking] = useState(false);

  const theme = READER_THEMES[themeKey];

  const saveNovelResumeState = async (idxOverride?: number, scrollOverride?: number) => {
    const idx = idxOverride ?? chapterIdx;
    const chTitle = book?.chapters[idx]?.title || `第 ${idx + 1} 章`;
    await window.kizuna.savePlayState(media.id, {
      kind: 'novel',
      filePath: source.filePath,
      volumeTitle: source.volumeTitle,
      badge: source.badge,
      chapterIndex: idx,
      chapterTitle: chTitle,
      scrollTop: Math.floor(scrollOverride ?? scrollRef.current?.scrollTop ?? 0),
      updatedAt: new Date().toISOString(),
    });
  };

  const handleClose = async () => {
    window.speechSynthesis?.cancel();
    if (book) {
      await saveNovelResumeState();
      await onProgressSaved?.();
    }
    onClose();
  };

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError(null);
    restoredScrollRef.current = false;
    window.kizuna
      .loadLocalNovel(source.filePath)
      .then((parsed) => {
        if (!cancelled) {
          setBook(parsed);
          const safeIdx = Math.max(0, Math.min(source.initialChapterIndex ?? 0, Math.max(0, parsed.chapters.length - 1)));
          setChapterIdx(safeIdx);
          if ((source.initialScrollTop ?? 0) > 0) {
            setTimeout(() => {
              if (scrollRef.current && !restoredScrollRef.current) {
                scrollRef.current.scrollTop = source.initialScrollTop ?? 0;
                restoredScrollRef.current = true;
              }
            }, 120);
          } else {
            restoredScrollRef.current = true;
          }
          window.kizuna
            .savePlayState(media.id, {
              kind: 'novel',
              filePath: source.filePath,
              volumeTitle: source.volumeTitle,
              badge: source.badge,
              chapterIndex: safeIdx,
              chapterTitle: parsed.chapters[safeIdx]?.title || `第 ${safeIdx + 1} 章`,
              scrollTop: source.initialScrollTop ?? 0,
              updatedAt: new Date().toISOString(),
            })
            .catch(() => {});
        }
      })
      .catch((err) => {
        if (!cancelled) setError(err instanceof Error ? err.message : String(err));
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
      window.speechSynthesis?.cancel();
    };
  }, [source.filePath]);

  useEffect(() => {
    if (restoredScrollRef.current) {
      scrollRef.current?.scrollTo({ top: 0, behavior: 'smooth' });
      if (book) saveNovelResumeState(chapterIdx, 0).catch(() => {});
    }
    window.speechSynthesis?.cancel();
    setTtsSpeaking(false);
  }, [chapterIdx]);

  const showToastMsg = (msg: string) => {
    setToast(msg);
    setTimeout(() => setToast(null), 2800);
  };

  const totalChapters = book?.chapters.length ?? 0;
  const bookTitle = book?.title || source.volumeTitle;
  const illustrations = book?.illustrations ?? [];
  const activeChapter = book?.chapters[chapterIdx] ?? null;

  const toggleTts = () => {
    if (!window.speechSynthesis || !activeChapter) return;
    if (ttsSpeaking) {
      window.speechSynthesis.cancel();
      setTtsSpeaking(false);
      return;
    }
    const text = activeChapter.paragraphs.join('。').slice(0, 6000);
    if (!text) return;
    const utter = new SpeechSynthesisUtterance(text);
    utter.lang = 'zh-CN';
    utter.rate = 1.05;
    utter.onend = () => setTtsSpeaking(false);
    utter.onerror = () => setTtsSpeaking(false);
    window.speechSynthesis.cancel();
    window.speechSynthesis.speak(utter);
    setTtsSpeaking(true);
  };

  const handleSaveSelectionQuote = async () => {
    const selected = window.getSelection()?.toString().trim();
    const content = selected || activeChapter?.paragraphs[0]?.slice(0, 140) || '';
    if (!content) {
      showToastMsg('请先用鼠标选中想要摘录的句子');
      return;
    }
    await window.kizuna.createNote({
      mediaId: media.id,
      episodeNumber: chapterIdx + 1,
      content: `「${content}」\n—— 摘自《${bookTitle}》${activeChapter?.title ?? ''}`,
    });
    await onSavedQuote?.();
    showToastMsg('已将金句摘录到作品鉴赏笔记！');
  };

  return (
    <div className={`fixed inset-0 z-50 flex flex-col ${theme.bg} transition-colors duration-300`}>
      {/* Safe 38px Windows Titlebar Strip (no overlap with native ─ □ × buttons!) */}
      <div className="h-[38px] shrink-0 drag-region bg-[#0b0d14] border-b border-white/[0.06] flex items-center px-4 text-[11px] text-slate-400 z-30">
        <span className="truncate pr-36">Kizuna 轻小说阅读器 · {bookTitle}</span>
      </div>

      {/* Top Toolbar */}
      <header className="h-14 shrink-0 px-4 bg-[#0e111b]/95 backdrop-blur-xl border-b border-white/10 flex items-center justify-between gap-3 text-slate-100 z-20 no-drag">
        <div className="flex items-center gap-3 min-w-0">
          <button
            type="button"
            onClick={handleClose}
            className="px-3 py-1.5 rounded-xl bg-white/[0.1] hover:bg-white/20 text-xs text-white font-medium flex items-center gap-1.5 shrink-0 cursor-pointer transition"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            返回主界面
          </button>
          <div className="w-8 h-8 rounded-xl bg-amber-500/20 text-amber-300 hidden sm:flex items-center justify-center shrink-0">
            <BookText className="w-4 h-4" />
          </div>
          <div className="min-w-0">
            <div className="text-sm font-bold truncate">{bookTitle}</div>
            <div className="text-[11px] text-slate-400 truncate">
              {activeChapter ? `${activeChapter.title} (${chapterIdx + 1}/${totalChapters})` : '正在解析轻小说 EPUB...'}
              {source.badge ? ` · ${source.badge}` : ''}
            </div>
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          {illustrations.length > 0 && (
            <button
              type="button"
              onClick={() => setShowGallery((v) => !v)}
              className={`px-3 py-1.5 rounded-xl text-xs flex items-center gap-1.5 cursor-pointer transition ${
                showGallery
                  ? 'bg-accent text-white'
                  : 'bg-amber-500/20 hover:bg-amber-500/30 text-amber-200 border border-amber-400/30'
              }`}
            >
              <ImageIcon className="w-3.5 h-3.5" />
              插画画廊 ({illustrations.length})
            </button>
          )}

          <button
            type="button"
            onClick={handleSaveSelectionQuote}
            title="选中文字后点击摘录到鉴赏笔记"
            className="px-3 py-1.5 rounded-xl bg-white/[0.08] hover:bg-white/15 text-xs text-slate-200 flex items-center gap-1.5 cursor-pointer"
          >
            <Quote className="w-3.5 h-3.5" />
            摘录金句
          </button>

          <button
            type="button"
            onClick={toggleTts}
            className={`px-3 py-1.5 rounded-xl text-xs flex items-center gap-1.5 cursor-pointer transition ${
              ttsSpeaking ? 'bg-emerald-500 text-white' : 'bg-white/[0.08] hover:bg-white/15 text-slate-200'
            }`}
          >
            {ttsSpeaking ? <VolumeX className="w-3.5 h-3.5" /> : <Volume2 className="w-3.5 h-3.5" />}
            {ttsSpeaking ? '停止听书' : 'TTS 听书'}
          </button>

          <button
            type="button"
            onClick={() => setShowTypography((v) => !v)}
            className={`px-3 py-1.5 rounded-xl text-xs flex items-center gap-1.5 cursor-pointer transition ${
              showTypography ? 'bg-accent text-white' : 'bg-white/[0.08] hover:bg-white/15 text-slate-200'
            }`}
          >
            <Type className="w-3.5 h-3.5" />
            排版
          </button>

          <button
            type="button"
            onClick={() => setShowToc((v) => !v)}
            className="px-3 py-1.5 rounded-xl bg-white/[0.08] hover:bg-white/15 text-xs text-slate-200 flex items-center gap-1.5 cursor-pointer"
          >
            <List className="w-3.5 h-3.5" />
            目录 ({totalChapters})
          </button>
        </div>
      </header>

      {/* Typography Popover */}
      {showTypography && (
        <div className="absolute right-6 top-28 z-30 w-80 p-5 rounded-2xl bg-[#121624]/95 backdrop-blur-xl border border-white/15 shadow-2xl text-slate-100 space-y-4 text-xs">
          <div>
            <div className="text-slate-400 mb-2">阅读主题</div>
            <div className="grid grid-cols-2 gap-2">
              {(Object.keys(READER_THEMES) as ReaderTheme[]).map((k) => (
                <button
                  type="button"
                  key={k}
                  onClick={() => setThemeKey(k)}
                  className={`px-2.5 py-2 rounded-xl border flex items-center gap-2 cursor-pointer ${
                    themeKey === k ? 'border-indigo-400 bg-white/10' : 'border-white/10 hover:bg-white/5'
                  }`}
                >
                  <span className={`w-4 h-4 rounded-full border border-white/20 ${READER_THEMES[k].swatch}`} />
                  <span>{READER_THEMES[k].label}</span>
                </button>
              ))}
            </div>
          </div>

          <div>
            <div className="text-slate-400 mb-2">字体风格</div>
            <div className="grid grid-cols-3 gap-1.5">
              {(Object.keys(FONT_FAMILIES) as FontFamilyKey[]).map((f) => (
                <button
                  type="button"
                  key={f}
                  onClick={() => setFontKey(f)}
                  className={`py-1.5 rounded-lg cursor-pointer ${
                    fontKey === f ? 'bg-accent text-white' : 'bg-white/[0.06] text-slate-300'
                  }`}
                >
                  {FONT_FAMILIES[f].label}
                </button>
              ))}
            </div>
          </div>

          <div>
            <div className="flex justify-between text-slate-300 mb-1">
              <span>字号</span>
              <span>{fontSize}px</span>
            </div>
            <input type="range" min={14} max={28} value={fontSize} onChange={(e) => setFontSize(Number(e.target.value))} className="w-full accent-indigo-500" />
          </div>

          <div>
            <div className="flex justify-between text-slate-300 mb-1">
              <span>行距</span>
              <span>{lineHeight.toFixed(1)}</span>
            </div>
            <input type="range" min={1.4} max={2.4} step={0.1} value={lineHeight} onChange={(e) => setLineHeight(Number(e.target.value))} className="w-full accent-indigo-500" />
          </div>

          <div>
            <div className="flex justify-between text-slate-300 mb-1">
              <span>版心宽度</span>
              <span>{maxWidth}px</span>
            </div>
            <input type="range" min={560} max={980} step={20} value={maxWidth} onChange={(e) => setMaxWidth(Number(e.target.value))} className="w-full accent-indigo-500" />
          </div>
        </div>
      )}

      {toast && (
        <div className="fixed top-28 left-1/2 -translate-x-1/2 z-40 px-4 py-2 rounded-xl bg-accent text-white text-xs font-medium shadow-xl">
          {toast}
        </div>
      )}

      {/* Main Content Area */}
      <div className="flex-1 flex min-h-0 relative">
        {showToc && book && (
          <aside className="w-72 shrink-0 bg-[#101422]/95 backdrop-blur-xl border-r border-white/10 p-4 overflow-y-auto space-y-1 text-slate-100 z-20">
            <div className="flex items-center justify-between pb-2 mb-2 border-b border-white/10">
              <span className="text-xs font-semibold">章节目录 ({totalChapters})</span>
              <button type="button" onClick={() => setShowToc(false)} className="text-slate-400 hover:text-white cursor-pointer">
                <X className="w-4 h-4" />
              </button>
            </div>
            {book.chapters.map((ch, idx) => (
              <button
                type="button"
                key={ch.index}
                onClick={() => {
                  setChapterIdx(idx);
                  setShowToc(false);
                }}
                className={`w-full text-left px-3 py-2 rounded-xl text-xs transition truncate cursor-pointer ${
                  idx === chapterIdx ? 'bg-accent text-white font-medium' : 'hover:bg-white/10 text-slate-300'
                }`}
              >
                {ch.title}
              </button>
            ))}
          </aside>
        )}

        <div ref={scrollRef} className="flex-1 overflow-y-auto px-6 py-10">
          {loading ? (
            <div className="h-full flex flex-col items-center justify-center gap-3 text-slate-400">
              <Loader2 className="w-8 h-8 animate-spin text-accent" />
              <span className="text-sm">正在解析正版轻小说与彩插资源...</span>
            </div>
          ) : error ? (
            <div className="h-full flex flex-col items-center justify-center gap-2 text-rose-400">
              <div className="font-semibold">解析失败</div>
              <div className="text-xs">{error}</div>
            </div>
          ) : activeChapter ? (
            <article
              className={`mx-auto rounded-3xl px-8 sm:px-14 py-12 shadow-xl ${theme.surface} ${theme.text}`}
              style={{
                maxWidth: `${maxWidth}px`,
                fontFamily: FONT_FAMILIES[fontKey].css,
              }}
            >
              <h1 className="text-2xl font-bold mb-8 pb-4 border-b border-current/10">
                {activeChapter.title}
              </h1>

              {activeChapter.images.length > 0 && (
                <div className="my-6 space-y-4">
                  {activeChapter.images.map((imgUrl, idx) => (
                    <button
                      type="button"
                      key={`${imgUrl}_${idx}`}
                      onClick={() => setLightboxImg(imgUrl)}
                      className="block mx-auto rounded-2xl overflow-hidden shadow-lg hover:scale-[1.01] transition cursor-zoom-in"
                    >
                      <img src={imgUrl} alt="轻小说插画" className="max-h-[70vh] w-auto object-contain" />
                    </button>
                  ))}
                </div>
              )}

              <div className="space-y-4" style={{ fontSize: `${fontSize}px`, lineHeight }}>
                {activeChapter.paragraphs.map((p, idx) => (
                  <p key={idx} className="indent-[2em] tracking-wide">
                    {p}
                  </p>
                ))}
              </div>

              <div className="mt-14 pt-6 border-t border-current/10 flex items-center justify-between text-sm">
                <button
                  type="button"
                  disabled={chapterIdx <= 0}
                  onClick={() => setChapterIdx((i) => Math.max(0, i - 1))}
                  className="px-4 py-2 rounded-xl bg-current/10 hover:bg-current/15 disabled:opacity-30 flex items-center gap-1.5 cursor-pointer"
                >
                  <ChevronLeft className="w-4 h-4" />
                  上一章
                </button>
                <span className={`text-xs ${theme.muted}`}>
                  {chapterIdx + 1} / {Math.max(1, totalChapters)}
                </span>
                <button
                  type="button"
                  disabled={chapterIdx >= totalChapters - 1}
                  onClick={() => setChapterIdx((i) => i + 1)}
                  className="px-4 py-2 rounded-xl bg-accent text-white hover:brightness-110 disabled:opacity-30 flex items-center gap-1.5 cursor-pointer"
                >
                  下一章
                  <ChevronRight className="w-4 h-4" />
                </button>
              </div>
            </article>
          ) : null}
        </div>
      </div>

      {/* Exclusive Light Novel Illustration Gallery Modal */}
      {showGallery && illustrations.length > 0 && (
        <div className="fixed inset-0 z-50 bg-black/85 backdrop-blur-md flex flex-col pt-[38px]">
          <div className="flex items-center justify-between px-6 py-4 border-b border-white/10">
            <div className="text-base font-bold text-white flex items-center gap-2">
              <ImageIcon className="w-5 h-5 text-amber-300" />
              轻小说官方彩插 / 黑白插画画廊 · 共 {illustrations.length} 幅
            </div>
            <button
              type="button"
              onClick={() => setShowGallery(false)}
              className="px-3.5 py-1.5 rounded-xl bg-white/10 hover:bg-white/20 text-xs text-white cursor-pointer"
            >
              关闭画廊
            </button>
          </div>
          <div className="flex-1 overflow-y-auto p-6 grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-4">
            {illustrations.map((url, idx) => (
              <button
                type="button"
                key={`${url}_${idx}`}
                onClick={() => setLightboxImg(url)}
                className="group relative aspect-[3/4] rounded-2xl overflow-hidden bg-slate-900 border border-white/10 hover:border-amber-400/60 transition cursor-zoom-in"
              >
                <img src={url} alt={`插画 ${idx + 1}`} className="w-full h-full object-cover group-hover:scale-105 transition duration-300" />
                <div className="absolute bottom-2 right-2 px-2 py-0.5 rounded bg-black/70 text-[10px] text-slate-200">
                  #{idx + 1}
                </div>
              </button>
            ))}
          </div>
        </div>
      )}

      {lightboxImg && (
        <div
          onClick={() => setLightboxImg(null)}
          className="fixed inset-0 z-50 bg-black/92 flex items-center justify-center p-6 cursor-zoom-out"
        >
          <img src={lightboxImg} alt="高清插画" className="max-h-[92vh] max-w-[92vw] object-contain rounded-xl shadow-2xl" />
        </div>
      )}
    </div>
  );
};
