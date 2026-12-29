import React, { useState } from 'react';
import { Save, X } from 'lucide-react';
import type { MediaItem, MediaStatus } from '@shared/types';
import { getStatusLabel, MEDIA_TYPE_META, STATUS_OPTIONS } from '@/lib/constants';

interface EditMediaModalProps {
  item: MediaItem;
  onClose: () => void;
  onSaved: () => Promise<void>;
}

export const EditMediaModal: React.FC<EditMediaModalProps> = ({ item, onClose, onSaved }) => {
  const meta = MEDIA_TYPE_META[item.mediaType];

  const [title, setTitle] = useState(item.title);
  const [originalTitle, setOriginalTitle] = useState(item.originalTitle);
  const [releaseDate, setReleaseDate] = useState(item.releaseDate);
  const [status, setStatus] = useState<MediaStatus>(item.status);
  const [ratingPersonal, setRatingPersonal] = useState(item.ratingPersonal != null ? String(item.ratingPersonal) : '');
  const [ratingExternal, setRatingExternal] = useState(item.ratingExternal != null ? String(item.ratingExternal) : '');
  const [progress, setProgress] = useState(String(item.progress));
  const [totalUnits, setTotalUnits] = useState(item.totalUnits != null ? String(item.totalUnits) : '');
  const [coverUrl, setCoverUrl] = useState(item.coverUrl);
  const [tagsText, setTagsText] = useState(item.tags.join(', '));
  const [synopsis, setSynopsis] = useState(item.synopsis);
  const [saving, setSaving] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim()) return;
    setSaving(true);
    try {
      const parsedPersonal = ratingPersonal.trim() === '' ? null : Math.max(0, Math.min(10, Number(ratingPersonal)));
      const parsedExternal = ratingExternal.trim() === '' ? null : Math.max(0, Math.min(10, Number(ratingExternal)));
      const parsedTags = tagsText
        .split(/[,，、]/)
        .map((t) => t.trim())
        .filter(Boolean);

      await window.kizuna.updateMedia({
        id: item.id,
        title: title.trim(),
        originalTitle: originalTitle.trim(),
        releaseDate: releaseDate.trim(),
        status,
        ratingPersonal: Number.isFinite(parsedPersonal as number) ? parsedPersonal : null,
        ratingExternal: Number.isFinite(parsedExternal as number) ? parsedExternal : null,
        progress: Math.max(0, Number(progress) || 0),
        totalUnits: totalUnits.trim() === '' ? null : Math.max(1, Number(totalUnits) || 1),
        coverUrl: coverUrl.trim(),
        tags: parsedTags,
        synopsis: synopsis.trim(),
      });
      await onSaved();
      onClose();
    } finally {
      setSaving(false);
    }
  };

  return (
    <div
      onClick={onClose}
      className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4"
    >
      <form
        onClick={(e) => e.stopPropagation()}
        onSubmit={handleSubmit}
        className="w-full max-w-2xl max-h-[85vh] bg-[#121624] border border-white/15 rounded-3xl shadow-2xl flex flex-col overflow-hidden"
      >
        <div className="px-6 py-4 border-b border-white/[0.07] flex items-center justify-between">
          <div>
            <h2 className="text-base font-bold text-white">编辑{meta.label}作品信息</h2>
            <p className="text-xs text-slate-400">修改发行日期后会自动同步更新海报墙时间轴与发布年份看板</p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="w-8 h-8 rounded-xl hover:bg-white/10 text-slate-400 hover:text-white flex items-center justify-center cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-6 overflow-y-auto space-y-4 text-xs">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-slate-400 mb-1.5">中文标题 *</label>
              <input
                required
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                className="w-full px-3.5 py-2 rounded-xl bg-black/35 border border-white/10 text-sm text-white focus:outline-none focus:border-indigo-400"
              />
            </div>
            <div>
              <label className="block text-slate-400 mb-1.5">原名（可选）</label>
              <input
                value={originalTitle}
                onChange={(e) => setOriginalTitle(e.target.value)}
                className="w-full px-3.5 py-2 rounded-xl bg-black/35 border border-white/10 text-sm text-white focus:outline-none focus:border-indigo-400"
              />
            </div>
            <div>
              <label className="block text-slate-400 mb-1.5">放送 / 发售日期（YYYY-MM-DD）</label>
              <input
                value={releaseDate}
                onChange={(e) => setReleaseDate(e.target.value)}
                placeholder="例如：2022-10-09"
                className="w-full px-3.5 py-2 rounded-xl bg-black/35 border border-white/10 text-sm text-white focus:outline-none focus:border-indigo-400"
              />
            </div>
            <div>
              <label className="block text-slate-400 mb-1.5">收藏状态</label>
              <select
                value={status}
                onChange={(e) => setStatus(e.target.value as MediaStatus)}
                className="w-full px-3.5 py-2 rounded-xl bg-black/35 border border-white/10 text-sm text-white focus:outline-none"
              >
                {STATUS_OPTIONS.map((opt) => (
                  <option key={opt.value} value={opt.value} className="bg-[#121624]">
                    {getStatusLabel(opt.value, item.mediaType)}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-slate-400 mb-1.5">个人评分（0 ~ 10）</label>
              <input
                type="number"
                min={0}
                max={10}
                step={0.5}
                value={ratingPersonal}
                onChange={(e) => setRatingPersonal(e.target.value)}
                placeholder="留空表示未评分"
                className="w-full px-3.5 py-2 rounded-xl bg-black/35 border border-white/10 text-sm text-white focus:outline-none focus:border-indigo-400"
              />
            </div>
            <div>
              <label className="block text-slate-400 mb-1.5">Bangumi 评分（0 ~ 10）</label>
              <input
                type="number"
                min={0}
                max={10}
                step={0.1}
                value={ratingExternal}
                onChange={(e) => setRatingExternal(e.target.value)}
                placeholder="例如：8.4"
                className="w-full px-3.5 py-2 rounded-xl bg-black/35 border border-white/10 text-sm text-white focus:outline-none focus:border-indigo-400"
              />
            </div>
            <div>
              <label className="block text-slate-400 mb-1.5">当前进度（{meta.unitLabel}）</label>
              <input
                type="number"
                min={0}
                value={progress}
                onChange={(e) => setProgress(e.target.value)}
                className="w-full px-3.5 py-2 rounded-xl bg-black/35 border border-white/10 text-sm text-white focus:outline-none focus:border-indigo-400"
              />
            </div>
            <div>
              <label className="block text-slate-400 mb-1.5">总{meta.unitLabel}数</label>
              <input
                type="number"
                min={1}
                value={totalUnits}
                onChange={(e) => setTotalUnits(e.target.value)}
                placeholder="未知可留空"
                className="w-full px-3.5 py-2 rounded-xl bg-black/35 border border-white/10 text-sm text-white focus:outline-none focus:border-indigo-400"
              />
            </div>
          </div>

          <div>
            <label className="block text-slate-400 mb-1.5">海报图片 URL</label>
            <input
              value={coverUrl}
              onChange={(e) => setCoverUrl(e.target.value)}
              placeholder="https://..."
              className="w-full px-3.5 py-2 rounded-xl bg-black/35 border border-white/10 text-sm text-white focus:outline-none focus:border-indigo-400"
            />
          </div>

          <div>
            <label className="block text-slate-400 mb-1.5">标签（用逗号分隔）</label>
            <input
              value={tagsText}
              onChange={(e) => setTagsText(e.target.value)}
              placeholder="例如：日常, 音乐, 治愈, 芳文社"
              className="w-full px-3.5 py-2 rounded-xl bg-black/35 border border-white/10 text-sm text-white focus:outline-none focus:border-indigo-400"
            />
          </div>

          <div>
            <label className="block text-slate-400 mb-1.5">剧情简介</label>
            <textarea
              rows={3}
              value={synopsis}
              onChange={(e) => setSynopsis(e.target.value)}
              className="w-full px-3.5 py-2 rounded-xl bg-black/35 border border-white/10 text-sm text-white focus:outline-none focus:border-indigo-400"
            />
          </div>
        </div>

        <div className="px-6 py-4 border-t border-white/[0.07] flex justify-end gap-2.5">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 rounded-xl bg-white/[0.06] hover:bg-white/12 text-xs text-slate-300 cursor-pointer"
          >
            取消
          </button>
          <button
            type="submit"
            disabled={saving}
            className="px-5 py-2 rounded-xl bg-accent hover:brightness-110 text-xs text-white font-medium flex items-center gap-1.5 cursor-pointer"
          >
            <Save className="w-3.5 h-3.5" />
            {saving ? '保存中...' : '保存修改'}
          </button>
        </div>
      </form>
    </div>
  );
};
