import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  ChevronDown,
  ChevronUp,
  Disc3,
  ListMusic,
  Loader2,
  Music2,
  Pause,
  Play,
  Repeat,
  Repeat1,
  Search,
  Shuffle,
  SkipBack,
  SkipForward,
  Sparkles,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import type { MusicTrack } from '@shared/types';
import { formatTime } from '@/lib/constants';
import { AddToPlaylistButton, musicTrackToAddInput } from '@/components/MusicPlaylistsPanel';

interface MusicPlayerBarProps {
  queue: MusicTrack[];
  currentIndex: number;
  onChangeIndex: (idx: number) => void;
  onClosePlayer: () => void;
  onActiveCoverChange?: (coverUrl: string | null) => void;
}

interface ParsedLyricLine {
  time: number;
  lines: string[]; // supports bilingual (original + translation sharing timestamp)
}

function parseLrc(raw: string | null | undefined): ParsedLyricLine[] {
  if (!raw) return [];
  const map = new Map<number, string[]>();
  const lines = raw.split(/\r?\n/);
  const timeRe = /\[(\d{1,2}):(\d{2})(?:\.(\d{1,3}))?\]/g;
  let hasTimed = false;

  for (const line of lines) {
    const matches = [...line.matchAll(timeRe)];
    const text = line.replace(timeRe, '').trim();
    if (!text) continue;
    if (matches.length > 0) {
      hasTimed = true;
      for (const m of matches) {
        const min = Number(m[1]);
        const sec = Number(m[2]);
        const msStr = (m[3] || '0').padEnd(3, '0').slice(0, 3);
        const ts = Math.round((min * 60 + sec + Number(msStr) / 1000) * 10) / 10;
        const arr = map.get(ts) ?? [];
        arr.push(text);
        map.set(ts, arr);
      }
    }
  }

  if (hasTimed) {
    return Array.from(map.entries())
      .sort((a, b) => a[0] - b[0])
      .map(([time, textLines]) => ({ time, lines: textLines }));
  }

  // Plain untimed lyrics fallback
  return lines
    .map((l) => l.trim())
    .filter(Boolean)
    .map((text, idx) => ({ time: idx * 4, lines: [text] }));
}

export const MusicPlayerBar: React.FC<MusicPlayerBarProps> = ({
  queue,
  currentIndex,
  onChangeIndex,
  onClosePlayer,
  onActiveCoverChange,
}) => {
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const spectrumCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const analyserRef = useRef<AnalyserNode | null>(null);
  const sourceNodeRef = useRef<MediaElementAudioSourceNode | null>(null);
  const lyricContainerRef = useRef<HTMLDivElement | null>(null);

  const [expanded, setExpanded] = useState(false);
  const [showQueue, setShowQueue] = useState(false);
  const [playing, setPlaying] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [volume, setVolume] = useState(0.85);
  const [muted, setMuted] = useState(false);
  const [playMode, setPlayMode] = useState<'list' | 'one' | 'shuffle'>('list');

  const [lrcText, setLrcText] = useState<string | null>(null);
  const [loadingLrc, setLoadingLrc] = useState(false);
  const [showLrcSearch, setShowLrcSearch] = useState(false);
  const [lrcSearchDraft, setLrcSearchDraft] = useState('');
  const [resolvingAudio, setResolvingAudio] = useState(false);
  const [audioError, setAudioError] = useState<string | null>(null);
  const [qualityLabel, setQualityLabel] = useState<string>('');
  const [playlistToast, setPlaylistToast] = useState<string | null>(null);
  const backupUrlsRef = useRef<string[]>([]);
  const backupCursorRef = useRef<number>(0);

  const track = queue[currentIndex] ?? null;

  useEffect(() => {
    onActiveCoverChange?.(track?.coverUrl || null);
  }, [track?.coverUrl, onActiveCoverChange]);

  // Load track (fast direct CDN + automatic mirror failover) & fetch bilingual synced lyrics
  useEffect(() => {
    const audio = audioRef.current;
    if (!audio || !track) return;

    let cancelled = false;
    setCurrentTime(0);
    setDuration(track.durationSec || 0);
    setAudioError(null);
    setQualityLabel(track.source === 'local' ? '本地无损音频' : '');
    backupUrlsRef.current = [];
    backupCursorRef.current = 0;
    setLrcText(track.lrcText ?? null);
    setShowLrcSearch(false);
    setLrcSearchDraft('');

    const startAudio = async () => {
      let playUrl = track.audioUrl;
      if (!playUrl && track.bvid) {
        setResolvingAudio(true);
        try {
          const resolved = await window.kizuna.resolveOnlineMusicStream({
            id: track.id,
            source: 'bilibili',
            sourceLabel: 'B站完整版',
            title: track.title,
            artist: track.artist,
            album: track.album,
            coverUrl: track.coverUrl,
            bvid: track.bvid,
            durationSec: track.durationSec,
            durationLabel: '',
          });
          if (cancelled) return;
          playUrl = resolved.audioUrl;
          backupUrlsRef.current = resolved.backupUrls || [];
          setQualityLabel(resolved.qualityLabel || '完整版 AAC');
          if (resolved.durationSec > 0) setDuration(resolved.durationSec);
        } catch (err) {
          if (!cancelled) {
            setAudioError(err instanceof Error ? err.message : '解析完整版音频流失败');
          }
          return;
        } finally {
          if (!cancelled) setResolvingAudio(false);
        }
      }
      if (!playUrl || cancelled) return;
      audio.src = playUrl;
      audio.volume = muted ? 0 : volume;
      audio.play().catch(() => {});
    };
    startAudio();

    const loadLyrics = async () => {
      if (track.lrcText) return;
      setLoadingLrc(true);
      try {
        if (track.localPath) {
          const local = await window.kizuna.readLocalLyrics(track.localPath);
          if (local && !cancelled) {
            setLrcText(local);
            return;
          }
        }
        const online = await window.kizuna.fetchOnlineLyrics(track.title, track.artist);
        if (!cancelled) setLrcText(online);
      } finally {
        if (!cancelled) setLoadingLrc(false);
      }
    };
    loadLyrics();

    return () => {
      cancelled = true;
    };
  }, [track?.id, track?.audioUrl, track?.bvid, track?.title]);

  const handleManualLyricsSearch = async (e: React.FormEvent) => {
    e.preventDefault();
    const q = lrcSearchDraft.trim();
    if (!q) return;
    setLoadingLrc(true);
    try {
      const res = await window.kizuna.fetchOnlineLyrics(q, '');
      setLrcText(res);
      setShowLrcSearch(false);
      if (!res) {
        setPlaylistToast(`未找到「${q}」的匹配歌词`);
        setTimeout(() => setPlaylistToast(null), 2600);
      }
    } finally {
      setLoadingLrc(false);
    }
  };

  // Web Audio API frequency visualizer when expanded
  useEffect(() => {
    if (!expanded) return;
    const audio = audioRef.current;
    const canvas = spectrumCanvasRef.current;
    if (!audio || !canvas) return;

    try {
      if (!audioCtxRef.current) {
        const ctx = new AudioContext();
        const analyser = ctx.createAnalyser();
        analyser.fftSize = 128;
        const src = ctx.createMediaElementSource(audio);
        src.connect(analyser);
        analyser.connect(ctx.destination);
        audioCtxRef.current = ctx;
        analyserRef.current = analyser;
        sourceNodeRef.current = src;
      }
      if (audioCtxRef.current.state === 'suspended') {
        audioCtxRef.current.resume().catch(() => {});
      }
    } catch {
      // Fallback gracefully if CORS prevents WebAudio tap
    }

    const analyser = analyserRef.current;
    const freqData = analyser ? new Uint8Array(analyser.frequencyBinCount) : null;
    let rafId = 0;

    const draw = () => {
      const ctx = canvas.getContext('2d');
      if (ctx) {
        const w = canvas.width;
        const h = canvas.height;
        ctx.clearRect(0, 0, w, h);

        const bars = 36;
        const gap = 4;
        const barW = (w - gap * (bars - 1)) / bars;
        if (analyser && freqData && playing) {
          analyser.getByteFrequencyData(freqData);
        }

        const accentR = getComputedStyle(document.documentElement).getPropertyValue('--accent-r') || '99';
        const accentG = getComputedStyle(document.documentElement).getPropertyValue('--accent-g') || '102';
        const accentB = getComputedStyle(document.documentElement).getPropertyValue('--accent-b') || '241';

        for (let i = 0; i < bars; i++) {
          let val = 0.08;
          if (playing && freqData) {
            const raw = freqData[Math.floor((i / bars) * freqData.length * 0.7)] / 255;
            val = Math.max(0.08, raw);
          } else if (playing) {
            val = 0.15 + Math.abs(Math.sin(performance.now() / 240 + i * 0.4)) * 0.55;
          }
          const barH = Math.max(4, val * h);
          const x = i * (barW + gap);
          const grad = ctx.createLinearGradient(0, h - barH, 0, h);
          grad.addColorStop(0, `rgba(${accentR}, ${accentG}, ${accentB}, 0.95)`);
          grad.addColorStop(1, `rgba(${accentR}, ${accentG}, ${accentB}, 0.2)`);
          ctx.fillStyle = grad;
          ctx.beginPath();
          ctx.roundRect(x, h - barH, barW, barH, 3);
          ctx.fill();
        }
      }
      rafId = requestAnimationFrame(draw);
    };

    rafId = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(rafId);
  }, [expanded, playing]);

  const parsedLyrics = useMemo(() => parseLrc(lrcText), [lrcText]);
  const activeLyricIdx = useMemo(() => {
    let idx = -1;
    for (let i = 0; i < parsedLyrics.length; i++) {
      if (currentTime >= parsedLyrics[i].time - 0.15) idx = i;
      else break;
    }
    return idx;
  }, [parsedLyrics, currentTime]);

  useEffect(() => {
    if (!expanded || activeLyricIdx < 0 || !lyricContainerRef.current) return;
    const activeEl = lyricContainerRef.current.querySelector(`[data-lyric-idx="${activeLyricIdx}"]`);
    if (activeEl) {
      activeEl.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }
  }, [activeLyricIdx, expanded]);

  if (!track) return null;

  const togglePlay = () => {
    const audio = audioRef.current;
    if (!audio) return;
    if (audioCtxRef.current?.state === 'suspended') audioCtxRef.current.resume().catch(() => {});
    audio.paused ? audio.play().catch(() => {}) : audio.pause();
  };

  const handleNext = () => {
    if (queue.length === 0) return;
    if (playMode === 'one' && audioRef.current) {
      audioRef.current.currentTime = 0;
      audioRef.current.play().catch(() => {});
      return;
    }
    if (playMode === 'shuffle' && queue.length > 1) {
      let next = Math.floor(Math.random() * queue.length);
      if (next === currentIndex) next = (next + 1) % queue.length;
      onChangeIndex(next);
      return;
    }
    onChangeIndex((currentIndex + 1) % queue.length);
  };

  const handlePrev = () => {
    if (queue.length === 0) return;
    onChangeIndex((currentIndex - 1 + queue.length) % queue.length);
  };

  const cyclePlayMode = () => {
    setPlayMode((m) => (m === 'list' ? 'one' : m === 'one' ? 'shuffle' : 'list'));
  };

  return (
    <>
      <audio
        ref={audioRef}
        crossOrigin="anonymous"
        preload="auto"
        onPlay={() => setPlaying(true)}
        onPause={() => setPlaying(false)}
        onLoadedMetadata={(e) => setDuration(e.currentTarget.duration || track.durationSec || 0)}
        onTimeUpdate={(e) => setCurrentTime(e.currentTarget.currentTime)}
        onError={() => {
          // Automatic failover to next backup CDN mirror / proxy if direct CDN node fails
          const nextUrl = backupUrlsRef.current[backupCursorRef.current];
          if (nextUrl && audioRef.current) {
            backupCursorRef.current += 1;
            audioRef.current.src = nextUrl;
            audioRef.current.play().catch(() => {});
          } else {
            setAudioError('音频流加载受阻，建议在设置中扫码登录 B站账号以获取高速节点');
          }
        }}
        onEnded={handleNext}
      />

      {/* Immersive Fullscreen ACG Music Sanctuary */}
      {expanded && (
        <div className="fixed inset-0 z-50 bg-[#080a12] flex flex-col overflow-hidden">
          {track.coverUrl && (
            <img
              src={track.coverUrl}
              alt=""
              className="absolute inset-0 w-full h-full object-cover scale-125 blur-3xl opacity-25 pointer-events-none"
            />
          )}
          <div className="absolute inset-0 bg-gradient-to-b from-black/50 via-[#0b0d16]/80 to-[#080a12]" />

          {/* Safe 38px Windows Titlebar Strip (eliminates top-right overlap with ─ □ ×!) */}
          <div className="relative z-20 h-[38px] shrink-0 drag-region bg-[#0b0d14]/80 border-b border-white/[0.06] flex items-center px-4 text-[11px] text-slate-400">
            <span className="truncate pr-36">Kizuna ACG 音乐殿堂 · {track.title}</span>
          </div>

          {/* Header below native Windows titlebar */}
          <div className="relative z-10 px-7 py-3.5 flex items-center justify-between border-b border-white/[0.06] no-drag">
            <button
              onClick={() => setExpanded(false)}
              className="px-3.5 py-1.5 rounded-xl bg-white/[0.1] hover:bg-white/20 text-xs text-white font-medium flex items-center gap-1.5 cursor-pointer"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              返回主界面
            </button>
            <div className="text-xs text-slate-300 flex items-center gap-2">
              <Sparkles className="w-3.5 h-3.5 text-accent" />
              <span>
                Kizuna ACG 音乐殿堂 · {qualityLabel || (track.source === 'local' ? '本地无损音源' : '完整版在线音频流')}
              </span>
            </div>
            <button
              onClick={() => setShowQueue((v) => !v)}
              className="px-3.5 py-1.5 rounded-xl bg-white/[0.08] hover:bg-white/15 text-xs text-slate-200 flex items-center gap-1.5 cursor-pointer"
            >
              <ListMusic className="w-4 h-4" />
              播放队列 ({queue.length})
            </button>
          </div>

          {/* Center: Rotating Vinyl + Spectrum + Bilingual Synced Lyrics */}
          <div className="relative z-10 flex-1 grid grid-cols-1 lg:grid-cols-12 gap-8 px-10 py-8 min-h-0 max-w-6xl mx-auto w-full items-center">
            {/* Left: Vinyl Disc + Spectrum */}
            <div className="lg:col-span-5 flex flex-col items-center justify-center space-y-6">
              <div className="relative w-64 h-64 sm:w-72 sm:h-72 flex items-center justify-center">
                <div
                  className="absolute inset-0 rounded-full bg-gradient-to-tr from-zinc-950 via-zinc-800 to-zinc-950 border-4 border-white/10 shadow-2xl flex items-center justify-center"
                  style={{
                    animation: 'spin 18s linear infinite',
                    animationPlayState: playing ? 'running' : 'paused',
                  }}
                >
                  <div className="w-44 h-44 sm:w-48 sm:h-48 rounded-full overflow-hidden border-4 border-black/70 shadow-inner">
                    {track.coverUrl ? (
                      <img src={track.coverUrl} alt={track.title} className="w-full h-full object-cover" />
                    ) : (
                      <div className="w-full h-full bg-slate-800 flex items-center justify-center">
                        <Disc3 className="w-16 h-16 text-slate-500" />
                      </div>
                    )}
                  </div>
                </div>
              </div>

              <div className="text-center space-y-1 max-w-sm">
                <h2 className="text-xl font-bold text-white line-clamp-1">{track.title}</h2>
                <p className="text-sm text-slate-300">{track.artist || '未知艺术家'}</p>
                {track.album && <p className="text-xs text-slate-500">{track.album}</p>}
              </div>

              {/* Live Audio Frequency Visualizer */}
              <canvas ref={spectrumCanvasRef} width={320} height={64} className="w-80 h-16 opacity-90" />
            </div>

            {/* Right: Bilingual Synced Lyrics */}
            <div className="lg:col-span-7 h-full max-h-[54vh] flex flex-col">
              <div className="text-xs text-slate-400 mb-3 flex flex-wrap items-center justify-between gap-2">
                <span>同步歌词（网易云双语精准匹配 / LrcLib / 本地 .lrc）</span>
                <div className="flex items-center gap-2">
                  {loadingLrc && (
                    <span className="flex items-center gap-1 text-accent">
                      <Loader2 className="w-3 h-3 animate-spin" />
                      匹配歌词中...
                    </span>
                  )}
                  <button
                    type="button"
                    onClick={() => {
                      setShowLrcSearch((v) => !v);
                      setLrcSearchDraft(track.title);
                    }}
                    className="px-2.5 py-1 rounded-lg bg-white/[0.07] hover:bg-white/15 text-[11px] text-slate-200 flex items-center gap-1 cursor-pointer transition"
                  >
                    <Search className="w-3 h-3" />
                    手动搜词
                  </button>
                </div>
              </div>

              {showLrcSearch && (
                <form onSubmit={handleManualLyricsSearch} className="mb-3 flex gap-1.5">
                  <input
                    autoFocus
                    value={lrcSearchDraft}
                    onChange={(e) => setLrcSearchDraft(e.target.value)}
                    placeholder="输入精确歌名重新匹配歌词（如：BITE! 咬合力 / pinKing）..."
                    className="flex-1 px-3 py-1.5 rounded-xl bg-black/50 border border-white/15 text-xs text-white focus:outline-none focus:border-accent"
                  />
                  <button
                    type="submit"
                    disabled={loadingLrc}
                    className="px-3.5 py-1.5 rounded-xl bg-accent text-white text-xs font-medium cursor-pointer"
                  >
                    重新匹配
                  </button>
                </form>
              )}

              <div
                ref={lyricContainerRef}
                className="flex-1 overflow-y-auto pr-3 space-y-5 py-16 mask-gradient"
              >
                {parsedLyrics.length === 0 ? (
                  <div className="h-full flex flex-col items-center justify-center text-slate-500 text-sm space-y-2">
                    <Music2 className="w-8 h-8 opacity-40" />
                    <span>{loadingLrc ? '正在云端检索同步歌词...' : '纯音乐或暂无匹配歌词（本地歌曲可在同目录放置同名 .lrc 文件）'}</span>
                  </div>
                ) : (
                  parsedLyrics.map((entry, idx) => {
                    const active = idx === activeLyricIdx;
                    return (
                      <button
                        key={`${entry.time}_${idx}`}
                        data-lyric-idx={idx}
                        onClick={() => {
                          if (audioRef.current) audioRef.current.currentTime = entry.time;
                        }}
                        className={`block w-full text-left transition-all duration-300 cursor-pointer ${
                          active
                            ? 'text-white scale-[1.02] origin-left'
                            : 'text-slate-400/60 hover:text-slate-200'
                        }`}
                      >
                        <div className={active ? 'text-xl font-bold leading-snug' : 'text-base leading-snug'}>
                          {entry.lines[0]}
                        </div>
                        {entry.lines.slice(1).map((sub, sIdx) => (
                          <div
                            key={sIdx}
                            className={active ? 'text-sm text-accent mt-1' : 'text-xs text-slate-500 mt-0.5'}
                          >
                            {sub}
                          </div>
                        ))}
                      </button>
                    );
                  })
                )}
              </div>
            </div>
          </div>

          {/* Fullscreen Bottom Controls */}
          <div className="relative z-10 px-10 pb-7 pt-4 border-t border-white/[0.06] max-w-4xl mx-auto w-full space-y-3">
            <div className="flex items-center gap-3 text-xs text-slate-400 tabular-nums">
              <span>{formatTime(currentTime)}</span>
              <input
                type="range"
                min={0}
                max={duration || 1}
                step={0.2}
                value={currentTime}
                onChange={(e) => {
                  const v = Number(e.target.value);
                  if (audioRef.current) audioRef.current.currentTime = v;
                  setCurrentTime(v);
                }}
                className="flex-1 accent-indigo-500 h-1.5 cursor-pointer"
              />
              <span>{formatTime(duration)}</span>
            </div>

            <div className="flex items-center justify-between">
              <button
                onClick={cyclePlayMode}
                title="切换循环/随机模式"
                className="p-2 rounded-xl hover:bg-white/10 text-slate-300 cursor-pointer"
              >
                {playMode === 'one' ? (
                  <Repeat1 className="w-4 h-4 text-accent" />
                ) : playMode === 'shuffle' ? (
                  <Shuffle className="w-4 h-4 text-accent" />
                ) : (
                  <Repeat className="w-4 h-4" />
                )}
              </button>

              <div className="flex items-center gap-4">
                <button
                  onClick={handlePrev}
                  className="w-10 h-10 rounded-full hover:bg-white/10 text-white flex items-center justify-center cursor-pointer"
                >
                  <SkipBack className="w-5 h-5 fill-current" />
                </button>
                <button
                  onClick={togglePlay}
                  className="w-14 h-14 rounded-full bg-accent hover:brightness-110 text-white flex items-center justify-center shadow-xl cursor-pointer"
                >
                  {playing ? <Pause className="w-6 h-6 fill-current" /> : <Play className="w-6 h-6 fill-current ml-0.5" />}
                </button>
                <button
                  onClick={handleNext}
                  className="w-10 h-10 rounded-full hover:bg-white/10 text-white flex items-center justify-center cursor-pointer"
                >
                  <SkipForward className="w-5 h-5 fill-current" />
                </button>
              </div>

              <div className="flex items-center gap-2">
                <button
                  onClick={() => {
                    const m = !muted;
                    setMuted(m);
                    if (audioRef.current) audioRef.current.muted = m;
                  }}
                  className="text-slate-300 hover:text-white cursor-pointer"
                >
                  {muted || volume === 0 ? <VolumeX className="w-4 h-4" /> : <Volume2 className="w-4 h-4" />}
                </button>
                <input
                  type="range"
                  min={0}
                  max={1}
                  step={0.05}
                  value={muted ? 0 : volume}
                  onChange={(e) => {
                    const v = Number(e.target.value);
                    setVolume(v);
                    setMuted(v === 0);
                    if (audioRef.current) {
                      audioRef.current.volume = v;
                      audioRef.current.muted = v === 0;
                    }
                  }}
                  className="w-20 accent-indigo-500 h-1 cursor-pointer"
                />
              </div>
            </div>
          </div>

          {/* Queue Drawer in Fullscreen */}
          {showQueue && (
            <div className="absolute right-0 top-16 bottom-0 w-80 bg-[#111524]/95 backdrop-blur-xl border-l border-white/10 p-4 overflow-y-auto z-20 space-y-1.5">
              <div className="flex items-center justify-between pb-2 mb-2 border-b border-white/10">
                <span className="text-xs font-semibold text-white">当前播放队列 ({queue.length})</span>
                <button onClick={() => setShowQueue(false)} className="text-slate-400 hover:text-white cursor-pointer">
                  <X className="w-4 h-4" />
                </button>
              </div>
              {queue.map((q, idx) => (
                <button
                  key={`${q.id}_${idx}`}
                  onClick={() => onChangeIndex(idx)}
                  className={`w-full text-left p-2.5 rounded-xl flex items-center gap-3 transition cursor-pointer ${
                    idx === currentIndex ? 'bg-accent/25 text-white border border-accent/40' : 'hover:bg-white/[0.06] text-slate-300'
                  }`}
                >
                  <span className="text-[11px] text-slate-500 w-5 tabular-nums">{idx + 1}</span>
                  <div className="min-w-0 flex-1">
                    <div className="text-xs font-medium truncate">{q.title}</div>
                    <div className="text-[11px] text-slate-500 truncate">{q.artist || q.album}</div>
                  </div>
                </button>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Persistent Global Mini Music Player Dock */}
      <div className="h-[72px] shrink-0 bg-[#101422]/90 backdrop-blur-xl border-t border-white/[0.08] px-5 flex items-center justify-between gap-4 z-40">
        {/* Track Info */}
        <button
          onClick={() => setExpanded(true)}
          className="flex items-center gap-3.5 min-w-0 w-64 text-left group cursor-pointer"
        >
          <div className="relative w-12 h-12 rounded-xl overflow-hidden bg-slate-800 shrink-0 border border-white/10">
            {track.coverUrl ? (
              <img src={track.coverUrl} alt={track.title} className="w-full h-full object-cover group-hover:scale-105 transition" />
            ) : (
              <div className="w-full h-full flex items-center justify-center text-slate-500">
                <Music2 className="w-5 h-5" />
              </div>
            )}
            <div className="absolute inset-0 bg-black/40 opacity-0 group-hover:opacity-100 flex items-center justify-center transition">
              <ChevronUp className="w-4 h-4 text-white" />
            </div>
          </div>
          <div className="min-w-0">
            <div className="text-sm font-semibold text-white truncate group-hover:text-accent transition">
              {track.title}
            </div>
            <div className="text-xs text-slate-400 truncate">
              {resolvingAudio
                ? '正在解析完整版高清音频流...'
                : audioError
                  ? audioError
                  : parsedLyrics[activeLyricIdx]?.lines[0] || track.artist || track.album || '点击展开歌词与频谱'}
            </div>
          </div>
        </button>

        {/* Center Controls + Progress */}
        <div className="flex-1 max-w-xl flex flex-col items-center gap-1">
          <div className="flex items-center gap-3">
            <button onClick={cyclePlayMode} className="text-slate-400 hover:text-white cursor-pointer">
              {playMode === 'one' ? (
                <Repeat1 className="w-3.5 h-3.5 text-accent" />
              ) : playMode === 'shuffle' ? (
                <Shuffle className="w-3.5 h-3.5 text-accent" />
              ) : (
                <Repeat className="w-3.5 h-3.5" />
              )}
            </button>
            <button onClick={handlePrev} className="text-slate-300 hover:text-white cursor-pointer">
              <SkipBack className="w-4 h-4 fill-current" />
            </button>
            <button
              onClick={togglePlay}
              disabled={resolvingAudio}
              className="w-8 h-8 rounded-full bg-accent hover:brightness-110 text-white flex items-center justify-center cursor-pointer"
            >
              {resolvingAudio ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : playing ? (
                <Pause className="w-4 h-4 fill-current" />
              ) : (
                <Play className="w-4 h-4 fill-current ml-0.5" />
              )}
            </button>
            <button onClick={handleNext} className="text-slate-300 hover:text-white cursor-pointer">
              <SkipForward className="w-4 h-4 fill-current" />
            </button>
          </div>
          <div className="w-full flex items-center gap-2 text-[10px] text-slate-400 tabular-nums">
            <span>{formatTime(currentTime)}</span>
            <input
              type="range"
              min={0}
              max={duration || 1}
              step={0.2}
              value={currentTime}
              onChange={(e) => {
                const v = Number(e.target.value);
                if (audioRef.current) audioRef.current.currentTime = v;
                setCurrentTime(v);
              }}
              className="flex-1 accent-indigo-500 h-1 cursor-pointer"
            />
            <span>{formatTime(duration)}</span>
          </div>
        </div>

        {/* Right Actions */}
        <div className="flex items-center gap-2.5 w-68 justify-end">
          {playlistToast && (
            <div className="fixed bottom-20 right-6 z-50 px-3.5 py-2 rounded-xl bg-accent text-white text-xs font-medium shadow-2xl">
              {playlistToast}
            </div>
          )}
          <AddToPlaylistButton
            compact
            track={musicTrackToAddInput(track)}
            onAdded={(msg) => {
              setPlaylistToast(msg);
              setTimeout(() => setPlaylistToast(null), 2600);
            }}
          />
          <button
            onClick={() => setExpanded(true)}
            className="px-2.5 py-1 rounded-lg bg-white/[0.07] hover:bg-white/15 text-[11px] text-slate-200 cursor-pointer"
          >
            歌词 / 唱片
          </button>
          <div className="flex items-center gap-1.5">
            <button
              onClick={() => {
                const m = !muted;
                setMuted(m);
                if (audioRef.current) audioRef.current.muted = m;
              }}
              className="text-slate-400 hover:text-white cursor-pointer"
            >
              {muted || volume === 0 ? <VolumeX className="w-4 h-4" /> : <Volume2 className="w-4 h-4" />}
            </button>
            <input
              type="range"
              min={0}
              max={1}
              step={0.05}
              value={muted ? 0 : volume}
              onChange={(e) => {
                const v = Number(e.target.value);
                setVolume(v);
                setMuted(v === 0);
                if (audioRef.current) {
                  audioRef.current.volume = v;
                  audioRef.current.muted = v === 0;
                }
              }}
              className="w-16 accent-indigo-500 h-1 cursor-pointer"
            />
          </div>
          <button
            onClick={onClosePlayer}
            title="关闭播放器"
            className="text-slate-500 hover:text-white cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      </div>
    </>
  );
};
