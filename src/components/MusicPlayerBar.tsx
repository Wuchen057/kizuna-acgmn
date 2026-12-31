import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  Check,
  ChevronDown,
  ChevronUp,
  Disc3,
  Keyboard,
  ListMusic,
  Loader2,
  MessageSquare,
  Music2,
  Pause,
  Play,
  Repeat,
  Repeat1,
  Save,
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
import { BiliCommentsPanel } from '@/components/BiliCommentsPanel';

interface MusicPlayerBarProps {
  queue: MusicTrack[];
  currentIndex: number;
  autoPlay?: boolean;
  initialRestore?: {
    positionSec: number;
    durationSec: number;
    playMode: 'list' | 'one' | 'shuffle';
    volume: number;
  } | null;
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

type VisualizerMode = 'mirror' | 'ring' | 'wave' | 'led';

const VISUALIZER_MODES: Array<{ id: VisualizerMode; label: string }> = [
  { id: 'mirror', label: '对称律动柱' },
  { id: 'ring', label: '黑胶光环' },
  { id: 'wave', label: '流体声浪' },
  { id: 'led', label: '赛博电平' },
];

const VIZ_STORAGE_KEY = 'kizuna_music_viz_mode_v1';
const MUSIC_DOCK_STORAGE_KEY = 'kizuna_music_dock_session_v1';
const LYRIC_OFFSETS_STORAGE_KEY = 'kizuna_lyric_offsets_v1';

function getLyricOffsetKey(track: MusicTrack): string {
  if (track.bvid) return `bili_${track.bvid}`;
  if (track.localPath) return `local_${track.localPath}`;
  return `title_${track.title}_${track.artist}`;
}

function readSavedLyricOffset(track: MusicTrack | null): number {
  if (!track) return 0;
  try {
    const raw = localStorage.getItem(LYRIC_OFFSETS_STORAGE_KEY);
    if (!raw) return 0;
    const map = JSON.parse(raw) as Record<string, number>;
    const v = map[getLyricOffsetKey(track)];
    return typeof v === 'number' && Number.isFinite(v) ? v : 0;
  } catch {
    return 0;
  }
}

function writeSavedLyricOffset(track: MusicTrack, offsetSec: number): void {
  try {
    const raw = localStorage.getItem(LYRIC_OFFSETS_STORAGE_KEY);
    const map: Record<string, number> = raw ? JSON.parse(raw) : {};
    const key = getLyricOffsetKey(track);
    if (Math.abs(offsetSec) < 0.01) {
      delete map[key];
    } else {
      map[key] = Math.round(offsetSec * 10) / 10;
    }
    localStorage.setItem(LYRIC_OFFSETS_STORAGE_KEY, JSON.stringify(map));
  } catch {
    // ignore storage quota errors
  }
}

/**
 * Logarithmic perceptual band mapper: spreads bass, vocals, and treble evenly across N bars
 * with mild high-frequency lift + power-curve contrast so beats pop dynamically!
 */
function sampleLogBands(freqData: Uint8Array, bandCount: number): number[] {
  const minBin = 1;
  const maxBin = Math.min(freqData.length - 1, 185);
  const out = new Array<number>(bandCount);

  for (let i = 0; i < bandCount; i++) {
    const f0 = i / bandCount;
    const f1 = (i + 1) / bandCount;
    const start = Math.floor(minBin * Math.pow(maxBin / minBin, f0));
    const end = Math.max(start + 1, Math.floor(minBin * Math.pow(maxBin / minBin, f1)));

    let peak = 0;
    let sum = 0;
    let count = 0;
    for (let b = start; b < end && b < freqData.length; b++) {
      const v = freqData[b] / 255;
      sum += v;
      if (v > peak) peak = v;
      count++;
    }
    const avg = count > 0 ? sum / count : 0;
    // Blend peak & average for crisp transients, lift upper bands gently to counter pink-noise rolloff
    const lifted = (peak * 0.65 + avg * 0.35) * (0.92 + f0 * 0.42);
    out[i] = Math.min(1, Math.pow(Math.max(0, lifted), 1.28));
  }
  return out;
}

export const MusicPlayerBar: React.FC<MusicPlayerBarProps> = ({
  queue,
  currentIndex,
  autoPlay = true,
  initialRestore = null,
  onChangeIndex,
  onClosePlayer,
  onActiveCoverChange,
}) => {
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const spectrumCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const ringCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const analyserRef = useRef<AnalyserNode | null>(null);
  const sourceNodeRef = useRef<MediaElementAudioSourceNode | null>(null);
  const lyricContainerRef = useRef<HTMLDivElement | null>(null);

  const [expanded, setExpanded] = useState(false);
  const [rightTab, setRightTab] = useState<'lyrics' | 'comments'>('lyrics');
  const [showLyricOffsetPanel, setShowLyricOffsetPanel] = useState(false);
  const [vizMode, setVizMode] = useState<VisualizerMode>(() => {
    try {
      const saved = localStorage.getItem(VIZ_STORAGE_KEY) as VisualizerMode | null;
      if (saved && VISUALIZER_MODES.some((m) => m.id === saved)) return saved;
    } catch {
      // ignore
    }
    return 'mirror';
  });
  const [showQueue, setShowQueue] = useState(false);
  const [showShortcuts, setShowShortcuts] = useState(false);
  const [playing, setPlaying] = useState(false);
  const [currentTime, setCurrentTime] = useState(() => initialRestore?.positionSec ?? 0);
  const [duration, setDuration] = useState(() => initialRestore?.durationSec ?? 0);
  const [volume, setVolume] = useState(() => initialRestore?.volume ?? 0.85);
  const [muted, setMuted] = useState(false);
  const [playMode, setPlayMode] = useState<'list' | 'one' | 'shuffle'>(() => initialRestore?.playMode ?? 'list');

  const [lrcText, setLrcText] = useState<string | null>(null);
  const [loadingLrc, setLoadingLrc] = useState(false);
  const [lyricOffsetSec, setLyricOffsetSec] = useState(0);
  const [savedLyricOffsetSec, setSavedLyricOffsetSec] = useState(0);
  const [showLrcSearch, setShowLrcSearch] = useState(false);
  const [lrcSearchDraft, setLrcSearchDraft] = useState('');
  const [resolvingAudio, setResolvingAudio] = useState(false);
  const [audioError, setAudioError] = useState<string | null>(null);
  const [qualityLabel, setQualityLabel] = useState<string>('');
  const [playlistToast, setPlaylistToast] = useState<string | null>(null);
  const backupUrlsRef = useRef<string[]>([]);
  const backupCursorRef = useRef<number>(0);

  // Refs for seamless session restore (deferred load while paused, exact seek on Play!)
  const restoreConsumedRef = useRef(false);
  const pendingSeekSecRef = useRef<number>(initialRestore?.positionSec ?? 0);
  const streamLoadedRef = useRef<boolean>(false);
  const lastSavedTsRef = useRef<number>(0);
  const currentTimeRef = useRef<number>(initialRestore?.positionSec ?? 0);
  const durationRef = useRef<number>(initialRestore?.durationSec ?? 0);

  const track = queue[currentIndex] ?? null;

  useEffect(() => {
    currentTimeRef.current = currentTime;
  }, [currentTime]);

  useEffect(() => {
    durationRef.current = duration;
  }, [duration]);

  const persistDockSession = useCallback(
    (overridePosSec?: number) => {
      if (queue.length === 0) return;
      try {
        // Strip transient Bilibili CDN URLs on tracks with bvid so next launch always resolves a fresh stream
        const sanitizedQueue = queue.slice(0, 200).map((t) => (t.bvid ? { ...t, audioUrl: '' } : t));
        const payload = {
          queue: sanitizedQueue,
          currentIndex: Math.max(0, Math.min(sanitizedQueue.length - 1, currentIndex)),
          positionSec: Math.max(0, Math.floor((overridePosSec ?? currentTimeRef.current) * 10) / 10),
          durationSec: Math.max(0, Math.floor(durationRef.current)),
          playMode,
          volume,
        };
        localStorage.setItem(MUSIC_DOCK_STORAGE_KEY, JSON.stringify(payload));
        lastSavedTsRef.current = Date.now();
      } catch {
        // ignore storage quota errors
      }
    },
    [queue, currentIndex, playMode, volume],
  );

  // Persist immediately whenever queue, track index, playMode, or volume changes, and right before app closes
  useEffect(() => {
    persistDockSession();
  }, [persistDockSession]);

  useEffect(() => {
    const onBeforeUnload = () => persistDockSession(audioRef.current?.currentTime ?? currentTimeRef.current);
    window.addEventListener('beforeunload', onBeforeUnload);
    return () => {
      window.removeEventListener('beforeunload', onBeforeUnload);
      persistDockSession(audioRef.current?.currentTime ?? currentTimeRef.current);
    };
  }, [persistDockSession]);

  useEffect(() => {
    onActiveCoverChange?.(track?.coverUrl || null);
  }, [track?.coverUrl, onActiveCoverChange]);

  const loadAndStartTrackStream = useCallback(
    async (targetTrack: MusicTrack, shouldPlay: boolean, seekToSec: number, isCancelled?: () => boolean) => {
      const audio = audioRef.current;
      if (!audio) return;

      let playUrl = targetTrack.audioUrl;
      if (!playUrl && targetTrack.bvid) {
        setResolvingAudio(true);
        try {
          const resolved = await window.kizuna.resolveOnlineMusicStream({
            id: targetTrack.id,
            source: 'bilibili',
            sourceLabel: 'B站完整版',
            title: targetTrack.title,
            artist: targetTrack.artist,
            album: targetTrack.album,
            coverUrl: targetTrack.coverUrl,
            bvid: targetTrack.bvid,
            durationSec: targetTrack.durationSec,
            durationLabel: '',
          });
          if (isCancelled?.()) return;
          playUrl = resolved.audioUrl;
          backupUrlsRef.current = resolved.backupUrls || [];
          setQualityLabel(resolved.qualityLabel || '完整版 AAC');
          if (resolved.durationSec > 0) setDuration(resolved.durationSec);
        } catch (err) {
          if (!isCancelled?.()) {
            setAudioError(err instanceof Error ? err.message : '解析完整版音频流失败');
          }
          return;
        } finally {
          if (!isCancelled?.()) setResolvingAudio(false);
        }
      }
      if (!playUrl || isCancelled?.()) return;

      pendingSeekSecRef.current = seekToSec;
      streamLoadedRef.current = true;
      audio.src = playUrl;
      audio.volume = muted ? 0 : volume;
      if (shouldPlay) {
        if (audioCtxRef.current?.state === 'suspended') {
          audioCtxRef.current.resume().catch(() => {});
        }
        audio.play().catch(() => {});
      }
    },
    [muted, volume],
  );

  // Load track (supports paused cold-start restore without blasting audio on launch!) & fetch synced lyrics
  useEffect(() => {
    const audio = audioRef.current;
    if (!audio || !track) return;

    let cancelled = false;
    const isInitialPausedRestore = !restoreConsumedRef.current && !autoPlay && Boolean(initialRestore);
    restoreConsumedRef.current = true;

    const startPos = isInitialPausedRestore ? initialRestore!.positionSec : 0;
    const startDur = isInitialPausedRestore
      ? initialRestore!.durationSec || track.durationSec || 0
      : track.durationSec || 0;

    setPlaying(false);
    setCurrentTime(startPos);
    currentTimeRef.current = startPos;
    setDuration(startDur);
    durationRef.current = startDur;
    pendingSeekSecRef.current = startPos;
    streamLoadedRef.current = false;
    setAudioError(null);
    setQualityLabel(track.source === 'local' ? '本地无损音频' : '');
    backupUrlsRef.current = [];
    backupCursorRef.current = 0;
    setLrcText(track.lrcText ?? null);
    const loadedOffset = readSavedLyricOffset(track);
    setLyricOffsetSec(loadedOffset);
    setSavedLyricOffsetSec(loadedOffset);
    setShowLrcSearch(false);
    setLrcSearchDraft('');

    audio.pause();
    audio.removeAttribute('src');

    if (isInitialPausedRestore) {
      // Keep paused at saved timestamp! For local files, preload metadata quietly; for B站 streams, resolve on Play click.
      if (track.audioUrl && !track.bvid) {
        loadAndStartTrackStream(track, false, startPos, () => cancelled);
      }
    } else {
      loadAndStartTrackStream(track, true, 0, () => cancelled);
    }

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

  const handleChangeVizMode = (mode: VisualizerMode) => {
    setVizMode(mode);
    try {
      localStorage.setItem(VIZ_STORAGE_KEY, mode);
    } catch {
      // ignore
    }
  };

  // Multi-Mode Real-Time Web Audio Visualizer (Logarithmic FFT + Time-Domain Wave + 360° Vinyl Ring)
  useEffect(() => {
    if (!expanded) return;
    const audio = audioRef.current;
    if (!audio) return;

    try {
      if (!audioCtxRef.current) {
        const ctx = new AudioContext();
        const analyser = ctx.createAnalyser();
        analyser.fftSize = 512;
        analyser.smoothingTimeConstant = 0.72;
        analyser.minDecibels = -88;
        analyser.maxDecibels = -18;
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
      // Fallback gracefully if AudioContext unavailable
    }

    const analyser = analyserRef.current;
    const freqData = analyser ? new Uint8Array(analyser.frequencyBinCount) : null;
    const timeData = analyser ? new Uint8Array(analyser.fftSize) : null;

    const MAX_BARS = 72;
    const smoothVals = new Float32Array(MAX_BARS);
    const peakVals = new Float32Array(MAX_BARS);
    const peakDropVel = new Float32Array(MAX_BARS);
    let smoothBass = 0;
    let rafId = 0;

    const draw = () => {
      const accentR = Number(getComputedStyle(document.documentElement).getPropertyValue('--accent-r') || 99);
      const accentG = Number(getComputedStyle(document.documentElement).getPropertyValue('--accent-g') || 102);
      const accentB = Number(getComputedStyle(document.documentElement).getPropertyValue('--accent-b') || 241);

      let hasLiveSignal = false;
      if (analyser && freqData && timeData && playing) {
        analyser.getByteFrequencyData(freqData);
        analyser.getByteTimeDomainData(timeData);
        for (let k = 0; k < 48; k++) {
          if (freqData[k] > 2) {
            hasLiveSignal = true;
            break;
          }
        }
      }

      let rawBass = 0;
      if (hasLiveSignal && freqData) {
        rawBass = (freqData[1] + freqData[2] + freqData[3] + freqData[4] + freqData[5]) / (5 * 255);
      }
      smoothBass += (rawBass - smoothBass) * (rawBass > smoothBass ? 0.45 : 0.14);

      const ringCanvas = ringCanvasRef.current;
      if (ringCanvas && vizMode !== 'ring') {
        const rctx = ringCanvas.getContext('2d');
        rctx?.clearRect(0, 0, ringCanvas.width, ringCanvas.height);
      }

      const barCanvas = spectrumCanvasRef.current;

      // ---------- MODE 1: SYMMETRIC MIRROR BARS + FALLING PEAK CAPS ----------
      if (vizMode === 'mirror' && barCanvas) {
        const ctx = barCanvas.getContext('2d');
        if (ctx) {
          const w = barCanvas.width;
          const h = barCanvas.height;
          ctx.clearRect(0, 0, w, h);

          const halfCount = 20;
          const totalBars = halfCount * 2;
          const gap = 3;
          const barW = (w - gap * (totalBars - 1)) / totalBars;
          const bands = hasLiveSignal && freqData ? sampleLogBands(freqData, halfCount) : null;
          const nowSec = performance.now() / 1000;

          for (let k = 0; k < halfCount; k++) {
            const target = bands
              ? bands[k]
              : playing
                ? 0.12 +
                  Math.abs(Math.sin(nowSec * 3.1 + k * 0.45) * Math.cos(nowSec * 1.7 - k * 0.22)) *
                    (0.58 - k * 0.015)
                : 0.04;

            const rate = target > smoothVals[k] ? 0.52 : 0.16;
            smoothVals[k] += (target - smoothVals[k]) * rate;

            if (smoothVals[k] >= peakVals[k]) {
              peakVals[k] = smoothVals[k];
              peakDropVel[k] = 0;
            } else {
              peakDropVel[k] += 0.0018;
              peakVals[k] = Math.max(smoothVals[k], peakVals[k] - peakDropVel[k]);
            }

            const barH = Math.max(3, smoothVals[k] * (h - 10));
            const peakY = Math.max(3, h - Math.max(5, peakVals[k] * (h - 10)) - 4);
            const leftIdx = halfCount - 1 - k;
            const rightIdx = halfCount + k;

            for (const idx of [leftIdx, rightIdx]) {
              const x = idx * (barW + gap);
              const grad = ctx.createLinearGradient(0, h - barH, 0, h);
              grad.addColorStop(0, `rgba(125, 211, 252, ${0.75 + smoothVals[k] * 0.25})`);
              grad.addColorStop(0.45, `rgba(${accentR}, ${accentG}, ${accentB}, 0.92)`);
              grad.addColorStop(1, `rgba(${accentR}, ${accentG}, ${accentB}, 0.18)`);
              ctx.fillStyle = grad;
              ctx.beginPath();
              ctx.roundRect(x, h - barH, barW, barH, 2.5);
              ctx.fill();

              ctx.fillStyle = `rgba(224, 242, 254, ${playing ? 0.92 : 0.25})`;
              ctx.beginPath();
              ctx.roundRect(x, peakY, barW, 2.5, 1.5);
              ctx.fill();
            }
          }
        }
      }

      // ---------- MODE 2: 360° RADIAL VINYL HALO RING ----------
      if (vizMode === 'ring' && ringCanvas) {
        const ctx = ringCanvas.getContext('2d');
        if (ctx) {
          const w = ringCanvas.width;
          const h = ringCanvas.height;
          ctx.clearRect(0, 0, w, h);

          const cx = w / 2;
          const cy = h / 2;
          const innerR = w * 0.375;
          const maxRay = w * 0.115;
          const rays = 72;
          const halfRays = rays / 2;
          const bands = hasLiveSignal && freqData ? sampleLogBands(freqData, halfRays) : null;
          const nowSec = performance.now() / 1000;

          ctx.save();
          ctx.beginPath();
          ctx.arc(cx, cy, innerR + smoothBass * 8, 0, Math.PI * 2);
          ctx.strokeStyle = `rgba(${accentR}, ${accentG}, ${accentB}, ${0.22 + smoothBass * 0.45})`;
          ctx.lineWidth = 2 + smoothBass * 3;
          ctx.stroke();
          ctx.restore();

          for (let i = 0; i < rays; i++) {
            const bandIdx = i < halfRays ? i : rays - 1 - i;
            const target = bands
              ? bands[bandIdx]
              : playing
                ? 0.1 + Math.abs(Math.sin(nowSec * 2.8 + bandIdx * 0.3)) * 0.45
                : 0.04;
            const rate = target > smoothVals[i] ? 0.5 : 0.16;
            smoothVals[i] += (target - smoothVals[i]) * rate;

            const angle = (i / rays) * Math.PI * 2 - Math.PI / 2;
            const rayLen = 4 + smoothVals[i] * maxRay;
            const x1 = cx + Math.cos(angle) * innerR;
            const y1 = cy + Math.sin(angle) * innerR;
            const x2 = cx + Math.cos(angle) * (innerR + rayLen);
            const y2 = cy + Math.sin(angle) * (innerR + rayLen);

            const grad = ctx.createLinearGradient(x1, y1, x2, y2);
            grad.addColorStop(0, `rgba(${accentR}, ${accentG}, ${accentB}, 0.55)`);
            grad.addColorStop(1, `rgba(125, 211, 252, ${0.65 + smoothVals[i] * 0.35})`);
            ctx.strokeStyle = grad;
            ctx.lineWidth = 3;
            ctx.lineCap = 'round';
            ctx.beginPath();
            ctx.moveTo(x1, y1);
            ctx.lineTo(x2, y2);
            ctx.stroke();
          }
        }
      }

      // ---------- MODE 3: FLUID LAYERED WAVEFORM RIBBON ----------
      if (vizMode === 'wave' && barCanvas) {
        const ctx = barCanvas.getContext('2d');
        if (ctx) {
          const w = barCanvas.width;
          const h = barCanvas.height;
          ctx.clearRect(0, 0, w, h);

          const midY = h * 0.54;
          const nowSec = performance.now() / 1000;
          const pts = 64;

          const drawWaveLayer = (
            phaseShift: number,
            ampScale: number,
            strokeColor: string,
            fillAlpha: number,
            lineW: number,
          ) => {
            const xs: number[] = [];
            const ys: number[] = [];
            for (let i = 0; i <= pts; i++) {
              const t = i / pts;
              const env = Math.sin(t * Math.PI);
              let sample = 0;
              if (hasLiveSignal && timeData) {
                const idx = Math.min(timeData.length - 1, Math.floor(t * timeData.length));
                sample = ((timeData[idx] - 128) / 128) * 1.45;
              } else if (playing) {
                sample =
                  Math.sin(t * 10 + nowSec * 4.2 + phaseShift) * 0.35 +
                  Math.sin(t * 22 - nowSec * 2.7 + phaseShift) * 0.18;
              }
              const offsetWave =
                phaseShift === 0
                  ? sample
                  : sample * 0.72 + Math.sin(t * 8 + nowSec * 3 + phaseShift) * 0.12 * smoothBass;
              xs.push(t * w);
              ys.push(midY + offsetWave * env * (h * 0.44) * ampScale);
            }

            ctx.beginPath();
            ctx.moveTo(xs[0], ys[0]);
            for (let i = 1; i < xs.length - 1; i++) {
              const mx = (xs[i] + xs[i + 1]) / 2;
              const my = (ys[i] + ys[i + 1]) / 2;
              ctx.quadraticCurveTo(xs[i], ys[i], mx, my);
            }
            ctx.lineTo(xs[xs.length - 1], ys[ys.length - 1]);

            ctx.strokeStyle = strokeColor;
            ctx.lineWidth = lineW;
            ctx.stroke();

            if (fillAlpha > 0) {
              ctx.lineTo(w, h);
              ctx.lineTo(0, h);
              ctx.closePath();
              const fg = ctx.createLinearGradient(0, midY - h * 0.35, 0, h);
              fg.addColorStop(0, `rgba(${accentR}, ${accentG}, ${accentB}, ${fillAlpha})`);
              fg.addColorStop(1, `rgba(${accentR}, ${accentG}, ${accentB}, 0)`);
              ctx.fillStyle = fg;
              ctx.fill();
            }
          };

          drawWaveLayer(1.6, 0.75, `rgba(125, 211, 252, 0.35)`, 0, 1.5);
          drawWaveLayer(0.8, 0.9, `rgba(${accentR}, ${accentG}, ${accentB}, 0.55)`, 0.16, 2);
          drawWaveLayer(0, 1.08, `rgba(224, 242, 254, 0.92)`, 0.12, 2.4);
        }
      }

      // ---------- MODE 4: CYBERPUNK SEGMENTED LED VU METER ----------
      if (vizMode === 'led' && barCanvas) {
        const ctx = barCanvas.getContext('2d');
        if (ctx) {
          const w = barCanvas.width;
          const h = barCanvas.height;
          ctx.clearRect(0, 0, w, h);

          const cols = 28;
          const rows = 11;
          const colGap = 3;
          const rowGap = 2.5;
          const colW = (w - colGap * (cols - 1)) / cols;
          const segH = (h - rowGap * (rows - 1)) / rows;
          const bands = hasLiveSignal && freqData ? sampleLogBands(freqData, cols) : null;
          const nowSec = performance.now() / 1000;

          for (let c = 0; c < cols; c++) {
            const target = bands
              ? bands[c]
              : playing
                ? 0.12 + Math.abs(Math.sin(nowSec * 3.4 + c * 0.38)) * 0.55
                : 0.04;
            const rate = target > smoothVals[c] ? 0.55 : 0.18;
            smoothVals[c] += (target - smoothVals[c]) * rate;

            if (smoothVals[c] >= peakVals[c]) {
              peakVals[c] = smoothVals[c];
              peakDropVel[c] = 0;
            } else {
              peakDropVel[c] += 0.0022;
              peakVals[c] = Math.max(smoothVals[c], peakVals[c] - peakDropVel[c]);
            }

            const litRows = Math.max(1, Math.round(smoothVals[c] * rows));
            const peakRow = Math.min(rows - 1, Math.floor(peakVals[c] * rows));
            const x = c * (colW + colGap);

            for (let r = 0; r < rows; r++) {
              const y = h - (r + 1) * segH - r * rowGap;
              const isLit = r < litRows;
              const isPeak = playing && r === peakRow && peakRow >= litRows;

              if (isLit || isPeak) {
                const ratio = r / (rows - 1);
                if (ratio >= 0.8) {
                  ctx.fillStyle = isPeak ? 'rgba(251, 113, 133, 0.98)' : 'rgba(251, 191, 36, 0.95)';
                } else if (ratio >= 0.45) {
                  ctx.fillStyle = 'rgba(56, 189, 248, 0.92)';
                } else {
                  ctx.fillStyle = `rgba(${accentR}, ${accentG}, ${accentB}, 0.92)`;
                }
              } else {
                ctx.fillStyle = 'rgba(255, 255, 255, 0.055)';
              }

              ctx.beginPath();
              ctx.roundRect(x, y, colW, segH, 1.5);
              ctx.fill();
            }
          }
        }
      }

      rafId = requestAnimationFrame(draw);
    };

    rafId = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(rafId);
  }, [expanded, playing, vizMode]);

  const parsedLyrics = useMemo(() => parseLrc(lrcText), [lrcText]);
  const activeLyricIdx = useMemo(() => {
    // Positive lyricOffsetSec delays lyrics (useful when MV has an intro prelude); negative advances lyrics earlier
    const effectiveTime = currentTime - lyricOffsetSec;
    let idx = -1;
    for (let i = 0; i < parsedLyrics.length; i++) {
      if (effectiveTime >= parsedLyrics[i].time - 0.12) idx = i;
      else break;
    }
    return idx;
  }, [parsedLyrics, currentTime, lyricOffsetSec]);

  // Fast 80ms clock sync while playing so lyric highlight reacts snappily (instead of HTML5 audio's sluggish 250ms timeupdate)
  useEffect(() => {
    if (!expanded || !playing) return;
    const id = window.setInterval(() => {
      const t = audioRef.current?.currentTime;
      if (typeof t === 'number' && Number.isFinite(t)) {
        setCurrentTime(t);
        currentTimeRef.current = t;
      }
    }, 80);
    return () => window.clearInterval(id);
  }, [expanded, playing]);

  const adjustLyricOffset = (delta: number) => {
    setLyricOffsetSec((prev) => {
      const next = delta === 0 ? 0 : Math.max(-60, Math.min(60, Math.round((prev + delta) * 10) / 10));
      return next;
    });
  };

  const alignLyricToCurrentTime = (entryTime: number) => {
    const nowSec = audioRef.current?.currentTime ?? currentTimeRef.current;
    const nextOffset = Math.max(-60, Math.min(60, Math.round((nowSec - entryTime) * 10) / 10));
    setLyricOffsetSec(nextOffset);
    setShowLyricOffsetPanel(true);
    const label = nextOffset > 0 ? `+${nextOffset.toFixed(1)}s` : `${nextOffset.toFixed(1)}s`;
    showQuickToast(`已即时对齐到此句（偏移 ${label}），满意后请点「保存」`);
  };

  const handleSaveLyricOffset = () => {
    if (!track) return;
    writeSavedLyricOffset(track, lyricOffsetSec);
    setSavedLyricOffsetSec(lyricOffsetSec);
    const label = lyricOffsetSec > 0 ? `+${lyricOffsetSec.toFixed(1)}s` : `${lyricOffsetSec.toFixed(1)}s`;
    setPlaylistToast(`已保存本曲歌词偏移（${label}），下次播放自动生效`);
    setTimeout(() => setPlaylistToast(null), 2800);
  };

  // Immediately keep active lyric centered whenever activeLyricIdx OR lyricOffsetSec changes (including scrolling back to top when idx === -1!)
  useEffect(() => {
    const container = lyricContainerRef.current;
    if (!expanded || !container) return;
    if (activeLyricIdx < 0) {
      container.scrollTo({ top: 0, behavior: 'smooth' });
      return;
    }
    const activeEl = container.querySelector(`[data-lyric-idx="${activeLyricIdx}"]`) as HTMLElement | null;
    if (activeEl) {
      const targetTop = Math.max(0, activeEl.offsetTop - container.clientHeight / 2 + activeEl.clientHeight / 2);
      container.scrollTo({ top: targetTop, behavior: 'smooth' });
    }
  }, [activeLyricIdx, lyricOffsetSec, expanded]);

  const showQuickToast = useCallback((msg: string) => {
    setPlaylistToast(msg);
    setTimeout(() => setPlaylistToast(null), 2000);
  }, []);

  const handleSeek = useCallback(
    (sec: number, playIfDeferred = false) => {
      const clamped = Math.max(0, Math.min(durationRef.current || sec, sec));
      setCurrentTime(clamped);
      currentTimeRef.current = clamped;
      pendingSeekSecRef.current = clamped;
      if (streamLoadedRef.current && audioRef.current?.src) {
        audioRef.current.currentTime = clamped;
        if (playIfDeferred && audioRef.current.paused) {
          audioRef.current.play().catch(() => {});
        }
      } else if (playIfDeferred && track) {
        loadAndStartTrackStream(track, true, clamped);
      }
      persistDockSession(clamped);
    },
    [track, loadAndStartTrackStream, persistDockSession],
  );

  const togglePlay = useCallback(() => {
    const audio = audioRef.current;
    if (!audio || !track) return;
    if (audioCtxRef.current?.state === 'suspended') audioCtxRef.current.resume().catch(() => {});
    // If restored paused from previous session and stream isn't loaded yet, resolve & resume at exact saved position!
    if (!streamLoadedRef.current || !audio.src) {
      loadAndStartTrackStream(track, true, currentTimeRef.current);
      return;
    }
    audio.paused ? audio.play().catch(() => {}) : audio.pause();
  }, [track, loadAndStartTrackStream]);

  const handleNext = useCallback(() => {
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
  }, [queue.length, playMode, currentIndex, onChangeIndex]);

  const handlePrev = useCallback(() => {
    if (queue.length === 0) return;
    onChangeIndex((currentIndex - 1 + queue.length) % queue.length);
  }, [queue.length, currentIndex, onChangeIndex]);

  const cyclePlayMode = useCallback(() => {
    setPlayMode((m) => {
      const next = m === 'list' ? 'one' : m === 'one' ? 'shuffle' : 'list';
      showQuickToast(next === 'one' ? '单曲循环' : next === 'shuffle' ? '随机播放' : '列表循环');
      return next;
    });
  }, [showQuickToast]);

  const adjustVolume = useCallback(
    (delta: number) => {
      setVolume((prev) => {
        const next = Math.max(0, Math.min(1, Math.round((prev + delta) * 20) / 20));
        setMuted(next === 0);
        if (audioRef.current) {
          audioRef.current.volume = next;
          audioRef.current.muted = next === 0;
        }
        showQuickToast(`音量 ${Math.round(next * 100)}%`);
        return next;
      });
    },
    [showQuickToast],
  );

  const toggleMute = useCallback(() => {
    setMuted((prev) => {
      const next = !prev;
      if (audioRef.current) audioRef.current.muted = next;
      showQuickToast(next ? '已静音' : `取消静音 (${Math.round(volume * 100)}%)`);
      return next;
    });
  }, [volume, showQuickToast]);

  // Native OS Media Session API (supports hardware keyboard Play/Pause/Prev/Next media keys & Windows flyout!)
  useEffect(() => {
    if (!track || typeof navigator === 'undefined' || !('mediaSession' in navigator)) return;
    try {
      navigator.mediaSession.metadata = new MediaMetadata({
        title: track.title,
        artist: track.artist || 'Kizuna ACG',
        album: track.album || 'Kizuna 私人二次元基地',
        artwork: track.coverUrl ? [{ src: track.coverUrl, sizes: '512x512', type: 'image/jpeg' }] : [],
      });
      navigator.mediaSession.setActionHandler('play', () => togglePlay());
      navigator.mediaSession.setActionHandler('pause', () => togglePlay());
      navigator.mediaSession.setActionHandler('previoustrack', () => handlePrev());
      navigator.mediaSession.setActionHandler('nexttrack', () => handleNext());
      navigator.mediaSession.setActionHandler('seekbackward', () => handleSeek(currentTimeRef.current - 5));
      navigator.mediaSession.setActionHandler('seekforward', () => handleSeek(currentTimeRef.current + 5));
    } catch {
      // ignore unsupported action handlers
    }
    return () => {
      try {
        navigator.mediaSession.setActionHandler('play', null);
        navigator.mediaSession.setActionHandler('pause', null);
        navigator.mediaSession.setActionHandler('previoustrack', null);
        navigator.mediaSession.setActionHandler('nexttrack', null);
        navigator.mediaSession.setActionHandler('seekbackward', null);
        navigator.mediaSession.setActionHandler('seekforward', null);
      } catch {
        // ignore
      }
    };
  }, [track, togglePlay, handlePrev, handleNext, handleSeek]);

  // Global & Fullscreen Keyboard Shortcuts (conflict-free with inputs & video player!)
  useEffect(() => {
    if (!track) return;
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const isEditable =
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable);

      if (e.code === 'Escape' && expanded) {
        e.preventDefault();
        if (showLrcSearch) setShowLrcSearch(false);
        else if (showShortcuts) setShowShortcuts(false);
        else if (showQueue) setShowQueue(false);
        else setExpanded(false);
        return;
      }

      if (isEditable) return;

      // Avoid stealing single-key shortcuts when the VideoPlayerModal is open on top of mini dock
      const videoModalActive = !expanded && Boolean(document.querySelector('video'));
      if (videoModalActive) return;

      // Global Ctrl shortcuts (work anywhere in the app while music dock is present!)
      if (e.ctrlKey && !e.altKey && !e.metaKey) {
        if (e.code === 'ArrowLeft') {
          e.preventDefault();
          handlePrev();
          return;
        }
        if (e.code === 'ArrowRight') {
          e.preventDefault();
          handleNext();
          return;
        }
        if (e.code === 'ArrowUp') {
          e.preventDefault();
          adjustVolume(0.05);
          return;
        }
        if (e.code === 'ArrowDown') {
          e.preventDefault();
          adjustVolume(-0.05);
          return;
        }
        if (e.code === 'KeyM') {
          e.preventDefault();
          toggleMute();
          return;
        }
      }

      // Space: Play / Pause (works in expanded view, and in main view when no interactive button has focus)
      if (e.code === 'Space' && !e.ctrlKey && !e.altKey && !e.metaKey) {
        if (expanded || (target?.tagName !== 'BUTTON' && target?.tagName !== 'A')) {
          e.preventDefault();
          togglePlay();
          return;
        }
      }

      // Single-key shortcuts exclusive to expanded Music Sanctuary view
      if (!expanded || e.ctrlKey || e.altKey || e.metaKey) return;

      if (e.code === 'ArrowLeft') {
        e.preventDefault();
        handleSeek(currentTimeRef.current - 5);
      } else if (e.code === 'ArrowRight') {
        e.preventDefault();
        handleSeek(currentTimeRef.current + 5);
      } else if (e.code === 'ArrowUp') {
        e.preventDefault();
        adjustVolume(0.05);
      } else if (e.code === 'ArrowDown') {
        e.preventDefault();
        adjustVolume(-0.05);
      } else if (e.code === 'KeyM') {
        e.preventDefault();
        toggleMute();
      } else if (e.code === 'KeyP') {
        e.preventDefault();
        handlePrev();
      } else if (e.code === 'KeyN') {
        e.preventDefault();
        handleNext();
      } else if (e.code === 'KeyL') {
        e.preventDefault();
        cyclePlayMode();
      } else if (e.code === 'BracketLeft') {
        e.preventDefault();
        adjustLyricOffset(-0.5);
      } else if (e.code === 'BracketRight') {
        e.preventDefault();
        adjustLyricOffset(0.5);
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    track,
    expanded,
    showLrcSearch,
    showShortcuts,
    showQueue,
    togglePlay,
    handlePrev,
    handleNext,
    handleSeek,
    adjustVolume,
    toggleMute,
    cyclePlayMode,
  ]);

  if (!track) return null;

  return (
    <>
      <audio
        ref={audioRef}
        crossOrigin="anonymous"
        preload="auto"
        onPlay={() => setPlaying(true)}
        onPause={() => {
          setPlaying(false);
          if (streamLoadedRef.current && audioRef.current) {
            persistDockSession(audioRef.current.currentTime);
          }
        }}
        onLoadedMetadata={(e) => {
          const dur = e.currentTarget.duration || track.durationSec || 0;
          setDuration(dur);
          durationRef.current = dur;
          if (pendingSeekSecRef.current > 0.5) {
            const targetSec = Math.min(pendingSeekSecRef.current, Math.max(0, dur - 1));
            e.currentTarget.currentTime = targetSec;
            setCurrentTime(targetSec);
            currentTimeRef.current = targetSec;
            pendingSeekSecRef.current = 0;
          }
        }}
        onTimeUpdate={(e) => {
          const t = e.currentTarget.currentTime;
          setCurrentTime(t);
          currentTimeRef.current = t;
          if (Date.now() - lastSavedTsRef.current >= 2000) {
            persistDockSession(t);
          }
        }}
        onError={() => {
          // Automatic failover to next backup CDN mirror / proxy if direct CDN node fails
          const nextUrl = backupUrlsRef.current[backupCursorRef.current];
          if (nextUrl && audioRef.current) {
            backupCursorRef.current += 1;
            pendingSeekSecRef.current = currentTimeRef.current;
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
            <div className="flex items-center gap-2 relative">
              <button
                type="button"
                onClick={() => setShowShortcuts((v) => !v)}
                className={`px-3 py-1.5 rounded-xl text-xs flex items-center gap-1.5 cursor-pointer transition ${
                  showShortcuts
                    ? 'bg-accent text-white'
                    : 'bg-white/[0.08] hover:bg-white/15 text-slate-200'
                }`}
              >
                <Keyboard className="w-3.5 h-3.5" />
                快捷键
              </button>
              <button
                onClick={() => setShowQueue((v) => !v)}
                className="px-3.5 py-1.5 rounded-xl bg-white/[0.08] hover:bg-white/15 text-xs text-slate-200 flex items-center gap-1.5 cursor-pointer"
              >
                <ListMusic className="w-4 h-4" />
                播放队列 ({queue.length})
              </button>

              {showShortcuts && (
                <div className="absolute right-0 top-full mt-2 w-72 p-4 rounded-2xl bg-[#111524]/98 backdrop-blur-xl border border-white/15 shadow-2xl z-40 space-y-2 text-xs">
                  <div className="flex items-center justify-between pb-1.5 border-b border-white/10">
                    <span className="font-semibold text-white">音乐播放快捷键</span>
                    <button
                      type="button"
                      onClick={() => setShowShortcuts(false)}
                      className="text-slate-400 hover:text-white cursor-pointer"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  </div>
                  {[
                    ['Space', '播放 / 暂停（全局可用）'],
                    ['Ctrl + ← / →', '上一首 / 下一首（全局可用）'],
                    ['Ctrl + ↑ / ↓', '音量增减 5%（全局可用）'],
                    ['Ctrl + M', '静音切换（全局可用）'],
                    ['← / →', '快退 / 快进 5 秒（全屏页）'],
                    ['P / N', '上一首 / 下一首（全屏页）'],
                    ['L', '切换循环 / 随机模式（全屏页）'],
                    ['[ / ]', '歌词微调 -0.5s / +0.5s（全屏页）'],
                    ['Esc', '收起全屏唱片界面'],
                  ].map(([k, desc]) => (
                    <div key={k} className="flex items-center justify-between gap-2 text-[11px]">
                      <kbd className="px-1.5 py-0.5 rounded bg-white/10 border border-white/15 text-slate-100 font-mono text-[10px]">
                        {k}
                      </kbd>
                      <span className="text-slate-300">{desc}</span>
                    </div>
                  ))}
                  <div className="pt-1.5 border-t border-white/10 text-[10px] text-slate-400">
                    同时支持键盘自带硬件多媒体按键与系统媒体浮窗控制。
                  </div>
                </div>
              )}
            </div>
          </div>

          {/* Center: Rotating Vinyl + Spectrum + Bilingual Synced Lyrics */}
          <div className="relative z-10 flex-1 grid grid-cols-1 lg:grid-cols-12 gap-8 px-10 py-8 min-h-0 max-w-6xl mx-auto w-full items-center">
            {/* Left: Vinyl Disc (+ 360° Radial Ring Canvas) & Multi-Mode Spectrum */}
            <div className="lg:col-span-5 flex flex-col items-center justify-center space-y-5">
              <div className="relative w-72 h-72 sm:w-80 sm:h-80 flex items-center justify-center">
                {/* 360° Radial Spectrum Halo Canvas (visible in 'ring' mode) */}
                <canvas
                  ref={ringCanvasRef}
                  width={340}
                  height={340}
                  className={`absolute inset-0 w-full h-full pointer-events-none transition-opacity duration-300 ${
                    vizMode === 'ring' ? 'opacity-100' : 'opacity-0'
                  }`}
                />
                <div
                  className="relative w-56 h-56 sm:w-64 sm:h-64 rounded-full bg-gradient-to-tr from-zinc-950 via-zinc-800 to-zinc-950 border-4 border-white/10 shadow-2xl flex items-center justify-center"
                  style={{
                    animation: 'spin 18s linear infinite',
                    animationPlayState: playing ? 'running' : 'paused',
                  }}
                >
                  <div className="w-40 h-40 sm:w-44 sm:h-44 rounded-full overflow-hidden border-4 border-black/70 shadow-inner">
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

              {/* Multi-Mode Live Audio Frequency / Waveform Visualizer */}
              <div className="w-full max-w-[360px] flex flex-col items-center gap-2.5">
                {vizMode !== 'ring' && (
                  <canvas
                    ref={spectrumCanvasRef}
                    width={360}
                    height={76}
                    className="w-full h-[76px] opacity-95"
                  />
                )}
                <div className="flex items-center gap-1 p-1 rounded-xl bg-white/[0.05] border border-white/[0.08]">
                  {VISUALIZER_MODES.map((m) => (
                    <button
                      key={m.id}
                      type="button"
                      onClick={() => handleChangeVizMode(m.id)}
                      className={`px-2.5 py-1 rounded-lg text-[11px] font-medium transition cursor-pointer ${
                        vizMode === m.id
                          ? 'bg-accent text-white shadow'
                          : 'text-slate-400 hover:text-slate-200 hover:bg-white/[0.06]'
                      }`}
                    >
                      {m.label}
                    </button>
                  ))}
                </div>
              </div>
            </div>

            {/* Right: Bilingual Synced Lyrics & Bilibili Video Comments */}
            <div className="lg:col-span-7 h-full max-h-[62vh] flex flex-col">
              {/* Top Panel Switcher: Synced Lyrics vs Bilibili Comments */}
              <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
                <div className="inline-flex items-center p-1 rounded-xl bg-white/[0.05] border border-white/[0.08]">
                  <button
                    type="button"
                    onClick={() => {
                      if (rightTab === 'lyrics') {
                        setShowLyricOffsetPanel((v) => !v);
                      } else {
                        setRightTab('lyrics');
                      }
                    }}
                    title={
                      rightTab === 'lyrics'
                        ? showLyricOffsetPanel
                          ? '再次点击收回歌词微调框'
                          : '点击展开歌词实时微调框'
                        : '切换到同步歌词'
                    }
                    className={`px-3 py-1.5 rounded-lg text-xs font-medium flex items-center gap-1.5 cursor-pointer transition ${
                      rightTab === 'lyrics'
                        ? 'bg-accent text-white shadow'
                        : 'text-slate-400 hover:text-slate-200 hover:bg-white/[0.06]'
                    }`}
                  >
                    <Music2 className="w-3.5 h-3.5" />
                    同步歌词
                    {rightTab === 'lyrics' && Math.abs(lyricOffsetSec) >= 0.05 && (
                      <span className="px-1.5 py-0.2 rounded bg-white/20 text-[10px] font-mono tabular-nums">
                        {lyricOffsetSec > 0 ? `+${lyricOffsetSec.toFixed(1)}s` : `${lyricOffsetSec.toFixed(1)}s`}
                      </span>
                    )}
                    {rightTab === 'lyrics' && parsedLyrics.length > 0 && (
                      showLyricOffsetPanel ? (
                        <ChevronUp className="w-3.5 h-3.5 opacity-85" />
                      ) : (
                        <ChevronDown className="w-3.5 h-3.5 opacity-85" />
                      )
                    )}
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setRightTab('comments');
                      setShowLyricOffsetPanel(false);
                    }}
                    className={`px-3 py-1.5 rounded-lg text-xs font-medium flex items-center gap-1.5 cursor-pointer transition ${
                      rightTab === 'comments'
                        ? 'bg-accent text-white shadow'
                        : 'text-slate-400 hover:text-slate-200 hover:bg-white/[0.06]'
                    }`}
                  >
                    <MessageSquare className="w-3.5 h-3.5" />
                    B站评论区
                    {track.bvid && (
                      <span
                        className={`px-1.5 py-0.2 rounded text-[10px] font-mono ${
                          rightTab === 'comments' ? 'bg-white/20 text-white' : 'bg-white/10 text-slate-300'
                        }`}
                      >
                        BV
                      </span>
                    )}
                  </button>
                </div>

                {rightTab === 'lyrics' && (
                  <div className="flex items-center gap-2 text-xs text-slate-400">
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
                )}
              </div>

              {rightTab === 'comments' ? (
                <BiliCommentsPanel bvid={track.bvid} trackTitle={track.title} onToast={showQuickToast} />
              ) : (
                <>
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

                  {/* Per-Track Lyrics Timing Offset Adjuster (Expandable on clicking "同步歌词") */}
                  {parsedLyrics.length > 0 && showLyricOffsetPanel && (
                    <div className="mb-3 px-3.5 py-2.5 rounded-xl bg-white/[0.045] border border-white/[0.09] space-y-2 text-[11px]">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex items-center gap-2 text-slate-300">
                          <span className="font-semibold text-white">歌词实时微调</span>
                          <span className="text-[10px] text-slate-400">
                            当前定位 <b className="text-sky-300 tabular-nums">{formatTime(Math.max(0, currentTime - lyricOffsetSec))}</b>
                          </span>
                        </div>
                        <div className="flex items-center gap-1 flex-wrap">
                          {[-5, -1, -0.5].map((d) => (
                            <button
                              key={d}
                              type="button"
                              onClick={() => adjustLyricOffset(d)}
                              title="歌词提前显示"
                              className="px-2 py-1 rounded-lg bg-white/[0.07] hover:bg-white/18 text-slate-200 font-medium tabular-nums cursor-pointer transition"
                            >
                              {d}s
                            </button>
                          ))}
                          <button
                            type="button"
                            onClick={() => adjustLyricOffset(0)}
                            title="点击重置为 0.0s"
                            className={`px-2.5 py-1 rounded-lg font-bold tabular-nums cursor-pointer transition min-w-[54px] text-center ${
                              Math.abs(lyricOffsetSec) >= 0.05
                                ? 'bg-sky-500/20 border border-sky-400/40 text-sky-200'
                                : 'bg-black/35 text-slate-300 hover:text-white'
                            }`}
                          >
                            {lyricOffsetSec > 0 ? `+${lyricOffsetSec.toFixed(1)}s` : `${lyricOffsetSec.toFixed(1)}s`}
                          </button>
                          {[0.5, 1, 5].map((d) => (
                            <button
                              key={d}
                              type="button"
                              onClick={() => adjustLyricOffset(d)}
                              title="歌词延后显示"
                              className="px-2 py-1 rounded-lg bg-white/[0.07] hover:bg-white/18 text-slate-200 font-medium tabular-nums cursor-pointer transition"
                            >
                              +{d}s
                            </button>
                          ))}
                          <button
                            type="button"
                            onClick={handleSaveLyricOffset}
                            className={`ml-1 px-2.5 py-1 rounded-lg font-semibold flex items-center gap-1 cursor-pointer transition ${
                              Math.abs(lyricOffsetSec - savedLyricOffsetSec) >= 0.05
                                ? 'bg-accent hover:brightness-110 text-white shadow-accent'
                                : 'bg-emerald-500/20 border border-emerald-400/35 text-emerald-200 hover:bg-emerald-500/30'
                            }`}
                          >
                            {Math.abs(lyricOffsetSec - savedLyricOffsetSec) < 0.05 ? (
                              <>
                                <Check className="w-3 h-3" />
                                已保存
                              </>
                            ) : (
                              <>
                                <Save className="w-3 h-3" />
                                保存
                              </>
                            )}
                          </button>
                        </div>
                      </div>

                      {/* Direct drag slider for instant real-time scrubbing of lyrics position */}
                      <div className="flex items-center gap-2.5 text-[10px] text-slate-400">
                        <span className="shrink-0">提前 -45s</span>
                        <input
                          type="range"
                          min={-45}
                          max={45}
                          step={0.5}
                          value={Math.max(-45, Math.min(45, lyricOffsetSec))}
                          onChange={(e) => setLyricOffsetSec(Number(e.target.value))}
                          className="flex-1 accent-sky-400 h-1 cursor-pointer"
                        />
                        <span className="shrink-0">延后 +45s</span>
                      </div>
                      <div className="text-[10px] text-slate-500">
                        💡 懒人技巧：听到某句正在唱时，直接把鼠标移到那句歌词右侧点「对齐到此句」，一步精准同步！
                      </div>
                    </div>
                  )}

                  <div
                    ref={lyricContainerRef}
                    className="relative flex-1 overflow-y-auto pr-3 space-y-5 py-16 mask-gradient"
                  >
                    {parsedLyrics.length === 0 ? (
                      <div className="h-full flex flex-col items-center justify-center text-slate-500 text-sm space-y-2">
                        <Music2 className="w-8 h-8 opacity-40" />
                        <span>{loadingLrc ? '正在云端检索同步歌词...' : '纯音乐或暂无匹配歌词（本地歌曲可在同目录放置同名 .lrc 文件）'}</span>
                      </div>
                    ) : (
                      parsedLyrics.map((entry, idx) => {
                        const active = idx === activeLyricIdx;
                        const displaySec = Math.max(0, entry.time + lyricOffsetSec);
                        return (
                          <div
                            key={`${entry.time}_${idx}`}
                            data-lyric-idx={idx}
                            className={`group flex items-start justify-between gap-3 transition-all duration-200 ${
                              active ? 'text-white' : 'text-slate-400/60 hover:text-slate-200'
                            }`}
                          >
                            <button
                              type="button"
                              onClick={() => handleSeek(displaySec, true)}
                              className={`flex-1 min-w-0 text-left cursor-pointer transition-transform duration-200 ${
                                active ? 'scale-[1.02] origin-left' : ''
                              }`}
                            >
                              <div className="flex items-baseline gap-2">
                                <span className="text-[10px] font-mono text-slate-500 tabular-nums shrink-0">
                                  {formatTime(displaySec)}
                                </span>
                                <div className={active ? 'text-xl font-bold leading-snug' : 'text-base leading-snug'}>
                                  {entry.lines[0]}
                                </div>
                              </div>
                              {entry.lines.slice(1).map((sub, sIdx) => (
                                <div
                                  key={sIdx}
                                  className={active ? 'text-sm text-accent mt-1 pl-10' : 'text-xs text-slate-500 mt-0.5 pl-10'}
                                >
                                  {sub}
                                </div>
                              ))}
                            </button>
                            <button
                              type="button"
                              onClick={() => alignLyricToCurrentTime(entry.time)}
                              title="把当前歌曲时间对齐到这一句歌词"
                              className="opacity-0 group-hover:opacity-100 shrink-0 mt-1 px-2 py-0.5 rounded-md bg-sky-500/20 hover:bg-sky-500/35 border border-sky-400/35 text-[10px] text-sky-200 cursor-pointer transition"
                            >
                              对齐到此句
                            </button>
                          </div>
                        );
                      })
                    )}
                  </div>
                </>
              )}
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
                onChange={(e) => handleSeek(Number(e.target.value))}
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
              onChange={(e) => handleSeek(Number(e.target.value))}
              className="flex-1 accent-indigo-500 h-1 cursor-pointer"
            />
            <span>{formatTime(duration)}</span>
          </div>
        </div>

        {/* Right Actions */}
        <div className="flex items-center gap-2 w-76 justify-end">
          {playlistToast && (
            <div className="fixed bottom-20 right-6 z-[60] px-3.5 py-2 rounded-xl bg-accent text-white text-xs font-medium shadow-2xl">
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
          {track.bvid && (
            <button
              onClick={() => {
                setRightTab('comments');
                setExpanded(true);
              }}
              title="查看与回复当前 B站视频评论区"
              className="px-2 py-1 rounded-lg bg-white/[0.07] hover:bg-white/15 text-[11px] text-slate-200 flex items-center gap-1 cursor-pointer shrink-0"
            >
              <MessageSquare className="w-3 h-3 text-accent" />
              评论
            </button>
          )}
          <button
            onClick={() => setExpanded(true)}
            className="px-2.5 py-1 rounded-lg bg-white/[0.07] hover:bg-white/15 text-[11px] text-slate-200 cursor-pointer shrink-0"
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
