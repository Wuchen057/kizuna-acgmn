import React, { useEffect, useMemo, useRef, useState } from 'react';
import Hls from 'hls.js';
import {
  ArrowLeft,
  Camera,
  ChevronRight,
  CloudDownload,
  FileUp,
  ListVideo,
  Loader2,
  Maximize,
  MessageSquare,
  MessageSquareOff,
  Minimize,
  Pause,
  Play,
  Search,
  Send,
  Settings,
  SkipForward,
  Sparkles,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import type {
  DanmakuItem,
  DanmakuMode,
  MediaEpisode,
  MediaItem,
  OnlineAnimeResult,
} from '@shared/types';
import { formatTime } from '@/lib/constants';

interface VideoPlayerModalProps {
  media: MediaItem;
  episodes: MediaEpisode[];
  currentEpisode: MediaEpisode;
  directStreamOverride?: { title: string; url: string } | null;
  initialSeekSec?: number;
  onChangeEpisode: (ep: MediaEpisode) => void;
  onClose: () => void;
  onProgressUpdated: () => Promise<void>;
}

interface ActiveDanmaku {
  id: string;
  text: string;
  color: string;
  mode: DanmakuMode;
  x: number;
  y: number;
  width: number;
  speed: number;
  ttl: number; // for top/bottom fixed
}

const RATES = [0.75, 1, 1.25, 1.5, 2];
const DM_COLORS = ['#ffffff', '#38bdf8', '#f472b6', '#fbbf24', '#34d399', '#c084fc', '#fb7185'];

export const VideoPlayerModal: React.FC<VideoPlayerModalProps> = ({
  media,
  episodes,
  currentEpisode,
  directStreamOverride,
  initialSeekSec,
  onChangeEpisode,
  onClose,
  onProgressUpdated,
}) => {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const hlsRef = useRef<Hls | null>(null);
  const appliedInitialSeekRef = useRef(false);

  const markedWatchedRef = useRef(currentEpisode.watched);
  const lastSavedSecRef = useRef(currentEpisode.lastPositionSec);

  // Playback states
  const [playing, setPlaying] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [volume, setVolume] = useState(1);
  const [muted, setMuted] = useState(false);
  const [rate, setRate] = useState(1);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [showControls, setShowControls] = useState(true);
  const [errorText, setErrorText] = useState<string | null>(null);
  const [activeOverride, setActiveOverride] = useState<{ title: string; url: string } | null>(
    directStreamOverride ?? null,
  );

  // Resolution / Quality states
  const [qualityLevels, setQualityLevels] = useState<Array<{ index: number; height: number; bitrate: number; label: string }>>([]);
  const [selectedLevel, setSelectedLevel] = useState<number>(-1);
  const [detectedRes, setDetectedRes] = useState<{ width: number; height: number } | null>(null);
  const [showQualityMenu, setShowQualityMenu] = useState(false);

  // Side drawers
  const [drawer, setDrawer] = useState<'none' | 'episodes' | 'danmaku' | 'sources'>('none');

  // Danmaku states
  const [danmakuEnabled, setDanmakuEnabled] = useState(true);
  const [autoMatchDanmaku, setAutoMatchDanmaku] = useState<boolean>(() => {
    try {
      return localStorage.getItem('kizuna_auto_danmaku') !== '0';
    } catch {
      return true;
    }
  });
  const [danmakuOffsetSec, setDanmakuOffsetSec] = useState(0);
  const [danmakuOpacity, setDanmakuOpacity] = useState(0.9);
  const [danmakuFontSize, setDanmakuFontSize] = useState(22);
  const [danmakuArea, setDanmakuArea] = useState<0.35 | 0.6 | 0.95>(0.6);
  const [danmakuPool, setDanmakuPool] = useState<DanmakuItem[]>([]);
  const [dmInput, setDmInput] = useState('');
  const [dmColor, setDmColor] = useState('#ffffff');
  const [dmMode, setDmMode] = useState<DanmakuMode>('scroll');
  const [biliCid, setBiliCid] = useState('');
  const [dmLoading, setDmLoading] = useState(false);
  const [dmNotice, setDmNotice] = useState<string | null>(null);

  // Danmaku animation refs
  const dmPoolRef = useRef<DanmakuItem[]>([]);
  const dmActiveRef = useRef<ActiveDanmaku[]>([]);
  const dmCursorRef = useRef(0);
  const dmPrevTimeRef = useRef(0);
  const dmOffsetRef = useRef(0);

  useEffect(() => {
    dmOffsetRef.current = danmakuOffsetSec;
    // Re-align cursor immediately when user adjusts offset
    const nowT = (videoRef.current?.currentTime ?? 0) + danmakuOffsetSec;
    const idx = dmPoolRef.current.findIndex((d) => d.time >= nowT);
    dmCursorRef.current = idx === -1 ? dmPoolRef.current.length : idx;
    dmPrevTimeRef.current = nowT;
  }, [danmakuOffsetSec]);

  const toggleAutoMatchDanmaku = () => {
    setAutoMatchDanmaku((prev) => {
      const next = !prev;
      try {
        localStorage.setItem('kizuna_auto_danmaku', next ? '1' : '0');
      } catch {
        // ignore storage error
      }
      return next;
    });
  };

  // Online source switcher inside player
  const [srcQuery, setSrcQuery] = useState(media.title);
  const [srcLoading, setSrcLoading] = useState(false);
  const [srcResults, setSrcResults] = useState<OnlineAnimeResult[]>([]);
  const [srcError, setSrcError] = useState<string | null>(null);

  // Screenshot note dialog state
  const [shotPreview, setShotPreview] = useState<{ dataUrl: string; timeSec: number } | null>(null);
  const [shotCaption, setShotCaption] = useState('');
  const [toast, setToast] = useState<string | null>(null);

  const showToast = (msg: string) => {
    setToast(msg);
    setTimeout(() => setToast(null), 3200);
  };

  useEffect(() => {
    setActiveOverride(directStreamOverride ?? null);
  }, [directStreamOverride, currentEpisode.id]);

  const srcUrl = useMemo(() => {
    if (activeOverride?.url) return activeOverride.url;
    if (currentEpisode.localPath) return window.kizuna.toMediaUrl(currentEpisode.localPath);
    return currentEpisode.streamUrl || null;
  }, [activeOverride, currentEpisode]);

  const currentIdx = episodes.findIndex((e) => e.id === currentEpisode.id);
  const nextPlayable = episodes
    .slice(currentIdx + 1)
    .find((e) => Boolean(e.localPath || e.streamUrl));

  // Sync danmaku pool ref sorted by time
  useEffect(() => {
    const sorted = [...danmakuPool].sort((a, b) => a.time - b.time);
    dmPoolRef.current = sorted;
    // Reset cursor to current effective video time
    const nowT = (videoRef.current?.currentTime ?? 0) + dmOffsetRef.current;
    dmCursorRef.current = sorted.findIndex((d) => d.time >= nowT);
    if (dmCursorRef.current === -1) dmCursorRef.current = sorted.length;
    dmPrevTimeRef.current = nowT;
  }, [danmakuPool]);

  // Load local persisted danmaku + Zero-Config Auto-Match online danmaku on episode change
  useEffect(() => {
    let cancelled = false;
    dmActiveRef.current = [];
    dmCursorRef.current = 0;
    dmPrevTimeRef.current = 0;
    setDanmakuOffsetSec(0);
    setDmNotice(null);

    const loadAll = async () => {
      let localList: DanmakuItem[] = [];
      try {
        localList = await window.kizuna.getLocalDanmaku(media.id, currentEpisode.number);
      } catch {
        localList = [];
      }
      if (cancelled) return;
      setDanmakuPool(localList);

      if (!autoMatchDanmaku) return;
      setDmLoading(true);
      try {
        const res = await window.kizuna.fetchOnlineDanmaku(
          media.title,
          currentEpisode.number,
          media.bangumiId,
          media.originalTitle,
        );
        if (cancelled) return;
        setDanmakuPool((prev) => [...prev.filter((d) => d.source === 'local'), ...res.items]);
        setDmNotice(`已自动匹配「${res.source}」（${res.items.length} 条弹幕）`);
        showToast(`已自动挂弹幕：${res.items.length} 条（${res.source.split(' · ')[0]}）`);
      } catch (err) {
        if (cancelled) return;
        setDmNotice(err instanceof Error ? err.message : String(err));
      } finally {
        if (!cancelled) setDmLoading(false);
      }
    };

    loadAll();
    return () => {
      cancelled = true;
    };
  }, [media.id, media.title, media.originalTitle, media.bangumiId, currentEpisode.number]);

  const persistPosition = async (sec: number, forceWatched?: boolean) => {
    if (!Number.isFinite(sec)) return;
    lastSavedSecRef.current = sec;

    // Save unified resume state (remembers exact online source URL / local file + timestamp!)
    const epTitle = activeOverride?.title || currentEpisode.titleCn || currentEpisode.title || `第 ${currentEpisode.number} 话`;
    await window.kizuna.savePlayState(media.id, {
      kind: 'anime',
      episodeId: currentEpisode.id > 0 ? currentEpisode.id : null,
      episodeNumber: currentEpisode.number,
      episodeTitle: epTitle,
      sourceMode: activeOverride
        ? 'online_override'
        : currentEpisode.localPath
          ? 'local'
          : 'online_episode',
      streamUrl: activeOverride?.url || currentEpisode.streamUrl || null,
      overrideTitle: activeOverride?.title || null,
      positionSec: Math.floor(sec),
      durationSec: Math.floor(videoRef.current?.duration || duration || 0),
      updatedAt: new Date().toISOString(),
    });

    if (currentEpisode.id > 0) {
      await window.kizuna.updateEpisode({
        id: currentEpisode.id,
        lastPositionSec: Math.floor(sec),
        ...(forceWatched ? { watched: true } : {}),
      });
      if (forceWatched) {
        markedWatchedRef.current = true;
        await onProgressUpdated();
      }
    }
  };

  // Load video / HLS stream
  useEffect(() => {
    markedWatchedRef.current = currentEpisode.watched;
    lastSavedSecRef.current = currentEpisode.lastPositionSec;
    setErrorText(null);
    setQualityLevels([]);
    setSelectedLevel(-1);
    setDetectedRes(null);
    setShowQualityMenu(false);

    const video = videoRef.current;
    if (!video || !srcUrl) return;

    let hls: Hls | null = null;
    const isHls = /\.m3u8(\?|$)/i.test(srcUrl);

    if (isHls && Hls.isSupported()) {
      hls = new Hls({ enableWorker: true, maxBufferLength: 30 });
      hlsRef.current = hls;
      hls.loadSource(srcUrl);
      hls.attachMedia(video);
      hls.on(Hls.Events.MANIFEST_PARSED, (_e, data) => {
        const levels = (data.levels ?? []).map((lv, idx) => ({
          index: idx,
          height: lv.height || 0,
          bitrate: lv.bitrate || 0,
          label: lv.height
            ? `${lv.height}P`
            : lv.bitrate
              ? `${Math.round(lv.bitrate / 1000)}kbps`
              : `清晰度 ${idx + 1}`,
        }));
        setQualityLevels(levels);
      });
      hls.on(Hls.Events.LEVEL_SWITCHED, (_e, data) => {
        const lv = hls?.levels?.[data.level];
        if (lv?.height) {
          setDetectedRes({ width: lv.width || Math.round((lv.height * 16) / 9), height: lv.height });
        }
      });
      hls.on(Hls.Events.ERROR, (_e, data) => {
        if (data.fatal) {
          setErrorText(`HLS 流加载失败 (${data.details})，请点击右上角「在线换源」切换其他线路。`);
        }
      });
    } else {
      hlsRef.current = null;
      video.src = srcUrl;
    }

    const updateVideoRes = () => {
      if (video.videoHeight > 0) {
        setDetectedRes({ width: video.videoWidth, height: video.videoHeight });
      }
    };

    const onLoadedMetadata = () => {
      setDuration(video.duration || 0);
      updateVideoRes();
      const resumeSec =
        !appliedInitialSeekRef.current && initialSeekSec && initialSeekSec > 3
          ? initialSeekSec
          : !activeOverride && currentEpisode.lastPositionSec > 5
            ? currentEpisode.lastPositionSec
            : 0;
      appliedInitialSeekRef.current = true;
      if (resumeSec > 3 && resumeSec < (video.duration || Infinity) - 12) {
        video.currentTime = resumeSec;
      }
      video.play().catch(() => {});
    };

    video.addEventListener('loadedmetadata', onLoadedMetadata);
    video.addEventListener('resize', updateVideoRes);
    return () => {
      video.removeEventListener('loadedmetadata', onLoadedMetadata);
      video.removeEventListener('resize', updateVideoRes);
      if (video.currentTime > 2) {
        persistPosition(video.currentTime);
      }
      if (hls) {
        hls.destroy();
        hlsRef.current = null;
      }
      video.removeAttribute('src');
      video.load();
    };
  }, [srcUrl, currentEpisode.id]);

  // Real-time 60fps Canvas Danmaku Loop
  useEffect(() => {
    let rafId = 0;
    let lastFrame = performance.now();

    const spawnDanmaku = (item: DanmakuItem, width: number, height: number, ctx: CanvasRenderingContext2D) => {
      ctx.font = `bold ${danmakuFontSize}px "Microsoft YaHei", "PingFang SC", sans-serif`;
      const textWidth = ctx.measureText(item.text).width;
      const laneHeight = danmakuFontSize + 10;
      const maxLanes = Math.max(2, Math.floor((height * danmakuArea) / laneHeight));

      if (item.mode === 'top' || item.mode === 'bottom') {
        const usedY = new Set(dmActiveRef.current.filter((d) => d.mode === item.mode).map((d) => d.y));
        let lane = 0;
        for (let i = 0; i < maxLanes; i++) {
          const candidateY =
            item.mode === 'top'
              ? 48 + i * laneHeight
              : height - 96 - i * laneHeight;
          if (!usedY.has(candidateY)) {
            lane = i;
            break;
          }
        }
        const y = item.mode === 'top' ? 48 + lane * laneHeight : height - 96 - lane * laneHeight;
        dmActiveRef.current.push({
          id: `${item.id}_${Math.random()}`,
          text: item.text,
          color: item.color,
          mode: item.mode,
          x: Math.max(20, (width - textWidth) / 2),
          y,
          width: textWidth,
          speed: 0,
          ttl: 4.2,
        });
      } else {
        // Choose least crowded lane
        let bestLane = Math.floor(Math.random() * maxLanes);
        for (let i = 0; i < maxLanes; i++) {
          const candidateY = 48 + i * laneHeight;
          const blocking = dmActiveRef.current.some(
            (d) => d.mode === 'scroll' && Math.abs(d.y - candidateY) < laneHeight * 0.6 && d.x + d.width > width - 40,
          );
          if (!blocking) {
            bestLane = i;
            break;
          }
        }
        const speed = (width + textWidth) / (7.8 + Math.random() * 1.4);
        dmActiveRef.current.push({
          id: `${item.id}_${Math.random()}`,
          text: item.text,
          color: item.color,
          mode: 'scroll',
          x: width + 16,
          y: 48 + bestLane * laneHeight,
          width: textWidth,
          speed,
          ttl: 0,
        });
      }
    };

    const tick = (now: number) => {
      const dt = Math.min(0.05, (now - lastFrame) / 1000);
      lastFrame = now;

      const canvas = canvasRef.current;
      const video = videoRef.current;
      if (canvas && video) {
        const rect = canvas.getBoundingClientRect();
        if (canvas.width !== Math.floor(rect.width) || canvas.height !== Math.floor(rect.height)) {
          canvas.width = Math.max(1, Math.floor(rect.width));
          canvas.height = Math.max(1, Math.floor(rect.height));
        }
        const ctx = canvas.getContext('2d');
        if (ctx) {
          ctx.clearRect(0, 0, canvas.width, canvas.height);

          if (danmakuEnabled) {
            const t = video.currentTime + dmOffsetRef.current;
            // Detect manual seek
            if (Math.abs(t - dmPrevTimeRef.current) > 1.8) {
              dmActiveRef.current = [];
              const idx = dmPoolRef.current.findIndex((d) => d.time >= t);
              dmCursorRef.current = idx === -1 ? dmPoolRef.current.length : idx;
            }
            dmPrevTimeRef.current = t;

            // Emit newly reached danmaku
            if (!video.paused) {
              let emitted = 0;
              while (
                dmCursorRef.current < dmPoolRef.current.length &&
                dmPoolRef.current[dmCursorRef.current].time <= t &&
                emitted < 12
              ) {
                const nextItem = dmPoolRef.current[dmCursorRef.current++];
                if (t - nextItem.time < 1.5) {
                  spawnDanmaku(nextItem, canvas.width, canvas.height, ctx);
                  emitted++;
                }
              }
            }

            // Draw & update active danmaku
            ctx.save();
            ctx.globalAlpha = danmakuOpacity;
            ctx.font = `bold ${danmakuFontSize}px "Microsoft YaHei", "PingFang SC", sans-serif`;
            ctx.textBaseline = 'top';
            ctx.lineWidth = 3.2;
            ctx.strokeStyle = 'rgba(0, 0, 0, 0.85)';

            const survivors: ActiveDanmaku[] = [];
            for (const d of dmActiveRef.current) {
              if (!video.paused) {
                if (d.mode === 'scroll') {
                  d.x -= d.speed * dt * rate;
                } else {
                  d.ttl -= dt;
                }
              }

              const alive = d.mode === 'scroll' ? d.x + d.width > -20 : d.ttl > 0;
              if (alive) {
                ctx.strokeText(d.text, d.x, d.y);
                ctx.fillStyle = d.color;
                ctx.fillText(d.text, d.x, d.y);
                survivors.push(d);
              }
            }
            dmActiveRef.current = survivors;
            ctx.restore();
          }
        }
      }

      rafId = requestAnimationFrame(tick);
    };

    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
  }, [danmakuEnabled, danmakuOpacity, danmakuFontSize, danmakuArea, rate]);

  // Keyboard shortcuts
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (target && ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName)) return;
      if (shotPreview) return;
      const video = videoRef.current;
      if (!video) return;
      if (e.code === 'Space') {
        e.preventDefault();
        video.paused ? video.play() : video.pause();
      } else if (e.code === 'ArrowRight') {
        e.preventDefault();
        video.currentTime = Math.min(video.duration || 0, video.currentTime + 10);
      } else if (e.code === 'ArrowLeft') {
        e.preventDefault();
        video.currentTime = Math.max(0, video.currentTime - 10);
      } else if (e.key === 'f' || e.key === 'F') {
        toggleFullscreen();
      } else if (e.code === 'Escape' && !document.fullscreenElement) {
        handleClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [shotPreview]);

  useEffect(() => {
    if (!playing || drawer !== 'none') {
      setShowControls(true);
      return;
    }
    const timer = setTimeout(() => setShowControls(false), 3200);
    return () => clearTimeout(timer);
  }, [playing, currentTime, drawer]);

  const handleClose = async () => {
    const video = videoRef.current;
    if (video && video.currentTime > 1) {
      await persistPosition(video.currentTime);
    }
    await onProgressUpdated();
    onClose();
  };

  const togglePlay = () => {
    const video = videoRef.current;
    if (!video) return;
    video.paused ? video.play() : video.pause();
  };

  const toggleFullscreen = async () => {
    if (!containerRef.current) return;
    if (!document.fullscreenElement) {
      await containerRef.current.requestFullscreen();
      setIsFullscreen(true);
    } else {
      await document.exitFullscreen();
      setIsFullscreen(false);
    }
  };

  const handleTimeUpdate = () => {
    const video = videoRef.current;
    if (!video) return;
    const t = video.currentTime;
    setCurrentTime(t);
    if (Math.abs(t - lastSavedSecRef.current) >= 8) {
      persistPosition(t);
    }
    if (!markedWatchedRef.current && video.duration > 30 && t / video.duration >= 0.88 && !activeOverride) {
      persistPosition(t, true);
    }
  };

  const handleSendDanmaku = async (e: React.FormEvent) => {
    e.preventDefault();
    const text = dmInput.trim();
    if (!text) return;
    const time = videoRef.current?.currentTime ?? currentTime;
    const saved = await window.kizuna.sendDanmaku({
      mediaId: media.id,
      episodeNumber: currentEpisode.number,
      time,
      mode: dmMode,
      color: dmColor,
      text,
    });
    setDanmakuPool((prev) => [...prev, saved]);
    // Immediately display on canvas
    const canvas = canvasRef.current;
    if (canvas) {
      const ctx = canvas.getContext('2d');
      if (ctx) {
        ctx.font = `bold ${danmakuFontSize}px "Microsoft YaHei", sans-serif`;
        const w = ctx.measureText(text).width;
        dmActiveRef.current.push({
          id: saved.id,
          text,
          color: dmColor,
          mode: dmMode,
          x: dmMode === 'scroll' ? canvas.width + 12 : Math.max(20, (canvas.width - w) / 2),
          y: dmMode === 'bottom' ? canvas.height - 100 : 56,
          width: w,
          speed: (canvas.width + w) / 7.5,
          ttl: 4.2,
        });
      }
    }
    setDmInput('');
  };

  const handleFetchBiliDanmaku = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!biliCid.trim()) return;
    setDmLoading(true);
    setDmNotice(null);
    try {
      const list = await window.kizuna.fetchBilibiliDanmaku(biliCid.trim());
      setDanmakuPool((prev) => [...prev.filter((d) => d.source === 'local'), ...list]);
      setDmNotice(`成功加载 ${list.length} 条 B站弹幕！`);
      showToast(`已加载 ${list.length} 条 B站弹幕`);
    } catch (err) {
      setDmNotice(err instanceof Error ? err.message : String(err));
    } finally {
      setDmLoading(false);
    }
  };

  const handleFetchAutoDanmaku = async () => {
    setDmLoading(true);
    setDmNotice(null);
    try {
      const res = await window.kizuna.fetchOnlineDanmaku(
        media.title,
        currentEpisode.number,
        media.bangumiId,
        media.originalTitle,
      );
      setDanmakuPool((prev) => [...prev.filter((d) => d.source === 'local'), ...res.items]);
      setDmNotice(`已匹配「${res.source}」，加载 ${res.items.length} 条弹幕`);
      showToast(`已加载 ${res.items.length} 条在线弹幕`);
    } catch (err) {
      setDmNotice(err instanceof Error ? err.message : String(err));
    } finally {
      setDmLoading(false);
    }
  };

  const handleImportXmlDanmaku = async () => {
    const list = await window.kizuna.pickDanmakuFile();
    if (!list) return;
    setDanmakuPool((prev) => [...prev.filter((d) => d.source === 'local'), ...list]);
    setDmNotice(`已导入本地弹幕文件（共 ${list.length} 条）`);
    showToast(`已导入 ${list.length} 条本地弹幕`);
  };

  const handleSearchSources = async (e?: React.FormEvent) => {
    e?.preventDefault();
    if (!srcQuery.trim()) return;
    setSrcLoading(true);
    setSrcError(null);
    try {
      const res = await window.kizuna.searchOnlineAnime(srcQuery.trim());
      setSrcResults(res);
      if (res.length === 0) setSrcError('未搜索到可用 M3U8 片源，可尝试简短关键词（如「芙莉莲」）。');
    } catch (err) {
      setSrcError(err instanceof Error ? err.message : String(err));
    } finally {
      setSrcLoading(false);
    }
  };

  const handleCaptureScreenshot = () => {
    const video = videoRef.current;
    if (!video || video.videoWidth === 0) return;
    video.pause();
    const canvas = document.createElement('canvas');
    canvas.width = video.videoWidth;
    canvas.height = video.videoHeight;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    try {
      ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
      const dataUrl = canvas.toDataURL('image/png');
      setShotPreview({ dataUrl, timeSec: video.currentTime });
      setShotCaption('');
    } catch {
      showToast('当前在线流受跨域限制无法截图（本地视频完美支持）');
    }
  };

  const handleSaveShotNote = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!shotPreview) return;
    await window.kizuna.createNote({
      mediaId: media.id,
      episodeNumber: currentEpisode.number,
      timestampSec: Math.floor(shotPreview.timeSec),
      content: shotCaption.trim() || `第 ${currentEpisode.number} 话名场面截图 (${formatTime(shotPreview.timeSec)})`,
      imageDataUrl: shotPreview.dataUrl,
    });
    await onProgressUpdated();
    setShotPreview(null);
    showToast('已保存名场面截图到作品鉴赏笔记！');
  };

  const currentQualityText = useMemo(() => {
    if (selectedLevel >= 0 && qualityLevels[selectedLevel]) {
      return qualityLevels[selectedLevel].label;
    }
    if (detectedRes?.height) {
      if (detectedRes.height >= 2000) return '4K';
      if (detectedRes.height >= 1000) return '1080P';
      if (detectedRes.height >= 700) return '720P';
      if (detectedRes.height >= 450) return '480P';
      return `${detectedRes.height}P`;
    }
    return '清晰度';
  }, [selectedLevel, qualityLevels, detectedRes]);

  return (
    <div
      ref={containerRef}
      onMouseMove={() => setShowControls(true)}
      className="fixed inset-0 z-50 bg-black flex flex-col select-none"
    >
      {/* Safe 38px Windows Titlebar Strip (prevents overlap with native ─ □ × buttons!) */}
      {!isFullscreen && (
        <div className="h-[38px] shrink-0 drag-region bg-[#0b0d14] border-b border-white/[0.06] flex items-center px-4 text-[11px] text-slate-400 z-40">
          <span className="truncate pr-36">Kizuna 动画影院 · {media.title}</span>
        </div>
      )}

      {/* Main Player Container below titlebar */}
      <div className="flex-1 relative flex flex-col min-h-0 overflow-hidden">
      {/* Top Bar */}
      <div
        className={`absolute inset-x-0 top-0 z-30 px-5 py-3.5 bg-gradient-to-b from-black/90 to-transparent flex items-center justify-between gap-4 no-drag transition-opacity duration-300 ${
          showControls ? 'opacity-100' : 'opacity-0 pointer-events-none'
        }`}
      >
        <div className="flex items-center gap-3 min-w-0">
          <button
            onClick={handleClose}
            className="px-3 py-1.5 rounded-xl bg-white/12 hover:bg-white/22 text-xs text-white font-medium flex items-center gap-1.5 shrink-0 cursor-pointer transition"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            返回主界面
          </button>
          <div className="min-w-0">
            <div className="text-sm font-semibold text-white truncate">{media.title}</div>
            <div className="text-xs text-slate-300/85 truncate flex items-center gap-2">
              <span>
                {activeOverride
                  ? `在线直连 · ${activeOverride.title}`
                  : `第 ${currentEpisode.number} 话 · ${currentEpisode.titleCn || currentEpisode.title}`}
              </span>
              {detectedRes && (
                <span className="px-1.5 py-0.5 rounded bg-emerald-500/25 text-emerald-200 text-[10px] font-semibold">
                  {currentQualityText} ({detectedRes.width}×{detectedRes.height})
                </span>
              )}
              <span className="px-1.5 py-0.5 rounded bg-white/10 text-[10px]">
                {dmLoading ? '自动匹配弹幕中...' : `弹幕 ${danmakuPool.length} 条`}
              </span>
            </div>
          </div>
        </div>
        <div className="flex items-center gap-2 shrink-0">
          <button
            onClick={async () => {
              const target = activeOverride?.url || currentEpisode.localPath || currentEpisode.streamUrl;
              if (!target) return;
              const startPos = videoRef.current?.currentTime ?? currentTime;
              videoRef.current?.pause();
              const res = await window.kizuna.launchMpvPlayback({
                mediaId: media.id,
                episodeId: currentEpisode.id > 0 ? currentEpisode.id : null,
                episodeNumber: currentEpisode.number,
                title: `${media.title} - ${activeOverride?.title || currentEpisode.titleCn || currentEpisode.title}`,
                target,
                startSec: startPos,
              });
              showToast(res.message);
              if (res.launched) {
                setTimeout(() => onClose(), 600);
              }
            }}
            title="切换至本地 MPV 引擎（支持 ASS 特效字幕 / 10bit MKV / Anime4K 超分）"
            className="px-3 py-1.5 rounded-xl bg-emerald-500/20 hover:bg-emerald-500/35 border border-emerald-400/35 text-xs text-emerald-200 font-medium cursor-pointer transition"
          >
            MPV 硬解
          </button>
          <button
            onClick={() => {
              const next = drawer === 'sources' ? 'none' : 'sources';
              setDrawer(next);
              if (next === 'sources' && srcResults.length === 0) handleSearchSources();
            }}
            className={`px-3 py-1.5 rounded-xl text-xs flex items-center gap-1.5 cursor-pointer transition ${
              drawer === 'sources' ? 'bg-accent text-white' : 'bg-white/10 hover:bg-white/20 text-white'
            }`}
          >
            <Search className="w-3.5 h-3.5" />
            在线换源 / 画质线路
          </button>
          <button
            onClick={() => setDrawer(drawer === 'danmaku' ? 'none' : 'danmaku')}
            className={`px-3 py-1.5 rounded-xl text-xs flex items-center gap-1.5 cursor-pointer transition ${
              drawer === 'danmaku' ? 'bg-accent text-white' : 'bg-white/10 hover:bg-white/20 text-white'
            }`}
          >
            <MessageSquare className="w-3.5 h-3.5" />
            弹幕设置
          </button>
          <button
            onClick={() => setDrawer(drawer === 'episodes' ? 'none' : 'episodes')}
            className={`px-3 py-1.5 rounded-xl text-xs flex items-center gap-1.5 cursor-pointer transition ${
              drawer === 'episodes' ? 'bg-accent text-white' : 'bg-white/10 hover:bg-white/20 text-white'
            }`}
          >
            <ListVideo className="w-3.5 h-3.5" />
            选集 ({episodes.length})
          </button>
        </div>
      </div>

      {/* Video + Danmaku Canvas Surface */}
      <div className="flex-1 relative flex items-center justify-center overflow-hidden bg-black">
        <video
          ref={videoRef}
          crossOrigin="anonymous"
          onClick={togglePlay}
          onDoubleClick={toggleFullscreen}
          onPlay={() => setPlaying(true)}
          onPause={() => setPlaying(false)}
          onTimeUpdate={handleTimeUpdate}
          onEnded={() => {
            if (!activeOverride) persistPosition(duration, true);
            if (nextPlayable) onChangeEpisode(nextPlayable);
          }}
          onError={() =>
            setErrorText('视频流加载失败或编码不兼容，可点击右上角「在线搜源 / 换源」切换其它 M3U8 线路，或绑定本地 MP4/WebM 视频。')
          }
          className="w-full h-full object-contain"
        />

        {/* Real-time 60fps Danmaku Canvas */}
        <canvas
          ref={canvasRef}
          className="absolute inset-0 w-full h-full pointer-events-none z-10"
        />

        {errorText && (
          <div className="absolute inset-x-0 top-1/2 -translate-y-1/2 mx-auto max-w-lg p-5 rounded-2xl bg-[#131724]/95 border border-rose-500/40 text-center space-y-2 z-20">
            <div className="text-sm font-semibold text-rose-300">播放遇到问题</div>
            <p className="text-xs text-slate-300 leading-relaxed">{errorText}</p>
          </div>
        )}

        {toast && (
          <div className="absolute top-20 left-1/2 -translate-x-1/2 px-4 py-2 rounded-xl bg-accent text-white text-xs font-medium shadow-xl z-30">
            {toast}
          </div>
        )}

        {/* Side Drawer: Episodes */}
        {drawer === 'episodes' && (
          <div className="absolute right-0 top-16 bottom-28 w-80 bg-[#111524]/95 backdrop-blur-xl border-l border-white/10 p-4 overflow-y-auto z-30 space-y-1.5">
            <div className="flex items-center justify-between pb-2 mb-1 border-b border-white/10">
              <span className="text-xs font-semibold text-slate-200">剧集列表</span>
              <button onClick={() => setDrawer('none')} className="text-slate-400 hover:text-white cursor-pointer">
                <ChevronRight className="w-4 h-4" />
              </button>
            </div>
            {episodes.map((ep) => {
              const playable = Boolean(ep.localPath || ep.streamUrl);
              const active = !activeOverride && ep.id === currentEpisode.id;
              return (
                <button
                  key={ep.id}
                  disabled={!playable}
                  onClick={() => {
                    setActiveOverride(null);
                    onChangeEpisode(ep);
                    setDrawer('none');
                  }}
                  className={`w-full text-left px-3 py-2 rounded-xl text-xs transition flex items-center justify-between gap-2 ${
                    active
                      ? 'bg-accent text-white font-medium'
                      : playable
                        ? 'bg-white/[0.05] hover:bg-white/10 text-slate-200 cursor-pointer'
                        : 'text-slate-600 cursor-not-allowed'
                  }`}
                >
                  <span className="truncate">
                    {String(ep.number).padStart(2, '0')} · {ep.titleCn || ep.title}
                  </span>
                  {ep.watched && <span className="text-[10px] opacity-75 shrink-0">已看</span>}
                </button>
              );
            })}
          </div>
        )}

        {/* Side Drawer: Danmaku Controls & Loaders */}
        {drawer === 'danmaku' && (
          <div className="absolute right-0 top-16 bottom-28 w-88 bg-[#111524]/95 backdrop-blur-xl border-l border-white/10 p-4 overflow-y-auto z-30 space-y-4">
            <div className="flex items-center justify-between pb-2 border-b border-white/10">
              <span className="text-xs font-semibold text-white">弹幕引擎与弹幕源 ({danmakuPool.length} 条)</span>
              <button onClick={() => setDrawer('none')} className="text-slate-400 hover:text-white cursor-pointer">
                <ChevronRight className="w-4 h-4" />
              </button>
            </div>

            {/* Online Danmaku Loaders */}
            <div className="space-y-2.5">
              <div className="flex items-center justify-between px-3 py-2 rounded-xl bg-white/[0.04] border border-white/10 text-xs">
                <div>
                  <div className="text-slate-200 font-medium">开播自动匹配弹幕</div>
                  <div className="text-[10px] text-slate-400">免配置直连 B站正片 / 港澳台弹幕池</div>
                </div>
                <button
                  type="button"
                  onClick={toggleAutoMatchDanmaku}
                  className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold cursor-pointer transition ${
                    autoMatchDanmaku
                      ? 'bg-emerald-500/25 border border-emerald-400/40 text-emerald-200'
                      : 'bg-white/10 text-slate-400'
                  }`}
                >
                  {autoMatchDanmaku ? '已开启' : '已关闭'}
                </button>
              </div>

              <button
                onClick={handleFetchAutoDanmaku}
                disabled={dmLoading}
                className="w-full py-2 px-3 rounded-xl bg-accent hover:brightness-110 text-white text-xs font-medium flex items-center justify-center gap-1.5 cursor-pointer"
              >
                {dmLoading ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <CloudDownload className="w-3.5 h-3.5" />}
                免配置一键匹配弹幕 (B站 / 港澳台 / 弹弹play)
              </button>

              <form onSubmit={handleFetchBiliDanmaku} className="flex gap-1.5">
                <input
                  value={biliCid}
                  onChange={(e) => setBiliCid(e.target.value)}
                  placeholder="输入 B站 CID（纯数字）直连拉取..."
                  className="flex-1 px-2.5 py-1.5 rounded-lg bg-black/45 border border-white/10 text-xs text-white focus:outline-none focus:border-indigo-400"
                />
                <button
                  type="submit"
                  disabled={dmLoading}
                  className="px-3 py-1.5 rounded-lg bg-sky-500/85 hover:bg-sky-500 text-white text-xs cursor-pointer"
                >
                  拉取
                </button>
              </form>

              <button
                onClick={handleImportXmlDanmaku}
                className="w-full py-2 px-3 rounded-xl bg-white/[0.08] hover:bg-white/15 text-slate-200 text-xs flex items-center justify-center gap-1.5 cursor-pointer"
              >
                <FileUp className="w-3.5 h-3.5" />
                导入本地 XML / JSON 弹幕文件
              </button>

              {dmNotice && (
                <div className="p-2.5 rounded-xl bg-white/[0.05] border border-white/10 text-[11px] text-slate-300 leading-relaxed">
                  {dmNotice}
                </div>
              )}
            </div>

            {/* Display Sliders & Timeline Offset */}
            <div className="space-y-3 pt-2 border-t border-white/10 text-xs">
              <div>
                <div className="flex justify-between text-slate-300 mb-1.5">
                  <span>时间轴微调（对齐不同片源）</span>
                  <span className="tabular-nums text-sky-300 font-semibold">
                    {danmakuOffsetSec > 0 ? `+${danmakuOffsetSec}s` : `${danmakuOffsetSec}s`}
                  </span>
                </div>
                <div className="grid grid-cols-5 gap-1 mb-1.5">
                  {[-5, -1, 0, 1, 5].map((delta) => (
                    <button
                      key={delta}
                      type="button"
                      onClick={() =>
                        setDanmakuOffsetSec((prev) =>
                          delta === 0 ? 0 : Math.max(-30, Math.min(30, prev + delta)),
                        )
                      }
                      className="py-1 rounded-md bg-white/[0.06] hover:bg-white/15 text-[11px] text-slate-200 cursor-pointer"
                    >
                      {delta === 0 ? '重置' : delta > 0 ? `+${delta}s` : `${delta}s`}
                    </button>
                  ))}
                </div>
                <input
                  type="range"
                  min={-30}
                  max={30}
                  step={0.5}
                  value={danmakuOffsetSec}
                  onChange={(e) => setDanmakuOffsetSec(Number(e.target.value))}
                  className="w-full accent-sky-400"
                />
              </div>

              <div>
                <div className="flex justify-between text-slate-300 mb-1">
                  <span>透明度</span>
                  <span>{Math.round(danmakuOpacity * 100)}%</span>
                </div>
                <input
                  type="range"
                  min={0.2}
                  max={1}
                  step={0.05}
                  value={danmakuOpacity}
                  onChange={(e) => setDanmakuOpacity(Number(e.target.value))}
                  className="w-full accent-indigo-500"
                />
              </div>

              <div>
                <div className="flex justify-between text-slate-300 mb-1">
                  <span>字号</span>
                  <span>{danmakuFontSize}px</span>
                </div>
                <input
                  type="range"
                  min={14}
                  max={34}
                  step={1}
                  value={danmakuFontSize}
                  onChange={(e) => setDanmakuFontSize(Number(e.target.value))}
                  className="w-full accent-indigo-500"
                />
              </div>

              <div>
                <div className="text-slate-300 mb-1.5">显示区域</div>
                <div className="grid grid-cols-3 gap-1.5">
                  {[
                    { val: 0.35 as const, label: '顶部 1/3' },
                    { val: 0.6 as const, label: '半屏' },
                    { val: 0.95 as const, label: '全屏' },
                  ].map((opt) => (
                    <button
                      key={opt.label}
                      onClick={() => setDanmakuArea(opt.val)}
                      className={`py-1.5 rounded-lg text-xs cursor-pointer ${
                        danmakuArea === opt.val ? 'bg-accent text-white' : 'bg-white/[0.06] text-slate-300'
                      }`}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
              </div>
            </div>
          </div>
        )}

        {/* Side Drawer: Online Source Switcher */}
        {drawer === 'sources' && (
          <div className="absolute right-0 top-16 bottom-28 w-96 bg-[#111524]/95 backdrop-blur-xl border-l border-white/10 p-4 overflow-y-auto z-30 space-y-3">
            <div className="flex items-center justify-between pb-2 border-b border-white/10">
              <span className="text-xs font-semibold text-white">在线聚合搜片源 (M3U8 直播)</span>
              <button onClick={() => setDrawer('none')} className="text-slate-400 hover:text-white cursor-pointer">
                <ChevronRight className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleSearchSources} className="flex gap-1.5">
              <input
                value={srcQuery}
                onChange={(e) => setSrcQuery(e.target.value)}
                placeholder="输入番剧名搜索在线源..."
                className="flex-1 px-3 py-1.5 rounded-lg bg-black/45 border border-white/10 text-xs text-white focus:outline-none focus:border-indigo-400"
              />
              <button
                type="submit"
                disabled={srcLoading}
                className="px-3 py-1.5 rounded-lg bg-accent text-white text-xs cursor-pointer"
              >
                {srcLoading ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : '搜源'}
              </button>
            </form>

            {srcError && <div className="text-xs text-rose-300">{srcError}</div>}

            <div className="space-y-3">
              {srcResults.map((res, idx) => {
                const line = res.lines[0];
                if (!line) return null;
                return (
                  <div key={`${res.sourceId}_${res.vodId}_${idx}`} className="p-3 rounded-xl bg-white/[0.04] border border-white/10 space-y-2">
                    <div className="flex items-center justify-between gap-2">
                      <div className="text-xs font-semibold text-white truncate">{res.title}</div>
                      <div className="flex items-center gap-1 shrink-0">
                        {res.resolutionLabel && (
                          <span
                            className={`text-[10px] px-1.5 py-0.5 rounded font-semibold ${
                              (res.resolutionHeight ?? 0) >= 1000
                                ? 'bg-cyan-500/25 text-cyan-200 border border-cyan-400/35'
                                : (res.resolutionHeight ?? 0) >= 700 || (res.resolutionHeight ?? 0) === 0
                                  ? 'bg-emerald-500/20 text-emerald-200'
                                  : 'bg-amber-500/20 text-amber-200'
                            }`}
                          >
                            {res.resolutionLabel}
                          </span>
                        )}
                        <span className="text-[10px] px-1.5 py-0.5 rounded bg-indigo-500/25 text-indigo-200">
                          {res.sourceName.split(' ')[0]}
                        </span>
                      </div>
                    </div>
                    <div className="text-[11px] text-slate-400">
                      {res.remarks || `${line.episodes.length} 集`} · 线路：{line.lineName}
                    </div>
                    <div className="flex flex-wrap gap-1.5 max-h-36 overflow-y-auto pt-1">
                      {line.episodes.map((ep, eIdx) => (
                        <button
                          key={`${ep.url}_${eIdx}`}
                          onClick={() => {
                            setActiveOverride({ title: `${res.title} · ${ep.title}`, url: ep.url });
                            showToast(`已切换线路播放：${ep.title}`);
                          }}
                          className={`px-2 py-1 rounded-md text-[11px] cursor-pointer transition ${
                            activeOverride?.url === ep.url
                              ? 'bg-accent text-white'
                              : 'bg-white/[0.07] hover:bg-white/15 text-slate-200'
                          }`}
                        >
                          {ep.title}
                        </button>
                      ))}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        )}
      </div>

      {/* Bottom Controls + Live Danmaku Send Bar */}
      <div
        className={`absolute inset-x-0 bottom-0 z-30 px-6 pb-4 pt-10 bg-gradient-to-t from-black/95 via-black/75 to-transparent space-y-2.5 transition-opacity duration-300 ${
          showControls ? 'opacity-100' : 'opacity-0 pointer-events-none'
        }`}
      >
        <input
          type="range"
          min={0}
          max={duration || 1}
          step={0.5}
          value={currentTime}
          onChange={(e) => {
            const val = Number(e.target.value);
            if (videoRef.current) videoRef.current.currentTime = val;
            setCurrentTime(val);
          }}
          className="w-full accent-indigo-500 h-1.5 cursor-pointer"
        />

        <div className="flex flex-wrap items-center justify-between gap-3">
          {/* Left: Play + Next + Time */}
          <div className="flex items-center gap-2.5">
            <button
              onClick={togglePlay}
              className="w-9 h-9 rounded-xl bg-white/15 hover:bg-white/25 text-white flex items-center justify-center cursor-pointer"
            >
              {playing ? <Pause className="w-4 h-4 fill-current" /> : <Play className="w-4 h-4 fill-current" />}
            </button>
            {nextPlayable && (
              <button
                onClick={() => {
                  setActiveOverride(null);
                  onChangeEpisode(nextPlayable);
                }}
                title={`下一话：第 ${nextPlayable.number} 话`}
                className="w-8 h-8 rounded-xl hover:bg-white/15 text-slate-200 flex items-center justify-center cursor-pointer"
              >
                <SkipForward className="w-4 h-4" />
              </button>
            )}
            <span className="text-xs text-slate-200 tabular-nums">
              {formatTime(currentTime)} / {formatTime(duration)}
            </span>
          </div>

          {/* Center: Live Danmaku Toggle & Send Bar */}
          <form onSubmit={handleSendDanmaku} className="flex-1 max-w-md flex items-center gap-1.5 bg-white/10 rounded-xl px-2 py-1 border border-white/10">
            <button
              type="button"
              onClick={() => setDanmakuEnabled((v) => !v)}
              title={danmakuEnabled ? '关闭弹幕' : '开启弹幕'}
              className={`p-1 rounded-lg cursor-pointer ${danmakuEnabled ? 'text-sky-300' : 'text-slate-500'}`}
            >
              {danmakuEnabled ? <MessageSquare className="w-4 h-4" /> : <MessageSquareOff className="w-4 h-4" />}
            </button>

            <div className="flex items-center gap-1">
              {DM_COLORS.slice(0, 4).map((c) => (
                <button
                  key={c}
                  type="button"
                  onClick={() => setDmColor(c)}
                  className={`w-3 h-3 rounded-full cursor-pointer border ${
                    dmColor === c ? 'border-white scale-125' : 'border-transparent opacity-60'
                  }`}
                  style={{ backgroundColor: c }}
                />
              ))}
            </div>

            <select
              value={dmMode}
              onChange={(e) => setDmMode(e.target.value as DanmakuMode)}
              className="bg-transparent text-[11px] text-slate-200 focus:outline-none cursor-pointer"
            >
              <option value="scroll" className="bg-[#131724]">滚动</option>
              <option value="top" className="bg-[#131724]">顶部</option>
              <option value="bottom" className="bg-[#131724]">底部</option>
            </select>

            <input
              value={dmInput}
              onChange={(e) => setDmInput(e.target.value)}
              placeholder="发一条友善的弹幕见证当下..."
              className="flex-1 min-w-0 bg-transparent text-xs text-white placeholder:text-slate-400 focus:outline-none px-1"
            />
            <button
              type="submit"
              className="px-2.5 py-1 rounded-lg bg-accent hover:brightness-110 text-white text-xs flex items-center gap-1 cursor-pointer"
            >
              <Send className="w-3 h-3" />
              发送
            </button>
          </form>

          {/* Right: Quality Selector + Screenshot + Rate + Volume + Fullscreen */}
          <div className="flex items-center gap-2 relative">
            {/* Quality / Resolution Selector */}
            <div className="relative">
              <button
                onClick={() => setShowQualityMenu((v) => !v)}
                className="px-2.5 py-1.5 rounded-xl bg-white/12 hover:bg-white/20 text-xs text-white font-medium flex items-center gap-1 cursor-pointer"
              >
                <Settings className="w-3.5 h-3.5 text-emerald-300" />
                {currentQualityText}
              </button>
              {showQualityMenu && (
                <div className="absolute bottom-11 right-0 w-52 p-2 rounded-2xl bg-[#121624]/95 backdrop-blur-xl border border-white/15 shadow-2xl space-y-1 z-40">
                  <div className="px-2.5 py-1 text-[10px] text-slate-400 border-b border-white/10">
                    当前实际画面：{detectedRes ? `${detectedRes.width} × ${detectedRes.height}` : '检测中...'}
                  </div>
                  {qualityLevels.length > 1 ? (
                    <>
                      <button
                        onClick={() => {
                          setSelectedLevel(-1);
                          if (hlsRef.current) hlsRef.current.currentLevel = -1;
                          setShowQualityMenu(false);
                          showToast('已切换为自动自适应清晰度');
                        }}
                        className={`w-full text-left px-2.5 py-1.5 rounded-lg text-xs cursor-pointer ${
                          selectedLevel === -1 ? 'bg-accent text-white' : 'text-slate-200 hover:bg-white/10'
                        }`}
                      >
                        自动（最高画质优先）
                      </button>
                      {qualityLevels.map((lv) => (
                        <button
                          key={lv.index}
                          onClick={() => {
                            setSelectedLevel(lv.index);
                            if (hlsRef.current) hlsRef.current.currentLevel = lv.index;
                            setShowQualityMenu(false);
                            showToast(`已切换清晰度：${lv.label}`);
                          }}
                          className={`w-full text-left px-2.5 py-1.5 rounded-lg text-xs cursor-pointer flex justify-between ${
                            selectedLevel === lv.index ? 'bg-accent text-white' : 'text-slate-200 hover:bg-white/10'
                          }`}
                        >
                          <span>{lv.label}</span>
                          {lv.bitrate > 0 && (
                            <span className="text-[10px] opacity-70">{Math.round(lv.bitrate / 1000)}k</span>
                          )}
                        </button>
                      ))}
                    </>
                  ) : (
                    <div className="px-2.5 py-1.5 text-[11px] text-slate-300 leading-relaxed">
                      当前单线路固定画质为 <b>{currentQualityText}</b>。如需 1080P/更高画质，可点击下方切换其他片源线路。
                    </div>
                  )}
                  <button
                    onClick={() => {
                      setShowQualityMenu(false);
                      setDrawer('sources');
                      if (srcResults.length === 0) handleSearchSources();
                    }}
                    className="w-full mt-1 py-1.5 px-2.5 rounded-lg bg-white/10 hover:bg-white/15 text-xs text-indigo-300 cursor-pointer text-center"
                  >
                    切换其他片源线路 →
                  </button>
                </div>
              )}
            </div>

            <button
              onClick={handleCaptureScreenshot}
              className="px-3 py-1.5 rounded-xl bg-accent/85 hover:bg-accent text-white text-xs font-medium flex items-center gap-1.5 cursor-pointer"
            >
              <Camera className="w-3.5 h-3.5" />
              截图笔记
            </button>

            <select
              value={rate}
              onChange={(e) => {
                const next = Number(e.target.value);
                setRate(next);
                if (videoRef.current) videoRef.current.playbackRate = next;
              }}
              className="bg-white/10 rounded-lg px-2 py-1 text-xs text-white focus:outline-none cursor-pointer"
            >
              {RATES.map((r) => (
                <option key={r} value={r} className="bg-[#131724]">
                  {r}x
                </option>
              ))}
            </select>

            <div className="flex items-center gap-1.5">
              <button
                onClick={() => {
                  const nextMuted = !muted;
                  setMuted(nextMuted);
                  if (videoRef.current) videoRef.current.muted = nextMuted;
                }}
                className="text-slate-200 hover:text-white cursor-pointer"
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
                  if (videoRef.current) {
                    videoRef.current.volume = v;
                    videoRef.current.muted = v === 0;
                  }
                }}
                className="w-16 accent-indigo-500 h-1 cursor-pointer"
              />
            </div>

            <button
              onClick={toggleFullscreen}
              className="w-8 h-8 rounded-xl hover:bg-white/15 text-slate-200 flex items-center justify-center cursor-pointer"
            >
              {isFullscreen ? <Minimize className="w-4 h-4" /> : <Maximize className="w-4 h-4" />}
            </button>
          </div>
        </div>
      </div>

      {/* End Main Player Container */}
      </div>

      {/* Screenshot Note Overlay */}
      {shotPreview && (
        <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center p-4">
          <form
            onSubmit={handleSaveShotNote}
            className="w-full max-w-lg rounded-3xl bg-[#131724] border border-white/15 p-5 space-y-4 shadow-2xl"
          >
            <div className="flex items-center justify-between">
              <div className="text-sm font-bold text-white flex items-center gap-1.5">
                <Sparkles className="w-4 h-4 text-indigo-300" />
                保存名场面截图 · 第 {currentEpisode.number} 话 ({formatTime(shotPreview.timeSec)})
              </div>
              <button type="button" onClick={() => setShotPreview(null)} className="text-slate-400 hover:text-white cursor-pointer">
                <X className="w-4 h-4" />
              </button>
            </div>
            <img
              src={shotPreview.dataUrl}
              alt="截图预览"
              className="w-full aspect-video object-cover rounded-xl border border-white/10"
            />
            <textarea
              rows={3}
              autoFocus
              value={shotCaption}
              onChange={(e) => setShotCaption(e.target.value)}
              placeholder="写下这一帧的台词或你的感想..."
              className="w-full px-3.5 py-2.5 rounded-xl bg-black/40 border border-white/10 text-sm text-white focus:outline-none focus:border-indigo-500"
            />
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setShotPreview(null)}
                className="px-4 py-2 rounded-xl bg-white/[0.06] text-xs text-slate-300 cursor-pointer"
              >
                取消
              </button>
              <button
                type="submit"
                className="px-4 py-2 rounded-xl bg-accent text-xs text-white font-medium cursor-pointer"
              >
                存入鉴赏笔记
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};
