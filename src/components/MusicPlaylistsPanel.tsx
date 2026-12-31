import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ArrowDown,
  ArrowLeft,
  ArrowUp,
  ArrowUpDown,
  Check,
  CheckSquare,
  CopyPlus,
  Edit3,
  Heart,
  ListMusic,
  ListPlus,
  Loader2,
  Music2,
  Play,
  Plus,
  Search,
  Square,
  Trash2,
  X,
} from 'lucide-react';
import type {
  AddPlaylistTrackInput,
  MusicPlaylistDetail,
  MusicPlaylistSummary,
  MusicPlaylistTrack,
  MusicTrack,
  OnlineMusicResult,
} from '@shared/types';
import { formatTime } from '@/lib/constants';

export function playlistTrackToMusicTrack(t: MusicPlaylistTrack): MusicTrack {
  return {
    id: `pl_${t.playlistId}_${t.id}`,
    title: t.title,
    artist: t.artist,
    album: t.album,
    coverUrl: t.coverUrl,
    durationSec: t.durationSec,
    audioUrl: t.localPath ? window.kizuna.toMediaUrl(t.localPath) || t.audioUrl : t.audioUrl,
    bvid: t.bvid,
    localPath: t.localPath,
    releaseDate: t.releaseDate,
    source: t.source,
  };
}

export function onlineMusicToAddInput(m: OnlineMusicResult): AddPlaylistTrackInput {
  return {
    trackKey: m.bvid ? `bili_${m.bvid}` : m.id,
    title: m.title,
    artist: m.artist,
    album: m.album,
    coverUrl: m.coverUrl,
    durationSec: m.durationSec,
    source: 'online',
    bvid: m.bvid ?? null,
    audioUrl: m.previewUrl || '',
    localPath: null,
    sourceLabel: m.sourceLabel,
    releaseDate: m.releaseDate ?? '',
  };
}

export function musicTrackToAddInput(t: MusicTrack): AddPlaylistTrackInput {
  return {
    trackKey: t.bvid ? `bili_${t.bvid}` : t.localPath ? `local_${t.localPath}` : `${t.title}_${t.artist}`,
    title: t.title,
    artist: t.artist,
    album: t.album,
    coverUrl: t.coverUrl,
    durationSec: t.durationSec,
    source: t.source,
    bvid: t.bvid ?? null,
    audioUrl: t.audioUrl,
    localPath: t.localPath ?? null,
    sourceLabel: t.source === 'local' ? '本地音频' : '在线曲库',
    releaseDate: t.releaseDate ?? '',
  };
}

/**
 * Reusable compact "❤️ 喜欢" + "+ 歌单" popover trigger that works anywhere (MediaDetailView, MusicPlayerBar, search lists)
 */
interface AddToPlaylistButtonProps {
  track: AddPlaylistTrackInput;
  compact?: boolean;
  onAdded?: (msg: string) => void;
}

export const AddToPlaylistButton: React.FC<AddToPlaylistButtonProps> = ({
  track,
  compact = false,
  onAdded,
}) => {
  const [open, setOpen] = useState(false);
  const [playlists, setPlaylists] = useState<MusicPlaylistSummary[]>([]);
  const [loading, setLoading] = useState(false);
  const [creating, setCreating] = useState(false);
  const [newName, setNewName] = useState('');
  const [likedDone, setLikedDone] = useState(false);

  const loadPlaylists = async () => {
    setLoading(true);
    try {
      const list = await window.kizuna.listMusicPlaylists();
      setPlaylists(list);
    } finally {
      setLoading(false);
    }
  };

  const handleQuickLike = async (e: React.MouseEvent) => {
    e.stopPropagation();
    try {
      const list = await window.kizuna.listMusicPlaylists();
      const fav = list.find((p) => p.isDefault) ?? list[0];
      if (!fav) return;
      const res = await window.kizuna.addTrackToMusicPlaylist(fav.id, track);
      setLikedDone(true);
      onAdded?.(res.added ? `已收藏到「${fav.name}」` : `已在「${fav.name}」歌单中`);
      setTimeout(() => setLikedDone(false), 1800);
    } catch (err) {
      onAdded?.(`收藏失败：${err instanceof Error ? err.message : String(err)}`);
    }
  };

  const handlePickPlaylist = async (pl: MusicPlaylistSummary) => {
    try {
      const res = await window.kizuna.addTrackToMusicPlaylist(pl.id, track);
      setOpen(false);
      onAdded?.(res.added ? `已加入歌单「${pl.name}」` : `该曲已在「${pl.name}」中`);
    } catch (err) {
      onAdded?.(`添加失败：${err instanceof Error ? err.message : String(err)}`);
    }
  };

  const handleCreateAndAdd = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newName.trim()) return;
    try {
      const pl = await window.kizuna.createMusicPlaylist(newName.trim());
      await window.kizuna.addTrackToMusicPlaylist(pl.id, track);
      setNewName('');
      setCreating(false);
      setOpen(false);
      onAdded?.(`已新建歌单「${pl.name}」并加入歌曲！`);
    } catch (err) {
      onAdded?.(`新建失败：${err instanceof Error ? err.message : String(err)}`);
    }
  };

  return (
    <div className="relative inline-flex items-center gap-1" onClick={(e) => e.stopPropagation()}>
      <button
        type="button"
        onClick={handleQuickLike}
        title="快速收藏到「我喜欢」歌单"
        className={`rounded-xl border transition cursor-pointer flex items-center justify-center ${
          compact ? 'w-8 h-8' : 'px-2.5 py-1.5 text-xs gap-1'
        } ${
          likedDone
            ? 'bg-rose-500/25 border-rose-400/50 text-rose-200'
            : 'bg-white/[0.06] hover:bg-rose-500/20 border-white/10 hover:border-rose-400/40 text-slate-300 hover:text-rose-200'
        }`}
      >
        <Heart className={`w-3.5 h-3.5 ${likedDone ? 'fill-rose-400 text-rose-400' : ''}`} />
        {!compact && <span>{likedDone ? '已喜欢' : '喜欢'}</span>}
      </button>

      <button
        type="button"
        onClick={() => {
          const next = !open;
          setOpen(next);
          if (next) loadPlaylists();
        }}
        title="添加到指定歌单"
        className={`rounded-xl bg-white/[0.06] hover:bg-white/14 border border-white/10 text-slate-200 transition cursor-pointer flex items-center justify-center ${
          compact ? 'w-8 h-8' : 'px-2.5 py-1.5 text-xs gap-1'
        }`}
      >
        <ListPlus className="w-3.5 h-3.5 text-emerald-300" />
        {!compact && <span>加歌单</span>}
      </button>

      {open && (
        <div className="absolute right-0 bottom-full mb-2 w-60 rounded-2xl bg-[#111524]/98 backdrop-blur-xl border border-white/15 shadow-2xl p-2.5 z-50 space-y-2">
          <div className="flex items-center justify-between px-1">
            <span className="text-[11px] font-semibold text-white">选择目标歌单</span>
            <button type="button" onClick={() => setOpen(false)} className="text-slate-400 hover:text-white cursor-pointer">
              <X className="w-3.5 h-3.5" />
            </button>
          </div>

          {loading ? (
            <div className="py-4 flex items-center justify-center gap-1.5 text-xs text-slate-400">
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
              加载中...
            </div>
          ) : (
            <div className="max-h-48 overflow-y-auto space-y-1">
              {playlists.map((pl) => (
                <button
                  key={pl.id}
                  type="button"
                  onClick={() => handlePickPlaylist(pl)}
                  className="w-full px-2.5 py-2 rounded-xl hover:bg-accent/25 text-left flex items-center justify-between gap-2 text-xs text-slate-200 cursor-pointer transition"
                >
                  <span className="flex items-center gap-1.5 truncate">
                    {pl.isDefault ? (
                      <Heart className="w-3.5 h-3.5 fill-rose-400 text-rose-400 shrink-0" />
                    ) : (
                      <ListMusic className="w-3.5 h-3.5 text-emerald-300 shrink-0" />
                    )}
                    <span className="truncate">{pl.name}</span>
                  </span>
                  <span className="text-[10px] text-slate-400 shrink-0">{pl.trackCount}首</span>
                </button>
              ))}
            </div>
          )}

          {creating ? (
            <form onSubmit={handleCreateAndAdd} className="pt-1.5 border-t border-white/10 flex gap-1.5">
              <input
                autoFocus
                value={newName}
                onChange={(e) => setNewName(e.target.value)}
                placeholder="输入新歌单名..."
                className="flex-1 min-w-0 px-2.5 py-1 rounded-lg bg-black/45 border border-white/15 text-xs text-white focus:outline-none focus:border-accent"
              />
              <button type="submit" className="px-2.5 py-1 rounded-lg bg-accent text-white text-xs cursor-pointer shrink-0">
                创建
              </button>
            </form>
          ) : (
            <button
              type="button"
              onClick={() => setCreating(true)}
              className="w-full pt-1.5 border-t border-white/10 py-1.5 rounded-lg text-xs text-accent hover:text-white flex items-center justify-center gap-1 cursor-pointer transition"
            >
              <Plus className="w-3.5 h-3.5" />
              新建歌单并加入
            </button>
          )}
        </div>
      )}
    </div>
  );
};

interface MusicPlaylistsPanelProps {
  onPlayQueue: (tracks: MusicTrack[], startIndex: number) => void;
}

export const MusicPlaylistsPanel: React.FC<MusicPlaylistsPanelProps> = ({ onPlayQueue }) => {
  const [playlists, setPlaylists] = useState<MusicPlaylistSummary[]>([]);
  const [activePlaylist, setActivePlaylist] = useState<MusicPlaylistDetail | null>(null);
  const [toast, setToast] = useState<string | null>(null);

  // Create / Edit playlist modal
  const [modalMode, setModalMode] = useState<'create' | 'edit' | null>(null);
  const [editingPlaylistId, setEditingPlaylistId] = useState<number | null>(null);
  const [nameDraft, setNameDraft] = useState('');
  const [descDraft, setDescDraft] = useState('');

  // Quick online search inside Music section or inside an opened playlist
  const [showGlobalSearch, setShowGlobalSearch] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [searching, setSearching] = useState(false);
  const [searchResults, setSearchResults] = useState<OnlineMusicResult[]>([]);

  // Playlist-internal search
  const [plSearchQuery, setPlSearchQuery] = useState('');
  const [plSearching, setPlSearching] = useState(false);
  const [plSearchResults, setPlSearchResults] = useState<OnlineMusicResult[]>([]);
  const [addedKeysInPl, setAddedKeysInPl] = useState<Set<string>>(new Set());

  // Playlist sorting & multi-select batch editing states
  const [sortBy, setSortBy] = useState<'added' | 'release' | 'title' | 'artist' | 'duration'>('added');
  const [sortDir, setSortDir] = useState<'desc' | 'asc'>('desc');
  const [batchMode, setBatchMode] = useState(false);
  const [selectedTrackIds, setSelectedTrackIds] = useState<Set<number>>(new Set());
  const [lastSelectedIdx, setLastSelectedIdx] = useState<number | null>(null);
  const [batchCopyOpen, setBatchCopyOpen] = useState(false);
  const [batchBusy, setBatchBusy] = useState(false);

  const showToast = useCallback((msg: string) => {
    setToast(msg);
    setTimeout(() => setToast(null), 3000);
  }, []);

  const refreshPlaylists = useCallback(async () => {
    const list = await window.kizuna.listMusicPlaylists();
    setPlaylists(list);
  }, []);

  const openPlaylist = useCallback(async (playlistId: number) => {
    const detail = await window.kizuna.getMusicPlaylistDetail(playlistId);
    setActivePlaylist(detail);
    setPlSearchQuery('');
    setPlSearchResults([]);
    setAddedKeysInPl(new Set((detail?.tracks ?? []).map((t) => t.trackKey)));
    setBatchMode(false);
    setSelectedTrackIds(new Set());
    setLastSelectedIdx(null);
    setBatchCopyOpen(false);
  }, []);

  useEffect(() => {
    refreshPlaylists();
  }, [refreshPlaylists]);

  // Esc exits batch edit mode inside opened playlist
  useEffect(() => {
    if (!batchMode) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.code === 'Escape') {
        setBatchMode(false);
        setSelectedTrackIds(new Set());
        setLastSelectedIdx(null);
        setBatchCopyOpen(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [batchMode]);

  const sortedTracks = useMemo(() => {
    const list = [...(activePlaylist?.tracks ?? [])];
    const mult = sortDir === 'asc' ? 1 : -1;
    list.sort((a, b) => {
      if (sortBy === 'added') {
        return a.addedAt.localeCompare(b.addedAt) * mult;
      }
      if (sortBy === 'release') {
        const ra = a.releaseDate || '';
        const rb = b.releaseDate || '';
        if (!ra && !rb) return b.addedAt.localeCompare(a.addedAt);
        if (!ra) return 1; // undated tracks always stay at the bottom
        if (!rb) return -1;
        return ra.localeCompare(rb) * mult;
      }
      if (sortBy === 'title') {
        return a.title.localeCompare(b.title, 'zh-CN') * mult;
      }
      if (sortBy === 'artist') {
        return (a.artist || '').localeCompare(b.artist || '', 'zh-CN') * mult;
      }
      if (sortBy === 'duration') {
        return ((a.durationSec || 0) - (b.durationSec || 0)) * mult;
      }
      return 0;
    });
    return list;
  }, [activePlaylist?.tracks, sortBy, sortDir]);

  const handleToggleTrackSelection = (trackId: number, idx: number, shiftKey: boolean) => {
    setSelectedTrackIds((prev) => {
      const next = new Set(prev);
      if (shiftKey && lastSelectedIdx != null) {
        const start = Math.min(lastSelectedIdx, idx);
        const end = Math.max(lastSelectedIdx, idx);
        for (let i = start; i <= end; i++) {
          const t = sortedTracks[i];
          if (t) next.add(t.id);
        }
      } else if (next.has(trackId)) {
        next.delete(trackId);
      } else {
        next.add(trackId);
      }
      return next;
    });
    setLastSelectedIdx(idx);
  };

  const handleBatchPlaySelected = () => {
    const chosen = sortedTracks.filter((t) => selectedTrackIds.has(t.id));
    if (chosen.length === 0) return;
    onPlayQueue(chosen.map(playlistTrackToMusicTrack), 0);
    showToast(`开始播放已选中的 ${chosen.length} 首歌曲`);
  };

  const handleBatchCopyToPlaylist = async (targetPl: MusicPlaylistSummary) => {
    if (!activePlaylist || selectedTrackIds.size === 0) return;
    setBatchBusy(true);
    try {
      const res = await window.kizuna.batchCopyTracksToMusicPlaylist(
        activePlaylist.id,
        targetPl.id,
        Array.from(selectedTrackIds),
      );
      await refreshPlaylists();
      setBatchCopyOpen(false);
      showToast(
        res.addedCount > 0
          ? `已将 ${res.addedCount} 首歌曲复制到「${targetPl.name}」`
          : `所选歌曲均已在「${targetPl.name}」中`,
      );
    } catch (err) {
      showToast(err instanceof Error ? err.message : String(err));
    } finally {
      setBatchBusy(false);
    }
  };

  const handleBatchRemoveSelected = async () => {
    if (!activePlaylist || selectedTrackIds.size === 0) return;
    setBatchBusy(true);
    try {
      const removed = await window.kizuna.batchRemoveTracksFromMusicPlaylist(
        activePlaylist.id,
        Array.from(selectedTrackIds),
      );
      setSelectedTrackIds(new Set());
      setLastSelectedIdx(null);
      await Promise.all([refreshPlaylists(), openPlaylist(activePlaylist.id)]);
      showToast(`已从「${activePlaylist.name}」批量移出 ${removed} 首歌曲`);
    } catch (err) {
      showToast(err instanceof Error ? err.message : String(err));
    } finally {
      setBatchBusy(false);
    }
  };

  const handlePlayEntirePlaylist = async (playlistId: number, e?: React.MouseEvent) => {
    e?.stopPropagation();
    if (activePlaylist && activePlaylist.id === playlistId) {
      if (sortedTracks.length === 0) {
        showToast('该歌单还没有歌曲，去搜歌添加吧！');
        return;
      }
      onPlayQueue(sortedTracks.map(playlistTrackToMusicTrack), 0);
      showToast(`开始播放歌单「${activePlaylist.name}」（共 ${sortedTracks.length} 首）`);
      return;
    }
    const detail = await window.kizuna.getMusicPlaylistDetail(playlistId);
    if (!detail || detail.tracks.length === 0) {
      showToast('该歌单还没有歌曲，点开歌单去搜歌添加吧！');
      return;
    }
    onPlayQueue(detail.tracks.map(playlistTrackToMusicTrack), 0);
    showToast(`开始播放歌单「${detail.name}」（共 ${detail.tracks.length} 首）`);
  };

  const handleSubmitModal = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!nameDraft.trim()) return;
    try {
      if (modalMode === 'create') {
        const created = await window.kizuna.createMusicPlaylist(nameDraft.trim(), descDraft.trim());
        await refreshPlaylists();
        setModalMode(null);
        setNameDraft('');
        setDescDraft('');
        showToast(`已新建歌单「${created.name}」`);
        await openPlaylist(created.id);
      } else if (modalMode === 'edit' && editingPlaylistId != null) {
        const updated = await window.kizuna.updateMusicPlaylist(editingPlaylistId, nameDraft.trim(), descDraft.trim());
        await refreshPlaylists();
        if (activePlaylist?.id === updated.id) {
          await openPlaylist(updated.id);
        }
        setModalMode(null);
        showToast(`已更新歌单「${updated.name}」`);
      }
    } catch (err) {
      showToast(err instanceof Error ? err.message : String(err));
    }
  };

  const handleDeletePlaylist = async (pl: MusicPlaylistSummary) => {
    if (pl.isDefault) return;
    try {
      await window.kizuna.deleteMusicPlaylist(pl.id);
      if (activePlaylist?.id === pl.id) setActivePlaylist(null);
      await refreshPlaylists();
      showToast(`已删除歌单「${pl.name}」`);
    } catch (err) {
      showToast(err instanceof Error ? err.message : String(err));
    }
  };

  const handleGlobalSearch = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!searchQuery.trim()) return;
    setSearching(true);
    try {
      const list = await window.kizuna.searchOnlineMusic(searchQuery.trim());
      setSearchResults(list);
      if (list.length === 0) showToast('暂未搜到曲目，可尝试番剧名或歌名关键词');
    } catch (err) {
      showToast(`搜歌失败：${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setSearching(false);
    }
  };

  const handlePlaylistSearch = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!plSearchQuery.trim()) return;
    setPlSearching(true);
    try {
      const list = await window.kizuna.searchOnlineMusic(plSearchQuery.trim());
      setPlSearchResults(list);
      if (list.length === 0) showToast('暂未搜到曲目，可换个关键词试试');
    } catch (err) {
      showToast(`搜歌失败：${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setPlSearching(false);
    }
  };

  const handleAddSearchResultToActivePlaylist = async (item: OnlineMusicResult) => {
    if (!activePlaylist) return;
    const input = onlineMusicToAddInput(item);
    const res = await window.kizuna.addTrackToMusicPlaylist(activePlaylist.id, input);
    setAddedKeysInPl((prev) => new Set(prev).add(input.trackKey));
    await Promise.all([refreshPlaylists(), openPlaylist(activePlaylist.id)]);
    showToast(res.added ? `已将《${item.title}》加入「${activePlaylist.name}」` : `《${item.title}》已在本歌单中`);
  };

  const handleRemoveTrack = async (trackId: number) => {
    if (!activePlaylist) return;
    await window.kizuna.removeTrackFromMusicPlaylist(activePlaylist.id, trackId);
    await Promise.all([refreshPlaylists(), openPlaylist(activePlaylist.id)]);
    showToast('已从歌单移除');
  };

  const totalDurationSec = (activePlaylist?.tracks ?? []).reduce((acc, t) => acc + (t.durationSec || 0), 0);

  return (
    <section className="space-y-4">
      {toast && (
        <div className="fixed top-14 left-1/2 -translate-x-1/2 z-50 px-4 py-2 rounded-xl bg-accent text-white text-xs font-medium shadow-2xl">
          {toast}
        </div>
      )}

      {/* ==================== VIEW B: OPENED PLAYLIST DETAIL ==================== */}
      {activePlaylist ? (
        <div className="rounded-3xl bg-[#131724]/86 backdrop-blur-xl border border-white/[0.09] p-6 space-y-5">
          {/* Header Row */}
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div className="flex items-start gap-4 min-w-0">
              <button
                type="button"
                onClick={() => setActivePlaylist(null)}
                className="mt-1 px-3 py-1.5 rounded-xl bg-white/[0.07] hover:bg-white/14 text-xs text-slate-200 flex items-center gap-1.5 cursor-pointer shrink-0 transition"
              >
                <ArrowLeft className="w-3.5 h-3.5" />
                返回歌单
              </button>

              <div
                className={`w-24 h-24 rounded-2xl overflow-hidden shrink-0 border flex items-center justify-center ${
                  activePlaylist.isDefault
                    ? 'bg-gradient-to-br from-rose-500/40 via-pink-500/30 to-indigo-500/35 border-rose-400/40'
                    : 'bg-gradient-to-br from-emerald-500/30 via-teal-500/20 to-indigo-500/30 border-white/15'
                }`}
              >
                {activePlaylist.coverUrl ? (
                  <img src={activePlaylist.coverUrl} alt={activePlaylist.name} className="w-full h-full object-cover" />
                ) : activePlaylist.isDefault ? (
                  <Heart className="w-10 h-10 fill-rose-400 text-rose-300" />
                ) : (
                  <ListMusic className="w-10 h-10 text-emerald-300" />
                )}
              </div>

              <div className="min-w-0 space-y-1.5">
                <div className="flex flex-wrap items-center gap-2">
                  <span
                    className={`text-[10px] px-2 py-0.5 rounded-md font-semibold ${
                      activePlaylist.isDefault
                        ? 'bg-rose-500/25 text-rose-200 border border-rose-400/35'
                        : 'bg-emerald-500/20 text-emerald-200 border border-emerald-400/30'
                    }`}
                  >
                    {activePlaylist.isDefault ? '默认收藏歌单' : '自建歌单'}
                  </span>
                  <h2 className="text-xl font-bold text-white truncate">{activePlaylist.name}</h2>
                </div>
                {activePlaylist.description && (
                  <p className="text-xs text-slate-400 line-clamp-2">{activePlaylist.description}</p>
                )}
                <div className="text-xs text-slate-400 flex items-center gap-3 pt-0.5">
                  <span>共 {activePlaylist.tracks.length} 首曲目</span>
                  {totalDurationSec > 0 && <span>· 总时长 {formatTime(totalDurationSec)}</span>}
                </div>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2 shrink-0">
              <button
                type="button"
                disabled={activePlaylist.tracks.length === 0}
                onClick={() => handlePlayEntirePlaylist(activePlaylist.id)}
                className="px-4 py-2 rounded-xl bg-accent hover:brightness-110 disabled:opacity-45 text-white text-xs font-semibold flex items-center gap-1.5 cursor-pointer shadow-accent transition"
              >
                <Play className="w-3.5 h-3.5 fill-current" />
                播放全部 ({activePlaylist.tracks.length})
              </button>

              {!activePlaylist.isDefault && (
                <>
                  <button
                    type="button"
                    onClick={() => {
                      setEditingPlaylistId(activePlaylist.id);
                      setNameDraft(activePlaylist.name);
                      setDescDraft(activePlaylist.description);
                      setModalMode('edit');
                    }}
                    className="px-3 py-2 rounded-xl bg-white/[0.07] hover:bg-white/14 text-xs text-slate-200 flex items-center gap-1 cursor-pointer transition"
                  >
                    <Edit3 className="w-3.5 h-3.5" />
                    编辑
                  </button>
                  <button
                    type="button"
                    onClick={() => handleDeletePlaylist(activePlaylist)}
                    className="px-3 py-2 rounded-xl bg-rose-500/15 hover:bg-rose-500/25 border border-rose-400/30 text-xs text-rose-200 flex items-center gap-1 cursor-pointer transition"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    删除歌单
                  </button>
                </>
              )}
            </div>
          </div>

          {/* Search & Add directly into this playlist */}
          <div className="p-4 rounded-2xl bg-black/30 border border-white/[0.07] space-y-3">
            <form onSubmit={handlePlaylistSearch} className="flex gap-2">
              <div className="relative flex-1">
                <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                <input
                  value={plSearchQuery}
                  onChange={(e) => setPlSearchQuery(e.target.value)}
                  placeholder={`搜源添加歌曲到「${activePlaylist.name}」（如：勇者 YOASOBI、星座になれたら、红莲华、Unravel）...`}
                  className="w-full pl-9 pr-3 py-2 rounded-xl bg-[#0e1220] border border-white/10 text-xs text-white focus:outline-none focus:border-accent"
                />
              </div>
              <button
                type="submit"
                disabled={plSearching}
                className="px-4 py-2 rounded-xl bg-emerald-500/25 hover:bg-emerald-500/35 border border-emerald-400/35 text-emerald-100 text-xs font-medium flex items-center gap-1.5 cursor-pointer shrink-0 transition"
              >
                {plSearching ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Search className="w-3.5 h-3.5" />}
                搜歌加曲
              </button>
              {plSearchResults.length > 0 && (
                <button
                  type="button"
                  onClick={() => setPlSearchResults([])}
                  className="px-3 py-2 rounded-xl bg-white/[0.06] hover:bg-white/12 text-xs text-slate-400 cursor-pointer"
                >
                  收起
                </button>
              )}
            </form>

            {plSearchResults.length > 0 && (
              <div className="space-y-1.5 max-h-64 overflow-y-auto pr-1">
                {plSearchResults.map((res, idx) => {
                  const key = res.bvid ? `bili_${res.bvid}` : res.id;
                  const alreadyAdded = addedKeysInPl.has(key);
                  return (
                    <div
                      key={res.id}
                      className="p-2.5 rounded-xl bg-white/[0.04] hover:bg-white/[0.07] border border-white/[0.06] flex items-center justify-between gap-3"
                    >
                      <div className="flex items-center gap-3 min-w-0">
                        <img src={res.coverUrl} alt={res.title} className="w-10 h-10 rounded-lg object-cover bg-slate-800 shrink-0" />
                        <div className="min-w-0">
                          <div className="text-xs font-semibold text-white truncate">{res.title}</div>
                          <div className="text-[11px] text-slate-400 truncate">
                            {res.artist} · {res.sourceLabel} · {res.durationLabel}
                          </div>
                        </div>
                      </div>
                      <div className="flex items-center gap-1.5 shrink-0">
                        <button
                          type="button"
                          onClick={() => {
                            const queue: MusicTrack[] = plSearchResults.map((m) => ({
                              id: m.id,
                              title: m.title,
                              artist: m.artist,
                              album: m.album,
                              coverUrl: m.coverUrl,
                              durationSec: m.durationSec,
                              audioUrl: m.previewUrl || '',
                              bvid: m.bvid || null,
                              source: 'online',
                            }));
                            onPlayQueue(queue, idx);
                          }}
                          className="px-2.5 py-1.5 rounded-lg bg-white/[0.08] hover:bg-white/16 text-xs text-slate-200 flex items-center gap-1 cursor-pointer"
                        >
                          <Play className="w-3 h-3 fill-current" />
                          试听
                        </button>
                        <button
                          type="button"
                          disabled={alreadyAdded}
                          onClick={() => handleAddSearchResultToActivePlaylist(res)}
                          className={`px-3 py-1.5 rounded-lg text-xs font-medium flex items-center gap-1 transition ${
                            alreadyAdded
                              ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-400/30 cursor-default'
                              : 'bg-accent hover:brightness-110 text-white cursor-pointer'
                          }`}
                        >
                          {alreadyAdded ? <Check className="w-3.5 h-3.5" /> : <Plus className="w-3.5 h-3.5" />}
                          {alreadyAdded ? '已加入' : '加入本歌单'}
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          {/* Sort Bar & Multi-Select Batch Edit Toolbar */}
          {activePlaylist.tracks.length > 0 && (
            <div className="space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2.5">
                {/* Sort Selector + Direction Toggle */}
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="text-[11px] text-slate-400 flex items-center gap-1 mr-1">
                    <ArrowUpDown className="w-3.5 h-3.5 text-slate-500" />
                    排序：
                  </span>
                  {(
                    [
                      { key: 'added', label: '按添加时间', defaultDir: 'desc' },
                      { key: 'release', label: '按发布时间', defaultDir: 'desc' },
                      { key: 'title', label: '按歌名', defaultDir: 'asc' },
                      { key: 'artist', label: '按歌手', defaultDir: 'asc' },
                      { key: 'duration', label: '按时长', defaultDir: 'desc' },
                    ] as const
                  ).map((opt) => {
                    const active = sortBy === opt.key;
                    return (
                      <button
                        key={opt.key}
                        type="button"
                        onClick={() => {
                          if (active) {
                            setSortDir((d) => (d === 'desc' ? 'asc' : 'desc'));
                          } else {
                            setSortBy(opt.key);
                            setSortDir(opt.defaultDir);
                          }
                        }}
                        className={`px-2.5 py-1.5 rounded-xl text-xs font-medium flex items-center gap-1 border cursor-pointer transition ${
                          active
                            ? 'bg-accent/25 border-accent/50 text-white'
                            : 'bg-white/[0.04] hover:bg-white/10 border-white/[0.07] text-slate-300'
                        }`}
                      >
                        <span>{opt.label}</span>
                        {active &&
                          (sortDir === 'desc' ? (
                            <ArrowDown className="w-3 h-3 text-accent" />
                          ) : (
                            <ArrowUp className="w-3 h-3 text-accent" />
                          ))}
                      </button>
                    );
                  })}
                </div>

                {/* Multi-Select Edit Toggle */}
                <button
                  type="button"
                  onClick={() => {
                    const next = !batchMode;
                    setBatchMode(next);
                    if (!next) {
                      setSelectedTrackIds(new Set());
                      setLastSelectedIdx(null);
                      setBatchCopyOpen(false);
                    }
                  }}
                  className={`px-3 py-1.5 rounded-xl border text-xs font-medium flex items-center gap-1.5 cursor-pointer transition ${
                    batchMode
                      ? 'bg-accent text-white border-accent shadow-accent'
                      : 'bg-white/[0.06] hover:bg-white/12 border-white/10 text-slate-200'
                  }`}
                >
                  <CheckSquare className="w-3.5 h-3.5" />
                  {batchMode ? `退出多选 (已选 ${selectedTrackIds.size})` : '多选编辑'}
                </button>
              </div>

              {/* Active Multi-Select Action Bar */}
              {batchMode && (
                <div className="p-3 rounded-2xl bg-accent/12 border border-accent/35 flex flex-wrap items-center justify-between gap-3">
                  <div className="flex flex-wrap items-center gap-2 text-xs">
                    <span className="text-white font-semibold">
                      已选 {selectedTrackIds.size} / {sortedTracks.length} 首
                    </span>
                    <span className="text-[11px] text-slate-400 hidden sm:inline">（支持按住 Shift 连选）</span>
                    <button
                      type="button"
                      onClick={() => {
                        if (selectedTrackIds.size === sortedTracks.length) {
                          setSelectedTrackIds(new Set());
                        } else {
                          setSelectedTrackIds(new Set(sortedTracks.map((t) => t.id)));
                        }
                      }}
                      className="px-2.5 py-1 rounded-lg bg-white/10 hover:bg-white/18 text-slate-100 cursor-pointer transition"
                    >
                      {selectedTrackIds.size === sortedTracks.length ? '取消全选' : '全选本歌单'}
                    </button>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      disabled={selectedTrackIds.size === 0 || batchBusy}
                      onClick={handleBatchPlaySelected}
                      className="px-3 py-1.5 rounded-xl bg-accent hover:brightness-110 disabled:opacity-40 text-white text-xs font-medium flex items-center gap-1 cursor-pointer transition"
                    >
                      <Play className="w-3 h-3 fill-current" />
                      播放选中
                    </button>

                    {/* Batch Copy to Another Playlist Dropdown */}
                    <div className="relative">
                      <button
                        type="button"
                        disabled={selectedTrackIds.size === 0 || batchBusy}
                        onClick={() => setBatchCopyOpen((v) => !v)}
                        className="px-3 py-1.5 rounded-xl bg-emerald-500/20 hover:bg-emerald-500/30 disabled:opacity-40 border border-emerald-400/35 text-emerald-100 text-xs font-medium flex items-center gap-1 cursor-pointer transition"
                      >
                        <CopyPlus className="w-3.5 h-3.5" />
                        复制到其他歌单
                      </button>
                      {batchCopyOpen && (
                        <div className="absolute right-0 top-full mt-2 w-56 rounded-2xl bg-[#111524]/98 backdrop-blur-xl border border-white/15 shadow-2xl p-2 z-50 space-y-1">
                          <div className="px-2 py-1 text-[11px] font-semibold text-slate-300 border-b border-white/10">
                            选择目标歌单
                          </div>
                          {playlists
                            .filter((p) => p.id !== activePlaylist.id)
                            .map((pl) => (
                              <button
                                key={pl.id}
                                type="button"
                                onClick={() => handleBatchCopyToPlaylist(pl)}
                                className="w-full px-2.5 py-2 rounded-xl hover:bg-accent/25 text-left flex items-center justify-between text-xs text-slate-200 cursor-pointer transition"
                              >
                                <span className="flex items-center gap-1.5 truncate">
                                  {pl.isDefault ? (
                                    <Heart className="w-3.5 h-3.5 fill-rose-400 text-rose-400 shrink-0" />
                                  ) : (
                                    <ListMusic className="w-3.5 h-3.5 text-emerald-300 shrink-0" />
                                  )}
                                  <span className="truncate">{pl.name}</span>
                                </span>
                                <span className="text-[10px] text-slate-400 shrink-0">{pl.trackCount}首</span>
                              </button>
                            ))}
                          {playlists.filter((p) => p.id !== activePlaylist.id).length === 0 && (
                            <div className="px-2 py-3 text-center text-[11px] text-slate-500">
                              暂无其他歌单，请先返回新建歌单
                            </div>
                          )}
                        </div>
                      )}
                    </div>

                    <button
                      type="button"
                      disabled={selectedTrackIds.size === 0 || batchBusy}
                      onClick={handleBatchRemoveSelected}
                      className="px-3 py-1.5 rounded-xl bg-rose-500/20 hover:bg-rose-500/35 disabled:opacity-40 border border-rose-400/35 text-rose-200 text-xs font-medium flex items-center gap-1 cursor-pointer transition"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      批量移出 ({selectedTrackIds.size})
                    </button>
                  </div>
                </div>
              )}
            </div>
          )}

          {/* Track List */}
          {sortedTracks.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-white/10 p-10 text-center text-xs text-slate-400 space-y-1.5">
              <div>这个歌单还是空的~</div>
              <div className="text-[11px] text-slate-500">
                在上方搜索框直接搜索喜欢的 ACG 歌曲并点「加入本歌单」，或在任意音乐详情页 / 底部播放器一键收藏进来！
              </div>
            </div>
          ) : (
            <div className="space-y-1.5">
              {sortedTracks.map((track, idx) => {
                const isSelected = selectedTrackIds.has(track.id);
                return (
                  <div
                    key={track.id}
                    onClick={(e) => {
                      if (batchMode) {
                        handleToggleTrackSelection(track.id, idx, e.shiftKey);
                      } else {
                        onPlayQueue(sortedTracks.map(playlistTrackToMusicTrack), idx);
                      }
                    }}
                    className={`group p-3 rounded-2xl border flex items-center justify-between gap-3 cursor-pointer transition select-none ${
                      batchMode && isSelected
                        ? 'bg-accent/20 border-accent/60'
                        : 'bg-white/[0.035] hover:bg-accent/15 border-white/[0.05] hover:border-accent/35'
                    }`}
                  >
                    <div className="flex items-center gap-3 min-w-0 flex-1">
                      {batchMode ? (
                        <div className="w-6 flex items-center justify-center shrink-0">
                          {isSelected ? (
                            <CheckSquare className="w-4 h-4 text-accent" />
                          ) : (
                            <Square className="w-4 h-4 text-slate-500 group-hover:text-slate-300" />
                          )}
                        </div>
                      ) : (
                        <div className="w-6 text-center text-xs text-slate-500 group-hover:text-accent font-semibold tabular-nums shrink-0">
                          {String(idx + 1).padStart(2, '0')}
                        </div>
                      )}
                      <div className="w-11 h-11 rounded-xl overflow-hidden bg-slate-800 shrink-0 relative">
                        {track.coverUrl ? (
                          <img src={track.coverUrl} alt={track.title} className="w-full h-full object-cover" />
                        ) : (
                          <div className="w-full h-full flex items-center justify-center">
                            <Music2 className="w-4 h-4 text-slate-500" />
                          </div>
                        )}
                        {!batchMode && (
                          <div className="absolute inset-0 bg-black/45 opacity-0 group-hover:opacity-100 flex items-center justify-center transition">
                            <Play className="w-4 h-4 fill-white text-white" />
                          </div>
                        )}
                      </div>
                      <div className="min-w-0 flex-1">
                        <div className="text-sm font-medium text-white truncate">{track.title}</div>
                        <div className="flex flex-wrap items-center gap-2 text-[11px] text-slate-400 mt-0.5">
                          <span className="truncate">{track.artist || '未知艺术家'}</span>
                          {track.sourceLabel && (
                            <span className="px-1.5 py-0.2 rounded bg-emerald-500/15 text-emerald-300 text-[10px]">
                              {track.sourceLabel}
                            </span>
                          )}
                          {track.releaseDate && (
                            <span className="text-slate-500 tabular-nums">发布 {track.releaseDate}</span>
                          )}
                          {track.addedAt && (
                            <span className="text-slate-500 tabular-nums">· 添加 {track.addedAt.slice(0, 10)}</span>
                          )}
                        </div>
                      </div>
                    </div>

                    <div className="flex items-center gap-2 shrink-0" onClick={(e) => e.stopPropagation()}>
                      {track.durationSec > 0 && (
                        <span className="text-xs text-slate-400 tabular-nums mr-1">
                          {formatTime(track.durationSec)}
                        </span>
                      )}
                      {!batchMode && (
                        <>
                          <button
                            type="button"
                            onClick={() => onPlayQueue(sortedTracks.map(playlistTrackToMusicTrack), idx)}
                            className="px-3 py-1.5 rounded-lg bg-accent/25 hover:bg-accent text-white text-xs font-medium flex items-center gap-1 cursor-pointer transition"
                          >
                            <Play className="w-3 h-3 fill-current" />
                            播放
                          </button>
                          <button
                            type="button"
                            onClick={() => handleRemoveTrack(track.id)}
                            title="移出本歌单"
                            className="p-1.5 rounded-lg bg-white/[0.05] hover:bg-rose-500/25 text-slate-400 hover:text-rose-200 cursor-pointer transition"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      ) : (
        /* ==================== VIEW A: PLAYLIST CARDS BAR ==================== */
        <div className="rounded-3xl bg-[#131724]/82 backdrop-blur-xl border border-white/[0.08] p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2.5">
              <div className="w-8 h-8 rounded-xl bg-emerald-500/20 text-emerald-300 flex items-center justify-center">
                <ListMusic className="w-4 h-4" />
              </div>
              <div>
                <h2 className="text-sm font-semibold text-white">我的音乐歌单</h2>
                <p className="text-[11px] text-slate-400">
                  支持将搜源搜到的歌曲加入「我喜欢」或自建歌单，点开即可整单连续播放
                </p>
              </div>
            </div>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setShowGlobalSearch((v) => !v)}
                className={`px-3.5 py-2 rounded-xl border text-xs font-medium flex items-center gap-1.5 cursor-pointer transition ${
                  showGlobalSearch
                    ? 'bg-emerald-500/25 border-emerald-400/45 text-emerald-100'
                    : 'bg-white/[0.07] hover:bg-white/14 border-white/10 text-slate-200'
                }`}
              >
                <Search className="w-3.5 h-3.5 text-emerald-300" />
                搜源找歌入单
              </button>
              <button
                type="button"
                onClick={() => {
                  setEditingPlaylistId(null);
                  setNameDraft('');
                  setDescDraft('');
                  setModalMode('create');
                }}
                className="px-3.5 py-2 rounded-xl bg-accent hover:brightness-110 text-white text-xs font-semibold flex items-center gap-1.5 cursor-pointer shadow-accent transition"
              >
                <Plus className="w-3.5 h-3.5" />
                新建歌单
              </button>
            </div>
          </div>

          {/* Inline Global Online Music Search Drawer */}
          {showGlobalSearch && (
            <div className="p-4 rounded-2xl bg-black/35 border border-emerald-400/25 space-y-3">
              <form onSubmit={handleGlobalSearch} className="flex gap-2">
                <input
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="直接搜索 B站完整版 ACG 歌曲（如：勇者 YOASOBI、アイドル、紅蓮華、光るなら）..."
                  className="flex-1 px-3.5 py-2 rounded-xl bg-[#0e1220] border border-white/10 text-xs text-white focus:outline-none focus:border-emerald-400"
                />
                <button
                  type="submit"
                  disabled={searching}
                  className="px-4 py-2 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-semibold text-xs flex items-center gap-1.5 cursor-pointer shrink-0 transition"
                >
                  {searching ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Search className="w-3.5 h-3.5" />}
                  搜源
                </button>
              </form>

              {searchResults.length > 0 && (
                <div className="space-y-1.5 max-h-72 overflow-y-auto pr-1">
                  {searchResults.map((res, idx) => (
                    <div
                      key={res.id}
                      className="p-2.5 rounded-xl bg-white/[0.04] hover:bg-white/[0.08] border border-white/[0.06] flex items-center justify-between gap-3"
                    >
                      <div className="flex items-center gap-3 min-w-0">
                        <img src={res.coverUrl} alt={res.title} className="w-10 h-10 rounded-lg object-cover bg-slate-800 shrink-0" />
                        <div className="min-w-0">
                          <div className="text-xs font-semibold text-white truncate">{res.title}</div>
                          <div className="text-[11px] text-slate-400 truncate">
                            {res.artist} · {res.sourceLabel} · {res.durationLabel}
                          </div>
                        </div>
                      </div>
                      <div className="flex items-center gap-1.5 shrink-0">
                        <AddToPlaylistButton
                          track={onlineMusicToAddInput(res)}
                          onAdded={(msg) => {
                            showToast(msg);
                            refreshPlaylists();
                          }}
                        />
                        <button
                          type="button"
                          onClick={() => {
                            const queue: MusicTrack[] = searchResults.map((m) => ({
                              id: m.id,
                              title: m.title,
                              artist: m.artist,
                              album: m.album,
                              coverUrl: m.coverUrl,
                              durationSec: m.durationSec,
                              audioUrl: m.previewUrl || '',
                              bvid: m.bvid || null,
                              source: 'online',
                            }));
                            onPlayQueue(queue, idx);
                          }}
                          className="px-3 py-1.5 rounded-xl bg-accent hover:brightness-110 text-white text-xs font-medium flex items-center gap-1 cursor-pointer"
                        >
                          <Play className="w-3 h-3 fill-current" />
                          播放
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {/* Playlist Cards Grid */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5">
            {playlists.map((pl) => (
              <div
                key={pl.id}
                onClick={() => openPlaylist(pl.id)}
                className={`group p-3.5 rounded-2xl border transition cursor-pointer flex items-center gap-3.5 ${
                  pl.isDefault
                    ? 'bg-gradient-to-br from-rose-500/14 via-[#15192a] to-[#131724] border-rose-400/30 hover:border-rose-400/60'
                    : 'bg-white/[0.035] hover:bg-white/[0.07] border-white/[0.07] hover:border-accent/45'
                }`}
              >
                <div
                  className={`w-14 h-14 rounded-xl overflow-hidden shrink-0 relative flex items-center justify-center ${
                    pl.isDefault
                      ? 'bg-gradient-to-br from-rose-500/45 to-pink-600/35'
                      : 'bg-gradient-to-br from-emerald-500/25 to-indigo-500/30'
                  }`}
                >
                  {pl.coverUrl ? (
                    <img src={pl.coverUrl} alt={pl.name} className="w-full h-full object-cover" />
                  ) : pl.isDefault ? (
                    <Heart className="w-6 h-6 fill-rose-300 text-rose-200" />
                  ) : (
                    <ListMusic className="w-6 h-6 text-emerald-200" />
                  )}
                  <button
                    type="button"
                    onClick={(e) => handlePlayEntirePlaylist(pl.id, e)}
                    title={`播放「${pl.name}」全部歌曲`}
                    className="absolute inset-0 bg-black/50 opacity-0 group-hover:opacity-100 flex items-center justify-center transition cursor-pointer"
                  >
                    <Play className="w-5 h-5 fill-white text-white" />
                  </button>
                </div>

                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-1.5">
                    {pl.isDefault && <Heart className="w-3.5 h-3.5 fill-rose-400 text-rose-400 shrink-0" />}
                    <div className="text-sm font-bold text-white truncate">{pl.name}</div>
                  </div>
                  <div className="text-[11px] text-slate-400 mt-0.5 truncate">
                    {pl.trackCount} 首歌曲 {pl.description ? `· ${pl.description}` : ''}
                  </div>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* ==================== MODAL: CREATE / EDIT PLAYLIST ==================== */}
      {modalMode && (
        <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-md flex items-center justify-center p-4">
          <div className="w-full max-w-md rounded-3xl bg-[#131724] border border-white/15 shadow-2xl overflow-hidden">
            <div className="px-6 py-4 border-b border-white/10 flex items-center justify-between">
              <div className="text-sm font-bold text-white flex items-center gap-2">
                <ListMusic className="w-4 h-4 text-accent" />
                {modalMode === 'create' ? '新建自定义歌单' : '编辑歌单信息'}
              </div>
              <button
                type="button"
                onClick={() => setModalMode(null)}
                className="text-slate-400 hover:text-white cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <form onSubmit={handleSubmitModal} className="p-6 space-y-4 text-xs">
              <div>
                <label className="block text-slate-300 mb-1.5 font-medium">歌单名称 *</label>
                <input
                  autoFocus
                  required
                  value={nameDraft}
                  onChange={(e) => setNameDraft(e.target.value)}
                  placeholder="例如：燃系 OP 精选 / 深夜治愈 OST / 孤独摇滚循环"
                  className="w-full px-3.5 py-2.5 rounded-xl bg-black/45 border border-white/12 text-sm text-white focus:outline-none focus:border-accent"
                />
              </div>
              <div>
                <label className="block text-slate-300 mb-1.5 font-medium">歌单简介（可选）</label>
                <textarea
                  rows={2}
                  value={descDraft}
                  onChange={(e) => setDescDraft(e.target.value)}
                  placeholder="记录这张歌单的心情或主题..."
                  className="w-full px-3.5 py-2 rounded-xl bg-black/45 border border-white/12 text-xs text-white focus:outline-none focus:border-accent resize-none"
                />
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setModalMode(null)}
                  className="px-4 py-2 rounded-xl bg-white/[0.06] hover:bg-white/12 text-slate-300 cursor-pointer"
                >
                  取消
                </button>
                <button
                  type="submit"
                  className="px-5 py-2 rounded-xl bg-accent hover:brightness-110 text-white font-semibold cursor-pointer shadow-accent"
                >
                  {modalMode === 'create' ? '创建歌单' : '保存修改'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </section>
  );
};
