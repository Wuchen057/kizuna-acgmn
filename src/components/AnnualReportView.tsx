import React, { useEffect, useMemo, useState } from 'react';
import {
  Award,
  BarChart3,
  Calendar,
  ChevronRight,
  Eye,
  Film,
  Flame,
  Sparkles,
  Star,
  StickyNote,
  Trophy,
  Tv,
  Users,
} from 'lucide-react';
import type { AnnualReportData, AnnualReportDimension, MediaType } from '@shared/types';
import { MEDIA_TYPE_META, resolveCoverSrc } from '@/lib/constants';

interface AnnualReportViewProps {
  onSelectMedia: (id: number) => void;
}

const DONUT_COLORS: Record<MediaType, string> = {
  anime: '#6366f1',
  comic: '#f43f5e',
  music: '#10b981',
  novel: '#f59e0b',
};

function buildHeatmapDays(year: number | 'all', map: Map<string, number>) {
  const targetYear = year === 'all' ? new Date().getFullYear() : year;
  const end = year === 'all' ? new Date() : new Date(targetYear, 11, 31);
  const start = new Date(end);
  start.setDate(start.getDate() - 364);
  start.setDate(start.getDate() - start.getDay());

  const weeks: Array<Array<{ date: string; count: number }>> = [];
  const cursor = new Date(start);
  while (cursor <= end) {
    const week: Array<{ date: string; count: number }> = [];
    for (let d = 0; d < 7; d++) {
      const iso = `${cursor.getFullYear()}-${String(cursor.getMonth() + 1).padStart(2, '0')}-${String(
        cursor.getDate(),
      ).padStart(2, '0')}`;
      week.push({ date: iso, count: map.get(iso) ?? 0 });
      cursor.setDate(cursor.getDate() + 1);
    }
    weeks.push(week);
  }
  return weeks;
}

export const AnnualReportView: React.FC<AnnualReportViewProps> = ({ onSelectMedia }) => {
  const [dimension, setDimension] = useState<AnnualReportDimension>('watched');
  const [year, setYear] = useState<number | 'all'>('all');
  const [report, setReport] = useState<AnnualReportData | null>(null);

  useEffect(() => {
    window.kizuna.getAnnualReport(year, dimension).then(setReport);
  }, [year, dimension]);

  const heatmapWeeks = useMemo(() => {
    const map = new Map<string, number>();
    for (const h of report?.heatmap ?? []) map.set(h.date, h.count);
    return buildHeatmapDays(year, map);
  }, [report?.heatmap, year]);

  if (!report) {
    return <div className="p-8 text-sm text-slate-400">正在生成你的年度 ACGMN 数据报告...</div>;
  }

  const maxMonthly = Math.max(
    1,
    ...report.monthlyActivity.map((m) =>
      dimension === 'release' ? m.released : Math.max(m.added, m.completed),
    ),
  );
  const maxScoreCount = Math.max(1, ...report.scoreDistribution.map((s) => s.count));
  const maxBgmBucketCount = Math.max(1, ...report.animeBangumiDistribution.map((b) => b.count));
  const maxTagCount = Math.max(1, ...report.topTags.map((t) => t.count));
  const totalTyped =
    report.byType.anime + report.byType.comic + report.byType.music + report.byType.novel;

  const radius = 52;
  const circumference = 2 * Math.PI * radius;
  let offsetAcc = 0;
  const donutSegments = (['anime', 'comic', 'music', 'novel'] as MediaType[]).map((t) => {
    const count = report.byType[t];
    const ratio = totalTyped > 0 ? count / totalTyped : 0;
    const len = ratio * circumference;
    const seg = { type: t, count, ratio, len, offset: offsetAcc };
    offsetAcc += len;
    return seg;
  });

  const currentYear = new Date().getFullYear();

  return (
    <div className="p-7 max-w-7xl mx-auto space-y-7 pb-16">
      {/* Header + Dual-Dimension Switcher + 1990..Now Year Selector */}
      <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-4">
        <div className="space-y-2">
          <div className="inline-flex items-center gap-1.5 text-xs px-3 py-1 rounded-full bg-accent/20 text-white border border-accent/40">
            <Sparkles className="w-3.5 h-3.5 text-accent" />
            <span>
              {dimension === 'watched' ? '年度观看看板 · 按实际入库与观看年份盘点' : '作品发布时间看板 · 按放送与发售年份盘点'}
            </span>
          </div>
          <h1 className="text-2xl font-bold text-white tracking-tight">
            {dimension === 'watched'
              ? year === 'all'
                ? '全时期二次元观看足迹总览'
                : `${year} 年度观看与收藏盘点`
              : year === 'all'
                ? '全年代作品发布档案总览 (1990~至今)'
                : `${year} 年发布作品盘点`}
          </h1>
          <p className="text-xs text-slate-400">
            {dimension === 'watched'
              ? '例如：2026 年补完 2022 年的《孤独摇滚》，会计入 2026 年度观看看板。'
              : '例如：2022 年播出的《孤独摇滚》，无论何时观看，都会归入 2022 年发布作品看板。'}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          {/* Dual-Board Dimension Switcher */}
          <div className="flex items-center gap-1 bg-[#131724]/90 backdrop-blur border border-white/10 p-1 rounded-xl">
            <button
              onClick={() => setDimension('watched')}
              className={`px-3.5 py-1.5 rounded-lg text-xs font-medium flex items-center gap-1.5 cursor-pointer transition ${
                dimension === 'watched' ? 'bg-accent text-white shadow' : 'text-slate-400 hover:text-white'
              }`}
            >
              <Eye className="w-3.5 h-3.5" />
              年度观看看板
            </button>
            <button
              onClick={() => setDimension('release')}
              className={`px-3.5 py-1.5 rounded-lg text-xs font-medium flex items-center gap-1.5 cursor-pointer transition ${
                dimension === 'release' ? 'bg-accent text-white shadow' : 'text-slate-400 hover:text-white'
              }`}
            >
              <Calendar className="w-3.5 h-3.5" />
              作品发布看板
            </button>
          </div>

          {/* Year Picker: All + 1990 ~ Current Year */}
          <div className="flex items-center gap-2 bg-[#131724]/90 backdrop-blur border border-white/10 px-3 py-1.5 rounded-xl text-xs">
            <span className="text-slate-400">年份筛选：</span>
            <select
              value={year === 'all' ? 'all' : String(year)}
              onChange={(e) => setYear(e.target.value === 'all' ? 'all' : Number(e.target.value))}
              className="bg-transparent text-white font-semibold focus:outline-none cursor-pointer pr-1"
            >
              <option value="all" className="bg-[#131724]">
                全部年份 (1990~{currentYear})
              </option>
              {report.availableYears.map((y) => (
                <option key={y} value={String(y)} className="bg-[#131724]">
                  {y} 年
                </option>
              ))}
            </select>
          </div>
        </div>
      </div>

      {/* KPI Cards */}
      <section className="grid grid-cols-2 lg:grid-cols-6 gap-4">
        {[
          {
            label: dimension === 'release' ? '该年发布作品' : '收藏/观看作品',
            value: report.totalAdded,
            icon: Tv,
            accent: 'text-indigo-300',
          },
          { label: '完整看完/通关', value: report.totalCompleted, icon: Award, accent: 'text-emerald-300' },
          {
            label: '动画 BGM 均分',
            value: report.animeBangumiAverage != null ? report.animeBangumiAverage.toFixed(2) : '—',
            icon: Film,
            accent: 'text-sky-300',
          },
          {
            label: '个人平均打分',
            value: report.averagePersonalScore != null ? report.averagePersonalScore.toFixed(1) : '—',
            icon: Star,
            accent: 'text-amber-300',
          },
          { label: '累计已看集/话', value: report.totalEpisodesWatched, icon: Flame, accent: 'text-orange-300' },
          { label: '鉴赏笔记截图', value: report.totalNotes, icon: StickyNote, accent: 'text-pink-300' },
        ].map((kpi) => {
          const Icon = kpi.icon;
          return (
            <div
              key={kpi.label}
              className="p-4 rounded-2xl bg-[#131724]/80 backdrop-blur-md border border-white/[0.08] space-y-2"
            >
              <div className="flex items-center justify-between">
                <span className="text-[11px] text-slate-400">{kpi.label}</span>
                <Icon className={`w-4 h-4 ${kpi.accent}`} />
              </div>
              <div className="text-2xl font-bold text-white tabular-nums">{kpi.value}</div>
            </div>
          );
        })}
      </section>

      {/* Dedicated ANIME-ONLY Bangumi Score Distribution + Mean Score */}
      <section className="p-6 rounded-3xl bg-[#131724]/82 backdrop-blur-md border border-white/[0.08] space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-xl bg-sky-500/20 text-sky-300 flex items-center justify-center">
              <Film className="w-4 h-4" />
            </div>
            <div>
              <h2 className="text-sm font-semibold text-white">动画 Bangumi 评分分布（仅统计动画板块）</h2>
              <p className="text-[11px] text-slate-400">
                共统计 {report.animeBangumiCount} 部含 Bangumi 评分的动画作品
              </p>
            </div>
          </div>

          <div className="flex items-center gap-3 px-4 py-2 rounded-2xl bg-sky-500/15 border border-sky-400/30">
            <span className="text-xs text-sky-200">动画 Bangumi 平均分</span>
            <span className="text-xl font-bold text-white tabular-nums">
              {report.animeBangumiAverage != null ? report.animeBangumiAverage.toFixed(2) : '暂无'}
            </span>
          </div>
        </div>

        <div className="h-44 flex items-end gap-3 pt-4">
          {report.animeBangumiDistribution.map((bucket) => {
            const isHigh = bucket.min >= 8.0;
            return (
              <div key={bucket.label} className="flex-1 flex flex-col items-center gap-2 h-full justify-end">
                <span className="text-xs font-semibold text-slate-200 tabular-nums">
                  {bucket.count > 0 ? bucket.count : ''}
                </span>
                <div
                  title={`Bangumi ${bucket.label} 分：${bucket.count} 部动画`}
                  className={`w-full max-w-[54px] rounded-t-xl transition-all ${
                    isHigh
                      ? 'bg-gradient-to-t from-sky-500/45 to-cyan-300'
                      : 'bg-gradient-to-t from-indigo-500/35 to-indigo-400/90'
                  }`}
                  style={{ height: `${bucket.count > 0 ? Math.max(10, (bucket.count / maxBgmBucketCount) * 85) : 3}%` }}
                />
                <span className={`text-[11px] tabular-nums ${isHigh ? 'text-cyan-300 font-medium' : 'text-slate-400'}`}>
                  {bucket.label}
                </span>
              </div>
            );
          })}
        </div>
      </section>

      {/* Top 10 Leaderboards: Single-Episode IMDb Top 10 & Works Bangumi Top 10 */}
      <section className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        {/* Left: IMDb Episode Top 10 */}
        <div className="p-6 rounded-3xl bg-[#131724]/82 backdrop-blur-md border border-amber-400/20 space-y-4">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2.5">
              <div className="w-8 h-8 rounded-xl bg-amber-400/20 text-amber-300 flex items-center justify-center shrink-0">
                <Trophy className="w-4 h-4" />
              </div>
              <div>
                <h2 className="text-sm font-semibold text-white">单集 IMDb 评分 Top 10（神回榜）</h2>
                <p className="text-[11px] text-slate-400">当前时间段内评分最高的单集 · 点击直达作品详情</p>
              </div>
            </div>
            <span className="px-2 py-0.5 rounded-md bg-amber-400 text-slate-950 text-[10px] font-black tracking-tight shrink-0">
              IMDb
            </span>
          </div>

          {report.topImdbEpisodes.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-white/10 p-8 text-center text-xs text-slate-400 space-y-1.5">
              <div>当前时间段尚无已导入 IMDb 评分的单集数据。</div>
              <div className="text-[11px] text-slate-500">
                进入任意动画详情页点击「★ 导入 IMDb 单集评分」后，这里会自动生成神回 Top 10 榜单！
              </div>
            </div>
          ) : (
            <div className="space-y-2">
              {report.topImdbEpisodes.map((ep, idx) => {
                const cover = resolveCoverSrc({ coverUrl: ep.coverUrl, localCoverPath: ep.localCoverPath });
                const rankBadge =
                  idx === 0
                    ? 'bg-amber-400 text-slate-950 font-black'
                    : idx === 1
                      ? 'bg-slate-200 text-slate-900 font-black'
                      : idx === 2
                        ? 'bg-amber-700/80 text-amber-100 font-black'
                        : 'bg-white/[0.07] text-slate-400 font-bold';
                const votesText =
                  ep.imdbVotes >= 10000
                    ? `${(ep.imdbVotes / 1000).toFixed(0)}k`
                    : ep.imdbVotes >= 1000
                      ? `${(ep.imdbVotes / 1000).toFixed(1)}k`
                      : ep.imdbVotes > 0
                        ? String(ep.imdbVotes)
                        : '';
                return (
                  <button
                    key={ep.episodeId}
                    type="button"
                    onClick={() => onSelectMedia(ep.mediaId)}
                    className="w-full p-2.5 rounded-2xl bg-white/[0.035] hover:bg-amber-500/12 border border-white/[0.06] hover:border-amber-400/40 flex items-center gap-3 text-left transition cursor-pointer group"
                  >
                    <div
                      className={`w-6 h-6 rounded-lg text-xs flex items-center justify-center shrink-0 tabular-nums ${rankBadge}`}
                    >
                      {idx + 1}
                    </div>
                    <div className="w-9 h-12 rounded-lg overflow-hidden bg-slate-800 shrink-0">
                      {cover && <img src={cover} alt={ep.mediaTitle} className="w-full h-full object-cover" />}
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="text-xs font-semibold text-white group-hover:text-amber-200 truncate transition">
                        {ep.mediaTitle}
                        <span className="ml-1.5 text-[11px] font-medium text-amber-300/90">
                          第 {ep.episodeNumber} 话
                        </span>
                      </div>
                      <div className="text-[11px] text-slate-400 truncate mt-0.5">
                        {ep.episodeTitle}
                        {ep.releaseYear ? ` · ${ep.releaseYear}` : ''}
                      </div>
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0">
                      <div
                        className={`px-2 py-1 rounded-lg border text-xs font-bold tabular-nums flex items-center gap-1 ${
                          ep.imdbRating >= 9.0
                            ? 'bg-emerald-500/20 border-emerald-400/45 text-emerald-200'
                            : 'bg-amber-500/18 border-amber-400/40 text-amber-200'
                        }`}
                      >
                        <Star
                          className={`w-3 h-3 ${
                            ep.imdbRating >= 9.0
                              ? 'fill-emerald-300 text-emerald-300'
                              : 'fill-amber-400 text-amber-400'
                          }`}
                        />
                        <span>{ep.imdbRating.toFixed(1)}</span>
                        {votesText && <span className="text-[10px] font-normal opacity-75">({votesText})</span>}
                      </div>
                      <ChevronRight className="w-4 h-4 text-slate-600 group-hover:text-amber-300 transition" />
                    </div>
                  </button>
                );
              })}
            </div>
          )}
        </div>

        {/* Right: Bangumi Works Top 10 */}
        <div className="p-6 rounded-3xl bg-[#131724]/82 backdrop-blur-md border border-sky-400/20 space-y-4">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2.5">
              <div className="w-8 h-8 rounded-xl bg-sky-500/20 text-sky-300 flex items-center justify-center shrink-0">
                <Award className="w-4 h-4" />
              </div>
              <div>
                <h2 className="text-sm font-semibold text-white">作品 Bangumi 评分 Top 10（佳作榜）</h2>
                <p className="text-[11px] text-slate-400">当前时间段内 Bangumi 评分最高的作品 · 点击直达详情</p>
              </div>
            </div>
            <span className="px-2 py-0.5 rounded-md bg-sky-500/25 border border-sky-400/35 text-sky-200 text-[10px] font-bold shrink-0">
              Bangumi
            </span>
          </div>

          {report.topBangumiWorks.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-white/10 p-8 text-center text-xs text-slate-400">
              当前时间段暂无含 Bangumi 评分的作品。
            </div>
          ) : (
            <div className="space-y-2">
              {report.topBangumiWorks.map((item, idx) => {
                const cover = resolveCoverSrc(item);
                const meta = MEDIA_TYPE_META[item.mediaType];
                const rankBadge =
                  idx === 0
                    ? 'bg-sky-400 text-slate-950 font-black'
                    : idx === 1
                      ? 'bg-slate-200 text-slate-900 font-black'
                      : idx === 2
                        ? 'bg-indigo-400/80 text-slate-950 font-black'
                        : 'bg-white/[0.07] text-slate-400 font-bold';
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => onSelectMedia(item.id)}
                    className="w-full p-2.5 rounded-2xl bg-white/[0.035] hover:bg-sky-500/12 border border-white/[0.06] hover:border-sky-400/40 flex items-center gap-3 text-left transition cursor-pointer group"
                  >
                    <div
                      className={`w-6 h-6 rounded-lg text-xs flex items-center justify-center shrink-0 tabular-nums ${rankBadge}`}
                    >
                      {idx + 1}
                    </div>
                    <div className="w-9 h-12 rounded-lg overflow-hidden bg-slate-800 shrink-0">
                      {cover && <img src={cover} alt={item.title} className="w-full h-full object-cover" />}
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="text-xs font-semibold text-white group-hover:text-sky-200 truncate transition">
                        {item.title}
                      </div>
                      <div className="flex items-center gap-1.5 mt-1 text-[10px] text-slate-400">
                        <span className={`px-1.5 py-0.2 rounded border ${meta.badgeClass}`}>{meta.label}</span>
                        {item.releaseYear && <span>{item.releaseYear} 年</span>}
                        {item.ratingPersonal != null && (
                          <span className="text-amber-300/90">· 个人 {item.ratingPersonal} 分</span>
                        )}
                      </div>
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0">
                      <div
                        className={`px-2.5 py-1 rounded-lg border text-xs font-bold tabular-nums flex items-center gap-1 ${
                          (item.ratingExternal ?? 0) >= 8.5
                            ? 'bg-cyan-500/20 border-cyan-400/45 text-cyan-200'
                            : 'bg-sky-500/18 border-sky-400/35 text-sky-200'
                        }`}
                      >
                        <Star className="w-3 h-3 fill-sky-300 text-sky-300" />
                        <span>{item.ratingExternal?.toFixed(1)}</span>
                      </div>
                      <ChevronRight className="w-4 h-4 text-slate-600 group-hover:text-sky-300 transition" />
                    </div>
                  </button>
                );
              })}
            </div>
          )}
        </div>
      </section>

      {/* Activity Heatmap (Shown on Watched Dimension Board) */}
      {dimension === 'watched' && (
        <section className="p-6 rounded-3xl bg-[#131724]/80 backdrop-blur-md border border-white/[0.08] space-y-4">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <Calendar className="w-4 h-4 text-accent" />
              <h2 className="text-sm font-semibold text-white">二次元鉴赏日历热力图（近 52 周）</h2>
            </div>
            <div className="flex items-center gap-1.5 text-[10px] text-slate-400">
              <span>少</span>
              <span className="w-2.5 h-2.5 rounded-sm bg-white/[0.05]" />
              <span className="w-2.5 h-2.5 rounded-sm bg-accent/25" />
              <span className="w-2.5 h-2.5 rounded-sm bg-accent/55" />
              <span className="w-2.5 h-2.5 rounded-sm bg-accent" />
              <span>多</span>
            </div>
          </div>

          <div className="overflow-x-auto pb-1">
            <div className="inline-flex gap-1">
              {heatmapWeeks.map((week, wIdx) => (
                <div key={wIdx} className="flex flex-col gap-1">
                  {week.map((day) => {
                    const lvl =
                      day.count === 0
                        ? 'bg-white/[0.05]'
                        : day.count === 1
                          ? 'bg-accent/35'
                          : day.count <= 3
                            ? 'bg-accent/65'
                            : 'bg-accent';
                    return (
                      <div
                        key={day.date}
                        title={`${day.date}：${day.count} 次鉴赏足迹`}
                        className={`w-3 h-3 rounded-[3px] ${lvl} transition-transform hover:scale-125`}
                      />
                    );
                  })}
                </div>
              ))}
            </div>
          </div>
        </section>
      )}

      {/* Middle Charts Row: Monthly Bar Chart + 4-Pillar Donut */}
      <section className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        <div className="lg:col-span-8 p-6 rounded-3xl bg-[#131724]/80 backdrop-blur-md border border-white/[0.08] space-y-5">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <BarChart3 className="w-4 h-4 text-accent" />
              <h2 className="text-sm font-semibold text-white">
                {dimension === 'release' ? '月度发布分布（按放送 / 发售月份）' : '月度收藏与通关趋势'}
              </h2>
            </div>
            <div className="flex items-center gap-4 text-[11px] text-slate-400">
              {dimension === 'release' ? (
                <span className="flex items-center gap-1.5">
                  <span className="w-2.5 h-2.5 rounded-sm bg-accent" />
                  发布作品数（1月冬 / 4月春 / 7月夏 / 10月秋）
                </span>
              ) : (
                <>
                  <span className="flex items-center gap-1.5">
                    <span className="w-2.5 h-2.5 rounded-sm bg-accent" />
                    新入库
                  </span>
                  <span className="flex items-center gap-1.5">
                    <span className="w-2.5 h-2.5 rounded-sm bg-emerald-400" />
                    已完成
                  </span>
                </>
              )}
            </div>
          </div>

          <div className="h-44 flex items-end justify-between gap-2 pt-4">
            {report.monthlyActivity.map((m) => (
              <div key={m.month} className="flex-1 flex flex-col items-center gap-2 h-full justify-end">
                <div className="w-full flex items-end justify-center gap-1 flex-1">
                  {dimension === 'release' ? (
                    <div
                      title={`${m.month}月发布：${m.released} 部`}
                      className="w-4 sm:w-5 rounded-t-md bg-accent/85 transition-all"
                      style={{ height: `${m.released > 0 ? Math.max(8, (m.released / maxMonthly) * 100) : 3}%` }}
                    />
                  ) : (
                    <>
                      <div
                        title={`${m.month}月入库：${m.added}`}
                        className="w-2.5 sm:w-3.5 rounded-t-md bg-accent/85 transition-all"
                        style={{ height: `${m.added > 0 ? Math.max(8, (m.added / maxMonthly) * 100) : 3}%` }}
                      />
                      <div
                        title={`${m.month}月完成：${m.completed}`}
                        className="w-2.5 sm:w-3.5 rounded-t-md bg-emerald-400/85 transition-all"
                        style={{ height: `${m.completed > 0 ? Math.max(8, (m.completed / maxMonthly) * 100) : 3}%` }}
                      />
                    </>
                  )}
                </div>
                <span className="text-[11px] text-slate-500">{m.month}月</span>
              </div>
            ))}
          </div>
        </div>

        {/* ACGMN 4-Pillar Donut */}
        <div className="lg:col-span-4 p-6 rounded-3xl bg-[#131724]/80 backdrop-blur-md border border-white/[0.08] flex flex-col justify-between">
          <h2 className="text-sm font-semibold text-white">ACGMN 板块分布</h2>

          <div className="flex items-center justify-center my-4 relative">
            <svg width="144" height="144" viewBox="0 0 144 144" className="-rotate-90">
              <circle cx="72" cy="72" r={radius} fill="none" stroke="rgba(255,255,255,0.07)" strokeWidth="16" />
              {donutSegments.map(
                (seg) =>
                  seg.count > 0 && (
                    <circle
                      key={seg.type}
                      cx="72"
                      cy="72"
                      r={radius}
                      fill="none"
                      stroke={DONUT_COLORS[seg.type]}
                      strokeWidth="16"
                      strokeDasharray={`${seg.len} ${circumference - seg.len}`}
                      strokeDashoffset={-seg.offset}
                      strokeLinecap="butt"
                    />
                  ),
              )}
            </svg>
            <div className="absolute inset-0 flex flex-col items-center justify-center">
              <div className="text-2xl font-bold text-white tabular-nums">{totalTyped}</div>
              <div className="text-[10px] text-slate-400">部作品</div>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-2 text-xs">
            {donutSegments.map((seg) => (
              <div key={seg.type} className="flex items-center justify-between px-2.5 py-1.5 rounded-xl bg-white/[0.04]">
                <span className="flex items-center gap-1.5 text-slate-300">
                  <span className="w-2.5 h-2.5 rounded-full" style={{ backgroundColor: DONUT_COLORS[seg.type] }} />
                  {MEDIA_TYPE_META[seg.type].label}
                </span>
                <span className="font-semibold text-white tabular-nums">{seg.count}</span>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* Bottom Row: Personal Score Histogram + Tag DNA + Top CV/Staff */}
      <section className="grid grid-cols-1 lg:grid-cols-3 gap-5">
        <div className="p-6 rounded-3xl bg-[#131724]/80 backdrop-blur-md border border-white/[0.08] space-y-4">
          <h2 className="text-sm font-semibold text-white">个人打分分布 (1 ~ 10)</h2>
          <div className="h-36 flex items-end gap-1.5 pt-3">
            {report.scoreDistribution.map((s) => (
              <div key={s.score} className="flex-1 flex flex-col items-center gap-1.5 h-full justify-end">
                <span className="text-[10px] text-slate-400 tabular-nums">{s.count > 0 ? s.count : ''}</span>
                <div
                  className="w-full rounded-t-md bg-gradient-to-t from-amber-500/40 to-amber-400"
                  style={{ height: `${s.count > 0 ? Math.max(8, (s.count / maxScoreCount) * 85) : 3}%` }}
                />
                <span className="text-[10px] text-slate-500">{s.score}</span>
              </div>
            ))}
          </div>
        </div>

        <div className="p-6 rounded-3xl bg-[#131724]/80 backdrop-blur-md border border-white/[0.08] space-y-3">
          <h2 className="text-sm font-semibold text-white">二次元属性 DNA（偏好标签 Top）</h2>
          {report.topTags.length === 0 ? (
            <div className="text-xs text-slate-500 py-8 text-center">暂无足够标签数据</div>
          ) : (
            <div className="space-y-2">
              {report.topTags.slice(0, 7).map((t) => (
                <div key={t.tag} className="space-y-1">
                  <div className="flex justify-between text-xs">
                    <span className="text-slate-200"># {t.tag}</span>
                    <span className="text-slate-400 tabular-nums">{t.count} 部</span>
                  </div>
                  <div className="h-1.5 rounded-full bg-white/[0.07] overflow-hidden">
                    <div
                      className="h-full rounded-full bg-accent"
                      style={{ width: `${Math.round((t.count / maxTagCount) * 100)}%` }}
                    />
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="p-6 rounded-3xl bg-[#131724]/80 backdrop-blur-md border border-white/[0.08] space-y-3">
          <div className="flex items-center gap-2">
            <Users className="w-4 h-4 text-accent" />
            <h2 className="text-sm font-semibold text-white">最常相遇的声优 / 制作人</h2>
          </div>
          {report.topPeople.length === 0 ? (
            <div className="text-xs text-slate-500 py-8 text-center">暂无足够声优/制作人员统计</div>
          ) : (
            <div className="space-y-2">
              {report.topPeople.slice(0, 7).map((p, idx) => (
                <div
                  key={`${p.name}_${idx}`}
                  className="flex items-center justify-between px-3 py-2 rounded-xl bg-white/[0.04] text-xs"
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    <span className="w-5 h-5 rounded-md bg-accent/20 text-accent text-[11px] font-bold flex items-center justify-center shrink-0">
                      {idx + 1}
                    </span>
                    <span className="text-slate-100 font-medium truncate">{p.name}</span>
                    <span className="text-[10px] text-slate-500 shrink-0">{p.role}</span>
                  </div>
                  <span className="text-slate-300 tabular-nums shrink-0">{p.count} 部</span>
                </div>
              ))}
            </div>
          )}
        </div>
      </section>

      {/* Hall of Fame: STRICTLY >= 8.0 Score Works Only */}
      <section className="space-y-3">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Award className="w-5 h-5 text-amber-300" />
            <h2 className="text-base font-semibold text-white">高分殿堂（仅收录评分 ≥ 8.0 分作品）</h2>
          </div>
          <span className="text-xs text-slate-400">共 {report.topRatedItems.length} 部入殿</span>
        </div>

        {report.topRatedItems.length === 0 ? (
          <div className="rounded-2xl border border-dashed border-white/10 p-10 text-center text-xs text-slate-400">
            当前筛选条件下暂无评分 ≥ 8.0 分的殿堂级作品。
          </div>
        ) : (
          <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-6 gap-4">
            {report.topRatedItems.map((item) => {
              const cover = resolveCoverSrc(item);
              const scoreVal = item.ratingPersonal ?? item.ratingExternal ?? 0;
              return (
                <button
                  key={item.id}
                  onClick={() => onSelectMedia(item.id)}
                  className="text-left group cursor-pointer"
                >
                  <div className="relative aspect-[2/3] rounded-2xl overflow-hidden bg-slate-800 border border-amber-400/25 group-hover:border-amber-300 transition">
                    {cover && (
                      <img src={cover} alt={item.title} className="w-full h-full object-cover group-hover:scale-105 transition" />
                    )}
                    <div className="absolute top-2 right-2 px-2 py-0.5 rounded-lg bg-black/80 text-amber-300 text-xs font-bold border border-amber-400/30">
                      ★ {scoreVal.toFixed(1)}
                    </div>
                    {item.releaseYear && (
                      <div className="absolute bottom-2 left-2 px-1.5 py-0.5 rounded bg-black/75 text-[10px] text-slate-200">
                        {item.releaseYear}
                      </div>
                    )}
                  </div>
                  <div className="mt-2 text-xs font-medium text-slate-200 line-clamp-1">{item.title}</div>
                </button>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
};
