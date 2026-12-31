import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Archive,
  ArrowLeft,
  BookOpen,
  BookText,
  CheckCircle2,
  Circle,
  Disc3,
  ExternalLink,
  Film,
  FolderOpen,
  Globe,
  Link2,
  Loader2,
  Music2,
  Play,
  Plus,
  RefreshCw,
  Search,
  Send,
  SlidersHorizontal,
  Sparkles,
  Star,
  StickyNote,
  Trash2,
  Users,
} from 'lucide-react';
import type {
  ImdbSyncProgress,
  ImdbTitleCandidate,
  MediaDetailBundle,
  MediaEpisode,
  MediaRelation,
  MediaStatus,
  MusicTrack,
  OnlineAnimeEpisode,
  OnlineAnimeResult,
  OnlineComicChapter,
  OnlineComicResult,
  OnlineMusicResult,
  OnlineNovelResult,
  OnlineNovelVolume,
} from '@shared/types';
import {
  formatTime,
  getStatusLabel,
  MEDIA_TYPE_META,
  resolveCoverSrc,
  STATUS_OPTIONS,
} from '@/lib/constants';
import type { ComicReaderChapter } from '@/components/ComicReaderModal';
import type { NovelReaderSource } from '@/components/NovelReaderModal';
import { AddToPlaylistButton, onlineMusicToAddInput } from '@/components/MusicPlaylistsPanel';

interface MediaDetailViewProps {
  bundle: MediaDetailBundle;
  onBack: () => void;
  onRefresh: () => Promise<void>;
  onSelectMedia: (id: number) => void;
  onResumeLastState: () => void;
  onPlayAnimeEpisode: (
    episode: MediaEpisode,
    directOverride?: { title: string; url: string } | null,
    forceMpv?: boolean,
  ) => void;
  onOpenComicReader: (chapters: ComicReaderChapter[], initialIndex: number) => void;
  onOpenNovelReader: (source: NovelReaderSource) => void;
  onPlayMusicQueue: (tracks: MusicTrack[], startIndex: number) => void;
  onDeleted: () => void;
}

export const MediaDetailView: React.FC<MediaDetailViewProps> = ({
  bundle,
  onBack,
  onRefresh,
  onSelectMedia,
  onResumeLastState,
  onPlayAnimeEpisode,
  onOpenComicReader,
  onOpenNovelReader,
  onPlayMusicQueue,
  onDeleted,
}) => {
  const { item, episodes, relations, notes } = bundle;
  const meta = MEDIA_TYPE_META[item.mediaType];
  const cover = resolveCoverSrc(item);

  const [activeTab, setActiveTab] = useState<'episodes' | 'online' | 'characters' | 'relations' | 'notes'>('episodes');
  const [refreshingBgm, setRefreshingBgm] = useState(false);
  const [busyAction, setBusyAction] = useState(false);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);

  // Anime inline stream URL editor
  const [editingStreamEpId, setEditingStreamEpId] = useState<number | null>(null);
  const [streamUrlDraft, setStreamUrlDraft] = useState('');
  const [addingEp, setAddingEp] = useState(false);
  const [newEpTitle, setNewEpTitle] = useState('');
  const [newEpStream, setNewEpStream] = useState('');

  // Online Anime Search state
  const [animeQuery, setAnimeQuery] = useState(item.title);
  const [animeSearching, setAnimeSearching] = useState(false);
  const [animeResults, setAnimeResults] = useState<OnlineAnimeResult[]>([]);
  const [animeSearchErr, setAnimeSearchErr] = useState<string | null>(null);

  // Online Comic (MangaDex) state
  const [comicQuery, setComicQuery] = useState(item.originalTitle || item.title);
  const [comicSearching, setComicSearching] = useState(false);
  const [comicResults, setComicResults] = useState<OnlineComicResult[]>([]);
  const [selectedOnlineComic, setSelectedOnlineComic] = useState<OnlineComicResult | null>(null);
  const [onlineComicChapters, setOnlineComicChapters] = useState<OnlineComicChapter[]>([]);
  const [loadingComicChapters, setLoadingComicChapters] = useState(false);

  // Online Music (Bilibili full-length + iTunes fallback) state
  const [musicQuery, setMusicQuery] = useState(item.title);
  const [musicSearching, setMusicSearching] = useState(false);
  const [musicResults, setMusicResults] = useState<OnlineMusicResult[]>([]);

  // Online Light Novel (Novelia Original Japanese Published Light Novels - Official EPUBs)
  const [novelQuery, setNovelQuery] = useState(item.title);
  const [novelSearching, setNovelSearching] = useState(false);
  const [novelResults, setNovelResults] = useState<OnlineNovelResult[]>([]);
  const [selectedOnlineNovel, setSelectedOnlineNovel] = useState<OnlineNovelResult | null>(null);
  const [novelDetailMeta, setNovelDetailMeta] = useState<{
    authors: string[];
    artists: string[];
    introduction: string;
    volumes: OnlineNovelVolume[];
  } | null>(null);
  const [loadingNovelVolumes, setLoadingNovelVolumes] = useState(false);
  const [downloadingVolId, setDownloadingVolId] = useState<string | null>(null);

  // Notes input
  const [noteContent, setNoteContent] = useState('');
  const [savingNote, setSavingNote] = useState(false);
  const [importingRelId, setImportingRelId] = useState<number | null>(null);
  const [syncingRelations, setSyncingRelations] = useState(false);
  const [relationFilter, setRelationFilter] = useState<'all' | 'collected' | 'anime' | 'comic' | 'novel' | 'music'>('all');
  const autoSyncedRelIdsRef = useRef<Set<number>>(new Set());

  // Automatically backfill Bangumi cross-media relations for existing library items that had 0 rows
  useEffect(() => {
    setRelationFilter('all');
    if (item.bangumiId && relations.length === 0 && !autoSyncedRelIdsRef.current.has(item.id)) {
      autoSyncedRelIdsRef.current.add(item.id);
      setSyncingRelations(true);
      window.kizuna
        .syncBangumiRelations(item.id)
        .then((list) => {
          if (list.length > 0) return onRefresh();
        })
        .catch(() => {})
        .finally(() => setSyncingRelations(false));
    }
  }, [item.id, item.bangumiId, relations.length]);

  const handleSyncRelationsManual = async () => {
    if (!item.bangumiId) {
      showToast('该作品未绑定 Bangumi ID，无法自动拉取关联条目');
      return;
    }
    setSyncingRelations(true);
    try {
      const list = await window.kizuna.syncBangumiRelations(item.id);
      await onRefresh();
      showToast(`已从 Bangumi 同步 ${list.length} 条跨媒介关联作品`);
    } catch (err) {
      showToast(`同步关联失败：${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setSyncingRelations(false);
    }
  };

  const filteredRelations = useMemo(() => {
    if (relationFilter === 'all') return relations;
    if (relationFilter === 'collected') return relations.filter((r) => r.targetMediaId != null);
    return relations.filter((r) => r.mediaType === relationFilter);
  }, [relations, relationFilter]);

  // IMDb Official Episode Ratings state
  const [imdbSyncing, setImdbSyncing] = useState(false);
  const [imdbProgress, setImdbProgress] = useState<ImdbSyncProgress | null>(null);
  const [showImdbConfig, setShowImdbConfig] = useState(false);
  const [imdbSearchQuery, setImdbSearchQuery] = useState(item.originalTitle || item.title);
  const [imdbSearching, setImdbSearching] = useState(false);
  const [imdbCandidates, setImdbCandidates] = useState<ImdbTitleCandidate[]>([]);
  const [imdbCustomId, setImdbCustomId] = useState(item.imdbId || '');
  const [imdbCustomSeason, setImdbCustomSeason] = useState<number>(item.imdbSeason || 1);
  const [imdbAvailableSeasons, setImdbAvailableSeasons] = useState<number[]>([]);
  const [highlightedEpId, setHighlightedEpId] = useState<number | null>(null);

  useEffect(() => {
    setImdbCustomId(item.imdbId || '');
    setImdbCustomSeason(item.imdbSeason || 1);
    setImdbSearchQuery(item.originalTitle || item.title);
  }, [item.id, item.imdbId, item.imdbSeason, item.originalTitle, item.title]);

  useEffect(() => {
    const unsub = window.kizuna.onImdbProgress((progress) => {
      setImdbProgress(progress);
    });
    return unsub;
  }, []);

  const imdbSummary = useMemo(() => {
    const rated = episodes.filter((e) => typeof e.imdbRating === 'number' && e.imdbRating > 0);
    if (rated.length === 0) {
      return { ratedCount: 0, avgRating: null as number | null, peakEp: null as MediaEpisode | null };
    }
    const sum = rated.reduce((acc, e) => acc + (e.imdbRating ?? 0), 0);
    let peak = rated[0];
    for (const e of rated) {
      if ((e.imdbRating ?? 0) > (peak.imdbRating ?? 0)) peak = e;
    }
    return {
      ratedCount: rated.length,
      avgRating: Number((sum / rated.length).toFixed(2)),
      peakEp: peak,
    };
  }, [episodes]);

  const handleImportImdbRatings = async (opts?: {
    imdbId?: string;
    season?: number;
    forceRefreshDataset?: boolean;
  }) => {
    setImdbSyncing(true);
    setImdbProgress({ stage: 'matching', percent: 2, message: '正在准备同步 IMDb 官方单集评分...' });
    try {
      const res = await window.kizuna.importImdbEpisodeRatings(item.id, opts);
      setImdbCustomId(res.imdbId);
      setImdbCustomSeason(res.season);
      setImdbAvailableSeasons(res.availableSeasons);
      await onRefresh();
      showToast(
        `已导入 IMDb 单集评分：${res.matchedCount} 集（${res.imdbId} · 第 ${res.season} 季）`,
      );
    } catch (err) {
      showToast(`导入 IMDb 评分失败：${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setImdbSyncing(false);
      setTimeout(() => setImdbProgress(null), 1500);
    }
  };

  const handleSearchImdbCandidates = async (e?: React.FormEvent) => {
    e?.preventDefault();
    if (!imdbSearchQuery.trim()) return;
    setImdbSearching(true);
    try {
      const list = await window.kizuna.searchImdbTitles(imdbSearchQuery.trim());
      setImdbCandidates(list);
      if (list.length === 0) showToast('IMDb 暂未搜到该标题，可尝试英文名或原日文名');
    } catch (err) {
      showToast(`搜索 IMDb 失败：${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setImdbSearching(false);
    }
  };

  const formatVotes = (votes?: number | null) => {
    if (!votes || votes <= 0) return '';
    if (votes >= 10000) return `${(votes / 1000).toFixed(0)}k`;
    if (votes >= 1000) return `${(votes / 1000).toFixed(1)}k`;
    return String(votes);
  };

  const showToast = (msg: string) => {
    setStatusMessage(msg);
    setTimeout(() => setStatusMessage(null), 3800);
  };

  const handleStatusChange = async (status: MediaStatus) => {
    await window.kizuna.updateMedia({ id: item.id, status });
    await onRefresh();
  };

  const handleScoreChange = async (score: number) => {
    await window.kizuna.updateMedia({
      id: item.id,
      ratingPersonal: item.ratingPersonal === score ? null : score,
    });
    await onRefresh();
  };

  const handleRefreshBangumi = async () => {
    if (!item.bangumiId) return;
    setRefreshingBgm(true);
    try {
      await window.kizuna.refreshBangumiMetadata(item.id);
      await onRefresh();
      showToast('已从 Bangumi 同步最新元数据与剧集列表');
    } catch (err) {
      showToast(`刷新失败：${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setRefreshingBgm(false);
    }
  };

  // ---------- Local Binding Handlers per MediaType ----------
  const handleBindAnimeFolder = async () => {
    setBusyAction(true);
    try {
      const res = await window.kizuna.bindLocalFolder(item.id);
      if (res) {
        await onRefresh();
        showToast(`已关联本地动画文件夹，自动匹配 ${res.matchedCount} 个视频文件`);
      }
    } finally {
      setBusyAction(false);
    }
  };

  const handleBindComicLocal = async (mode: 'folder' | 'archive') => {
    setBusyAction(true);
    try {
      const res = await window.kizuna.bindComicLocalSource(item.id, mode);
      if (res) {
        await onRefresh();
        showToast(`成功导入 ${res.addedCount} 话本地漫画！点击任意章节即可进入专属漫画阅读器。`);
      }
    } finally {
      setBusyAction(false);
    }
  };

  const handleBindMusicLocal = async (mode: 'folder' | 'files') => {
    setBusyAction(true);
    try {
      const res = await window.kizuna.bindMusicLocalSource(item.id, mode);
      if (res) {
        await onRefresh();
        showToast(`成功导入 ${res.addedCount} 首本地音乐（同目录 .lrc 歌词会自动匹配）！`);
      }
    } finally {
      setBusyAction(false);
    }
  };

  const handlePickNovelFiles = async () => {
    setBusyAction(true);
    try {
      const res = await window.kizuna.pickNovelFiles(item.id);
      if (res) {
        await onRefresh();
        showToast(`成功导入 ${res.addedCount} 卷轻小说（支持 EPUB 自动提取插画与 TXT 智能分章）！`);
      }
    } finally {
      setBusyAction(false);
    }
  };

  // ---------- Online Search Handlers ----------
  const handleSearchOnlineAnime = async (e?: React.FormEvent) => {
    e?.preventDefault();
    if (!animeQuery.trim()) return;
    setAnimeSearching(true);
    setAnimeSearchErr(null);
    try {
      const res = await window.kizuna.searchOnlineAnime(animeQuery.trim());
      setAnimeResults(res);
      if (res.length === 0) {
        setAnimeSearchErr('未检索到匹配的 M3U8 片源，可尝试缩短关键词（如「芙莉莲」或日文简称），或在「内容源设置」添加更多 MacCMS 源。');
      }
    } catch (err) {
      setAnimeSearchErr(err instanceof Error ? err.message : String(err));
    } finally {
      setAnimeSearching(false);
    }
  };

  const handleBindOnlineLine = async (onlineEps: OnlineAnimeEpisode[], sourceTitle: string) => {
    const count = await window.kizuna.bindOnlineAnimeLine(item.id, onlineEps);
    await onRefresh();
    setActiveTab('episodes');
    showToast(`已将「${sourceTitle}」的 ${count} 集 M3U8 在线源绑定到剧集列表，点击任意集即可带弹幕播放！`);
  };

  const handleSearchOnlineComic = async (e?: React.FormEvent) => {
    e?.preventDefault();
    if (!comicQuery.trim()) return;
    setComicSearching(true);
    setSelectedOnlineComic(null);
    setOnlineComicChapters([]);
    try {
      const list = await window.kizuna.searchOnlineComic(comicQuery.trim());
      setComicResults(list);
      if (list.length === 0) showToast('MangaDex 未搜到匹配漫画，建议尝试英文或罗马音标题');
    } catch (err) {
      showToast(`搜漫失败：${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setComicSearching(false);
    }
  };

  const handleSelectOnlineComic = async (comic: OnlineComicResult) => {
    setSelectedOnlineComic(comic);
    setLoadingComicChapters(true);
    try {
      const chs = await window.kizuna.getOnlineComicChapters(comic.id);
      setOnlineComicChapters(chs);
    } catch (err) {
      showToast(`获取章节失败：${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setLoadingComicChapters(false);
    }
  };

  const handleSearchOnlineMusic = async (e?: React.FormEvent) => {
    e?.preventDefault();
    if (!musicQuery.trim()) return;
    setMusicSearching(true);
    try {
      const list = await window.kizuna.searchOnlineMusic(musicQuery.trim());
      setMusicResults(list);
      if (list.length === 0) showToast('未找到在线曲目，可尝试歌名、番剧名或歌手名（如「勇者 YOASOBI」）');
    } catch (err) {
      showToast(`搜歌失败：${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setMusicSearching(false);
    }
  };

  const handleSearchOnlineNovel = async (e?: React.FormEvent) => {
    e?.preventDefault();
    if (!novelQuery.trim()) return;
    setNovelSearching(true);
    setSelectedOnlineNovel(null);
    setNovelDetailMeta(null);
    try {
      const list = await window.kizuna.searchOnlineNovel(novelQuery.trim());
      setNovelResults(list);
      if (list.length === 0) showToast('文库暂未搜到该轻小说，可尝试原版中文/日文书名（如「刀剑神域」「无职转生」「败犬女主」）');
    } catch (err) {
      showToast(`搜轻小说失败：${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setNovelSearching(false);
    }
  };

  const handleSelectOnlineNovel = async (novel: OnlineNovelResult) => {
    setSelectedOnlineNovel(novel);
    setLoadingNovelVolumes(true);
    try {
      const det = await window.kizuna.getOnlineNovelVolumes(novel.id);
      setNovelDetailMeta(det);
    } catch (err) {
      showToast(`获取轻小说分卷列表失败：${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setLoadingNovelVolumes(false);
    }
  };

  const handleOpenOnlineNovelVolume = async (vol: OnlineNovelVolume) => {
    setDownloadingVolId(vol.id);
    try {
      const localPath = vol.cachedLocalPath || (await window.kizuna.downloadOnlineNovelVolume(vol.novelId, vol.volumeFile));
      // Mark cached in current list state
      setNovelDetailMeta((prev) =>
        prev
          ? {
              ...prev,
              volumes: prev.volumes.map((v) => (v.id === vol.id ? { ...v, cachedLocalPath: localPath } : v)),
            }
          : prev,
      );
      onOpenNovelReader({
        filePath: localPath,
        volumeTitle: vol.title,
        badge: '原版台版 EPUB · 含官方彩插',
      });
    } catch (err) {
      showToast(`下载分卷失败：${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setDownloadingVolId(null);
    }
  };

  // ---------- Play / Read Launchers for Local Library Units ----------
  const handleLaunchUnit = (ep: MediaEpisode, idx: number) => {
    if (item.mediaType === 'anime') {
      onPlayAnimeEpisode(ep);
      return;
    }
    if (item.mediaType === 'comic') {
      const comicChapters: ComicReaderChapter[] = episodes
        .filter((e) => Boolean(e.localPath))
        .map((e) => ({
          id: `local_ep_${e.id}`,
          title: e.titleCn || e.title || `第 ${e.number} 话`,
          source: 'local',
          localPath: e.localPath,
          episodeDbId: e.id,
        }));
      const targetIdx = comicChapters.findIndex((c) => c.episodeDbId === ep.id);
      if (targetIdx >= 0) onOpenComicReader(comicChapters, targetIdx);
      return;
    }
    if (item.mediaType === 'novel') {
      if (ep.localPath) {
        onOpenNovelReader({
          filePath: ep.localPath,
          volumeTitle: ep.titleCn || ep.title || `第 ${ep.number} 卷`,
          badge: '本地轻小说',
        });
      }
      return;
    }
    if (item.mediaType === 'music') {
      const playable = episodes.filter((e) => Boolean(e.localPath || e.streamUrl));
      const tracks: MusicTrack[] = playable.map((e) => ({
        id: `local_track_${e.id}`,
        mediaId: item.id,
        title: e.titleCn || e.title || `Track ${e.number}`,
        artist: item.staff.find((s) => ['艺术家', '作曲', '音乐'].includes(s.role))?.name || item.title,
        album: item.title,
        coverUrl: cover || '',
        durationSec: 0,
        audioUrl: e.localPath ? window.kizuna.toMediaUrl(e.localPath) || '' : e.streamUrl || '',
        localPath: e.localPath,
        source: e.localPath ? 'local' : 'online',
      }));
      const startIdx = playable.findIndex((e) => e.id === ep.id);
      if (tracks.length > 0) onPlayMusicQueue(tracks, Math.max(0, startIdx));
    }
  };

  const handleToggleWatched = async (ep: MediaEpisode) => {
    await window.kizuna.updateEpisode({ id: ep.id, watched: !ep.watched });
    await onRefresh();
  };

  const handleSaveStreamUrl = async (epId: number) => {
    await window.kizuna.updateEpisode({ id: epId, streamUrl: streamUrlDraft.trim() || null });
    setEditingStreamEpId(null);
    setStreamUrlDraft('');
    await onRefresh();
    showToast('在线流地址已保存');
  };

  const handleAddEpisode = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newEpTitle.trim()) return;
    await window.kizuna.addEpisode(item.id, newEpTitle.trim(), null, newEpStream.trim() || null);
    setNewEpTitle('');
    setNewEpStream('');
    setAddingEp(false);
    await onRefresh();
  };

  const handleImportRelation = async (rel: MediaRelation) => {
    if (rel.targetMediaId) {
      onSelectMedia(rel.targetMediaId);
      return;
    }
    if (!rel.targetBangumiId) return;
    setImportingRelId(rel.id);
    try {
      const imported = await window.kizuna.importFromBangumi(rel.targetBangumiId, rel.mediaType, 'planned');
      await onRefresh();
      showToast(`已跨媒介拉取《${imported.title}》到${MEDIA_TYPE_META[imported.mediaType].label}库`);
    } catch (err) {
      showToast(`拉取失败：${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setImportingRelId(null);
    }
  };

  const handleCreateNote = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!noteContent.trim()) return;
    setSavingNote(true);
    try {
      await window.kizuna.createNote({ mediaId: item.id, content: noteContent.trim() });
      setNoteContent('');
      await onRefresh();
    } finally {
      setSavingNote(false);
    }
  };

  const handleDeleteMedia = async () => {
    if (!window.confirm(`确定要从本地基地移除《${item.title}》吗？（不会删除硬盘原始文件）`)) return;
    await window.kizuna.deleteMedia(item.id);
    onDeleted();
  };

  const firstPlayableIdx = episodes.findIndex((e) => !e.watched && (e.localPath || e.streamUrl));
  const fallbackPlayableIdx = episodes.findIndex((e) => Boolean(e.localPath || e.streamUrl));
  const primaryIdx = firstPlayableIdx >= 0 ? firstPlayableIdx : fallbackPlayableIdx;
  const primaryUnit = primaryIdx >= 0 ? episodes[primaryIdx] : null;

  const onlineTabLabel =
    item.mediaType === 'anime'
      ? '在线搜片源 (M3U8)'
      : item.mediaType === 'comic'
        ? '在线看漫 (MangaDex)'
        : item.mediaType === 'music'
          ? '在线搜全曲 & 双语歌词'
          : '在线搜轻小说直读';

  return (
    <div className="min-h-full pb-20">
      {/* Ambient Hero Header */}
      <div className="relative overflow-hidden border-b border-white/[0.07]">
        {cover && (
          <img
            src={cover}
            alt=""
            className="absolute inset-0 w-full h-full object-cover scale-110 blur-3xl opacity-25 pointer-events-none"
          />
        )}
        <div className="absolute inset-0 bg-gradient-to-b from-[#0b0d14]/55 via-[#0b0d14]/80 to-[#0b0d14]" />

        <div className="relative max-w-6xl mx-auto px-7 pt-5 pb-8 space-y-6">
          <div className="flex items-center justify-between">
            <button
              onClick={onBack}
              className="inline-flex items-center gap-2 px-3.5 py-1.5 rounded-xl bg-white/[0.08] hover:bg-white/[0.14] text-sm text-slate-200 transition cursor-pointer"
            >
              <ArrowLeft className="w-4 h-4" />
              返回海报墙
            </button>

            <div className="flex items-center gap-2">
              {item.bangumiId && (
                <>
                  <button
                    onClick={() => window.kizuna.openExternalUrl(`https://bgm.tv/subject/${item.bangumiId}`)}
                    className="px-3 py-1.5 rounded-xl bg-white/[0.08] hover:bg-white/[0.14] text-xs text-slate-200 flex items-center gap-1.5 cursor-pointer"
                  >
                    <ExternalLink className="w-3.5 h-3.5" />
                    Bangumi 原页
                  </button>
                  <button
                    onClick={handleRefreshBangumi}
                    disabled={refreshingBgm}
                    className="px-3 py-1.5 rounded-xl bg-white/[0.08] hover:bg-white/[0.14] text-xs text-slate-200 flex items-center gap-1.5 cursor-pointer"
                  >
                    <RefreshCw className={`w-3.5 h-3.5 ${refreshingBgm ? 'animate-spin' : ''}`} />
                    刷新元数据
                  </button>
                </>
              )}
              <button
                onClick={handleDeleteMedia}
                className="px-3 py-1.5 rounded-xl bg-rose-500/15 hover:bg-rose-500/25 border border-rose-500/25 text-xs text-rose-300 flex items-center gap-1.5 cursor-pointer"
              >
                <Trash2 className="w-3.5 h-3.5" />
                移出收藏
              </button>
            </div>
          </div>

          {statusMessage && (
            <div className="px-4 py-2.5 rounded-xl bg-accent/25 border border-accent/40 text-xs text-white">
              {statusMessage}
            </div>
          )}

          {/* Poster + Metadata */}
          <div className="flex flex-col md:flex-row gap-7">
            <div className="w-48 md:w-56 shrink-0 space-y-2.5">
              <div className={`${meta.aspectClass} rounded-2xl overflow-hidden bg-slate-800 border border-white/15 shadow-2xl`}>
                {cover ? (
                  <img src={cover} alt={item.title} className="w-full h-full object-cover" />
                ) : (
                  <div className="w-full h-full flex items-center justify-center text-slate-500 text-xs">无海报</div>
                )}
              </div>

              {item.lastPlayState ? (
                <button
                  onClick={onResumeLastState}
                  className="w-full py-2.5 px-3 rounded-xl bg-accent hover:brightness-110 text-white text-xs font-semibold flex flex-col items-center justify-center gap-0.5 shadow-accent transition cursor-pointer"
                >
                  <span className="flex items-center gap-1.5 text-sm">
                    <Play className="w-4 h-4 fill-current" />
                    {item.mediaType === 'anime' ? '按上次源继续观看' : '按上次进度继续阅读'}
                  </span>
                  <span className="text-[10px] opacity-85 truncate max-w-full">
                    {item.lastPlayState.kind === 'anime'
                      ? `${item.lastPlayState.episodeTitle}${item.lastPlayState.positionSec > 3 ? ` · ${formatTime(item.lastPlayState.positionSec)}` : ''}`
                      : item.lastPlayState.kind === 'comic'
                        ? `${item.lastPlayState.chapterTitle} · 第 ${item.lastPlayState.pageIndex + 1} 页`
                        : `${item.lastPlayState.chapterTitle}`}
                  </span>
                </button>
              ) : primaryUnit ? (
                <button
                  onClick={() => handleLaunchUnit(primaryUnit, primaryIdx)}
                  className="w-full py-2.5 rounded-xl bg-accent hover:brightness-110 text-white text-sm font-medium flex items-center justify-center gap-2 shadow-accent transition cursor-pointer"
                >
                  <Play className="w-4 h-4 fill-current" />
                  立即{meta.actionLabel} · 第 {primaryUnit.number} {meta.unitLabel}
                </button>
              ) : onlineTabLabel ? (
                <button
                  onClick={() => {
                    setActiveTab('online');
                    if (item.mediaType === 'anime' && animeResults.length === 0) handleSearchOnlineAnime();
                    if (item.mediaType === 'comic' && comicResults.length === 0) handleSearchOnlineComic();
                    if (item.mediaType === 'music' && musicResults.length === 0) handleSearchOnlineMusic();
                    if (item.mediaType === 'novel' && novelResults.length === 0) handleSearchOnlineNovel();
                  }}
                  className="w-full py-2.5 rounded-xl bg-accent hover:brightness-110 text-white text-sm font-medium flex items-center justify-center gap-2 shadow-accent transition cursor-pointer"
                >
                  <Search className="w-4 h-4" />
                  {onlineTabLabel}
                </button>
              ) : null}
            </div>

            <div className="flex-1 min-w-0 space-y-4">
              <div>
                <div className="flex flex-wrap items-center gap-2 mb-2">
                  <span className={`text-xs px-2.5 py-0.5 rounded-full border ${meta.badgeClass}`}>
                    {meta.label}
                  </span>
                  {item.releaseSeason && (
                    <span className="text-xs px-2.5 py-0.5 rounded-full bg-white/[0.06] text-slate-300">
                      {item.releaseSeason}
                    </span>
                  )}
                  {item.releaseDate && <span className="text-xs text-slate-400">{item.releaseDate}</span>}
                  {item.ratingExternal != null && (
                    <span className="text-xs px-2.5 py-0.5 rounded-full bg-amber-500/15 text-amber-300 font-semibold">
                      Bangumi ★ {item.ratingExternal.toFixed(1)}
                    </span>
                  )}
                </div>
                <h1 className="text-2xl md:text-3xl font-bold text-white leading-tight">{item.title}</h1>
                {item.originalTitle && item.originalTitle !== item.title && (
                  <div className="text-sm text-slate-400 mt-1">{item.originalTitle}</div>
                )}
              </div>

              {/* Status & Score Controls */}
              <div className="flex flex-wrap items-center gap-4 py-3 px-4 rounded-2xl bg-white/[0.04] backdrop-blur border border-white/[0.08]">
                <div className="flex items-center gap-1.5 flex-wrap">
                  <span className="text-xs text-slate-400 mr-1">状态：</span>
                  {STATUS_OPTIONS.map((opt) => (
                    <button
                      key={opt.value}
                      onClick={() => handleStatusChange(opt.value)}
                      className={`px-2.5 py-1 rounded-lg text-xs border transition cursor-pointer ${
                        item.status === opt.value
                          ? opt.pillClass
                          : 'bg-transparent border-white/10 text-slate-400 hover:text-slate-200'
                      }`}
                    >
                      {getStatusLabel(opt.value, item.mediaType)}
                    </button>
                  ))}
                </div>

                <div className="flex items-center gap-1.5">
                  <span className="text-xs text-slate-400">个人打分：</span>
                  <div className="flex items-center gap-0.5">
                    {[1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map((score) => (
                      <button
                        key={score}
                        onClick={() => handleScoreChange(score)}
                        className={`w-6 h-6 rounded-md text-[11px] font-semibold transition cursor-pointer ${
                          item.ratingPersonal != null && score <= item.ratingPersonal
                            ? 'bg-accent text-white'
                            : 'bg-white/[0.06] text-slate-400 hover:bg-white/15'
                        }`}
                      >
                        {score}
                      </button>
                    ))}
                  </div>
                </div>
              </div>

              {item.synopsis && (
                <p className="text-sm text-slate-300/90 leading-relaxed whitespace-pre-line">{item.synopsis}</p>
              )}

              {item.tags.length > 0 && (
                <div className="flex flex-wrap gap-1.5">
                  {item.tags.map((tag) => (
                    <span
                      key={tag}
                      className="text-xs px-2.5 py-1 rounded-lg bg-white/[0.06] border border-white/[0.07] text-slate-300"
                    >
                      # {tag}
                    </span>
                  ))}
                </div>
              )}

              {item.staff.length > 0 && (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-6 gap-y-1.5 pt-2 text-xs">
                  {item.staff.slice(0, 8).map((s, idx) => (
                    <div key={`${s.role}-${idx}`} className="flex gap-2">
                      <span className="text-slate-500 shrink-0 w-16">{s.role}</span>
                      <span className="text-slate-300 truncate">{s.name}</span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
      </div>

      {/* Main Content Tabs */}
      <div className="max-w-6xl mx-auto px-7 pt-6 space-y-6">
        <div className="flex items-center gap-2 border-b border-white/[0.07] pb-3 overflow-x-auto">
          <button
            onClick={() => setActiveTab('episodes')}
            className={`px-4 py-2 rounded-xl text-sm font-medium flex items-center gap-2 transition cursor-pointer shrink-0 ${
              activeTab === 'episodes'
                ? 'bg-accent/25 text-white border border-accent/40'
                : 'text-slate-400 hover:text-slate-200 hover:bg-white/[0.05]'
            }`}
          >
            {item.mediaType === 'comic' ? (
              <BookOpen className="w-4 h-4" />
            ) : item.mediaType === 'music' ? (
              <Disc3 className="w-4 h-4" />
            ) : item.mediaType === 'novel' ? (
              <BookText className="w-4 h-4" />
            ) : (
              <Film className="w-4 h-4" />
            )}
            {item.mediaType === 'music'
              ? `曲目列表 (${episodes.length})`
              : item.mediaType === 'novel'
                ? `书卷阅读 (${episodes.length})`
                : `章节与本地库 (${episodes.length})`}
          </button>

          {onlineTabLabel && (
            <button
              onClick={() => {
                setActiveTab('online');
                if (item.mediaType === 'anime' && animeResults.length === 0) handleSearchOnlineAnime();
                if (item.mediaType === 'comic' && comicResults.length === 0) handleSearchOnlineComic();
                if (item.mediaType === 'music' && musicResults.length === 0) handleSearchOnlineMusic();
                if (item.mediaType === 'novel' && novelResults.length === 0) handleSearchOnlineNovel();
              }}
              className={`px-4 py-2 rounded-xl text-sm font-medium flex items-center gap-2 transition cursor-pointer shrink-0 ${
                activeTab === 'online'
                  ? 'bg-accent/25 text-white border border-accent/40'
                  : 'text-slate-400 hover:text-slate-200 hover:bg-white/[0.05]'
              }`}
            >
              <Globe className="w-4 h-4" />
              {onlineTabLabel}
            </button>
          )}

          <button
            onClick={() => setActiveTab('characters')}
            className={`px-4 py-2 rounded-xl text-sm font-medium flex items-center gap-2 transition cursor-pointer shrink-0 ${
              activeTab === 'characters'
                ? 'bg-accent/25 text-white border border-accent/40'
                : 'text-slate-400 hover:text-slate-200 hover:bg-white/[0.05]'
            }`}
          >
            <Users className="w-4 h-4" />
            角色与 CV ({item.characters.length})
          </button>

          <button
            onClick={() => setActiveTab('relations')}
            className={`px-4 py-2 rounded-xl text-sm font-medium flex items-center gap-2 transition cursor-pointer shrink-0 ${
              activeTab === 'relations'
                ? 'bg-accent/25 text-white border border-accent/40'
                : 'text-slate-400 hover:text-slate-200 hover:bg-white/[0.05]'
            }`}
          >
            <Link2 className="w-4 h-4" />
            跨媒介联动 ({relations.length})
          </button>

          <button
            onClick={() => setActiveTab('notes')}
            className={`px-4 py-2 rounded-xl text-sm font-medium flex items-center gap-2 transition cursor-pointer shrink-0 ${
              activeTab === 'notes'
                ? 'bg-accent/25 text-white border border-accent/40'
                : 'text-slate-400 hover:text-slate-200 hover:bg-white/[0.05]'
            }`}
          >
            <StickyNote className="w-4 h-4" />
            鉴赏笔记 ({notes.length})
          </button>
        </div>

        {/* ==================== TAB 1: EPISODES / CHAPTERS / TRACKS / VOLUMES ==================== */}
        {activeTab === 'episodes' && (
          <div className="space-y-4">
            {/* Media-Type Specific Local Import Toolbar */}
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="text-xs text-slate-400">
                进度：{item.progress} / {item.totalUnits ?? episodes.length} {meta.unitLabel}
              </div>

              <div className="flex flex-wrap items-center gap-2">
                {item.mediaType === 'anime' && (
                  <>
                    <button
                      onClick={() => handleImportImdbRatings()}
                      disabled={imdbSyncing}
                      title="从 IMDb 官方公开数据集导入每集 10 分制评分与投票数（首次需缓存数据包，之后秒查）"
                      className="px-3.5 py-2 rounded-xl bg-amber-500/15 hover:bg-amber-500/25 border border-amber-400/35 text-xs text-amber-200 font-medium flex items-center gap-1.5 cursor-pointer disabled:opacity-60 transition"
                    >
                      {imdbSyncing ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin text-amber-300" />
                      ) : (
                        <Star className="w-3.5 h-3.5 fill-amber-400 text-amber-400" />
                      )}
                      {imdbSummary.ratedCount > 0 ? '刷新 IMDb 单集评分' : '导入 IMDb 单集评分'}
                    </button>
                    <button
                      onClick={() => setShowImdbConfig((v) => !v)}
                      title="手动匹配 IMDb ID、切换季数或更新离线评分库"
                      className={`px-2.5 py-2 rounded-xl border text-xs flex items-center gap-1 cursor-pointer transition ${
                        showImdbConfig
                          ? 'bg-amber-500/25 border-amber-400/45 text-amber-100'
                          : 'bg-white/[0.06] hover:bg-white/12 border-white/10 text-slate-300'
                      }`}
                    >
                      <SlidersHorizontal className="w-3.5 h-3.5" />
                      校准 IMDb
                    </button>
                    <button
                      onClick={handleBindAnimeFolder}
                      disabled={busyAction}
                      className="px-3.5 py-2 rounded-xl bg-white/[0.08] hover:bg-white/15 border border-white/10 text-xs text-slate-200 flex items-center gap-1.5 cursor-pointer"
                    >
                      <FolderOpen className="w-3.5 h-3.5 text-accent" />
                      绑定本地动画文件夹
                    </button>
                    <button
                      onClick={() => {
                        setActiveTab('online');
                        if (animeResults.length === 0) handleSearchOnlineAnime();
                      }}
                      className="px-3.5 py-2 rounded-xl bg-accent hover:brightness-110 text-xs text-white font-medium flex items-center gap-1.5 cursor-pointer"
                    >
                      <Search className="w-3.5 h-3.5" />
                      一键搜在线 M3U8 片源
                    </button>
                  </>
                )}

                {item.mediaType === 'comic' && (
                  <>
                    <button
                      onClick={() => handleBindComicLocal('folder')}
                      disabled={busyAction}
                      className="px-3.5 py-2 rounded-xl bg-white/[0.08] hover:bg-white/15 border border-white/10 text-xs text-slate-200 flex items-center gap-1.5 cursor-pointer"
                    >
                      <FolderOpen className="w-3.5 h-3.5 text-rose-300" />
                      导入本地漫画文件夹
                    </button>
                    <button
                      onClick={() => handleBindComicLocal('archive')}
                      disabled={busyAction}
                      className="px-3.5 py-2 rounded-xl bg-white/[0.08] hover:bg-white/15 border border-white/10 text-xs text-slate-200 flex items-center gap-1.5 cursor-pointer"
                    >
                      <Archive className="w-3.5 h-3.5 text-rose-300" />
                      导入 .CBZ / .ZIP 漫画包
                    </button>
                    <button
                      onClick={() => {
                        setActiveTab('online');
                        if (comicResults.length === 0) handleSearchOnlineComic();
                      }}
                      className="px-3.5 py-2 rounded-xl bg-accent hover:brightness-110 text-xs text-white font-medium flex items-center gap-1.5 cursor-pointer"
                    >
                      <Globe className="w-3.5 h-3.5" />
                      MangaDex 在线搜漫直读
                    </button>
                  </>
                )}

                {item.mediaType === 'music' && (
                  <>
                    <button
                      onClick={() => handleBindMusicLocal('folder')}
                      disabled={busyAction}
                      className="px-3.5 py-2 rounded-xl bg-white/[0.08] hover:bg-white/15 border border-white/10 text-xs text-slate-200 flex items-center gap-1.5 cursor-pointer"
                    >
                      <FolderOpen className="w-3.5 h-3.5 text-emerald-300" />
                      导入本地音乐文件夹 (FLAC/MP3)
                    </button>
                    <button
                      onClick={() => handleBindMusicLocal('files')}
                      disabled={busyAction}
                      className="px-3.5 py-2 rounded-xl bg-white/[0.08] hover:bg-white/15 border border-white/10 text-xs text-slate-200 flex items-center gap-1.5 cursor-pointer"
                    >
                      <Music2 className="w-3.5 h-3.5 text-emerald-300" />
                      选择本地音频文件
                    </button>
                    <button
                      onClick={() => {
                        setActiveTab('online');
                        if (musicResults.length === 0) handleSearchOnlineMusic();
                      }}
                      className="px-3.5 py-2 rounded-xl bg-accent hover:brightness-110 text-xs text-white font-medium flex items-center gap-1.5 cursor-pointer"
                    >
                      <Search className="w-3.5 h-3.5" />
                      在线搜歌试听
                    </button>
                  </>
                )}

                {item.mediaType === 'novel' && (
                  <>
                    <button
                      onClick={handlePickNovelFiles}
                      disabled={busyAction}
                      className="px-3.5 py-2 rounded-xl bg-white/[0.08] hover:bg-white/15 border border-white/10 text-xs text-slate-200 flex items-center gap-1.5 cursor-pointer"
                    >
                      <BookText className="w-3.5 h-3.5 text-amber-300" />
                      导入本地轻小说 (.epub / .txt)
                    </button>
                    <button
                      onClick={() => {
                        setActiveTab('online');
                        if (novelResults.length === 0) handleSearchOnlineNovel();
                      }}
                      className="px-3.5 py-2 rounded-xl bg-accent hover:brightness-110 text-xs text-white font-medium flex items-center gap-1.5 cursor-pointer"
                    >
                      <Search className="w-3.5 h-3.5" />
                      在线搜轻小说直读
                    </button>
                  </>
                )}

                <button
                  onClick={() => setAddingEp((v) => !v)}
                  className="px-3 py-2 rounded-xl bg-white/[0.06] hover:bg-white/12 text-xs text-slate-300 flex items-center gap-1 cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5" />
                  手动添加
                </button>
              </div>
            </div>

            {/* IMDb Live Sync Progress Bar */}
            {item.mediaType === 'anime' && imdbSyncing && imdbProgress && (
              <div className="p-4 rounded-2xl bg-amber-500/10 border border-amber-400/30 space-y-2">
                <div className="flex items-center justify-between text-xs">
                  <span className="text-amber-100 font-medium flex items-center gap-2">
                    <Loader2 className="w-3.5 h-3.5 animate-spin text-amber-300" />
                    {imdbProgress.message}
                  </span>
                  <span className="text-amber-300 font-semibold tabular-nums">{imdbProgress.percent}%</span>
                </div>
                <div className="h-1.5 rounded-full bg-black/40 overflow-hidden">
                  <div
                    className="h-full bg-gradient-to-r from-amber-400 to-yellow-300 transition-all duration-300"
                    style={{ width: `${Math.max(4, Math.min(100, imdbProgress.percent))}%` }}
                  />
                </div>
              </div>
            )}

            {/* IMDb Manual Matcher & Season Switcher Panel */}
            {item.mediaType === 'anime' && showImdbConfig && (
              <div className="p-4 rounded-2xl bg-[#131724]/92 border border-amber-400/25 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="text-xs font-semibold text-amber-200 flex items-center gap-1.5">
                    <Star className="w-3.5 h-3.5 fill-amber-400 text-amber-400" />
                    IMDb 条目校准与季数切换（数据源：IMDb 官方公开数据集）
                  </div>
                  <button
                    type="button"
                    disabled={imdbSyncing}
                    onClick={() => handleImportImdbRatings({ imdbId: imdbCustomId || undefined, season: imdbCustomSeason, forceRefreshDataset: true })}
                    className="px-2.5 py-1 rounded-lg bg-white/[0.06] hover:bg-white/12 text-[11px] text-slate-300 flex items-center gap-1 cursor-pointer"
                  >
                    <RefreshCw className="w-3 h-3" />
                    重新下载最新 IMDb 数据包
                  </button>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-12 gap-2.5 items-end">
                  <div className="md:col-span-5">
                    <label className="block text-[11px] text-slate-400 mb-1">IMDb 条目 ID（如 tt22248376）</label>
                    <input
                      value={imdbCustomId}
                      onChange={(e) => setImdbCustomId(e.target.value)}
                      placeholder="留空则按日文原名自动匹配"
                      className="w-full px-3 py-1.5 rounded-lg bg-black/40 border border-white/10 text-xs text-white font-mono"
                    />
                  </div>
                  <div className="md:col-span-3">
                    <label className="block text-[11px] text-slate-400 mb-1">对应 IMDb 季数</label>
                    <input
                      type="number"
                      min={1}
                      max={30}
                      value={imdbCustomSeason}
                      onChange={(e) => setImdbCustomSeason(Math.max(1, Number(e.target.value) || 1))}
                      className="w-full px-3 py-1.5 rounded-lg bg-black/40 border border-white/10 text-xs text-white tabular-nums"
                    />
                  </div>
                  <div className="md:col-span-4">
                    <button
                      type="button"
                      disabled={imdbSyncing}
                      onClick={() =>
                        handleImportImdbRatings({
                          imdbId: imdbCustomId.trim() || undefined,
                          season: imdbCustomSeason,
                        })
                      }
                      className="w-full px-4 py-1.5 rounded-lg bg-amber-500 hover:bg-amber-400 text-slate-950 font-semibold text-xs cursor-pointer transition"
                    >
                      按此 ID / 第 {imdbCustomSeason} 季导入
                    </button>
                  </div>
                </div>

                <form onSubmit={handleSearchImdbCandidates} className="flex gap-2 pt-2 border-t border-white/[0.06]">
                  <input
                    value={imdbSearchQuery}
                    onChange={(e) => setImdbSearchQuery(e.target.value)}
                    placeholder="搜索 IMDb 条目（支持日文原名 / 英文名）..."
                    className="flex-1 px-3 py-1.5 rounded-lg bg-black/40 border border-white/10 text-xs text-white"
                  />
                  <button
                    type="submit"
                    disabled={imdbSearching}
                    className="px-3.5 py-1.5 rounded-lg bg-white/10 hover:bg-white/18 text-xs text-slate-100 flex items-center gap-1.5 cursor-pointer"
                  >
                    {imdbSearching ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Search className="w-3.5 h-3.5" />}
                    搜 IMDb 候选
                  </button>
                </form>

                {imdbCandidates.length > 0 && (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 max-h-48 overflow-y-auto">
                    {imdbCandidates.map((cand) => (
                      <button
                        key={cand.id}
                        type="button"
                        onClick={() => {
                          setImdbCustomId(cand.id);
                          handleImportImdbRatings({ imdbId: cand.id, season: imdbCustomSeason });
                        }}
                        className="p-2.5 rounded-xl bg-white/[0.04] hover:bg-amber-500/15 border border-white/10 hover:border-amber-400/40 text-left transition cursor-pointer flex items-center justify-between gap-2"
                      >
                        <div className="min-w-0">
                          <div className="text-xs font-medium text-white truncate">{cand.title}</div>
                          <div className="text-[10px] text-slate-400 font-mono mt-0.5">
                            {cand.id} {cand.year ? `· ${cand.year}` : ''} {cand.kind ? `· ${cand.kind}` : ''}
                          </div>
                        </div>
                        <span className="text-[11px] text-amber-300 shrink-0">导入 →</span>
                      </button>
                    ))}
                  </div>
                )}
              </div>
            )}

            {/* IMDb Episode Ratings Visual Overview & Sparkline Heatmap */}
            {item.mediaType === 'anime' && imdbSummary.ratedCount > 0 && (
              <div className="p-4 rounded-2xl bg-[#131724]/85 backdrop-blur border border-amber-400/20 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="flex flex-wrap items-center gap-3">
                    <div className="flex items-center gap-1.5">
                      <span className="px-2 py-0.5 rounded-md bg-amber-400 text-slate-950 text-[11px] font-black tracking-tight">
                        IMDb
                      </span>
                      <span className="text-xs font-semibold text-white">单集评分走势</span>
                    </div>
                    <div className="text-xs text-slate-300 flex items-center gap-1">
                      <span>单集均分</span>
                      <span className="text-amber-300 font-bold tabular-nums">★ {imdbSummary.avgRating?.toFixed(2)}</span>
                      <span className="text-slate-500">({imdbSummary.ratedCount} 集)</span>
                    </div>
                    {imdbSummary.peakEp && (
                      <button
                        type="button"
                        onClick={() => {
                          setHighlightedEpId(imdbSummary.peakEp!.id);
                          document.getElementById(`ep-row-${imdbSummary.peakEp!.id}`)?.scrollIntoView({
                            behavior: 'smooth',
                            block: 'center',
                          });
                        }}
                        className="text-xs px-2 py-0.5 rounded-lg bg-emerald-500/15 border border-emerald-400/30 text-emerald-200 hover:bg-emerald-500/25 transition cursor-pointer"
                      >
                        神回巅峰：第 {imdbSummary.peakEp.number} 话 ★ {imdbSummary.peakEp.imdbRating?.toFixed(1)}
                      </button>
                    )}
                  </div>

                  <div className="flex items-center gap-2">
                    {imdbAvailableSeasons.length > 1 && (
                      <div className="flex items-center gap-1">
                        {imdbAvailableSeasons.slice(0, 8).map((s) => (
                          <button
                            key={s}
                            type="button"
                            disabled={imdbSyncing}
                            onClick={() => handleImportImdbRatings({ imdbId: item.imdbId || undefined, season: s })}
                            className={`px-2 py-0.5 rounded-md text-[11px] font-medium cursor-pointer transition ${
                              item.imdbSeason === s
                                ? 'bg-amber-400 text-slate-950 font-bold'
                                : 'bg-white/[0.06] hover:bg-white/15 text-slate-300'
                            }`}
                          >
                            S{s}
                          </button>
                        ))}
                      </div>
                    )}
                    {item.imdbId && (
                      <button
                        type="button"
                        onClick={() => window.kizuna.openExternalUrl(`https://www.imdb.com/title/${item.imdbId}/episodes/?season=${item.imdbSeason || 1}`)}
                        className="text-[11px] text-amber-300/85 hover:text-amber-200 font-mono flex items-center gap-1 cursor-pointer"
                      >
                        {item.imdbId} · S{item.imdbSeason || 1}
                        <ExternalLink className="w-3 h-3" />
                      </button>
                    )}
                  </div>
                </div>

                {/* Interactive Episode Rating Bars with Episode Number Labels */}
                <div className="flex items-end gap-1.5 pt-2 overflow-x-auto pb-1.5">
                  {episodes.map((ep) => {
                    const r = ep.imdbRating;
                    const isSelected = highlightedEpId === ep.id;
                    const hasRating = typeof r === 'number' && r > 0;
                    const heightPct = hasRating
                      ? Math.max(18, Math.min(100, ((r - 5) / 5) * 82 + 18))
                      : 8;
                    const barColor = !hasRating
                      ? 'bg-white/10'
                      : r >= 9.0
                        ? 'bg-gradient-to-t from-emerald-500 to-cyan-300 shadow-[0_0_10px_rgba(52,211,153,0.45)]'
                        : r >= 8.4
                          ? 'bg-gradient-to-t from-amber-500 to-yellow-300'
                          : r >= 7.5
                            ? 'bg-gradient-to-t from-indigo-500 to-sky-400'
                            : 'bg-slate-500/80';

                    return (
                      <button
                        key={ep.id}
                        type="button"
                        title={
                          hasRating
                            ? `第 ${ep.number} 集「${ep.titleCn || ep.title}」\nIMDb ★ ${r.toFixed(1)} (${ep.imdbVotes?.toLocaleString() ?? 0} 人评分)\n点击定位到该集`
                            : `第 ${ep.number} 集「${ep.titleCn || ep.title}」· 暂无 IMDb 评分`
                        }
                        onClick={() => {
                          setHighlightedEpId(ep.id);
                          document.getElementById(`ep-row-${ep.id}`)?.scrollIntoView({
                            behavior: 'smooth',
                            block: 'center',
                          });
                        }}
                        className="group flex-1 min-w-[28px] max-w-[42px] flex flex-col items-center gap-1 cursor-pointer shrink-0"
                      >
                        <span
                          className={`text-[10px] font-semibold tabular-nums leading-none ${
                            hasRating
                              ? r >= 9.0
                                ? 'text-emerald-300 group-hover:text-emerald-100'
                                : 'text-slate-300 group-hover:text-white'
                              : 'text-slate-600'
                          }`}
                        >
                          {hasRating ? r.toFixed(1) : '-'}
                        </span>
                        <div className="w-full h-14 flex items-end border-b border-white/10 pb-0.5">
                          <div
                            className={`w-full rounded-t-md transition-all group-hover:brightness-125 ${barColor} ${
                              isSelected ? 'ring-1 ring-white/80' : ''
                            }`}
                            style={{ height: `${heightPct}%` }}
                          />
                        </div>
                        <span
                          className={`text-[10px] tabular-nums leading-none whitespace-nowrap transition ${
                            isSelected
                              ? 'text-amber-300 font-bold'
                              : 'text-slate-400 group-hover:text-slate-100'
                          }`}
                        >
                          {ep.number}集
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            {addingEp && (
              <form
                onSubmit={handleAddEpisode}
                className="p-4 rounded-2xl bg-[#131724]/90 border border-white/10 flex flex-wrap gap-3 items-end"
              >
                <div className="flex-1 min-w-[180px]">
                  <label className="block text-[11px] text-slate-400 mb-1">标题</label>
                  <input
                    required
                    value={newEpTitle}
                    onChange={(e) => setNewEpTitle(e.target.value)}
                    placeholder={`第 ${episodes.length + 1} ${meta.unitLabel}`}
                    className="w-full px-3 py-1.5 rounded-lg bg-black/40 border border-white/10 text-xs text-white"
                  />
                </div>
                <div className="flex-1 min-w-[220px]">
                  <label className="block text-[11px] text-slate-400 mb-1">在线地址（可选）</label>
                  <input
                    value={newEpStream}
                    onChange={(e) => setNewEpStream(e.target.value)}
                    placeholder="https://..."
                    className="w-full px-3 py-1.5 rounded-lg bg-black/40 border border-white/10 text-xs text-white"
                  />
                </div>
                <button type="submit" className="px-4 py-1.5 rounded-lg bg-accent text-white text-xs cursor-pointer">
                  添加
                </button>
              </form>
            )}

            {episodes.length === 0 ? (
              <div className="rounded-2xl border border-dashed border-white/10 p-10 text-center text-xs text-slate-400 space-y-2">
                <div>当前暂无本地{meta.label}内容。</div>
                <div>
                  你可以点击上方按钮导入本地文件，或切换到「{onlineTabLabel || '导入轻小说'}」直接在线观看/阅读/收听！
                </div>
              </div>
            ) : (
              <div className="space-y-2">
                {episodes.map((ep, idx) => {
                  const hasSource = Boolean(ep.localPath || ep.streamUrl);
                  const isEditingStream = editingStreamEpId === ep.id;
                  return (
                    <div
                      key={ep.id}
                      id={`ep-row-${ep.id}`}
                      className={`p-3.5 rounded-2xl bg-[#131724]/82 backdrop-blur border transition ${
                        highlightedEpId === ep.id
                          ? 'border-amber-400/70 ring-1 ring-amber-400/35 bg-amber-500/[0.06]'
                          : 'border-white/[0.06] hover:border-white/15'
                      }`}
                    >
                      <div className="flex flex-wrap items-center justify-between gap-3">
                        <div className="flex items-center gap-3 min-w-0 flex-1">
                          <button
                            onClick={() => handleToggleWatched(ep)}
                            className="shrink-0 text-slate-400 hover:text-emerald-400 transition cursor-pointer"
                          >
                            {ep.watched ? (
                              <CheckCircle2 className="w-5 h-5 text-emerald-400" />
                            ) : (
                              <Circle className="w-5 h-5" />
                            )}
                          </button>

                          <div className="w-10 text-center text-xs font-bold text-accent bg-accent/20 py-1 rounded-lg shrink-0 tabular-nums">
                            {String(ep.number).padStart(2, '0')}
                          </div>

                          <div className="min-w-0 flex-1">
                            <div className="text-sm font-medium text-slate-100 truncate">
                              {ep.titleCn || ep.title || `第 ${ep.number} ${meta.unitLabel}`}
                            </div>
                            <div className="flex flex-wrap items-center gap-2 text-[11px] text-slate-500 mt-0.5">
                              {ep.airDate && <span>{ep.airDate}</span>}
                              {ep.lastPositionSec > 5 && (
                                <span className="text-sky-400">· 进度 {formatTime(ep.lastPositionSec)}</span>
                              )}
                              {ep.localPath && <span className="text-emerald-400/90">· 本地文件就绪</span>}
                              {ep.streamUrl && <span className="text-violet-300">· 在线流就绪</span>}
                            </div>
                          </div>
                        </div>

                        <div className="flex items-center gap-1.5 shrink-0">
                          {item.mediaType === 'anime' && typeof ep.imdbRating === 'number' && ep.imdbRating > 0 && (
                            <button
                              type="button"
                              onClick={() => {
                                if (ep.imdbEpisodeId) {
                                  window.kizuna.openExternalUrl(`https://www.imdb.com/title/${ep.imdbEpisodeId}/`);
                                }
                              }}
                              title={`IMDb 单集评分 ${ep.imdbRating.toFixed(1)} / 10（${(ep.imdbVotes ?? 0).toLocaleString()} 人评分）· 点击查看 IMDb 页面`}
                              className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-xs font-bold tabular-nums border cursor-pointer transition hover:brightness-115 mr-1 ${
                                ep.imdbRating >= 9.0
                                  ? 'bg-emerald-500/20 border-emerald-400/45 text-emerald-200 shadow-[0_0_12px_rgba(52,211,153,0.18)]'
                                  : ep.imdbRating >= 8.0
                                    ? 'bg-amber-500/18 border-amber-400/40 text-amber-200'
                                    : 'bg-white/[0.06] border-white/15 text-slate-300'
                              }`}
                            >
                              <span className="text-[10px] font-black tracking-tight opacity-85">IMDb</span>
                              <Star
                                className={`w-3.5 h-3.5 ${
                                  ep.imdbRating >= 9.0
                                    ? 'fill-emerald-300 text-emerald-300'
                                    : ep.imdbRating >= 8.0
                                      ? 'fill-amber-400 text-amber-400'
                                      : 'fill-slate-400 text-slate-400'
                                }`}
                              />
                              <span>{ep.imdbRating.toFixed(1)}</span>
                              {ep.imdbVotes ? (
                                <span className="text-[10px] font-normal opacity-75">
                                  ({formatVotes(ep.imdbVotes)})
                                </span>
                              ) : null}
                            </button>
                          )}

                          {item.mediaType === 'anime' && (
                            <>
                              <button
                                onClick={async () => {
                                  const res = await window.kizuna.pickVideoFile(ep.id);
                                  if (res) await onRefresh();
                                }}
                                className="px-2.5 py-1.5 rounded-lg bg-white/[0.05] hover:bg-white/10 text-xs text-slate-300 flex items-center gap-1 cursor-pointer"
                              >
                                <FolderOpen className="w-3.5 h-3.5" />
                                本地
                              </button>
                              <button
                                onClick={() => {
                                  setEditingStreamEpId(isEditingStream ? null : ep.id);
                                  setStreamUrlDraft(ep.streamUrl ?? '');
                                }}
                                className="px-2.5 py-1.5 rounded-lg bg-white/[0.05] hover:bg-white/10 text-xs text-slate-300 flex items-center gap-1 cursor-pointer"
                              >
                                <Globe className="w-3.5 h-3.5" />
                                链接
                              </button>
                            </>
                          )}

                          {item.mediaType === 'anime' && hasSource && (
                            <button
                              onClick={() => onPlayAnimeEpisode(ep, null, true)}
                              title="调用外部 MPV 内核播放（完美支持 MKV / ASS 特效字幕 / 10bit HEVC / Anime4K）"
                              className="px-2.5 py-1.5 rounded-lg bg-emerald-500/15 hover:bg-emerald-500/25 border border-emerald-400/30 text-xs text-emerald-300 font-medium cursor-pointer transition"
                            >
                              MPV
                            </button>
                          )}

                          <button
                            disabled={!hasSource}
                            onClick={() => handleLaunchUnit(ep, idx)}
                            className={`px-3.5 py-1.5 rounded-lg text-xs font-medium flex items-center gap-1.5 transition ${
                              hasSource
                                ? 'bg-accent hover:brightness-110 text-white cursor-pointer'
                                : 'bg-white/[0.04] text-slate-600 cursor-not-allowed'
                            }`}
                          >
                            <Play className="w-3.5 h-3.5 fill-current" />
                            {meta.actionLabel}
                          </button>
                        </div>
                      </div>

                      {isEditingStream && (
                        <div className="mt-3 pt-3 border-t border-white/[0.06] flex gap-2">
                          <input
                            type="url"
                            value={streamUrlDraft}
                            onChange={(e) => setStreamUrlDraft(e.target.value)}
                            placeholder="粘贴 .m3u8 / .mp4 播放链接..."
                            className="flex-1 px-3 py-1.5 rounded-lg bg-black/40 border border-white/10 text-xs text-white"
                          />
                          <button
                            onClick={() => handleSaveStreamUrl(ep.id)}
                            className="px-3.5 py-1.5 rounded-lg bg-accent text-white text-xs cursor-pointer"
                          >
                            保存
                          </button>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}

        {/* ==================== TAB 2: ONLINE STREAM / MANGA / MUSIC SEARCH ==================== */}
        {activeTab === 'online' && item.mediaType === 'anime' && (
          <div className="space-y-4">
            <form onSubmit={handleSearchOnlineAnime} className="flex gap-2.5">
              <input
                value={animeQuery}
                onChange={(e) => setAnimeQuery(e.target.value)}
                placeholder="输入番剧关键词聚合搜索在线 M3U8 片源..."
                className="flex-1 px-4 py-2.5 rounded-xl bg-[#131724]/90 border border-white/10 text-sm text-white focus:outline-none focus:border-indigo-400"
              />
              <button
                type="submit"
                disabled={animeSearching}
                className="px-5 py-2.5 rounded-xl bg-accent hover:brightness-110 text-white text-sm font-medium flex items-center gap-2 cursor-pointer"
              >
                {animeSearching ? <Loader2 className="w-4 h-4 animate-spin" /> : <Search className="w-4 h-4" />}
                全源聚合搜片
              </button>
            </form>

            {animeSearchErr && (
              <div className="p-3.5 rounded-xl bg-rose-500/15 border border-rose-500/30 text-xs text-rose-200">
                {animeSearchErr}
              </div>
            )}

            <div className="space-y-4">
              {animeResults.map((res, rIdx) => (
                <div
                  key={`${res.sourceId}_${res.vodId}_${rIdx}`}
                  className="p-5 rounded-2xl bg-[#131724]/85 backdrop-blur border border-white/[0.08] space-y-3"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-sm font-bold text-white">{res.title}</span>
                      {res.resolutionLabel && (
                        <span
                          className={`text-[11px] px-2 py-0.5 rounded-md border font-semibold ${
                            (res.resolutionHeight ?? 0) >= 1000
                              ? 'bg-cyan-500/20 border-cyan-400/40 text-cyan-200'
                              : (res.resolutionHeight ?? 0) >= 700 || (res.resolutionHeight ?? 0) === 0
                                ? 'bg-indigo-500/20 border-indigo-400/35 text-indigo-200'
                                : 'bg-amber-500/20 border-amber-400/35 text-amber-200'
                          }`}
                        >
                          {res.resolutionLabel}
                        </span>
                      )}
                      {res.verifiedPlayable && (
                        <span className="text-[11px] px-2 py-0.5 rounded-md bg-emerald-500/20 border border-emerald-400/35 text-emerald-300 font-medium">
                          ✓ M3U8 实测可播
                        </span>
                      )}
                      {res.typeName && (
                        <span className="text-[11px] px-2 py-0.5 rounded-md bg-white/[0.07] text-slate-300">
                          {res.typeName}
                        </span>
                      )}
                      <span className="text-[11px] px-2 py-0.5 rounded-md bg-accent/25 text-white">
                        {res.sourceName}
                      </span>
                      {res.remarks && <span className="text-xs text-slate-400">{res.remarks}</span>}
                    </div>
                  </div>

                  {res.lines.map((line, lIdx) => (
                    <div key={`${line.lineName}_${lIdx}`} className="space-y-2 pt-2 border-t border-white/[0.06]">
                      <div className="flex items-center justify-between">
                        <span className="text-xs text-slate-300">
                          线路：{line.lineName} ({line.episodes.length} 集 {line.isM3u8 ? '· M3U8 直连' : ''})
                        </span>
                        <button
                          onClick={() => handleBindOnlineLine(line.episodes, `${res.title} (${line.lineName})`)}
                          className="px-3 py-1 rounded-lg bg-emerald-500/20 hover:bg-emerald-500/30 border border-emerald-500/30 text-emerald-300 text-xs cursor-pointer"
                        >
                          一键绑定全集到本番剧
                        </button>
                      </div>
                      <div className="flex flex-wrap gap-1.5">
                        {line.episodes.map((ep, eIdx) => (
                          <button
                            key={`${ep.url}_${eIdx}`}
                            onClick={() => {
                              const dummyEp: MediaEpisode = episodes[eIdx] ?? {
                                id: -1,
                                mediaId: item.id,
                                number: eIdx + 1,
                                sort: eIdx + 1,
                                title: ep.title,
                                titleCn: ep.title,
                                airDate: '',
                                duration: '',
                                watched: false,
                                lastPositionSec: 0,
                                localPath: null,
                                streamUrl: ep.url,
                              };
                              onPlayAnimeEpisode(dummyEp, { title: `${res.title} · ${ep.title}`, url: ep.url });
                            }}
                            className="px-2.5 py-1.5 rounded-lg bg-white/[0.06] hover:bg-accent hover:text-white text-xs text-slate-200 transition cursor-pointer"
                          >
                            {ep.title}
                          </button>
                        ))}
                      </div>
                    </div>
                  ))}
                </div>
              ))}
            </div>
          </div>
        )}

        {activeTab === 'online' && item.mediaType === 'comic' && (
          <div className="space-y-4">
            <form onSubmit={handleSearchOnlineComic} className="flex gap-2.5">
              <input
                value={comicQuery}
                onChange={(e) => setComicQuery(e.target.value)}
                placeholder="搜索 MangaDex 在线漫画（支持中文、日文或英文名如 Frieren）..."
                className="flex-1 px-4 py-2.5 rounded-xl bg-[#131724]/90 border border-white/10 text-sm text-white focus:outline-none focus:border-indigo-400"
              />
              <button
                type="submit"
                disabled={comicSearching}
                className="px-5 py-2.5 rounded-xl bg-accent hover:brightness-110 text-white text-sm font-medium flex items-center gap-2 cursor-pointer"
              >
                {comicSearching ? <Loader2 className="w-4 h-4 animate-spin" /> : <Search className="w-4 h-4" />}
                搜索在线漫画
              </button>
            </form>

            {selectedOnlineComic ? (
              <div className="space-y-4">
                <div className="flex items-center justify-between p-4 rounded-2xl bg-[#131724]/85 border border-white/10">
                  <div>
                    <div className="text-base font-bold text-white">{selectedOnlineComic.title}</div>
                    <div className="text-xs text-slate-400">{selectedOnlineComic.altTitle}</div>
                  </div>
                  <button
                    onClick={() => setSelectedOnlineComic(null)}
                    className="px-3 py-1.5 rounded-lg bg-white/10 text-xs text-slate-200 cursor-pointer"
                  >
                    返回搜索结果
                  </button>
                </div>

                {loadingComicChapters ? (
                  <div className="py-12 flex items-center justify-center gap-2 text-xs text-slate-400">
                    <Loader2 className="w-4 h-4 animate-spin" />
                    正在拉取 MangaDex 章节目录...
                  </div>
                ) : onlineComicChapters.length === 0 ? (
                  <div className="p-8 text-center text-xs text-slate-400 rounded-2xl border border-dashed border-white/10">
                    该漫画在 MangaDex 暂无中/日/英在线图源章节，可使用本地 CBZ / 文件夹导入阅读。
                  </div>
                ) : (
                  <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-2.5">
                    {onlineComicChapters.map((ch, idx) => (
                      <button
                        key={ch.id}
                        onClick={() => {
                          const readerChapters: ComicReaderChapter[] = onlineComicChapters.map((c) => ({
                            id: c.id,
                            title: `Ch.${c.chapter || '?'} ${c.title || ''} [${c.language.toUpperCase()}]`.trim(),
                            source: 'online',
                            onlineChapterId: c.id,
                          }));
                          onOpenComicReader(readerChapters, idx);
                        }}
                        className="p-3 rounded-xl bg-[#131724]/85 hover:bg-accent/25 border border-white/[0.07] hover:border-accent/40 text-left transition cursor-pointer"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-xs font-semibold text-white truncate">
                            第 {ch.chapter || '?'} 话 {ch.title}
                          </span>
                          <span className="text-[10px] px-1.5 py-0.5 rounded bg-white/10 text-slate-300 uppercase shrink-0">
                            {ch.language}
                          </span>
                        </div>
                        <div className="text-[11px] text-slate-500 mt-1">{ch.pages} 页 · 点击直读</div>
                      </button>
                    ))}
                  </div>
                )}
              </div>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                {comicResults.map((c) => (
                  <button
                    key={c.id}
                    onClick={() => handleSelectOnlineComic(c)}
                    className="flex gap-3.5 p-3.5 rounded-2xl bg-[#131724]/85 hover:border-accent/50 border border-white/[0.07] text-left transition cursor-pointer"
                  >
                    <div className="w-16 h-24 rounded-xl overflow-hidden bg-slate-800 shrink-0">
                      {c.coverUrl && <img src={c.coverUrl} alt={c.title} className="w-full h-full object-cover" />}
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="text-sm font-semibold text-white line-clamp-1">{c.title}</div>
                      <div className="text-xs text-slate-400 line-clamp-1 mt-0.5">{c.altTitle}</div>
                      <div className="flex flex-wrap gap-1 mt-2">
                        {c.tags.slice(0, 3).map((t) => (
                          <span key={t} className="text-[10px] px-1.5 py-0.5 rounded bg-white/[0.06] text-slate-300">
                            {t}
                          </span>
                        ))}
                      </div>
                    </div>
                  </button>
                ))}
              </div>
            )}
          </div>
        )}

        {activeTab === 'online' && item.mediaType === 'music' && (
          <div className="space-y-4">
            <form onSubmit={handleSearchOnlineMusic} className="flex gap-2.5">
              <input
                value={musicQuery}
                onChange={(e) => setMusicQuery(e.target.value)}
                placeholder="输入歌名、番剧名或歌手名（如「勇者 YOASOBI」「红莲华」「星座になれたら」）..."
                className="flex-1 px-4 py-2.5 rounded-xl bg-[#131724]/90 border border-white/10 text-sm text-white focus:outline-none focus:border-indigo-400"
              />
              <button
                type="submit"
                disabled={musicSearching}
                className="px-5 py-2.5 rounded-xl bg-accent hover:brightness-110 text-white text-sm font-medium flex items-center gap-2 cursor-pointer"
              >
                {musicSearching ? <Loader2 className="w-4 h-4 animate-spin" /> : <Search className="w-4 h-4" />}
                搜索完整版曲目
              </button>
            </form>

            <div className="space-y-2">
              {musicResults.map((track, idx) => (
                <div
                  key={track.id}
                  className="flex items-center justify-between gap-4 p-3 rounded-2xl bg-[#131724]/85 border border-white/[0.07] hover:border-accent/40 transition"
                >
                  <div className="flex items-center gap-3.5 min-w-0">
                    <img
                      src={track.coverUrl}
                      alt={track.title}
                      className="w-12 h-12 rounded-xl object-cover shrink-0 bg-slate-800"
                    />
                    <div className="min-w-0">
                      <div className="text-sm font-semibold text-white truncate">{track.title}</div>
                      <div className="flex flex-wrap items-center gap-2 text-xs text-slate-400 mt-0.5">
                        <span className="truncate">{track.artist}</span>
                        <span className="px-1.5 py-0.5 rounded bg-emerald-500/20 text-emerald-300 text-[10px]">
                          {track.sourceLabel} · {track.durationLabel}
                        </span>
                      </div>
                    </div>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <AddToPlaylistButton track={onlineMusicToAddInput(track)} onAdded={showToast} />
                    <button
                      onClick={() => {
                        const queue: MusicTrack[] = musicResults.map((m) => ({
                          id: m.id,
                          mediaId: item.id,
                          title: m.title,
                          artist: m.artist,
                          album: m.album,
                          coverUrl: m.coverUrl,
                          durationSec: m.durationSec,
                          audioUrl: m.previewUrl || '',
                          bvid: m.bvid || null,
                          source: 'online',
                        }));
                        onPlayMusicQueue(queue, idx);
                      }}
                      className="px-3.5 py-1.5 rounded-xl bg-accent hover:brightness-110 text-white text-xs font-medium flex items-center gap-1.5 shrink-0 cursor-pointer"
                    >
                      <Play className="w-3.5 h-3.5 fill-current" />
                      播放完整版 + 双语歌词
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}

        {activeTab === 'online' && item.mediaType === 'novel' && (
          <div className="space-y-4">
            <form onSubmit={handleSearchOnlineNovel} className="flex gap-2.5">
              <input
                value={novelQuery}
                onChange={(e) => setNovelQuery(e.target.value)}
                placeholder="搜索正版原版日本轻小说文库（如「刀剑神域」「无职转生」「Re:从零」「败犬女主」「86」）..."
                className="flex-1 px-4 py-2.5 rounded-xl bg-[#131724]/90 border border-white/10 text-sm text-white focus:outline-none focus:border-indigo-400"
              />
              <button
                type="submit"
                disabled={novelSearching}
                className="px-5 py-2.5 rounded-xl bg-accent hover:brightness-110 text-white text-sm font-medium flex items-center gap-2 cursor-pointer"
              >
                {novelSearching ? <Loader2 className="w-4 h-4 animate-spin" /> : <Search className="w-4 h-4" />}
                搜索原版文库轻小说
              </button>
            </form>

            {selectedOnlineNovel ? (
              <div className="space-y-4">
                <div className="flex items-start justify-between gap-4 p-4 rounded-2xl bg-[#131724]/85 border border-white/10">
                  <div className="flex gap-4 min-w-0">
                    {selectedOnlineNovel.coverUrl && (
                      <img
                        src={selectedOnlineNovel.coverUrl}
                        alt={selectedOnlineNovel.title}
                        className="w-16 h-24 rounded-xl object-cover shrink-0 bg-slate-800"
                      />
                    )}
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="text-base font-bold text-white">{selectedOnlineNovel.title}</span>
                        <span className="text-[10px] px-2 py-0.5 rounded bg-amber-500/20 text-amber-300">
                          {selectedOnlineNovel.sourceLabel}
                        </span>
                      </div>
                      {selectedOnlineNovel.originalTitle && (
                        <div className="text-xs text-slate-400 mt-0.5">{selectedOnlineNovel.originalTitle}</div>
                      )}
                      {novelDetailMeta && (
                        <div className="flex flex-wrap gap-3 text-xs text-slate-300 mt-1.5">
                          {novelDetailMeta.authors.length > 0 && <span>作者：{novelDetailMeta.authors.join(' / ')}</span>}
                          {novelDetailMeta.artists.length > 0 && <span>插画：{novelDetailMeta.artists.join(' / ')}</span>}
                        </div>
                      )}
                    </div>
                  </div>
                  <button
                    onClick={() => setSelectedOnlineNovel(null)}
                    className="px-3 py-1.5 rounded-lg bg-white/10 hover:bg-white/15 text-xs text-slate-200 shrink-0 cursor-pointer"
                  >
                    返回搜书结果
                  </button>
                </div>

                {loadingNovelVolumes ? (
                  <div className="py-12 flex items-center justify-center gap-2 text-xs text-slate-400">
                    <Loader2 className="w-4 h-4 animate-spin" />
                    正在拉取原版文库官方中文分卷 EPUB 列表...
                  </div>
                ) : !novelDetailMeta || novelDetailMeta.volumes.length === 0 ? (
                  <div className="p-8 text-center text-xs text-slate-400 rounded-2xl border border-dashed border-white/10">
                    该条目暂无中文 EPUB 分卷资源，可尝试同名其他条目或导入本地 .epub / .txt 文件。
                  </div>
                ) : (
                  <div className="space-y-2">
                    <div className="text-xs text-slate-400">
                      共收录 {novelDetailMeta.volumes.length} 卷原版中文 EPUB（首次点击自动下载缓存到本地，内置全部官方彩插与黑白插画，之后离线秒开）：
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                      {novelDetailMeta.volumes.map((vol) => {
                        const isDownloading = downloadingVolId === vol.id;
                        return (
                          <button
                            key={vol.id}
                            disabled={Boolean(downloadingVolId)}
                            onClick={() => handleOpenOnlineNovelVolume(vol)}
                            className="p-3.5 rounded-xl bg-[#131724]/85 hover:bg-accent/25 border border-white/[0.07] hover:border-accent/40 text-left transition cursor-pointer flex items-center justify-between gap-3"
                          >
                            <div className="min-w-0">
                              <div className="text-xs font-medium text-white line-clamp-2">{vol.title}</div>
                              <div className="text-[11px] mt-1 flex items-center gap-2">
                                {vol.cachedLocalPath ? (
                                  <span className="text-emerald-400">✓ 已离线缓存 · 点击秒开阅读</span>
                                ) : (
                                  <span className="text-slate-400">EPUB 正版分卷 · 点击下载并阅读</span>
                                )}
                              </div>
                            </div>
                            {isDownloading ? (
                              <Loader2 className="w-4 h-4 animate-spin text-accent shrink-0" />
                            ) : (
                              <BookText className="w-4 h-4 text-amber-300/80 shrink-0" />
                            )}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                )}
              </div>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                {novelResults.map((nv) => (
                  <button
                    key={nv.id}
                    onClick={() => handleSelectOnlineNovel(nv)}
                    className="flex gap-3.5 p-3.5 rounded-2xl bg-[#131724]/85 hover:border-accent/50 border border-white/[0.07] text-left transition cursor-pointer"
                  >
                    <div className="w-16 h-24 rounded-xl overflow-hidden bg-slate-800 shrink-0 flex items-center justify-center text-[10px] text-slate-500">
                      {nv.coverUrl ? (
                        <img src={nv.coverUrl} alt={nv.title} className="w-full h-full object-cover" />
                      ) : (
                        <BookText className="w-6 h-6 text-amber-400/50" />
                      )}
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="text-sm font-semibold text-white line-clamp-2">{nv.title}</div>
                      {nv.originalTitle && nv.originalTitle !== nv.title && (
                        <div className="text-xs text-slate-400 line-clamp-1 mt-0.5">{nv.originalTitle}</div>
                      )}
                      <div className="mt-2">
                        <span className="text-[10px] px-2 py-0.5 rounded bg-amber-500/20 text-amber-300">
                          {nv.sourceLabel}
                        </span>
                      </div>
                    </div>
                  </button>
                ))}
              </div>
            )}
          </div>
        )}

        {/* ==================== TAB 3: CHARACTERS & CV ==================== */}
        {activeTab === 'characters' && (
          <div>
            {item.characters.length === 0 ? (
              <div className="rounded-2xl border border-dashed border-white/10 p-10 text-center text-xs text-slate-400">
                暂无角色与声优信息。
              </div>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3.5">
                {item.characters.map((ch) => (
                  <div
                    key={ch.id}
                    className="flex items-center gap-3.5 p-3 rounded-2xl bg-[#131724]/85 border border-white/[0.06]"
                  >
                    <div className="w-14 h-14 rounded-xl overflow-hidden bg-slate-800 shrink-0">
                      {ch.avatar ? (
                        <img src={ch.avatar} alt={ch.nameCn} className="w-full h-full object-cover object-top" />
                      ) : (
                        <div className="w-full h-full flex items-center justify-center text-[10px] text-slate-500">无图</div>
                      )}
                    </div>
                    <div className="min-w-0">
                      <div className="text-sm font-semibold text-white truncate">{ch.nameCn || ch.name}</div>
                      {ch.role && <div className="text-[11px] text-accent mt-0.5">{ch.role}</div>}
                      {ch.cv && <div className="text-xs text-slate-400 mt-0.5 truncate">CV：{ch.cv}</div>}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {/* ==================== TAB 4: CROSS-MEDIA RELATIONS ==================== */}
        {activeTab === 'relations' && (
          <div className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <p className="text-xs text-slate-400">
                跨媒介 IP 联动：自动发现续篇/前传动画、原作漫画、轻小说与 OP/ED/OST 音乐专辑，支持一键入库或直达跳转。
              </p>
              {item.bangumiId && (
                <button
                  type="button"
                  disabled={syncingRelations}
                  onClick={handleSyncRelationsManual}
                  className="px-3 py-1.5 rounded-xl bg-white/[0.07] hover:bg-white/14 border border-white/10 text-xs text-slate-200 flex items-center gap-1.5 cursor-pointer disabled:opacity-60 transition shrink-0"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${syncingRelations ? 'animate-spin text-accent' : ''}`} />
                  {syncingRelations ? '同步关联中...' : '同步最新关联'}
                </button>
              )}
            </div>

            {relations.length > 0 && (
              <div className="flex flex-wrap items-center gap-2">
                {(
                  [
                    { key: 'all', label: '全部', count: relations.length },
                    {
                      key: 'collected',
                      label: '已在基地',
                      count: relations.filter((r) => r.targetMediaId != null).length,
                    },
                    { key: 'anime', label: '动画', count: relations.filter((r) => r.mediaType === 'anime').length },
                    { key: 'comic', label: '漫画', count: relations.filter((r) => r.mediaType === 'comic').length },
                    { key: 'novel', label: '轻小说', count: relations.filter((r) => r.mediaType === 'novel').length },
                    { key: 'music', label: '音乐', count: relations.filter((r) => r.mediaType === 'music').length },
                  ] as const
                )
                  .filter((f) => f.key === 'all' || f.count > 0)
                  .map((f) => (
                    <button
                      key={f.key}
                      type="button"
                      onClick={() => setRelationFilter(f.key)}
                      className={`px-3 py-1 rounded-xl text-xs font-medium transition cursor-pointer ${
                        relationFilter === f.key
                          ? 'bg-accent text-white'
                          : 'bg-white/[0.05] hover:bg-white/12 text-slate-300 border border-white/[0.07]'
                      }`}
                    >
                      {f.label} ({f.count})
                    </button>
                  ))}
              </div>
            )}

            {syncingRelations && relations.length === 0 ? (
              <div className="rounded-2xl border border-white/10 bg-[#131724]/60 p-10 flex items-center justify-center gap-2.5 text-xs text-slate-300">
                <Loader2 className="w-4 h-4 animate-spin text-accent" />
                正在从 Bangumi 拉取该 IP 的跨媒介关联条目（续篇 / 漫画 / 轻小说 / 原声集）...
              </div>
            ) : filteredRelations.length === 0 ? (
              <div className="rounded-2xl border border-dashed border-white/10 p-10 text-center text-xs text-slate-400 space-y-2">
                <div>{relations.length === 0 ? '暂无关联条目。' : '当前筛选分类下暂无关联条目。'}</div>
                {relations.length === 0 && item.bangumiId && (
                  <button
                    type="button"
                    onClick={handleSyncRelationsManual}
                    className="px-3.5 py-1.5 rounded-xl bg-accent/25 hover:bg-accent/35 text-white text-xs cursor-pointer transition"
                  >
                    重新从 Bangumi 拉取关联作品
                  </button>
                )}
              </div>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
                {filteredRelations.map((rel) => {
                  const relMeta = MEDIA_TYPE_META[rel.mediaType];
                  const isCollected = rel.targetMediaId != null;
                  const isImporting = importingRelId === rel.id;
                  return (
                    <div
                      key={rel.id}
                      className="flex gap-3.5 p-3.5 rounded-2xl bg-[#131724]/85 border border-white/[0.06] hover:border-accent/40 transition"
                    >
                      <div className="w-16 h-22 rounded-xl overflow-hidden bg-slate-800 shrink-0 flex items-center justify-center">
                        {rel.coverUrl ? (
                          <img src={rel.coverUrl} alt={rel.title} className="w-full h-full object-cover" />
                        ) : (
                          <Link2 className="w-5 h-5 text-slate-600" />
                        )}
                      </div>
                      <div className="flex-1 min-w-0 flex flex-col justify-between">
                        <div>
                          <div className="flex items-center gap-1.5 mb-1 flex-wrap">
                            <span className={`text-[10px] px-1.5 py-0.5 rounded border ${relMeta.badgeClass}`}>
                              {relMeta.label}
                            </span>
                            <span className="text-[11px] text-slate-400">{rel.relationType}</span>
                          </div>
                          <div className="text-sm font-medium text-white line-clamp-2">{rel.title}</div>
                        </div>
                        <div className="pt-2">
                          <button
                            disabled={isImporting}
                            onClick={() => handleImportRelation(rel)}
                            className={`px-3 py-1 rounded-lg text-xs font-medium transition cursor-pointer ${
                              isCollected
                                ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/30 hover:bg-emerald-500/30'
                                : 'bg-accent/20 text-white border border-accent/40 hover:bg-accent/35'
                            }`}
                          >
                            {isImporting ? '拉取中...' : isCollected ? '已在基地 · 点击跳转' : '一键拉取入库'}
                          </button>
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}

        {/* ==================== TAB 5: APPRECIATION NOTES & SCREENSHOTS ==================== */}
        {activeTab === 'notes' && (
          <div className="space-y-5">
            <form onSubmit={handleCreateNote} className="p-4 rounded-2xl bg-[#131724]/85 border border-white/[0.08] space-y-3">
              <textarea
                rows={3}
                value={noteContent}
                onChange={(e) => setNoteContent(e.target.value)}
                placeholder="记录你对这部作品的感想、金句摘录或名场面点评..."
                className="w-full bg-transparent text-sm text-slate-100 placeholder:text-slate-500 focus:outline-none resize-none"
              />
              <div className="flex justify-end">
                <button
                  type="submit"
                  disabled={savingNote || !noteContent.trim()}
                  className="px-4 py-1.5 rounded-xl bg-accent hover:brightness-110 disabled:opacity-50 text-white text-xs font-medium flex items-center gap-1.5 cursor-pointer"
                >
                  <Send className="w-3.5 h-3.5" />
                  记录鉴赏笔记
                </button>
              </div>
            </form>

            {notes.length === 0 ? (
              <div className="rounded-2xl border border-dashed border-white/10 p-10 text-center text-xs text-slate-400">
                还没有任何鉴赏笔记。观影截图或轻小说金句摘录都会自动收录在这里！
              </div>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                {notes.map((note) => {
                  const imgSrc = note.imagePath ? window.kizuna.toMediaUrl(note.imagePath) : null;
                  return (
                    <div
                      key={note.id}
                      className="p-4 rounded-2xl bg-[#131724]/85 border border-white/[0.07] space-y-3"
                    >
                      {imgSrc && (
                        <div className="rounded-xl overflow-hidden bg-black aspect-video border border-white/10">
                          <img src={imgSrc} alt="名场面截图" className="w-full h-full object-cover" />
                        </div>
                      )}
                      <p className="text-sm text-slate-200 whitespace-pre-line leading-relaxed">{note.content}</p>
                      <div className="flex items-center justify-between text-[11px] text-slate-500 pt-1">
                        <div className="flex items-center gap-2">
                          {note.episodeNumber != null && (
                            <span className="px-2 py-0.5 rounded bg-accent/20 text-white">
                              第 {note.episodeNumber} {meta.unitLabel}
                              {note.timestampSec != null ? ` · ${formatTime(note.timestampSec)}` : ''}
                            </span>
                          )}
                          <span>{new Date(note.createdAt).toLocaleString('zh-CN')}</span>
                        </div>
                        <button
                          onClick={async () => {
                            await window.kizuna.deleteNote(note.id);
                            await onRefresh();
                          }}
                          className="text-slate-500 hover:text-rose-400 transition cursor-pointer"
                        >
                          删除
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
};
