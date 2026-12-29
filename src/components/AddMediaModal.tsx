import React, { useState } from 'react';
import { Check, Download, Loader2, Plus, Search, Sparkles, Star, X } from 'lucide-react';
import type { BangumiSearchResult, MediaItem, MediaStatus, MediaType } from '@shared/types';
import { getStatusLabel, MEDIA_TYPE_META, STATUS_OPTIONS } from '@/lib/constants';

interface AddMediaModalProps {
  initialType: MediaType;
  onClose: () => void;
  onImported: (item: MediaItem) => void;
}

export const AddMediaModal: React.FC<AddMediaModalProps> = ({
  initialType,
  onClose,
  onImported,
}) => {
  const [mode, setMode] = useState<'bangumi' | 'manual'>('bangumi');
  const [mediaType, setMediaType] = useState<MediaType>(initialType);
  const [initialStatus, setInitialStatus] = useState<MediaStatus>('watching');

  // Bangumi search state
  const [query, setQuery] = useState('');
  const [searching, setSearching] = useState(false);
  const [results, setResults] = useState<BangumiSearchResult[]>([]);
  const [searchError, setSearchError] = useState<string | null>(null);
  const [importingId, setImportingId] = useState<number | null>(null);
  const [importedIds, setImportedIds] = useState<Set<number>>(new Set());

  // Manual form state
  const [manualTitle, setManualTitle] = useState('');
  const [manualOrig, setManualOrig] = useState('');
  const [manualCover, setManualCover] = useState('');
  const [manualDate, setManualDate] = useState('');
  const [manualUnits, setManualUnits] = useState('');
  const [manualSynopsis, setManualSynopsis] = useState('');
  const [manualSaving, setManualSaving] = useState(false);

  const handleSearch = async (e?: React.FormEvent) => {
    e?.preventDefault();
    if (!query.trim()) return;
    setSearching(true);
    setSearchError(null);
    try {
      const list = await window.kizuna.searchBangumi(query.trim(), mediaType);
      setResults(list);
      if (list.length === 0) {
        setSearchError('未找到匹配的 Bangumi 条目，可以换个关键词（日文/中文名）试试。');
      }
    } catch (err) {
      setSearchError(err instanceof Error ? err.message : String(err));
    } finally {
      setSearching(false);
    }
  };

  const handleImport = async (bgm: BangumiSearchResult) => {
    setImportingId(bgm.id);
    setSearchError(null);
    try {
      const item = await window.kizuna.importFromBangumi(bgm.id, mediaType, initialStatus);
      setImportedIds((prev) => new Set(prev).add(bgm.id));
      onImported(item);
    } catch (err) {
      setSearchError(`拉取条目失败：${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setImportingId(null);
    }
  };

  const handleManualSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!manualTitle.trim()) return;
    setManualSaving(true);
    try {
      const item = await window.kizuna.createManualMedia({
        mediaType,
        title: manualTitle.trim(),
        originalTitle: manualOrig.trim(),
        coverUrl: manualCover.trim(),
        releaseDate: manualDate.trim(),
        totalUnits: manualUnits ? Number(manualUnits) : null,
        status: initialStatus,
        synopsis: manualSynopsis.trim(),
      });
      onImported(item);
      onClose();
    } finally {
      setManualSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4">
      <div className="w-full max-w-4xl max-h-[86vh] bg-[#121624] border border-white/10 rounded-3xl shadow-2xl flex flex-col overflow-hidden">
        {/* Header */}
        <div className="px-6 py-4 border-b border-white/[0.07] flex items-center justify-between">
          <div className="flex items-center gap-3">
            <div className="w-8 h-8 rounded-xl bg-indigo-500/20 text-indigo-300 flex items-center justify-center">
              <Sparkles className="w-4 h-4" />
            </div>
            <div>
              <h2 className="text-base font-bold text-white">刮削与入库中心</h2>
              <p className="text-xs text-slate-400">自动从 Bangumi 拉取海报、评分、CV 声优、剧集与跨媒介关联</p>
            </div>
          </div>
          <button
            onClick={onClose}
            className="w-8 h-8 rounded-xl hover:bg-white/10 flex items-center justify-center text-slate-400 hover:text-white transition cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Mode & MediaType Toolbar */}
        <div className="px-6 py-3 bg-white/[0.02] border-b border-white/[0.06] flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-1.5 bg-black/30 p-1 rounded-xl border border-white/[0.06]">
            <button
              onClick={() => setMode('bangumi')}
              className={`px-3 py-1.5 rounded-lg text-xs font-medium transition cursor-pointer ${
                mode === 'bangumi' ? 'bg-indigo-500 text-white' : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              Bangumi 实时刮削
            </button>
            <button
              onClick={() => setMode('manual')}
              className={`px-3 py-1.5 rounded-lg text-xs font-medium transition cursor-pointer ${
                mode === 'manual' ? 'bg-indigo-500 text-white' : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              手动新建条目
            </button>
          </div>

          <div className="flex items-center gap-2 flex-wrap">
            {/* Media Type pills */}
            <div className="flex items-center gap-1 bg-black/30 p-1 rounded-xl border border-white/[0.06]">
              {(['anime', 'comic', 'music', 'novel'] as MediaType[]).map((t) => (
                <button
                  key={t}
                  onClick={() => setMediaType(t)}
                  className={`px-2.5 py-1 rounded-lg text-xs transition cursor-pointer ${
                    mediaType === t ? 'bg-white/15 text-white font-medium' : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  {MEDIA_TYPE_META[t].label}
                </button>
              ))}
            </div>

            {/* Initial status selector */}
            <select
              value={initialStatus}
              onChange={(e) => setInitialStatus(e.target.value as MediaStatus)}
              className="bg-black/40 border border-white/10 rounded-xl px-2.5 py-1.5 text-xs text-slate-200 focus:outline-none"
            >
              {STATUS_OPTIONS.map((opt) => (
                <option key={opt.value} value={opt.value} className="bg-[#121624]">
                  入库状态：{getStatusLabel(opt.value, mediaType)}
                </option>
              ))}
            </select>
          </div>
        </div>

        {/* Body */}
        {mode === 'bangumi' ? (
          <div className="flex-1 flex flex-col min-h-0">
            <form onSubmit={handleSearch} className="p-5 pb-3 flex gap-2.5">
              <div className="relative flex-1">
                <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  autoFocus
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  placeholder={`输入${MEDIA_TYPE_META[mediaType].label}名，如「葬送的芙莉莲」「孤独摇滚」「败犬女主」...`}
                  className="w-full pl-10 pr-4 py-2.5 rounded-xl bg-black/35 border border-white/10 text-sm text-white placeholder:text-slate-500 focus:outline-none focus:border-indigo-500"
                />
              </div>
              <button
                type="submit"
                disabled={searching}
                className="px-5 py-2.5 rounded-xl bg-indigo-500 hover:bg-indigo-400 disabled:opacity-50 text-white text-sm font-medium flex items-center gap-2 transition cursor-pointer"
              >
                {searching ? <Loader2 className="w-4 h-4 animate-spin" /> : <Search className="w-4 h-4" />}
                搜索
              </button>
            </form>

            {searchError && (
              <div className="mx-5 mb-3 px-4 py-2.5 rounded-xl bg-rose-500/15 border border-rose-500/30 text-xs text-rose-200">
                {searchError}
              </div>
            )}

            <div className="flex-1 overflow-y-auto px-5 pb-5 space-y-3">
              {results.length === 0 && !searching && !searchError && (
                <div className="py-16 text-center text-xs text-slate-500 space-y-2">
                  <p>输入作品名称后按回车，即可直接从 Bangumi 开放数据库检索。</p>
                  <p>入库时会自动缓存海报到本地，并拉取全集目录、主要声优和跨媒介联动条目。</p>
                </div>
              )}

              {results.map((item) => {
                const isImporting = importingId === item.id;
                const isDone = importedIds.has(item.id);
                return (
                  <div
                    key={item.id}
                    className="flex gap-4 p-3.5 rounded-2xl bg-white/[0.03] hover:bg-white/[0.05] border border-white/[0.06] transition"
                  >
                    <div className="w-20 h-28 rounded-xl overflow-hidden bg-slate-800 shrink-0">
                      {item.coverUrl ? (
                        <img src={item.coverUrl} alt={item.nameCn} className="w-full h-full object-cover" />
                      ) : (
                        <div className="w-full h-full flex items-center justify-center text-[10px] text-slate-500">
                          无海报
                        </div>
                      )}
                    </div>
                    <div className="flex-1 min-w-0 flex flex-col justify-between">
                      <div>
                        <div className="flex items-start justify-between gap-3">
                          <div className="min-w-0">
                            <h3 className="text-sm font-semibold text-white truncate">{item.nameCn || item.name}</h3>
                            {item.name && item.name !== item.nameCn && (
                              <div className="text-xs text-slate-400 truncate">{item.name}</div>
                            )}
                          </div>
                          {item.score != null && (
                            <div className="shrink-0 flex items-center gap-1 px-2 py-0.5 rounded-lg bg-amber-500/15 text-amber-300 text-xs font-semibold">
                              <Star className="w-3 h-3 fill-current" />
                              {item.score.toFixed(1)}
                            </div>
                          )}
                        </div>
                        <div className="flex flex-wrap items-center gap-2 mt-1.5 text-[11px] text-slate-400">
                          {item.date && <span>放送/发售：{item.date}</span>}
                          {item.eps ? <span>· 共 {item.eps} {MEDIA_TYPE_META[mediaType].unitLabel}</span> : null}
                          {item.rank ? <span>· BGM #{item.rank}</span> : null}
                        </div>
                        {item.summary && (
                          <p className="text-xs text-slate-400/90 mt-1.5 line-clamp-2 leading-relaxed">
                            {item.summary}
                          </p>
                        )}
                      </div>

                      <div className="flex items-center justify-between gap-2 mt-2">
                        <div className="flex flex-wrap gap-1">
                          {item.tags.slice(0, 4).map((tag) => (
                            <span
                              key={tag}
                              className="text-[10px] px-2 py-0.5 rounded-md bg-white/[0.05] text-slate-300"
                            >
                              {tag}
                            </span>
                          ))}
                        </div>
                        <button
                          onClick={() => handleImport(item)}
                          disabled={isImporting}
                          className={`shrink-0 px-3.5 py-1.5 rounded-xl text-xs font-medium flex items-center gap-1.5 transition cursor-pointer ${
                            isDone
                              ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/30'
                              : 'bg-indigo-500 hover:bg-indigo-400 text-white'
                          }`}
                        >
                          {isImporting ? (
                            <>
                              <Loader2 className="w-3.5 h-3.5 animate-spin" />
                              拉取中...
                            </>
                          ) : isDone ? (
                            <>
                              <Check className="w-3.5 h-3.5" />
                              已入库
                            </>
                          ) : (
                            <>
                              <Download className="w-3.5 h-3.5" />
                              拉取并入库
                            </>
                          )}
                        </button>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        ) : (
          <form onSubmit={handleManualSubmit} className="p-6 space-y-4 overflow-y-auto">
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs text-slate-400 mb-1.5">作品标题 *</label>
                <input
                  required
                  value={manualTitle}
                  onChange={(e) => setManualTitle(e.target.value)}
                  placeholder="例如：你的名字。"
                  className="w-full px-3.5 py-2 rounded-xl bg-black/35 border border-white/10 text-sm text-white focus:outline-none focus:border-indigo-500"
                />
              </div>
              <div>
                <label className="block text-xs text-slate-400 mb-1.5">原名（可选）</label>
                <input
                  value={manualOrig}
                  onChange={(e) => setManualOrig(e.target.value)}
                  placeholder="例如：君の名は。"
                  className="w-full px-3.5 py-2 rounded-xl bg-black/35 border border-white/10 text-sm text-white focus:outline-none focus:border-indigo-500"
                />
              </div>
              <div>
                <label className="block text-xs text-slate-400 mb-1.5">放送/发售日期（YYYY-MM-DD）</label>
                <input
                  value={manualDate}
                  onChange={(e) => setManualDate(e.target.value)}
                  placeholder="2024-10-01"
                  className="w-full px-3.5 py-2 rounded-xl bg-black/35 border border-white/10 text-sm text-white focus:outline-none focus:border-indigo-500"
                />
              </div>
              <div>
                <label className="block text-xs text-slate-400 mb-1.5">
                  总{MEDIA_TYPE_META[mediaType].unitLabel}数
                </label>
                <input
                  type="number"
                  min={1}
                  max={2000}
                  value={manualUnits}
                  onChange={(e) => setManualUnits(e.target.value)}
                  placeholder="12"
                  className="w-full px-3.5 py-2 rounded-xl bg-black/35 border border-white/10 text-sm text-white focus:outline-none focus:border-indigo-500"
                />
              </div>
            </div>
            <div>
              <label className="block text-xs text-slate-400 mb-1.5">海报图片 URL（可选）</label>
              <input
                value={manualCover}
                onChange={(e) => setManualCover(e.target.value)}
                placeholder="https://..."
                className="w-full px-3.5 py-2 rounded-xl bg-black/35 border border-white/10 text-sm text-white focus:outline-none focus:border-indigo-500"
              />
            </div>
            <div>
              <label className="block text-xs text-slate-400 mb-1.5">剧情简介</label>
              <textarea
                rows={3}
                value={manualSynopsis}
                onChange={(e) => setManualSynopsis(e.target.value)}
                className="w-full px-3.5 py-2 rounded-xl bg-black/35 border border-white/10 text-sm text-white focus:outline-none focus:border-indigo-500"
              />
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={onClose}
                className="px-4 py-2 rounded-xl bg-white/[0.06] hover:bg-white/10 text-slate-300 text-sm cursor-pointer"
              >
                取消
              </button>
              <button
                type="submit"
                disabled={manualSaving}
                className="px-5 py-2 rounded-xl bg-indigo-500 hover:bg-indigo-400 text-white text-sm font-medium flex items-center gap-1.5 cursor-pointer"
              >
                <Plus className="w-4 h-4" />
                创建条目
              </button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
};
