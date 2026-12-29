import React, { useCallback, useEffect, useState } from 'react';
import type {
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
import { MediaDetailView } from '@/components/MediaDetailView';
import { AddMediaModal } from '@/components/AddMediaModal';
import { VideoPlayerModal } from '@/components/VideoPlayerModal';
import { ComicReaderModal, type ComicReaderChapter } from '@/components/ComicReaderModal';
import { NovelReaderModal, type NovelReaderSource } from '@/components/NovelReaderModal';
import { MusicPlayerBar } from '@/components/MusicPlayerBar';
import { AnnualReportView } from '@/components/AnnualReportView';
import { SourcesSettingsView } from '@/components/SourcesSettingsView';
import { resolveCoverSrc } from '@/lib/constants';
import {
  applyAccentColor,
  BUILTIN_WALLPAPERS,
  extractAccentFromImage,
  THEME_PRESETS,
} from '@/lib/theme';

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
  biliUserName: '',
  biliUserAvatar: '',
};

export const App: React.FC = () => {
  const [activeTab, setActiveTab] = useState<NavTab>('dashboard');
  const [stats, setStats] = useState<DashboardStats | null>(null);
  const [allItems, setAllItems] = useState<MediaItem[]>([]);
  const [preferences, setPreferences] = useState<UserPreferences>(FALLBACK_PREFS);

  // Active detail view
  const [selectedMediaId, setSelectedMediaId] = useState<number | null>(null);
  const [detailBundle, setDetailBundle] = useState<MediaDetailBundle | null>(null);

  // Modals & dedicated readers/players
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

  // Persistent Global ACG Music Player
  const [musicQueue, setMusicQueue] = useState<MusicTrack[]>([]);
  const [musicIndex, setMusicIndex] = useState(0);
  const [playingMusicCover, setPlayingMusicCover] = useState<string | null>(null);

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

  // Dynamic Theme Extraction driven by current detail poster OR playing album cover OR user preset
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
      if (!cancelled) {
        applyAccentColor(rgb ?? preset.rgb);
      }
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
      setVideoState({
        media: bundle.item,
        episodes: bundle.episodes,
        currentEpisode: matchedEp,
        directOverride:
          ps.sourceMode === 'online_override' && ps.streamUrl
            ? { title: ps.overrideTitle || ps.episodeTitle, url: ps.streamUrl }
            : null,
        initialSeekSec: ps.positionSec,
      });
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

    // Fallback when no saved playState yet
    if (media.mediaType === 'anime' && fallbackEpisode && (fallbackEpisode.localPath || fallbackEpisode.streamUrl)) {
      setVideoState({
        media: bundle.item,
        episodes: bundle.episodes,
        currentEpisode: fallbackEpisode,
      });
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
        {/* Subtle dynamic accent corner glow */}
        <div
          className="absolute -top-32 right-0 w-[520px] h-[520px] rounded-full blur-3xl opacity-15 transition-colors duration-700"
          style={{ backgroundColor: 'var(--accent-hex)' }}
        />
      </div>

      {/* Main Split Workspace */}
      <div className="flex-1 flex min-h-0 relative z-10">
        <Sidebar
          activeTab={activeTab}
          onSelectTab={handleSelectTab}
          counts={counts}
          onOpenAddModal={() => handleOpenAddModal()}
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
                    : activeTab === 'sources'
                      ? '个性化外观、弹幕与内容源设置'
                      : `${activeTab.toUpperCase()} 海报墙`}
            </span>
          </header>

          <main className="flex-1 overflow-y-auto">
            {detailBundle ? (
              <MediaDetailView
                bundle={detailBundle}
                onBack={() => setSelectedMediaId(null)}
                onRefresh={async () => {
                  await Promise.all([loadLibrary(), loadDetail(detailBundle.item.id)]);
                }}
                onSelectMedia={(id) => setSelectedMediaId(id)}
                onResumeLastState={() => handleResumeMedia(detailBundle.item)}
                onPlayAnimeEpisode={(ep, directOverride) =>
                  setVideoState({
                    media: detailBundle.item,
                    episodes: detailBundle.episodes,
                    currentEpisode: ep,
                    directOverride: directOverride ?? null,
                  })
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
                onPlayMusicQueue={(tracks, startIndex) => {
                  setMusicQueue(tracks);
                  setMusicIndex(startIndex);
                }}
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
            ) : activeTab === 'sources' ? (
              <SourcesSettingsView
                preferences={preferences}
                onUpdatePreferences={handleUpdatePreferences}
              />
            ) : (
              <PosterWallView
                mediaType={activeTab}
                items={allItems.filter((i) => i.mediaType === activeTab)}
                onSelectMedia={(id) => setSelectedMediaId(id)}
                onOpenAddModal={(t) => handleOpenAddModal(t)}
                onResumeMedia={(item) => handleResumeMedia(item)}
                onLibraryChanged={loadLibrary}
              />
            )}
          </main>
        </div>
      </div>

      {/* Persistent Global ACG Music Player Dock */}
      {musicQueue.length > 0 && (
        <MusicPlayerBar
          queue={musicQueue}
          currentIndex={musicIndex}
          onChangeIndex={setMusicIndex}
          onClosePlayer={() => {
            setMusicQueue([]);
            setPlayingMusicCover(null);
          }}
          onActiveCoverChange={setPlayingMusicCover}
        />
      )}

      {/* Add / Bangumi Scrape Modal */}
      {addModalOpen && (
        <AddMediaModal
          initialType={addModalType}
          onClose={() => setAddModalOpen(false)}
          onImported={handleImported}
        />
      )}

      {/* Dedicated Anime Video Player (Local + Online M3U8 + Danmaku + Resume) */}
      {videoState && (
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
      )}

      {/* Dedicated Comic / Manga Reader (Local CBZ/Folder + MangaDex Online + Resume) */}
      {comicState && (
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
      )}

      {/* Dedicated Light Novel Reader (Local EPUB/TXT + Official Wenku EPUB + Illustration Gallery + TTS + Resume) */}
      {novelState && (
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
      )}
    </div>
  );
};
