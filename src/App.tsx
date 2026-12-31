import React, { lazy, Suspense, useCallback, useEffect, useState } from 'react';
import { Loader2 } from 'lucide-react';
import type {
  AppUpdateState,
  DashboardStats,
  MediaDetailBundle,
  MediaEpisode,
  MediaItem,
  MediaType,
  MusicTrack,
  UserPreferences,
} from '@shared/types';
import { Sidebar, type NavTab } from '@/components/Sidebar';
import { DashboardView } from '@/components/DashboardView';
import { PosterWallView } from '@/components/PosterWallView';
import type { ComicReaderChapter } from '@/components/ComicReaderModal';
import type { NovelReaderSource } from '@/components/NovelReaderModal';
import { resolveCoverSrc } from '@/lib/constants';
import {
  applyAccentColor,
  BUILTIN_WALLPAPERS,
  extractAccentFromImage,
  THEME_PRESETS,
} from '@/lib/theme';

// Code-split heavy views & all 4 players/readers so cold startup stays tiny & instant!
const MediaDetailView = lazy(() =>
  import('@/components/MediaDetailView').then((m) => ({ default: m.MediaDetailView })),
);
const AddMediaModal = lazy(() =>
  import('@/components/AddMediaModal').then((m) => ({ default: m.AddMediaModal })),
);
const VideoPlayerModal = lazy(() =>
  import('@/components/VideoPlayerModal').then((m) => ({ default: m.VideoPlayerModal })),
);
const ComicReaderModal = lazy(() =>
  import('@/components/ComicReaderModal').then((m) => ({ default: m.ComicReaderModal })),
);
const NovelReaderModal = lazy(() =>
  import('@/components/NovelReaderModal').then((m) => ({ default: m.NovelReaderModal })),
);
const MusicPlayerBar = lazy(() =>
  import('@/components/MusicPlayerBar').then((m) => ({ default: m.MusicPlayerBar })),
);
const AnnualReportView = lazy(() =>
  import('@/components/AnnualReportView').then((m) => ({ default: m.AnnualReportView })),
);
const CharacterGuessrView = lazy(() =>
  import('@/components/CharacterGuessrView').then((m) => ({ default: m.CharacterGuessrView })),
);
const SourcesSettingsView = lazy(() =>
  import('@/components/SourcesSettingsView').then((m) => ({ default: m.SourcesSettingsView })),
);

const LazyFallback: React.FC<{ fullscreen?: boolean }> = ({ fullscreen }) => (
  <div
    className={
      fullscreen
        ? 'fixed inset-0 z-50 bg-black/85 backdrop-blur-md flex items-center justify-center gap-2.5 text-sm text-slate-200'
        : 'w-full py-24 flex items-center justify-center gap-2.5 text-sm text-slate-400'
    }
  >
    <Loader2 className="w-5 h-5 animate-spin text-accent" />
    <span>模块按需加载中...</span>
  </div>
);

const FALLBACK_PREFS: UserPreferences = {
  dynamicTheme: true,
  accentPreset: 'indigo',
  wallpaperMode: 'builtin',
  wallpaperBuiltin: 'aurora',
  wallpaperCustomPath: null,
  wallpaperOpacity: 0.28,
  wallpaperBlur: 8,
  dandanAppId: '',
  dandanAppSecret: '',
  customDanmakuApi: '',
  biliSessdata: '',
  biliJct: '',
  biliUserName: '',
  biliUserAvatar: '',
  mpvPath: '',
  preferMpvForLocal: false,
  mpvHardwareDecode: true,
  mpvAnime4K: true,
  autoCheckUpdate: true,
  updateMirrorUrl: '',
};

const MUSIC_DOCK_STORAGE_KEY = 'kizuna_music_dock_session_v1';

interface RestoredMusicSession {
  queue: MusicTrack[];
  currentIndex: number;
  positionSec: number;
  durationSec: number;
  playMode: 'list' | 'one' | 'shuffle';
  volume: number;
}

function loadSavedMusicSession(): RestoredMusicSession | null {
  try {
    const raw = localStorage.getItem(MUSIC_DOCK_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<RestoredMusicSession>;
    if (!Array.isArray(parsed.queue) || parsed.queue.length === 0) return null;
    const idx = Math.max(0, Math.min(parsed.queue.length - 1, Number(parsed.currentIndex ?? 0)));
    return {
      queue: parsed.queue,
      currentIndex: idx,
      positionSec: Math.max(0, Number(parsed.positionSec ?? 0)),
      durationSec: Math.max(0, Number(parsed.durationSec ?? 0)),
      playMode: parsed.playMode === 'one' || parsed.playMode === 'shuffle' ? parsed.playMode : 'list',
      volume: typeof parsed.volume === 'number' ? Math.max(0, Math.min(1, parsed.volume)) : 0.85,
    };
  } catch {
    return null;
  }
}

export const App: React.FC = () => {
  const [activeTab, setActiveTab] = useState<NavTab>('dashboard');
  const [updateState, setUpdateState] = useState<AppUpdateState | null>(null);

  useEffect(() => {
    let alive = true;
    window.kizuna
      .getUpdateState()
      .then((s) => {
        if (alive) setUpdateState(s);
      })
      .catch(() => {});
    const unsub = window.kizuna.onUpdateStateChange((s) => {
      if (alive) setUpdateState(s);
    });
    return () => {
      alive = false;
      unsub();
    };
  }, []);
  const [stats, setStats] = useState<DashboardStats | null>(null);
  const [allItems, setAllItems] = useState<MediaItem[]>([]);
  const [preferences, setPreferences] = useState<UserPreferences>(FALLBACK_PREFS);
  const [globalToast, setGlobalToast] = useState<string | null>(null);

  const [selectedMediaId, setSelectedMediaId] = useState<number | null>(null);
  const [detailBundle, setDetailBundle] = useState<MediaDetailBundle | null>(null);

  const [addModalOpen, setAddModalOpen] = useState(false);
  const [addModalType, setAddModalType] = useState<MediaType>('anime');

  const [videoState, setVideoState] = useState<{
    media: MediaItem;
    episodes: MediaEpisode[];
    currentEpisode: MediaEpisode;
    directOverride?: { title: string; url: string } | null;
    initialSeekSec?: number;
  } | null>(null);

  const [comicState, setComicState] = useState<{
    media: MediaItem;
    chapters: ComicReaderChapter[];
    initialIndex: number;
    initialPage?: number;
    initialReadMode?: 'webtoon' | 'single' | 'double_rtl';
    initialScrollTop?: number;
  } | null>(null);

  const [novelState, setNovelState] = useState<{
    media: MediaItem;
    source: NovelReaderSource;
  } | null>(null);

  const [savedMusicBoot] = useState<RestoredMusicSession | null>(() => loadSavedMusicSession());
  const [musicQueue, setMusicQueue] = useState<MusicTrack[]>(() => savedMusicBoot?.queue ?? []);
  const [musicIndex, setMusicIndex] = useState<number>(() => savedMusicBoot?.currentIndex ?? 0);
  const [musicAutoPlay, setMusicAutoPlay] = useState<boolean>(false);
  const [musicInitialRestore, setMusicInitialRestore] = useState<{
    positionSec: number;
    durationSec: number;
    playMode: 'list' | 'one' | 'shuffle';
    volume: number;
  } | null>(() =>
    savedMusicBoot
      ? {
          positionSec: savedMusicBoot.positionSec,
          durationSec: savedMusicBoot.durationSec,
          playMode: savedMusicBoot.playMode,
          volume: savedMusicBoot.volume,
        }
      : null,
  );
  const [playingMusicCover, setPlayingMusicCover] = useState<string | null>(null);

  const handleStartMusicQueue = useCallback((tracks: MusicTrack[], startIndex: number) => {
    setMusicInitialRestore(null);
    setMusicAutoPlay(true);
    setMusicQueue(tracks);
    setMusicIndex(startIndex);
  }, []);

  const showToast = useCallback((msg: string) => {
    setGlobalToast(msg);
    setTimeout(() => setGlobalToast(null), 3500);
  }, []);

  const loadLibrary = useCallback(async () => {
    const [nextStats, nextItems, settings] = await Promise.all([
      window.kizuna.getDashboardStats(),
      window.kizuna.listMedia(),
      window.kizuna.getSettings(),
    ]);
    setStats(nextStats);
    setAllItems(nextItems);
    setPreferences(settings.preferences);
  }, []);

  const loadDetail = useCallback(async (id: number) => {
    const bundle = await window.kizuna.getMediaDetail(id);
    setDetailBundle(bundle);
    if (!bundle) setSelectedMediaId(null);
  }, []);

  useEffect(() => {
    loadLibrary();
  }, [loadLibrary]);

  useEffect(() => {
    if (selectedMediaId != null) loadDetail(selectedMediaId);
    else setDetailBundle(null);
  }, [selectedMediaId, loadDetail]);

  // Listen for live progress updates synced back from external MPV process over Named Pipe
  useEffect(() => {
    if (!window.kizuna?.onMpvProgress) return;
    const unsubscribe = window.kizuna.onMpvProgress((payload) => {
      loadLibrary();
      if (selectedMediaId === payload.mediaId) {
        loadDetail(payload.mediaId);
      }
    });
    return unsubscribe;
  }, [loadLibrary, loadDetail, selectedMediaId]);

  useEffect(() => {
    const preset = THEME_PRESETS.find((p) => p.id === preferences.accentPreset) ?? THEME_PRESETS[0];
    if (!preferences.dynamicTheme) {
      applyAccentColor(preset.rgb);
      return;
    }
    const targetImg =
      (detailBundle ? resolveCoverSrc(detailBundle.item) : null) ||
      playingMusicCover ||
      null;

    if (!targetImg) {
      applyAccentColor(preset.rgb);
      return;
    }

    let cancelled = false;
    extractAccentFromImage(targetImg).then((rgb) => {
      if (!cancelled) applyAccentColor(rgb ?? preset.rgb);
    });
    return () => {
      cancelled = true;
    };
  }, [preferences.dynamicTheme, preferences.accentPreset, detailBundle, playingMusicCover]);

  const handleUpdatePreferences = async (patch: Partial<UserPreferences>) => {
    const next = await window.kizuna.updatePreferences(patch);
    setPreferences(next);
  };

  const handleSelectTab = (tab: NavTab) => {
    setActiveTab(tab);
    setSelectedMediaId(null);
  };

  const handleOpenAddModal = (type?: MediaType) => {
    if (type) setAddModalType(type);
    else if (activeTab === 'anime' || activeTab === 'comic' || activeTab === 'music' || activeTab === 'novel') {
      setAddModalType(activeTab);
    } else {
      setAddModalType('anime');
    }
    setAddModalOpen(true);
  };

  const handleImported = async (item: MediaItem) => {
    await loadLibrary();
    if (selectedMediaId != null) await loadDetail(selectedMediaId);
    if (activeTab === 'dashboard') setActiveTab(item.mediaType);
  };

  const launchAnimeSmart = async (
    media: MediaItem,
    episodes: MediaEpisode[],
    ep: MediaEpisode,
    directOverride?: { title: string; url: string } | null,
    initialSeekSec?: number,
    forceMpv?: boolean,
  ) => {
    const targetLocal = !directOverride && ep.localPath ? ep.localPath : null;
    const useMpv = forceMpv || (preferences.preferMpvForLocal && Boolean(targetLocal));

    if (useMpv) {
      const target = directOverride?.url || ep.localPath || ep.streamUrl;
      if (target) {
        const res = await window.kizuna.launchMpvPlayback({
          mediaId: media.id,
          episodeId: ep.id > 0 ? ep.id : null,
          episodeNumber: ep.number,
          title: `${media.title} - ${directOverride?.title || ep.titleCn || ep.title || `第 ${ep.number} 话`}`,
          target,
          startSec: initialSeekSec ?? ep.lastPositionSec ?? 0,
        });
        showToast(res.message);
        if (res.launched) return;
      }
    }

    setVideoState({
      media,
      episodes,
      currentEpisode: ep,
      directOverride: directOverride ?? null,
      initialSeekSec,
    });
  };

  const handleResumeMedia = async (media: MediaItem, fallbackEpisode?: MediaEpisode | null) => {
    const bundle = await window.kizuna.getMediaDetail(media.id);
    if (!bundle) return;
    const ps = bundle.item.lastPlayState;

    if (ps?.kind === 'anime') {
      const matchedEp =
        bundle.episodes.find((e) => (ps.episodeId != null && e.id === ps.episodeId) || e.number === ps.episodeNumber) ??
        fallbackEpisode ??
        bundle.episodes[0] ?? {
          id: -1,
          mediaId: bundle.item.id,
          number: ps.episodeNumber || 1,
          sort: ps.episodeNumber || 1,
          title: ps.episodeTitle,
          titleCn: ps.episodeTitle,
          airDate: '',
          duration: '',
          watched: false,
          lastPositionSec: ps.positionSec,
          localPath: null,
          streamUrl: ps.streamUrl || null,
        };
      await launchAnimeSmart(
        bundle.item,
        bundle.episodes,
        matchedEp,
        ps.sourceMode === 'online_override' && ps.streamUrl
          ? { title: ps.overrideTitle || ps.episodeTitle, url: ps.streamUrl }
          : null,
        ps.positionSec,
      );
      return;
    }

    if (ps?.kind === 'comic' && ps.chapters.length > 0) {
      setComicState({
        media: bundle.item,
        chapters: ps.chapters,
        initialIndex: Math.max(0, Math.min(ps.chapterIndex, ps.chapters.length - 1)),
        initialPage: ps.pageIndex,
        initialReadMode: ps.readMode,
        initialScrollTop: ps.scrollTop,
      });
      return;
    }

    if (ps?.kind === 'novel' && ps.filePath) {
      setNovelState({
        media: bundle.item,
        source: {
          filePath: ps.filePath,
          volumeTitle: ps.volumeTitle,
          badge: ps.badge,
          initialChapterIndex: ps.chapterIndex,
          initialScrollTop: ps.scrollTop,
        },
      });
      return;
    }

    if (media.mediaType === 'anime' && fallbackEpisode && (fallbackEpisode.localPath || fallbackEpisode.streamUrl)) {
      await launchAnimeSmart(bundle.item, bundle.episodes, fallbackEpisode);
    } else {
      setSelectedMediaId(media.id);
    }
  };

  const counts: Record<MediaType, number> = stats?.totalByType ?? {
    anime: 0,
    comic: 0,
    music: 0,
    novel: 0,
  };

  const builtinWp =
    BUILTIN_WALLPAPERS.find((w) => w.id === preferences.wallpaperBuiltin) ?? BUILTIN_WALLPAPERS[1];
  const customWpUrl =
    preferences.wallpaperMode === 'custom' && preferences.wallpaperCustomPath
      ? window.kizuna.toMediaUrl(preferences.wallpaperCustomPath)
      : null;

  return (
    <div className="h-screen w-screen flex flex-col bg-[#0b0d14] text-slate-100 overflow-hidden relative">
      {/* Global Custom Wallpaper / Ambient Atmosphere Layer */}
      <div className="fixed inset-0 pointer-events-none z-0 overflow-hidden">
        {customWpUrl ? (
          <img
            src={customWpUrl}
            alt=""
            className="w-full h-full object-cover scale-105 transition-all duration-500"
            style={{
              opacity: preferences.wallpaperOpacity,
              filter: `blur(${preferences.wallpaperBlur}px)`,
            }}
          />
        ) : builtinWp.css ? (
          <div
            className="w-full h-full transition-all duration-700"
            style={{
              background: builtinWp.css,
              opacity: Math.min(1, preferences.wallpaperOpacity * 2.2),
            }}
          />
        ) : null}
        <div
          className="absolute -top-32 right-0 w-[520px] h-[520px] rounded-full blur-3xl opacity-15 transition-colors duration-700"
          style={{ backgroundColor: 'var(--accent-hex)' }}
        />
      </div>

      {globalToast && (
        <div className="fixed top-12 left-1/2 -translate-x-1/2 z-50 px-4 py-2 rounded-xl bg-accent text-white text-xs font-medium shadow-2xl">
          {globalToast}
        </div>
      )}

      {/* Main Split Workspace */}
      <div className="flex-1 flex min-h-0 relative z-10">
        <Sidebar
          activeTab={activeTab}
          onSelectTab={handleSelectTab}
          counts={counts}
          onOpenAddModal={() => handleOpenAddModal()}
          updateAvailableVersion={
            updateState && (updateState.status === 'available' || updateState.status === 'downloaded')
              ? updateState.release?.tagName ?? null
              : null
          }
        />

        <div className="flex-1 flex flex-col min-w-0 h-full">
          <header className="h-[38px] shrink-0 drag-region border-b border-white/[0.05] bg-[#0b0d14]/65 backdrop-blur-md flex items-center px-5 text-[11px] text-slate-400">
            <span className="tracking-wider uppercase truncate">
              {detailBundle
                ? detailBundle.item.title
                : activeTab === 'dashboard'
                  ? 'Kizuna · 私人 ACGMN 二次元基地'
                  : activeTab === 'analytics'
                    ? '年度追番与鉴赏数据看板'
                    : activeTab === 'guessr'
                      ? '角色猜猜 · 二刺猿动画角色推理挑战'
                      : activeTab === 'sources'
                      ? '个性化外观、性能架构、MPV 与内容源设置'
                      : `${activeTab.toUpperCase()} 海报墙`}
            </span>
          </header>

          <main className="flex-1 overflow-y-auto">
            <Suspense fallback={<LazyFallback />}>
              {detailBundle ? (
                <MediaDetailView
                  bundle={detailBundle}
                  onBack={() => setSelectedMediaId(null)}
                  onRefresh={async () => {
                    await Promise.all([loadLibrary(), loadDetail(detailBundle.item.id)]);
                  }}
                  onSelectMedia={(id) => setSelectedMediaId(id)}
                  onResumeLastState={() => handleResumeMedia(detailBundle.item)}
                  onPlayAnimeEpisode={(ep, directOverride, forceMpv) =>
                    launchAnimeSmart(detailBundle.item, detailBundle.episodes, ep, directOverride, undefined, forceMpv)
                  }
                  onOpenComicReader={(chapters, initialIndex) =>
                    setComicState({
                      media: detailBundle.item,
                      chapters,
                      initialIndex,
                    })
                  }
                  onOpenNovelReader={(source) =>
                    setNovelState({
                      media: detailBundle.item,
                      source,
                    })
                  }
                  onPlayMusicQueue={handleStartMusicQueue}
                  onDeleted={async () => {
                    setSelectedMediaId(null);
                    await loadLibrary();
                  }}
                />
              ) : activeTab === 'dashboard' ? (
                <DashboardView
                  stats={stats}
                  onSelectMedia={(id) => setSelectedMediaId(id)}
                  onNavigateType={(t) => setActiveTab(t)}
                  onOpenAddModal={(t) => handleOpenAddModal(t)}
                  onQuickPlay={(m, ep) => handleResumeMedia(m, ep)}
                />
              ) : activeTab === 'analytics' ? (
                <AnnualReportView onSelectMedia={(id) => setSelectedMediaId(id)} />
              ) : activeTab === 'guessr' ? (
                <CharacterGuessrView />
              ) : activeTab === 'sources' ? (
                <SourcesSettingsView
                  preferences={preferences}
                  onUpdatePreferences={handleUpdatePreferences}
                  updateState={updateState}
                />
              ) : (
                <PosterWallView
                  mediaType={activeTab}
                  items={allItems.filter((i) => i.mediaType === activeTab)}
                  onSelectMedia={(id) => setSelectedMediaId(id)}
                  onOpenAddModal={(t) => handleOpenAddModal(t)}
                  onResumeMedia={(item) => handleResumeMedia(item)}
                  onPlayMusicQueue={handleStartMusicQueue}
                  onLibraryChanged={loadLibrary}
                />
              )}
            </Suspense>
          </main>
        </div>
      </div>

      {/* Persistent Global ACG Music Player Dock (Restores Last Session & Position Across Restarts!) */}
      {musicQueue.length > 0 && (
        <Suspense fallback={null}>
          <MusicPlayerBar
            queue={musicQueue}
            currentIndex={musicIndex}
            autoPlay={musicAutoPlay}
            initialRestore={musicInitialRestore}
            onChangeIndex={(nextIdx) => {
              setMusicInitialRestore(null);
              setMusicAutoPlay(true);
              setMusicIndex(nextIdx);
            }}
            onClosePlayer={() => {
              try {
                localStorage.removeItem(MUSIC_DOCK_STORAGE_KEY);
              } catch {
                // ignore
              }
              setMusicQueue([]);
              setMusicInitialRestore(null);
              setPlayingMusicCover(null);
            }}
            onActiveCoverChange={setPlayingMusicCover}
          />
        </Suspense>
      )}

      {addModalOpen && (
        <Suspense fallback={<LazyFallback fullscreen />}>
          <AddMediaModal
            initialType={addModalType}
            onClose={() => setAddModalOpen(false)}
            onImported={handleImported}
          />
        </Suspense>
      )}

      {videoState && (
        <Suspense fallback={<LazyFallback fullscreen />}>
          <VideoPlayerModal
            media={videoState.media}
            episodes={videoState.episodes}
            currentEpisode={videoState.currentEpisode}
            directStreamOverride={videoState.directOverride}
            initialSeekSec={videoState.initialSeekSec}
            onChangeEpisode={(ep) =>
              setVideoState((prev) =>
                prev ? { ...prev, currentEpisode: ep, directOverride: null, initialSeekSec: undefined } : null,
              )
            }
            onClose={() => setVideoState(null)}
            onProgressUpdated={async () => {
              await loadLibrary();
              if (selectedMediaId != null) await loadDetail(selectedMediaId);
            }}
          />
        </Suspense>
      )}

      {comicState && (
        <Suspense fallback={<LazyFallback fullscreen />}>
          <ComicReaderModal
            media={comicState.media}
            chapters={comicState.chapters}
            initialIndex={comicState.initialIndex}
            initialPage={comicState.initialPage}
            initialReadMode={comicState.initialReadMode}
            initialScrollTop={comicState.initialScrollTop}
            onClose={() => setComicState(null)}
            onChapterFinished={async (epDbId) => {
              await window.kizuna.updateEpisode({ id: epDbId, watched: true });
              await loadLibrary();
              if (selectedMediaId != null) await loadDetail(selectedMediaId);
            }}
            onProgressSaved={async () => {
              await loadLibrary();
              if (selectedMediaId != null) await loadDetail(selectedMediaId);
            }}
          />
        </Suspense>
      )}

      {novelState && (
        <Suspense fallback={<LazyFallback fullscreen />}>
          <NovelReaderModal
            media={novelState.media}
            source={novelState.source}
            onClose={() => setNovelState(null)}
            onSavedQuote={async () => {
              await loadLibrary();
              if (selectedMediaId != null) await loadDetail(selectedMediaId);
            }}
            onProgressSaved={async () => {
              await loadLibrary();
              if (selectedMediaId != null) await loadDetail(selectedMediaId);
            }}
          />
        </Suspense>
      )}
    </div>
  );
};
