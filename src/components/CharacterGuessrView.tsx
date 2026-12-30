import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  BookMarked,
  Clock,
  ExternalLink,
  Eye,
  Film,
  Flag,
  Flame,
  Gamepad2,
  HelpCircle,
  Lightbulb,
  Loader2,
  RefreshCw,
  Search,
  Settings2,
  Sparkles,
  Trophy,
  User,
  X,
} from 'lucide-react';
import type {
  GuessrCellMatch,
  GuessrCharacterSearchHit,
  GuessrConfig,
  GuessrGuessFeedback,
  GuessrHintResult,
  GuessrNumericFeedback,
  GuessrPresetId,
  GuessrRoundReveal,
  GuessrWorkCharacter,
  GuessrWorkSearchHit,
} from '@shared/types';

interface GuessrLocalStats {
  played: number;
  won: number;
  streak: number;
  bestStreak: number;
}

const STATS_STORAGE_KEY = 'kizuna_guessr_stats_v1';
const CONFIG_STORAGE_KEY = 'kizuna_guessr_config_v1';

// Module-level session store so switching tabs away & back resumes your ongoing round in 0ms!
interface GuessrSessionCache {
  roundId: string | null;
  poolInfo: string;
  fallbackNotice: string | null;
  guesses: GuessrGuessFeedback[];
  status: 'playing' | 'won' | 'lost';
  reveal: GuessrRoundReveal | null;
  hintData: GuessrHintResult | null;
  unlockedTextCount: number;
  unlockedImageHint: boolean;
}

const sessionStore: GuessrSessionCache = {
  roundId: null,
  poolInfo: '',
  fallbackNotice: null,
  guesses: [],
  status: 'playing',
  reveal: null,
  hintData: null,
  unlockedTextCount: 0,
  unlockedImageHint: false,
};

const PRESETS: Array<{
  id: GuessrPresetId;
  label: string;
  desc: string;
  badge?: string;
  config: GuessrConfig;
}> = [
  {
    id: 'beginner',
    label: '入门新番',
    desc: '2021–2026 前 40 热番 · 10次 · 开启提示 & 搜作品',
    config: {
      preset: 'beginner',
      poolSource: 'bangumi',
      yearStart: 2021,
      yearEnd: 2026,
      topN: 40,
      onlyProtagonists: true,
      maxGuesses: 10,
      allowWorkSearch: true,
      textHintThresholds: [5, 3],
      imageHintThreshold: 2,
      turnTimeLimitSec: 0,
    },
  },
  {
    id: 'veteran',
    label: '冻鳗高手',
    desc: '2006–2026 前 100 热番 · 10次 · 盲猜挑战',
    config: {
      preset: 'veteran',
      poolSource: 'bangumi',
      yearStart: 2006,
      yearEnd: 2026,
      topN: 100,
      onlyProtagonists: true,
      maxGuesses: 10,
      allowWorkSearch: false,
      textHintThresholds: [],
      imageHintThreshold: null,
      turnTimeLimitSec: 0,
    },
  },
  {
    id: 'classic',
    label: '老番享受者',
    desc: '2000–2015 经典前 80 部 · 10次 · 怀旧专场',
    config: {
      preset: 'classic',
      poolSource: 'bangumi',
      yearStart: 2000,
      yearEnd: 2015,
      topN: 80,
      onlyProtagonists: true,
      maxGuesses: 10,
      allowWorkSearch: true,
      textHintThresholds: [4],
      imageHintThreshold: 2,
      turnTimeLimitSec: 0,
    },
  },
  {
    id: 'strict',
    label: '地狱严选',
    desc: '2005–2026 前 150 部 · 含配角 · 仅 7 次机会',
    config: {
      preset: 'strict',
      poolSource: 'bangumi',
      yearStart: 2005,
      yearEnd: 2026,
      topN: 150,
      onlyProtagonists: false,
      maxGuesses: 7,
      allowWorkSearch: true,
      textHintThresholds: [],
      imageHintThreshold: null,
      turnTimeLimitSec: 0,
    },
  },
  {
    id: 'my_library',
    label: '我的追番库',
    desc: 'Kizuna 专属：只抽你本地动画收藏里的角色！',
    badge: '专属',
    config: {
      preset: 'my_library',
      poolSource: 'my_library',
      yearStart: 2010,
      yearEnd: 2026,
      topN: 60,
      onlyProtagonists: true,
      maxGuesses: 10,
      allowWorkSearch: true,
      textHintThresholds: [5, 3],
      imageHintThreshold: 2,
      turnTimeLimitSec: 0,
    },
  },
];

function loadSavedStats(): GuessrLocalStats {
  try {
    const raw = localStorage.getItem(STATS_STORAGE_KEY);
    if (raw) return JSON.parse(raw) as GuessrLocalStats;
  } catch {
    // ignore
  }
  return { played: 0, won: 0, streak: 0, bestStreak: 0 };
}

function loadSavedConfig(): GuessrConfig {
  try {
    const raw = localStorage.getItem(CONFIG_STORAGE_KEY);
    if (raw) return { ...PRESETS[0].config, ...(JSON.parse(raw) as Partial<GuessrConfig>) };
  } catch {
    // ignore
  }
  return PRESETS[0].config;
}

function cellClass(match: GuessrCellMatch): string {
  if (match === 'correct') {
    return 'bg-emerald-500/22 border-emerald-400/50 text-emerald-200';
  }
  if (match === 'partial') {
    return 'bg-amber-500/20 border-amber-400/45 text-amber-200';
  }
  return 'bg-white/[0.04] border-white/[0.08] text-slate-300';
}

const DirectionArrow: React.FC<{ dir: GuessrNumericFeedback['direction'] }> = ({ dir }) => {
  if (dir === 'up') return <ArrowUp className="w-3.5 h-3.5 inline-block shrink-0" />;
  if (dir === 'down') return <ArrowDown className="w-3.5 h-3.5 inline-block shrink-0" />;
  return null;
};

/**
 * Renders the character avatar hint on an offscreen blurred <canvas> so it shows silhouette & colors
 * without leaking the image URL in the DOM!
 */
const BlurredHintCanvas: React.FC<{ dataUrl: string; blurPx?: number }> = ({ dataUrl, blurPx = 11 }) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || !dataUrl) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const img = new Image();
    img.onload = () => {
      const w = 140;
      const h = 170;
      canvas.width = w;
      canvas.height = h;
      ctx.clearRect(0, 0, w, h);
      ctx.save();
      ctx.filter = `blur(${blurPx}px) saturate(1.15)`;
      // Cover-crop
      const scale = Math.max(w / img.width, h / img.height);
      const dw = img.width * scale;
      const dh = img.height * scale;
      ctx.drawImage(img, (w - dw) / 2, (h - dh) / 2, dw, dh);
      ctx.restore();
    };
    img.src = dataUrl;
  }, [dataUrl, blurPx]);

  return (
    <div className="relative w-[140px] h-[170px] rounded-xl overflow-hidden border border-amber-400/35 bg-black/50 shrink-0 select-none">
      <canvas ref={canvasRef} className="w-full h-full block" />
      <div className="absolute inset-0 pointer-events-auto" onContextMenu={(e) => e.preventDefault()} />
      <div className="absolute bottom-1.5 inset-x-1.5 text-center text-[10px] py-0.5 rounded bg-black/65 text-amber-200 backdrop-blur-sm">
        模糊立绘线索
      </div>
    </div>
  );
};

export const CharacterGuessrView: React.FC = () => {
  const [config, setConfig] = useState<GuessrConfig>(loadSavedConfig);
  const [draftConfig, setDraftConfig] = useState<GuessrConfig>(loadSavedConfig);
  const [stats, setStats] = useState<GuessrLocalStats>(loadSavedStats);

  // Round state (hydrated from module-level sessionStore for 0ms instant tab return!)
  const [roundId, setRoundId] = useState<string | null>(sessionStore.roundId);
  const [poolInfo, setPoolInfo] = useState<string>(sessionStore.poolInfo);
  const [startingRound, setStartingRound] = useState(false);
  const [roundError, setRoundError] = useState<string | null>(null);
  const [fallbackNotice, setFallbackNotice] = useState<string | null>(sessionStore.fallbackNotice);

  const [guesses, setGuesses] = useState<GuessrGuessFeedback[]>(sessionStore.guesses);
  const [submitting, setSubmitting] = useState(false);
  const [status, setStatus] = useState<'playing' | 'won' | 'lost'>(sessionStore.status);
  const [reveal, setReveal] = useState<GuessrRoundReveal | null>(sessionStore.reveal);
  const [showRevealModal, setShowRevealModal] = useState(false);

  // Hints state
  const [hintData, setHintData] = useState<GuessrHintResult | null>(sessionStore.hintData);
  const [loadingHint, setLoadingHint] = useState(false);
  const [unlockedTextCount, setUnlockedTextCount] = useState(sessionStore.unlockedTextCount);
  const [unlockedImageHint, setUnlockedImageHint] = useState(sessionStore.unlockedImageHint);

  // Keep module-level sessionStore synchronized so tab switching never resets your game
  useEffect(() => {
    sessionStore.roundId = roundId;
    sessionStore.poolInfo = poolInfo;
    sessionStore.fallbackNotice = fallbackNotice;
    sessionStore.guesses = guesses;
    sessionStore.status = status;
    sessionStore.reveal = reveal;
    sessionStore.hintData = hintData;
    sessionStore.unlockedTextCount = unlockedTextCount;
    sessionStore.unlockedImageHint = unlockedImageHint;
  }, [roundId, poolInfo, fallbackNotice, guesses, status, reveal, hintData, unlockedTextCount, unlockedImageHint]);

  // Turn timer
  const [turnSecLeft, setTurnSecLeft] = useState<number>(0);

  // Search state (Character mode & Work mode)
  const [searchMode, setSearchMode] = useState<'character' | 'work'>('character');
  const [query, setQuery] = useState('');
  const [searching, setSearching] = useState(false);
  const [charHits, setCharHits] = useState<GuessrCharacterSearchHit[]>([]);
  const [workHits, setWorkHits] = useState<GuessrWorkSearchHit[]>([]);
  const [selectedWork, setSelectedWork] = useState<GuessrWorkSearchHit | null>(null);
  const [workChars, setWorkChars] = useState<GuessrWorkCharacter[]>([]);
  const [loadingWorkChars, setLoadingWorkChars] = useState(false);
  const [dropdownOpen, setDropdownOpen] = useState(false);

  // Modals & toast
  const [showSettings, setShowSettings] = useState(false);
  const [showHelp, setShowHelp] = useState(false);
  const [toast, setToast] = useState<string | null>(null);

  const searchBoxRef = useRef<HTMLDivElement | null>(null);
  const guessedIds = useMemo(() => new Set(guesses.map((g) => g.character.id)), [guesses]);
  const remaining = Math.max(0, config.maxGuesses - guesses.length);

  const showToast = useCallback((msg: string) => {
    setToast(msg);
    setTimeout(() => setToast(null), 3200);
  }, []);

  const persistStats = useCallback((won: boolean) => {
    setStats((prev) => {
      const next: GuessrLocalStats = {
        played: prev.played + 1,
        won: prev.won + (won ? 1 : 0),
        streak: won ? prev.streak + 1 : 0,
        bestStreak: won ? Math.max(prev.bestStreak, prev.streak + 1) : prev.bestStreak,
      };
      try {
        localStorage.setItem(STATS_STORAGE_KEY, JSON.stringify(next));
      } catch {
        // ignore
      }
      return next;
    });
  }, []);

  const startNewRound = useCallback(async (activeConfig: GuessrConfig) => {
    setStartingRound(true);
    setRoundError(null);
    setFallbackNotice(null);
    setGuesses([]);
    setStatus('playing');
    setReveal(null);
    setShowRevealModal(false);
    setHintData(null);
    setUnlockedTextCount(0);
    setUnlockedImageHint(false);
    setQuery('');
    setCharHits([]);
    setWorkHits([]);
    setSelectedWork(null);
    setWorkChars([]);
    setDropdownOpen(false);
    if (!activeConfig.allowWorkSearch) setSearchMode('character');

    try {
      const res = await window.kizuna.startGuessrRound(activeConfig);
      setRoundId(res.roundId);
      setPoolInfo(res.poolInfo);
      if (res.fallbackNotice) setFallbackNotice(res.fallbackNotice);
      setTurnSecLeft(activeConfig.turnTimeLimitSec > 0 ? activeConfig.turnTimeLimitSec : 0);
    } catch (err) {
      setRoundError(err instanceof Error ? err.message : String(err));
      setRoundId(null);
    } finally {
      setStartingRound(false);
    }
  }, []);

  // Start first round on mount ONLY if there is no active session yet
  useEffect(() => {
    if (!sessionStore.roundId) {
      startNewRound(config);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Close autocomplete dropdown on outside click
  useEffect(() => {
    const onDown = (e: MouseEvent) => {
      if (searchBoxRef.current && !searchBoxRef.current.contains(e.target as Node)) {
        setDropdownOpen(false);
      }
    };
    document.addEventListener('mousedown', onDown);
    return () => document.removeEventListener('mousedown', onDown);
  }, []);

  // Optional per-turn countdown timer
  useEffect(() => {
    if (status !== 'playing' || !roundId || config.turnTimeLimitSec <= 0 || startingRound) return;
    if (turnSecLeft <= 0) return;
    const timer = setTimeout(() => {
      setTurnSecLeft((prev) => {
        if (prev <= 1) {
          showToast('本轮思考超时！请尽快提交猜测或投降');
          return config.turnTimeLimitSec;
        }
        return prev - 1;
      });
    }, 1000);
    return () => clearTimeout(timer);
  }, [status, roundId, config.turnTimeLimitSec, startingRound, turnSecLeft, showToast]);

  // Debounced search for character or work
  useEffect(() => {
    const kw = query.trim();
    if (!kw || status !== 'playing') {
      setCharHits([]);
      setWorkHits([]);
      return;
    }
    let cancelled = false;
    const timer = setTimeout(async () => {
      setSearching(true);
      try {
        if (searchMode === 'character') {
          const hits = await window.kizuna.searchGuessrCharacters(kw);
          if (!cancelled) {
            setCharHits(hits);
            setDropdownOpen(true);
          }
        } else {
          const hits = await window.kizuna.searchGuessrWorks(kw);
          if (!cancelled) {
            setWorkHits(hits);
            setSelectedWork(null);
            setWorkChars([]);
            setDropdownOpen(true);
          }
        }
      } catch {
        // ignore transient search timeout
      } finally {
        if (!cancelled) setSearching(false);
      }
    }, 320);

    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [query, searchMode, status]);

  const fetchHints = useCallback(
    async (rId: string, needImage: boolean, count: number) => {
      setLoadingHint(true);
      try {
        const res = await window.kizuna.getGuessrHint(rId, needImage, count);
        setHintData((prev) => ({
          textHints: res.textHints,
          imageDataUrl: res.imageDataUrl || prev?.imageDataUrl || null,
        }));
      } catch {
        // ignore
      } finally {
        setLoadingHint(false);
      }
    },
    [],
  );

  // Auto-unlock hints when remaining guesses cross configured thresholds
  useEffect(() => {
    if (status !== 'playing' || !roundId || guesses.length === 0) return;
    const textReached = config.textHintThresholds.filter((t) => remaining <= t).length;
    const imageReached = config.imageHintThreshold != null && remaining <= config.imageHintThreshold;

    const nextText = Math.max(unlockedTextCount, textReached);
    const nextImage = unlockedImageHint || imageReached;

    if (nextText > unlockedTextCount || (nextImage && !unlockedImageHint)) {
      setUnlockedTextCount(nextText);
      setUnlockedImageHint(nextImage);
      fetchHints(roundId, nextImage, Math.max(1, nextText));
    }
  }, [
    remaining,
    guesses.length,
    status,
    roundId,
    config.textHintThresholds,
    config.imageHintThreshold,
    unlockedTextCount,
    unlockedImageHint,
    fetchHints,
  ]);

  const handleManualHint = async () => {
    if (!roundId || status !== 'playing' || loadingHint) return;
    const nextText = Math.min(3, unlockedTextCount + 1);
    const nextImage = unlockedImageHint || nextText >= 2;
    setUnlockedTextCount(nextText);
    setUnlockedImageHint(nextImage);
    await fetchHints(roundId, nextImage, nextText);
  };

  const handleSelectWork = async (work: GuessrWorkSearchHit) => {
    setSelectedWork(work);
    setLoadingWorkChars(true);
    try {
      const chars = await window.kizuna.getGuessrWorkCharacters(work.id);
      setWorkChars(chars);
    } catch (err) {
      showToast(`拉取作品角色失败：${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setLoadingWorkChars(false);
    }
  };

  const handleSubmitCharacter = async (characterId: number) => {
    if (!roundId || status !== 'playing' || submitting) return;
    if (guessedIds.has(characterId)) {
      showToast('这个角色你已经猜过啦，换一个试试！');
      return;
    }

    setSubmitting(true);
    setDropdownOpen(false);
    try {
      const feedback = await window.kizuna.submitGuessrGuess(roundId, characterId);
      const nextGuesses = [feedback, ...guesses];
      setGuesses(nextGuesses);
      setQuery('');
      setSelectedWork(null);
      setWorkChars([]);
      if (config.turnTimeLimitSec > 0) setTurnSecLeft(config.turnTimeLimitSec);

      if (feedback.isTarget) {
        setStatus('won');
        persistStats(true);
        const rev = await window.kizuna.revealGuessrRound(roundId);
        setReveal(rev);
        setShowRevealModal(true);
      } else if (nextGuesses.length >= config.maxGuesses) {
        setStatus('lost');
        persistStats(false);
        const rev = await window.kizuna.revealGuessrRound(roundId);
        setReveal(rev);
        setShowRevealModal(true);
      }
    } catch (err) {
      showToast(err instanceof Error ? err.message : String(err));
    } finally {
      setSubmitting(false);
    }
  };

  const handleSurrender = async () => {
    if (!roundId || status !== 'playing') return;
    setStatus('lost');
    persistStats(false);
    try {
      const rev = await window.kizuna.revealGuessrRound(roundId);
      setReveal(rev);
      setShowRevealModal(true);
    } catch (err) {
      showToast(err instanceof Error ? err.message : String(err));
    }
  };

  const handleSelectPreset = (presetId: GuessrPresetId) => {
    const found = PRESETS.find((p) => p.id === presetId);
    if (!found) return;
    setConfig(found.config);
    setDraftConfig(found.config);
    try {
      localStorage.setItem(CONFIG_STORAGE_KEY, JSON.stringify(found.config));
    } catch {
      // ignore
    }
    startNewRound(found.config);
  };

  const handleSaveCustomConfig = () => {
    const normalized: GuessrConfig = {
      ...draftConfig,
      yearStart: Math.max(1970, Math.min(draftConfig.yearStart, draftConfig.yearEnd)),
      yearEnd: Math.max(draftConfig.yearStart, Math.min(2026, draftConfig.yearEnd)),
      topN: Math.max(10, Math.min(200, draftConfig.topN)),
      maxGuesses: Math.max(3, Math.min(15, draftConfig.maxGuesses)),
    };
    setConfig(normalized);
    setDraftConfig(normalized);
    setShowSettings(false);
    try {
      localStorage.setItem(CONFIG_STORAGE_KEY, JSON.stringify(normalized));
    } catch {
      // ignore
    }
    startNewRound(normalized);
  };

  const winRate = stats.played > 0 ? Math.round((stats.won / stats.played) * 100) : 0;

  return (
    <div className="max-w-7xl mx-auto px-6 lg:px-8 py-6 space-y-5 pb-20">
      {/* Toast Notification */}
      {toast && (
        <div className="fixed top-14 left-1/2 -translate-x-1/2 z-50 px-4 py-2 rounded-xl bg-accent text-white text-xs font-medium shadow-2xl">
          {toast}
        </div>
      )}

      {/* Top Hero Header */}
      <div className="p-5 rounded-3xl bg-[#131724]/82 backdrop-blur-xl border border-white/[0.08] flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-4 min-w-0">
          <div className="w-12 h-12 rounded-2xl bg-accent/20 border border-accent/40 flex items-center justify-center shrink-0">
            <Gamepad2 className="w-6 h-6 text-accent" />
          </div>
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2.5">
              <h1 className="text-xl font-bold text-white tracking-tight">角色猜猜</h1>
              <span className="text-[11px] px-2.5 py-0.5 rounded-full bg-accent/20 border border-accent/35 text-white font-medium">
                单人推理模式
              </span>
              {poolInfo && (
                <span className="text-[11px] px-2.5 py-0.5 rounded-full bg-white/[0.06] text-slate-300 truncate max-w-md">
                  题库：{poolInfo}
                </span>
              )}
            </div>
            <p className="text-xs text-slate-400 mt-1">
              灵感来自「二刺猿笑传之猜猜呗」· 根据每次猜测的性别、热度、登场年份、作品标签、CV 与共同出演逐步锁定神秘角色
            </p>
          </div>
        </div>

        {/* Right Controls & Personal Stats */}
        <div className="flex flex-wrap items-center gap-2.5">
          {/* Compact Stats Pill */}
          <div className="px-3.5 py-1.5 rounded-xl bg-black/30 border border-white/[0.07] flex items-center gap-3 text-xs">
            <span className="flex items-center gap-1 text-amber-300 font-semibold" title="当前连胜 / 最高连胜">
              <Flame className="w-3.5 h-3.5" />
              {stats.streak}连胜
            </span>
            <span className="text-slate-600">|</span>
            <span className="text-slate-300 tabular-nums" title="总胜率">
              胜率 <b className="text-white">{winRate}%</b> ({stats.won}/{stats.played})
            </span>
          </div>

          <button
            type="button"
            onClick={() => setShowHelp(true)}
            className="px-3 py-2 rounded-xl bg-white/[0.06] hover:bg-white/12 border border-white/10 text-xs text-slate-200 flex items-center gap-1.5 cursor-pointer transition"
          >
            <HelpCircle className="w-3.5 h-3.5 text-sky-300" />
            规则
          </button>

          <button
            type="button"
            onClick={() => {
              setDraftConfig(config);
              setShowSettings(true);
            }}
            className="px-3 py-2 rounded-xl bg-white/[0.06] hover:bg-white/12 border border-white/10 text-xs text-slate-200 flex items-center gap-1.5 cursor-pointer transition"
          >
            <Settings2 className="w-3.5 h-3.5 text-accent" />
            难度与题库
          </button>

          {status === 'playing' && roundId ? (
            <button
              type="button"
              onClick={handleSurrender}
              className="px-3 py-2 rounded-xl bg-rose-500/15 hover:bg-rose-500/25 border border-rose-400/35 text-xs text-rose-200 flex items-center gap-1.5 cursor-pointer transition"
            >
              <Flag className="w-3.5 h-3.5" />
              投降看答案
            </button>
          ) : (
            <button
              type="button"
              onClick={() => startNewRound(config)}
              disabled={startingRound}
              className="px-4 py-2 rounded-xl bg-accent hover:brightness-110 text-xs text-white font-semibold flex items-center gap-1.5 cursor-pointer transition shadow-accent"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${startingRound ? 'animate-spin' : ''}`} />
              再来一局
            </button>
          )}
        </div>
      </div>

      {/* Quick Difficulty Presets Strip */}
      <div className="flex flex-wrap items-center gap-2">
        {PRESETS.map((p) => {
          const active = config.preset === p.id;
          return (
            <button
              key={p.id}
              type="button"
              disabled={startingRound}
              onClick={() => handleSelectPreset(p.id)}
              title={p.desc}
              className={`px-3.5 py-2 rounded-xl text-xs font-medium flex items-center gap-1.5 border transition cursor-pointer ${
                active
                  ? 'bg-accent/25 border-accent/60 text-white shadow-sm'
                  : 'bg-[#131724]/75 border-white/[0.07] text-slate-300 hover:bg-white/[0.08] hover:text-white'
              }`}
            >
              {p.id === 'my_library' && <BookMarked className="w-3.5 h-3.5 text-amber-300" />}
              <span>{p.label}</span>
              {p.badge && (
                <span className="text-[10px] px-1.5 py-0.2 rounded bg-amber-400/20 text-amber-200 font-semibold">
                  {p.badge}
                </span>
              )}
            </button>
          );
        })}
      </div>

      {fallbackNotice && (
        <div className="px-4 py-2.5 rounded-2xl bg-amber-500/12 border border-amber-400/30 text-xs text-amber-200">
          {fallbackNotice}
        </div>
      )}

      {/* Round Init Error or Loading Banner */}
      {startingRound ? (
        <div className="p-14 rounded-3xl bg-[#131724]/78 border border-white/[0.07] flex flex-col items-center justify-center gap-3">
          <Loader2 className="w-7 h-7 animate-spin text-accent" />
          <div className="text-sm font-medium text-slate-200">正在从 Bangumi 题库随机抽取神秘动画角色...</div>
          <div className="text-xs text-slate-500">同时预载声优、作品年份与题材标签数据</div>
        </div>
      ) : roundError ? (
        <div className="p-10 rounded-3xl bg-rose-500/10 border border-rose-400/30 text-center space-y-3">
          <div className="text-sm font-semibold text-rose-200">开局失败：{roundError}</div>
          <button
            type="button"
            onClick={() => startNewRound(config)}
            className="px-4 py-2 rounded-xl bg-accent hover:brightness-110 text-white text-xs font-medium cursor-pointer"
          >
            点击重试抽题
          </button>
        </div>
      ) : (
        <>
          {/* Search & Guess Input Card */}
          <div className="relative z-30 p-5 rounded-3xl bg-[#131724]/82 backdrop-blur-xl border border-white/[0.08] space-y-3.5">
            <div className="flex flex-wrap items-center justify-between gap-3">
              {/* Search Mode Switcher */}
              <div className="flex items-center gap-1.5 bg-black/35 p-1 rounded-xl border border-white/[0.07]">
                <button
                  type="button"
                  onClick={() => {
                    setSearchMode('character');
                    setSelectedWork(null);
                    setWorkChars([]);
                  }}
                  className={`px-3 py-1.5 rounded-lg text-xs font-medium flex items-center gap-1.5 cursor-pointer transition ${
                    searchMode === 'character' ? 'bg-accent text-white' : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  <User className="w-3.5 h-3.5" />
                  搜角色名
                </button>
                <button
                  type="button"
                  disabled={!config.allowWorkSearch}
                  onClick={() => setSearchMode('work')}
                  title={config.allowWorkSearch ? '按动画名搜索并挑选角色' : '当前难度已关闭「搜作品」辅助'}
                  className={`px-3 py-1.5 rounded-lg text-xs font-medium flex items-center gap-1.5 transition ${
                    !config.allowWorkSearch
                      ? 'text-slate-600 cursor-not-allowed'
                      : searchMode === 'work'
                        ? 'bg-accent text-white cursor-pointer'
                        : 'text-slate-400 hover:text-slate-200 cursor-pointer'
                  }`}
                >
                  <Film className="w-3.5 h-3.5" />
                  搜作品选角色
                </button>
              </div>

              {/* Remaining Guesses + Optional Timer + Hint Trigger */}
              <div className="flex flex-wrap items-center gap-2.5 text-xs">
                {config.turnTimeLimitSec > 0 && status === 'playing' && (
                  <div
                    className={`px-3 py-1.5 rounded-xl border flex items-center gap-1.5 tabular-nums font-semibold ${
                      turnSecLeft <= 10
                        ? 'bg-rose-500/20 border-rose-400/45 text-rose-200 animate-pulse'
                        : 'bg-white/[0.05] border-white/10 text-slate-200'
                    }`}
                  >
                    <Clock className="w-3.5 h-3.5" />
                    {turnSecLeft}s
                  </div>
                )}

                <div
                  className={`px-3.5 py-1.5 rounded-xl border font-semibold tabular-nums ${
                    remaining <= 2 && status === 'playing'
                      ? 'bg-rose-500/20 border-rose-400/45 text-rose-200'
                      : 'bg-white/[0.06] border-white/10 text-white'
                  }`}
                >
                  剩余次数：<span className="text-accent">{remaining}</span> / {config.maxGuesses}
                </div>

                {status === 'playing' && (
                  <button
                    type="button"
                    disabled={loadingHint}
                    onClick={handleManualHint}
                    className="px-3 py-1.5 rounded-xl bg-amber-500/15 hover:bg-amber-500/25 border border-amber-400/35 text-amber-200 flex items-center gap-1.5 cursor-pointer transition"
                  >
                    {loadingHint ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Lightbulb className="w-3.5 h-3.5" />}
                    {unlockedTextCount === 0 ? '获取线索提示' : '再看一条提示'}
                  </button>
                )}

                {status !== 'playing' && reveal && (
                  <button
                    type="button"
                    onClick={() => setShowRevealModal(true)}
                    className="px-3.5 py-1.5 rounded-xl bg-emerald-500/20 hover:bg-emerald-500/30 border border-emerald-400/40 text-emerald-200 font-medium flex items-center gap-1.5 cursor-pointer transition"
                  >
                    <Eye className="w-3.5 h-3.5" />
                    查看答案详情
                  </button>
                )}
              </div>
            </div>

            {/* Search Box + Dropdown */}
            <div ref={searchBoxRef} className="relative">
              <div className="relative flex items-center">
                <Search className="w-4 h-4 text-slate-400 absolute left-4 pointer-events-none" />
                <input
                  disabled={status !== 'playing' || submitting}
                  value={query}
                  onFocus={() => {
                    if (charHits.length > 0 || workHits.length > 0) setDropdownOpen(true);
                  }}
                  onChange={(e) => setQuery(e.target.value)}
                  placeholder={
                    status !== 'playing'
                      ? '本局已结束，点击右上角「再来一局」开启下一轮挑战'
                      : searchMode === 'character'
                        ? '输入角色中文名或日文名开始猜测（如：芙莉莲、后藤一里、御坂美琴、鲁路修）...'
                        : '输入动画作品名，然后从该作品角色列表点选提交（如：孤独摇滚、葬送的芙莉莲）...'
                  }
                  className="w-full pl-11 pr-24 py-3 rounded-2xl bg-black/45 border border-white/12 focus:border-accent focus:outline-none text-sm text-white placeholder:text-slate-500 disabled:opacity-55 transition"
                />
                {(searching || submitting) && (
                  <div className="absolute right-4 flex items-center gap-1.5 text-xs text-accent">
                    <Loader2 className="w-4 h-4 animate-spin" />
                    <span>{submitting ? '比对中...' : '搜索中...'}</span>
                  </div>
                )}
              </div>

              {/* Autocomplete Dropdown: Character Mode */}
              {dropdownOpen && searchMode === 'character' && charHits.length > 0 && status === 'playing' && (
                <div className="absolute left-0 right-0 top-full mt-2 z-40 rounded-2xl bg-[#111524]/98 backdrop-blur-xl border border-white/15 shadow-2xl max-h-80 overflow-y-auto divide-y divide-white/[0.06]">
                  {charHits.map((c) => {
                    const already = guessedIds.has(c.id);
                    return (
                      <button
                        key={c.id}
                        type="button"
                        disabled={already || submitting}
                        onClick={() => handleSubmitCharacter(c.id)}
                        className={`w-full px-4 py-2.5 flex items-center justify-between gap-3 text-left transition ${
                          already
                            ? 'opacity-45 cursor-not-allowed'
                            : 'hover:bg-accent/20 cursor-pointer'
                        }`}
                      >
                        <div className="flex items-center gap-3 min-w-0">
                          <div className="w-10 h-10 rounded-xl overflow-hidden bg-slate-800 shrink-0">
                            {c.avatar ? (
                              <img src={c.avatar} alt={c.nameCn} className="w-full h-full object-cover object-top" />
                            ) : (
                              <div className="w-full h-full flex items-center justify-center text-[10px] text-slate-500">
                                无图
                              </div>
                            )}
                          </div>
                          <div className="min-w-0">
                            <div className="text-sm font-semibold text-white truncate">{c.nameCn}</div>
                            {c.name !== c.nameCn && (
                              <div className="text-xs text-slate-400 truncate">{c.name}</div>
                            )}
                          </div>
                        </div>
                        <div className="flex items-center gap-2 shrink-0 text-[11px]">
                          {c.gender !== '未知' && (
                            <span className="px-2 py-0.5 rounded bg-white/[0.07] text-slate-300">{c.gender}</span>
                          )}
                          <span className="text-slate-400 tabular-nums">♥ {c.collects}</span>
                          <span className="px-2 py-0.5 rounded-lg bg-accent/25 text-white font-medium">
                            {already ? '已猜过' : '猜 TA'}
                          </span>
                        </div>
                      </button>
                    );
                  })}
                </div>
              )}

              {/* Autocomplete Dropdown: Work Mode */}
              {dropdownOpen && searchMode === 'work' && status === 'playing' && (workHits.length > 0 || selectedWork) && (
                <div className="absolute left-0 right-0 top-full mt-2 z-40 rounded-2xl bg-[#111524]/98 backdrop-blur-xl border border-white/15 shadow-2xl max-h-96 overflow-y-auto p-3">
                  {selectedWork ? (
                    <div className="space-y-3">
                      <div className="flex items-center justify-between pb-2 border-b border-white/10">
                        <div className="text-xs font-semibold text-white truncate">
                          「{selectedWork.nameCn}」登场角色（点击提交猜测）
                        </div>
                        <button
                          type="button"
                          onClick={() => {
                            setSelectedWork(null);
                            setWorkChars([]);
                          }}
                          className="text-xs text-accent hover:underline cursor-pointer shrink-0"
                        >
                          ← 返回作品列表
                        </button>
                      </div>
                      {loadingWorkChars ? (
                        <div className="py-8 flex items-center justify-center gap-2 text-xs text-slate-400">
                          <Loader2 className="w-4 h-4 animate-spin text-accent" />
                          正在加载作品角色列表...
                        </div>
                      ) : (
                        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
                          {workChars.map((ch) => {
                            const already = guessedIds.has(ch.id);
                            return (
                              <button
                                key={ch.id}
                                type="button"
                                disabled={already || submitting}
                                onClick={() => handleSubmitCharacter(ch.id)}
                                className={`p-2 rounded-xl border text-left flex items-center gap-2.5 transition ${
                                  already
                                    ? 'opacity-45 border-white/5 cursor-not-allowed'
                                    : 'bg-white/[0.04] hover:bg-accent/20 border-white/10 cursor-pointer'
                                }`}
                              >
                                <div className="w-10 h-10 rounded-lg overflow-hidden bg-slate-800 shrink-0">
                                  {ch.avatar && (
                                    <img src={ch.avatar} alt={ch.nameCn} className="w-full h-full object-cover object-top" />
                                  )}
                                </div>
                                <div className="min-w-0 flex-1">
                                  <div className="text-xs font-semibold text-white truncate">{ch.nameCn}</div>
                                  <div className="text-[10px] text-slate-400 truncate">
                                    {ch.relation || '角色'} {already ? '· 已猜过' : ''}
                                  </div>
                                </div>
                              </button>
                            );
                          })}
                        </div>
                      )}
                    </div>
                  ) : (
                    <div className="space-y-1">
                      {workHits.map((w) => (
                        <button
                          key={w.id}
                          type="button"
                          onClick={() => handleSelectWork(w)}
                          className="w-full p-2 rounded-xl hover:bg-white/[0.08] flex items-center justify-between gap-3 text-left cursor-pointer transition"
                        >
                          <div className="flex items-center gap-3 min-w-0">
                            <div className="w-9 h-12 rounded-lg overflow-hidden bg-slate-800 shrink-0">
                              {w.cover && <img src={w.cover} alt={w.nameCn} className="w-full h-full object-cover" />}
                            </div>
                            <div className="min-w-0">
                              <div className="text-xs font-semibold text-white truncate">{w.nameCn}</div>
                              <div className="text-[11px] text-slate-400 truncate">
                                {w.date || '未知年份'} {w.score ? `· Bangumi ★ ${w.score.toFixed(1)}` : ''}
                              </div>
                            </div>
                          </div>
                          <span className="text-xs text-accent shrink-0">选角色 →</span>
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              )}
            </div>
          </div>

          {/* Unlocked Hints Panel (Text + Blurred Canvas Portrait) */}
          {hintData && (hintData.textHints.length > 0 || hintData.imageDataUrl) && (
            <div className="relative z-10 p-4 rounded-2xl bg-amber-500/[0.08] border border-amber-400/30 flex flex-wrap sm:flex-nowrap items-start gap-4">
              <div className="flex-1 min-w-0 space-y-2">
                <div className="text-xs font-bold text-amber-200 flex items-center gap-1.5">
                  <Sparkles className="w-4 h-4 text-amber-300" />
                  已解锁线索提示
                </div>
                <div className="space-y-1.5">
                  {hintData.textHints.map((h, i) => (
                    <div
                      key={i}
                      className="text-xs text-amber-50/90 bg-black/30 px-3 py-2 rounded-xl border border-amber-400/20 leading-relaxed"
                    >
                      <span className="text-amber-300 font-bold mr-1.5">提示 {i + 1}:</span>
                      {h}
                    </div>
                  ))}
                </div>
              </div>
              {unlockedImageHint && hintData.imageDataUrl && <BlurredHintCanvas dataUrl={hintData.imageDataUrl} />}
            </div>
          )}

          {/* Legend Strip */}
          <div className="flex flex-wrap items-center justify-between gap-2 px-1 text-[11px] text-slate-400">
            <div className="flex flex-wrap items-center gap-3">
              <span className="inline-flex items-center gap-1.5">
                <span className="w-2.5 h-2.5 rounded-sm bg-emerald-400/75" /> 命中 / 极接近
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="w-2.5 h-2.5 rounded-sm bg-amber-400/75" /> 较为接近
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="w-2.5 h-2.5 rounded-sm bg-white/15" /> 差距较大
              </span>
              <span>· ↑ 目标数值更高 · ↓ 目标数值更低</span>
            </div>
            <div>已提交 {guesses.length} 次猜测</div>
          </div>

          {/* 7-Column Deduction Comparison Table */}
          <div className="relative z-10 rounded-3xl bg-[#131724]/82 backdrop-blur-xl border border-white/[0.08] overflow-hidden">
            {guesses.length === 0 ? (
              <div className="p-14 text-center space-y-2">
                <div className="text-sm font-medium text-slate-200">神秘角色已就位，开始你的第一次推理吧！</div>
                <div className="text-xs text-slate-400">
                  在上方输入任意动画角色（如「芙莉莲」「御坂美琴」「后藤一里」），系统会实时对比 TA 与答案的 7 项维度线索。
                </div>
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse min-w-[860px]">
                  <thead>
                    <tr className="border-b border-white/[0.08] bg-black/30 text-[11px] font-semibold text-slate-400 uppercase tracking-wider">
                      <th className="py-3 px-4 w-52">角色</th>
                      <th className="py-3 px-2.5 text-center w-16">性别</th>
                      <th className="py-3 px-2.5 text-center w-24" title="Bangumi 角色收藏数，越高代表人气越高">
                        热度 (收藏)
                      </th>
                      <th className="py-3 px-2.5 text-center w-28">作品数 / 最高分</th>
                      <th className="py-3 px-2.5 text-center w-28">最晚 / 最早登场</th>
                      <th className="py-3 px-3">标签 & 声优 (CV)</th>
                      <th className="py-3 px-3 w-44">共同出演</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-white/[0.06]">
                    {guesses.map((g, idx) => (
                      <tr
                        key={`${g.character.id}_${idx}`}
                        className={`transition ${g.isTarget ? 'bg-emerald-500/[0.08]' : 'hover:bg-white/[0.02]'}`}
                      >
                        {/* 1. Avatar + Name */}
                        <td className="py-3 px-4">
                          <div
                            className={`flex items-center gap-3 p-1.5 rounded-xl border ${
                              g.isTarget
                                ? 'bg-emerald-500/20 border-emerald-400/50'
                                : 'bg-white/[0.02] border-transparent'
                            }`}
                          >
                            <div className="w-11 h-11 rounded-xl overflow-hidden bg-slate-800 shrink-0">
                              {g.character.avatar ? (
                                <img
                                  src={g.character.avatar}
                                  alt={g.character.nameCn}
                                  className="w-full h-full object-cover object-top"
                                />
                              ) : (
                                <div className="w-full h-full flex items-center justify-center text-[10px] text-slate-500">
                                  无图
                                </div>
                              )}
                            </div>
                            <div className="min-w-0">
                              <div className="text-xs font-bold text-white truncate">{g.character.nameCn}</div>
                              {g.character.name !== g.character.nameCn && (
                                <div className="text-[10px] text-slate-400 truncate mt-0.5">{g.character.name}</div>
                              )}
                            </div>
                          </div>
                        </td>

                        {/* 2. Gender */}
                        <td className="py-3 px-2.5 text-center">
                          <div
                            className={`py-2 px-2 rounded-xl border text-xs font-bold ${cellClass(g.genderMatch)}`}
                          >
                            {g.character.gender === 'female'
                              ? '♀ 女'
                              : g.character.gender === 'male'
                                ? '♂ 男'
                                : '未知'}
                          </div>
                        </td>

                        {/* 3. Popularity (Bangumi Collects) */}
                        <td className="py-3 px-2.5 text-center">
                          <div
                            className={`py-2 px-2 rounded-xl border text-xs font-bold tabular-nums flex items-center justify-center gap-1 ${cellClass(
                              g.popularity.match,
                            )}`}
                          >
                            <span>{g.popularity.value ?? '-'}</span>
                            <DirectionArrow dir={g.popularity.direction} />
                          </div>
                        </td>

                        {/* 4. Anime Count / Max Score */}
                        <td className="py-3 px-2.5">
                          <div className="space-y-1.5">
                            <div
                              className={`py-1 px-2 rounded-lg border text-[11px] font-bold tabular-nums flex items-center justify-center gap-1 ${cellClass(
                                g.animeCount.match,
                              )}`}
                              title="参演动画数量"
                            >
                              <span>{g.animeCount.value ?? '-'}部</span>
                              <DirectionArrow dir={g.animeCount.direction} />
                            </div>
                            <div
                              className={`py-1 px-2 rounded-lg border text-[11px] font-bold tabular-nums flex items-center justify-center gap-1 ${cellClass(
                                g.maxScore.match,
                              )}`}
                              title="参演动画 Bangumi 最高分"
                            >
                              <span>★ {g.maxScore.value != null ? g.maxScore.value.toFixed(1) : '-'}</span>
                              <DirectionArrow dir={g.maxScore.direction} />
                            </div>
                          </div>
                        </td>

                        {/* 5. Latest / Earliest Appearance Year */}
                        <td className="py-3 px-2.5">
                          <div className="space-y-1.5">
                            <div
                              className={`py-1 px-2 rounded-lg border text-[11px] font-bold tabular-nums flex items-center justify-center gap-1 ${cellClass(
                                g.latestYear.match,
                              )}`}
                              title="最晚登场动画年份"
                            >
                              <span>{g.latestYear.value ?? '-'}</span>
                              <DirectionArrow dir={g.latestYear.direction} />
                            </div>
                            <div
                              className={`py-1 px-2 rounded-lg border text-[11px] font-bold tabular-nums flex items-center justify-center gap-1 ${cellClass(
                                g.earliestYear.match,
                              )}`}
                              title="最早登场动画年份"
                            >
                              <span>{g.earliestYear.value ?? '-'}</span>
                              <DirectionArrow dir={g.earliestYear.direction} />
                            </div>
                          </div>
                        </td>

                        {/* 6. Tags & CVs */}
                        <td className="py-3 px-3">
                          <div className="flex flex-wrap gap-1.5">
                            {g.tags.length === 0 ? (
                              <span className="text-[11px] text-slate-500">暂无标签</span>
                            ) : (
                              g.tags.map((t, tIdx) => (
                                <span
                                  key={`${t.text}_${tIdx}`}
                                  className={`px-2 py-0.5 rounded-lg text-[11px] border ${
                                    t.matched
                                      ? 'bg-emerald-500/25 border-emerald-400/55 text-emerald-100 font-semibold'
                                      : t.kind === 'cv'
                                        ? 'bg-indigo-500/10 border-indigo-400/20 text-indigo-200/80'
                                        : 'bg-white/[0.04] border-white/[0.08] text-slate-300'
                                  }`}
                                >
                                  {t.text}
                                </span>
                              ))
                            )}
                          </div>
                        </td>

                        {/* 7. Shared Works */}
                        <td className="py-3 px-3">
                          {g.sharedWorks.length > 0 ? (
                            <div
                              title={g.sharedWorks.join(' / ')}
                              className="px-2.5 py-1.5 rounded-xl bg-emerald-500/22 border border-emerald-400/50 text-emerald-100 text-[11px] font-semibold"
                            >
                              <div className="line-clamp-2">{g.sharedWorks[0]}</div>
                              {g.sharedWorks.length > 1 && (
                                <div className="text-[10px] text-emerald-300 mt-0.5">
                                  +{g.sharedWorks.length - 1} 部共同出演
                                </div>
                              )}
                            </div>
                          ) : (
                            <span className="text-[11px] text-slate-600">—</span>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </>
      )}

      {/* ==================== MODAL: WIN / SURRENDER REVEAL ==================== */}
      {showRevealModal && reveal && (
        <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-md flex items-center justify-center p-4">
          <div className="w-full max-w-xl rounded-3xl bg-[#131724] border border-white/15 shadow-2xl overflow-hidden">
            <div
              className={`px-6 py-4 border-b border-white/10 flex items-center justify-between ${
                status === 'won'
                  ? 'bg-gradient-to-r from-emerald-500/20 to-cyan-500/15'
                  : 'bg-gradient-to-r from-rose-500/20 to-amber-500/10'
              }`}
            >
              <div className="flex items-center gap-2.5">
                {status === 'won' ? (
                  <Trophy className="w-5 h-5 text-amber-300" />
                ) : (
                  <Flag className="w-5 h-5 text-rose-300" />
                )}
                <h2 className="text-base font-bold text-white">
                  {status === 'won'
                    ? `给你猜对了，有点东西！（共猜 ${guesses.length} 次）`
                    : '已经结束咧！揭晓本局神秘角色'}
                </h2>
              </div>
              <button
                type="button"
                onClick={() => setShowRevealModal(false)}
                className="text-slate-400 hover:text-white cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="p-6 space-y-4 max-h-[75vh] overflow-y-auto">
              <div className="flex gap-4">
                <div className="w-28 h-38 rounded-2xl overflow-hidden bg-slate-800 border border-white/10 shrink-0">
                  {reveal.target.avatar && (
                    <img
                      src={reveal.target.avatar}
                      alt={reveal.target.nameCn}
                      className="w-full h-full object-cover object-top"
                    />
                  )}
                </div>
                <div className="flex-1 min-w-0 space-y-2">
                  <div>
                    <div className="text-xl font-bold text-white">{reveal.target.nameCn}</div>
                    {reveal.target.name !== reveal.target.nameCn && (
                      <div className="text-xs text-slate-400 mt-0.5">{reveal.target.name}</div>
                    )}
                  </div>
                  <div className="flex flex-wrap gap-1.5 text-[11px]">
                    <span className="px-2 py-0.5 rounded-lg bg-white/[0.08] text-slate-200">
                      性别：{reveal.target.genderLabel}
                    </span>
                    <span className="px-2 py-0.5 rounded-lg bg-white/[0.08] text-slate-200">
                      收藏热度：{reveal.target.collects}
                    </span>
                    {reveal.target.cvs.length > 0 && (
                      <span className="px-2 py-0.5 rounded-lg bg-accent/25 text-white">
                        CV：{reveal.target.cvs.join(' / ')}
                      </span>
                    )}
                  </div>
                  {reveal.target.tags.length > 0 && (
                    <div className="flex flex-wrap gap-1.5 pt-1">
                      {reveal.target.tags.map((t) => (
                        <span
                          key={t}
                          className="px-2 py-0.5 rounded-md bg-white/[0.05] border border-white/10 text-[11px] text-slate-300"
                        >
                          {t}
                        </span>
                      ))}
                    </div>
                  )}
                </div>
              </div>

              {/* Anime Works */}
              {reveal.target.animeWorks.length > 0 && (
                <div className="space-y-1.5">
                  <div className="text-xs font-semibold text-slate-300">
                    主要出演动画（共 {reveal.target.animeCount} 部）
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {reveal.target.animeWorks.slice(0, 6).map((w) => (
                      <span
                        key={w.id}
                        className="px-2.5 py-1 rounded-lg bg-white/[0.05] border border-white/10 text-xs text-slate-200"
                      >
                        {w.name}
                        {w.score ? <span className="text-amber-300 ml-1">★{w.score.toFixed(1)}</span> : null}
                      </span>
                    ))}
                  </div>
                </div>
              )}

              {/* Bio */}
              {reveal.target.summary && (
                <div className="space-y-1.5">
                  <div className="text-xs font-semibold text-slate-300">角色简介</div>
                  <p className="text-xs text-slate-300/90 leading-relaxed whitespace-pre-line bg-black/30 p-3.5 rounded-2xl border border-white/[0.06] max-h-40 overflow-y-auto">
                    {reveal.target.summary.replace(/\[mask\]([\s\S]*?)\[\/mask\]/gi, '$1')}
                  </p>
                </div>
              )}

              <div className="flex items-center justify-between pt-2">
                <button
                  type="button"
                  onClick={() => window.kizuna.openExternalUrl(`https://bgm.tv/character/${reveal.target.id}`)}
                  className="px-3.5 py-2 rounded-xl bg-white/[0.06] hover:bg-white/12 text-xs text-slate-300 flex items-center gap-1.5 cursor-pointer"
                >
                  <ExternalLink className="w-3.5 h-3.5" />
                  在 Bangumi 查看
                </button>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setShowRevealModal(false)}
                    className="px-4 py-2 rounded-xl bg-white/[0.07] hover:bg-white/14 text-xs text-slate-200 cursor-pointer"
                  >
                    回顾战局
                  </button>
                  <button
                    type="button"
                    onClick={() => startNewRound(config)}
                    className="px-5 py-2 rounded-xl bg-accent hover:brightness-110 text-xs text-white font-semibold cursor-pointer shadow-accent"
                  >
                    再来一局
                  </button>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* ==================== MODAL: DIFFICULTY & POOL SETTINGS ==================== */}
      {showSettings && (
        <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-md flex items-center justify-center p-4">
          <div className="w-full max-w-lg rounded-3xl bg-[#131724] border border-white/15 shadow-2xl overflow-hidden">
            <div className="px-6 py-4 border-b border-white/10 flex items-center justify-between">
              <div className="text-sm font-bold text-white flex items-center gap-2">
                <Settings2 className="w-4 h-4 text-accent" />
                难度与题库自定义设置
              </div>
              <button
                type="button"
                onClick={() => setShowSettings(false)}
                className="text-slate-400 hover:text-white cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="p-6 space-y-4 text-xs max-h-[75vh] overflow-y-auto">
              {/* Pool Source */}
              <div className="space-y-1.5">
                <label className="text-slate-300 font-medium">题库来源</label>
                <div className="grid grid-cols-2 gap-2">
                  {[
                    { id: 'bangumi' as const, label: 'Bangumi 全站热门榜' },
                    { id: 'my_library' as const, label: '我的 Kizuna 追番库' },
                  ].map((opt) => (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => setDraftConfig((prev) => ({ ...prev, preset: 'custom', poolSource: opt.id }))}
                      className={`py-2 px-3 rounded-xl border font-medium cursor-pointer transition ${
                        draftConfig.poolSource === opt.id
                          ? 'bg-accent/25 border-accent text-white'
                          : 'bg-white/[0.04] border-white/10 text-slate-300'
                      }`}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
              </div>

              {draftConfig.poolSource === 'bangumi' && (
                <>
                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <label className="block text-slate-400 mb-1">起始年份</label>
                      <input
                        type="number"
                        min={1970}
                        max={2026}
                        value={draftConfig.yearStart}
                        onChange={(e) =>
                          setDraftConfig((p) => ({ ...p, preset: 'custom', yearStart: Number(e.target.value) || 2016 }))
                        }
                        className="w-full px-3 py-2 rounded-xl bg-black/40 border border-white/10 text-white"
                      />
                    </div>
                    <div>
                      <label className="block text-slate-400 mb-1">结束年份</label>
                      <input
                        type="number"
                        min={1970}
                        max={2026}
                        value={draftConfig.yearEnd}
                        onChange={(e) =>
                          setDraftConfig((p) => ({ ...p, preset: 'custom', yearEnd: Number(e.target.value) || 2026 }))
                        }
                        className="w-full px-3 py-2 rounded-xl bg-black/40 border border-white/10 text-white"
                      />
                    </div>
                  </div>

                  <div>
                    <div className="flex justify-between text-slate-300 mb-1">
                      <span>热门作品范围（按 Bangumi 热度前 N 部）</span>
                      <span className="text-accent font-bold">前 {draftConfig.topN} 部</span>
                    </div>
                    <input
                      type="range"
                      min={15}
                      max={200}
                      step={5}
                      value={draftConfig.topN}
                      onChange={(e) =>
                        setDraftConfig((p) => ({ ...p, preset: 'custom', topN: Number(e.target.value) }))
                      }
                      className="w-full accent-indigo-500"
                    />
                  </div>
                </>
              )}

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <div className="flex justify-between text-slate-300 mb-1">
                    <span>最大猜测次数</span>
                    <span className="text-accent font-bold">{draftConfig.maxGuesses} 次</span>
                  </div>
                  <input
                    type="range"
                    min={3}
                    max={15}
                    step={1}
                    value={draftConfig.maxGuesses}
                    onChange={(e) =>
                      setDraftConfig((p) => ({ ...p, preset: 'custom', maxGuesses: Number(e.target.value) }))
                    }
                    className="w-full accent-indigo-500"
                  />
                </div>
                <div>
                  <label className="block text-slate-300 mb-1">每轮限时</label>
                  <select
                    value={draftConfig.turnTimeLimitSec}
                    onChange={(e) =>
                      setDraftConfig((p) => ({ ...p, preset: 'custom', turnTimeLimitSec: Number(e.target.value) }))
                    }
                    className="w-full px-3 py-1.5 rounded-xl bg-black/40 border border-white/10 text-white"
                  >
                    <option value={0} className="bg-[#131724]">不限时</option>
                    <option value={30} className="bg-[#131724]">30 秒 / 轮</option>
                    <option value={45} className="bg-[#131724]">45 秒 / 轮</option>
                    <option value={60} className="bg-[#131724]">60 秒 / 轮</option>
                    <option value={90} className="bg-[#131724]">90 秒 / 轮</option>
                  </select>
                </div>
              </div>

              <div className="space-y-2 pt-2 border-t border-white/[0.07]">
                <label className="flex items-center justify-between cursor-pointer">
                  <span className="text-slate-200">仅抽取主角（关闭则包含配角，难度大增）</span>
                  <input
                    type="checkbox"
                    checked={draftConfig.onlyProtagonists}
                    onChange={(e) =>
                      setDraftConfig((p) => ({ ...p, preset: 'custom', onlyProtagonists: e.target.checked }))
                    }
                    className="accent-indigo-500 w-4 h-4"
                  />
                </label>
                <label className="flex items-center justify-between cursor-pointer">
                  <span className="text-slate-200">允许「搜作品选角色」辅助</span>
                  <input
                    type="checkbox"
                    checked={draftConfig.allowWorkSearch}
                    onChange={(e) =>
                      setDraftConfig((p) => ({ ...p, preset: 'custom', allowWorkSearch: e.target.checked }))
                    }
                    className="accent-indigo-500 w-4 h-4"
                  />
                </label>
                <label className="flex items-center justify-between cursor-pointer">
                  <span className="text-slate-200">自动解锁文本 & 模糊头像提示（剩 5/3/2 次时）</span>
                  <input
                    type="checkbox"
                    checked={draftConfig.textHintThresholds.length > 0 || draftConfig.imageHintThreshold != null}
                    onChange={(e) =>
                      setDraftConfig((p) => ({
                        ...p,
                        preset: 'custom',
                        textHintThresholds: e.target.checked ? [5, 3] : [],
                        imageHintThreshold: e.target.checked ? 2 : null,
                      }))
                    }
                    className="accent-indigo-500 w-4 h-4"
                  />
                </label>
              </div>

              <div className="flex justify-end gap-2 pt-3 border-t border-white/[0.07]">
                <button
                  type="button"
                  onClick={() => setShowSettings(false)}
                  className="px-4 py-2 rounded-xl bg-white/[0.06] hover:bg-white/12 text-slate-300 cursor-pointer"
                >
                  取消
                </button>
                <button
                  type="button"
                  onClick={handleSaveCustomConfig}
                  className="px-5 py-2 rounded-xl bg-accent hover:brightness-110 text-white font-semibold cursor-pointer shadow-accent"
                >
                  应用配置并开新局
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* ==================== MODAL: HOW TO PLAY ==================== */}
      {showHelp && (
        <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-md flex items-center justify-center p-4">
          <div className="w-full max-w-md rounded-3xl bg-[#131724] border border-white/15 shadow-2xl overflow-hidden">
            <div className="px-6 py-4 border-b border-white/10 flex items-center justify-between">
              <div className="text-sm font-bold text-white flex items-center gap-2">
                <HelpCircle className="w-4 h-4 text-sky-300" />
                角色猜猜 · 玩法说明
              </div>
              <button
                type="button"
                onClick={() => setShowHelp(false)}
                className="text-slate-400 hover:text-white cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="p-6 space-y-3 text-xs text-slate-300 leading-relaxed">
              <p>每局系统会从题库中随机抽取一位神秘的二次元动画角色，你需要在限定次数内猜出 TA 是谁。</p>
              <ul className="space-y-2 list-disc pl-4">
                <li>
                  <b className="text-emerald-300">绿色</b>：该维度完全一致，或数值非常接近（如评分相差 ≤ 0.1、热度在 10% 以内、命中的作品标签或 CV）。
                </li>
                <li>
                  <b className="text-amber-300">黄色</b>：较为接近（如登场年份相差 ≤ 2 年、参演作品数相差 ≤ 2 部、最高分相差 ≤ 0.4）。
                </li>
                <li>
                  <b className="text-white">箭头 ↑ / ↓</b>：提示目标角色的真实数值比你猜的角色更高（↑）还是更低（↓）。
                </li>
                <li>
                  <b className="text-emerald-300">共同出演</b>：如果你猜的角色与神秘答案曾出演过同一部动画，这里会直接亮绿显示作品名！
                </li>
                <li>
                  <b className="text-amber-200">我的追番库</b>：Kizuna 专属模式，只从你基地里收藏的动画里抽题，最适合检验自己的厨力！
                </li>
              </ul>
              <div className="pt-2 flex justify-end">
                <button
                  type="button"
                  onClick={() => setShowHelp(false)}
                  className="px-4 py-1.5 rounded-xl bg-accent text-white font-medium cursor-pointer"
                >
                  我知道了，开猜！
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
