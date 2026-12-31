import React from 'react';
import {
  BarChart3,
  BookOpen,
  BookText,
  Compass,
  Film,
  Gamepad2,
  Music2,
  Plus,
  Settings2,
  Sparkles,
} from 'lucide-react';
import type { MediaType } from '@shared/types';

export type NavTab = 'dashboard' | 'analytics' | 'guessr' | MediaType | 'sources';

interface SidebarProps {
  activeTab: NavTab;
  onSelectTab: (tab: NavTab) => void;
  counts: Record<MediaType, number>;
  onOpenAddModal: () => void;
  updateAvailableVersion?: string | null;
}

const NAV_ITEMS: Array<{
  id: NavTab;
  label: string;
  sub: string;
  icon: React.ComponentType<{ className?: string }>;
  mediaType?: MediaType;
}> = [
  { id: 'dashboard', label: '基地总览', sub: 'Overview', icon: Compass },
  { id: 'anime', label: '动画', sub: 'Anime', icon: Film, mediaType: 'anime' },
  { id: 'comic', label: '漫画', sub: 'Comic', icon: BookOpen, mediaType: 'comic' },
  { id: 'music', label: '音乐', sub: 'Music', icon: Music2, mediaType: 'music' },
  { id: 'novel', label: '小说', sub: 'Novel', icon: BookText, mediaType: 'novel' },
  { id: 'analytics', label: '年度看板', sub: 'Report', icon: BarChart3 },
  { id: 'guessr', label: '角色猜猜', sub: 'Guessr', icon: Gamepad2 },
];

export const Sidebar: React.FC<SidebarProps> = ({
  activeTab,
  onSelectTab,
  counts,
  onOpenAddModal,
  updateAvailableVersion,
}) => {
  return (
    <aside className="w-60 shrink-0 h-full bg-[#0e111b]/82 backdrop-blur-xl border-r border-white/[0.07] flex flex-col select-none z-20">
      {/* Brand header */}
      <div className="h-14 px-5 flex items-center gap-3 drag-region border-b border-white/[0.05]">
        <div className="w-8 h-8 rounded-xl bg-accent flex items-center justify-center shadow-accent no-drag transition-colors duration-500">
          <Sparkles className="w-4 h-4 text-white" />
        </div>
        <div className="leading-tight">
          <div className="font-bold tracking-wide text-sm text-white">KIZUNA</div>
          <div className="text-[10px] text-slate-400 tracking-widest uppercase">ACGMN Sanctuary</div>
        </div>
      </div>

      {/* Quick Add CTA */}
      <div className="p-3.5">
        <button
          onClick={onOpenAddModal}
          className="w-full py-2.5 px-3.5 rounded-xl bg-accent hover:brightness-110 text-white text-sm font-medium flex items-center justify-center gap-2 shadow-accent transition cursor-pointer"
        >
          <Plus className="w-4 h-4" />
          <span>刮削 / 添加作品</span>
        </button>
      </div>

      {/* Primary Navigation */}
      <nav className="flex-1 px-3 py-1 space-y-1 overflow-y-auto">
        <div className="px-2.5 pb-1.5 pt-1 text-[10px] font-semibold tracking-wider text-slate-500 uppercase">
          文化馆藏
        </div>
        {NAV_ITEMS.map((item) => {
          const Icon = item.icon;
          const isActive = activeTab === item.id;
          const count = item.mediaType ? counts[item.mediaType] : null;
          return (
            <button
              key={item.id}
              onClick={() => onSelectTab(item.id)}
              className={`w-full flex items-center justify-between px-3 py-2.5 rounded-xl text-sm transition cursor-pointer group ${
                isActive
                  ? 'bg-white/[0.1] text-white shadow-inner shadow-white/[0.04]'
                  : 'text-slate-400 hover:text-slate-200 hover:bg-white/[0.05]'
              }`}
            >
              <div className="flex items-center gap-3">
                <Icon
                  className={`w-4 h-4 transition ${
                    isActive ? 'text-accent' : 'text-slate-500 group-hover:text-slate-300'
                  }`}
                />
                <span className="font-medium">{item.label}</span>
                <span className="text-[10px] text-slate-500 uppercase tracking-wider">{item.sub}</span>
              </div>
              {count !== null && (
                <span
                  className={`text-[11px] px-2 py-0.5 rounded-full tabular-nums ${
                    isActive ? 'bg-accent/25 text-white' : 'bg-white/[0.06] text-slate-400'
                  }`}
                >
                  {count}
                </span>
              )}
            </button>
          );
        })}
      </nav>

      {/* Bottom settings link */}
      <div className="p-3 border-t border-white/[0.06]">
        <button
          onClick={() => onSelectTab('sources')}
          className={`w-full flex items-center justify-between gap-2 px-3 py-2.5 rounded-xl text-sm transition cursor-pointer ${
            activeTab === 'sources'
              ? 'bg-white/[0.1] text-white'
              : 'text-slate-400 hover:text-slate-200 hover:bg-white/[0.05]'
          }`}
        >
          <span className="flex items-center gap-3 min-w-0">
            <Settings2 className={`w-4 h-4 shrink-0 ${activeTab === 'sources' ? 'text-accent' : 'text-slate-400'}`} />
            <span className="truncate">个性化 / 内容源与设置</span>
          </span>
          {updateAvailableVersion && (
            <span
              title={`发现新版本 ${updateAvailableVersion}`}
              className="px-1.5 py-0.5 rounded-full bg-emerald-500/25 border border-emerald-400/40 text-[10px] font-semibold text-emerald-300 shrink-0 animate-pulse"
            >
              NEW
            </span>
          )}
        </button>
      </div>
    </aside>
  );
};
