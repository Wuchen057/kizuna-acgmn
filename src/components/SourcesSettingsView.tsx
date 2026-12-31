import React, { useEffect, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Cpu,
  Database,
  Download,
  ExternalLink,
  FolderOpen,
  Globe,
  Image as ImageIcon,
  Layers,
  Loader2,
  LogOut,
  MessageSquare,
  Palette,
  Play,
  Plug,
  Plus,
  QrCode,
  RefreshCw,
  Rocket,
  Sparkles,
  Trash2,
  XCircle,
} from 'lucide-react';
import type {
  AppSettings,
  AppUpdateState,
  ContentSource,
  MediaType,
  MpvStatusInfo,
  UserPreferences,
} from '@shared/types';
import { MEDIA_TYPE_META } from '@/lib/constants';
import { BUILTIN_WALLPAPERS, THEME_PRESETS } from '@/lib/theme';

interface SourcesSettingsViewProps {
  preferences: UserPreferences;
  onUpdatePreferences: (patch: Partial<UserPreferences>) => Promise<void>;
  updateState?: AppUpdateState | null;
}

function formatBytes(bytes: number): string {
  if (!bytes || bytes <= 0) return '0 B';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
  return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB`;
}

export const SourcesSettingsView: React.FC<SourcesSettingsViewProps> = ({
  preferences,
  onUpdatePreferences,
  updateState: externalUpdateState,
}) => {
  const [settings, setSettings] = useState<AppSettings | null>(null);
  const [sources, setSources] = useState<ContentSource[]>([]);
  const [mpvStatus, setMpvStatus] = useState<MpvStatusInfo | null>(null);
  const [thumbMsg, setThumbMsg] = useState<string | null>(null);

  // Auto-Updater state
  const [localUpdateState, setLocalUpdateState] = useState<AppUpdateState | null>(externalUpdateState ?? null);
  const [updateMirrorDraft, setUpdateMirrorDraft] = useState(preferences.updateMirrorUrl || '');
  const [mirrorSaved, setMirrorSaved] = useState(false);
  const [installNotice, setInstallNotice] = useState<string | null>(null);

  const updateState = externalUpdateState ?? localUpdateState;

  // Source form
  const [name, setName] = useState('');
  const [mediaType, setMediaType] = useState<MediaType>('anime');
  const [kind, setKind] = useState<ContentSource['kind']>('stream');
  const [baseUrl, setBaseUrl] = useState('');

  // Danmaku API config form
  const [dandanAppId, setDandanAppId] = useState(preferences.dandanAppId);
  const [dandanAppSecret, setDandanAppSecret] = useState(preferences.dandanAppSecret);
  const [customDanmakuApi, setCustomDanmakuApi] = useState(preferences.customDanmakuApi);
  const [savedNotice, setSavedNotice] = useState(false);

  // Bilibili QR Login state
  const [qrState, setQrState] = useState<{ url: string; qrcodeKey: string; message: string } | null>(null);
  const [qrLoading, setQrLoading] = useState(false);

  const loadData = async () => {
    const [s, src, mpv] = await Promise.all([
      window.kizuna.getSettings(),
      window.kizuna.listSources(),
      window.kizuna.getMpvStatus(),
    ]);
    setSettings(s);
    setSources(src);
    setMpvStatus(mpv);
  };

  useEffect(() => {
    loadData();
    if (!externalUpdateState) {
      window.kizuna
        .getUpdateState()
        .then(setLocalUpdateState)
        .catch(() => {});
    }
  }, [externalUpdateState]);

  useEffect(() => {
    setUpdateMirrorDraft(preferences.updateMirrorUrl || '');
  }, [preferences.updateMirrorUrl]);

  const handleCheckUpdates = async () => {
    setInstallNotice(null);
    const next = await window.kizuna.checkForUpdates();
    setLocalUpdateState(next);
  };

  const handleDownloadUpdate = async () => {
    setInstallNotice(null);
    const next = await window.kizuna.downloadUpdate();
    setLocalUpdateState(next);
  };

  const handleCancelDownload = async () => {
    const next = await window.kizuna.cancelUpdateDownload();
    setLocalUpdateState(next);
  };

  const handleInstallUpdate = async () => {
    const res = await window.kizuna.installDownloadedUpdate();
    setInstallNotice(res.message);
  };

  const handleSaveUpdateMirror = async (e: React.FormEvent) => {
    e.preventDefault();
    await onUpdatePreferences({ updateMirrorUrl: updateMirrorDraft.trim() });
    setMirrorSaved(true);
    setTimeout(() => setMirrorSaved(false), 2200);
  };

  // Poll Bilibili QR status while QR is shown
  useEffect(() => {
    if (!qrState) return;
    const timer = setInterval(async () => {
      try {
        const res = await window.kizuna.pollBiliLoginQr(qrState.qrcodeKey);
        if (res.status === 'success') {
          setQrState(null);
          const fresh = await window.kizuna.getSettings();
          await onUpdatePreferences({
            biliSessdata: fresh.preferences.biliSessdata,
            biliUserName: fresh.preferences.biliUserName,
            biliUserAvatar: fresh.preferences.biliUserAvatar,
          });
        } else if (res.status === 'expired' || res.status === 'error') {
          setQrState((prev) => (prev ? { ...prev, message: res.message } : null));
        } else {
          setQrState((prev) => (prev ? { ...prev, message: res.message } : null));
        }
      } catch {
        // ignore transient poll error
      }
    }, 2200);
    return () => clearInterval(timer);
  }, [qrState?.qrcodeKey]);

  const handleStartBiliQr = async () => {
    setQrLoading(true);
    try {
      const qr = await window.kizuna.generateBiliLoginQr();
      setQrState({ url: qr.url, qrcodeKey: qr.qrcodeKey, message: '请打开哔哩哔哩 App 扫一扫登录' });
    } finally {
      setQrLoading(false);
    }
  };

  const handleLogoutBili = async () => {
    const next = await window.kizuna.logoutBiliAccount();
    await onUpdatePreferences({
      biliSessdata: next.biliSessdata,
      biliUserName: next.biliUserName,
      biliUserAvatar: next.biliUserAvatar,
    });
  };

  useEffect(() => {
    setDandanAppId(preferences.dandanAppId);
    setDandanAppSecret(preferences.dandanAppSecret);
    setCustomDanmakuApi(preferences.customDanmakuApi);
  }, [preferences]);

  const handlePickWallpaper = async () => {
    const dest = await window.kizuna.pickWallpaperImage();
    if (dest) {
      await onUpdatePreferences({ wallpaperMode: 'custom', wallpaperCustomPath: dest });
    }
  };

  const handleSaveDanmakuConfig = async (e: React.FormEvent) => {
    e.preventDefault();
    await onUpdatePreferences({
      dandanAppId: dandanAppId.trim(),
      dandanAppSecret: dandanAppSecret.trim(),
      customDanmakuApi: customDanmakuApi.trim(),
    });
    setSavedNotice(true);
    setTimeout(() => setSavedNotice(false), 2500);
  };

  const handleAddSource = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) return;
    await window.kizuna.addSource({
      name: name.trim(),
      mediaType,
      kind,
      baseUrl: baseUrl.trim(),
      enabled: true,
      configJson: '{}',
    });
    setName('');
    setBaseUrl('');
    await loadData();
  };

  const handleToggle = async (src: ContentSource) => {
    await window.kizuna.toggleSource(src.id, !src.enabled);
    await loadData();
  };

  const handleDelete = async (id: number) => {
    await window.kizuna.deleteSource(id);
    await loadData();
  };

  return (
    <div className="p-7 max-w-5xl mx-auto space-y-7 pb-20">
      <div>
        <h1 className="text-2xl font-bold text-white">个性化基地、更新与内容源设置</h1>
        <p className="text-xs text-slate-400 mt-1">
          支持一键检查与下载新版本安装包、自由定制动态主题取色、二次元壁纸背景、弹幕接口以及在线内容源。
        </p>
      </div>

      {/* 0. App Software Update & Auto Installer */}
      <section className="p-6 rounded-3xl bg-[#131724]/82 backdrop-blur-md border border-white/[0.08] space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-sky-500/20 text-sky-300 flex items-center justify-center">
              <Rocket className="w-5 h-5" />
            </div>
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="text-base font-semibold text-white">客户端检查更新</h2>
                <span className="px-2 py-0.5 rounded-full bg-white/[0.08] text-[11px] font-mono text-slate-200">
                  v{updateState?.currentVersion || '0.1.0'}
                </span>
                {updateState?.status === 'up-to-date' && (
                  <span className="px-2 py-0.5 rounded-full bg-emerald-500/18 border border-emerald-400/30 text-[10px] text-emerald-300 flex items-center gap-1">
                    <CheckCircle2 className="w-3 h-3" />
                    已是最新
                  </span>
                )}
                {(updateState?.status === 'available' || updateState?.status === 'downloaded') && updateState.release && (
                  <span className="px-2 py-0.5 rounded-full bg-amber-500/20 border border-amber-400/35 text-[10px] text-amber-200 font-semibold">
                    发现新版本 {updateState.release.tagName}
                  </span>
                )}
              </div>
              <p className="text-xs text-slate-400 mt-0.5">
                {updateState?.message || '连接 GitHub Releases 自动检测新安装包，支持客户端内直连下载与一键安装。'}
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {updateState?.status === 'downloading' ? (
              <button
                type="button"
                onClick={handleCancelDownload}
                className="px-3.5 py-2 rounded-xl bg-rose-500/20 hover:bg-rose-500/30 border border-rose-400/35 text-rose-200 text-xs font-medium flex items-center gap-1.5 cursor-pointer"
              >
                <XCircle className="w-3.5 h-3.5" />
                取消下载
              </button>
            ) : updateState?.status === 'downloaded' ? (
              <>
                <button
                  type="button"
                  onClick={handleInstallUpdate}
                  className="px-4 py-2 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-white text-xs font-semibold flex items-center gap-1.5 shadow-lg cursor-pointer"
                >
                  <Rocket className="w-3.5 h-3.5" />
                  立即安装并重启
                </button>
                <button
                  type="button"
                  onClick={() => window.kizuna.openUpdatesFolder()}
                  className="px-3 py-2 rounded-xl bg-white/[0.08] hover:bg-white/15 text-slate-200 text-xs flex items-center gap-1.5 cursor-pointer"
                >
                  <FolderOpen className="w-3.5 h-3.5" />
                  安装包目录
                </button>
              </>
            ) : (
              <>
                {updateState?.status === 'available' && updateState.release?.downloadUrl && (
                  <button
                    type="button"
                    onClick={handleDownloadUpdate}
                    className="px-4 py-2 rounded-xl bg-accent hover:brightness-110 text-white text-xs font-semibold flex items-center gap-1.5 shadow-accent cursor-pointer"
                  >
                    <Download className="w-3.5 h-3.5" />
                    下载安装包
                    {updateState.release.assetSize > 0 && ` (${formatBytes(updateState.release.assetSize)})`}
                  </button>
                )}
                <button
                  type="button"
                  onClick={handleCheckUpdates}
                  disabled={updateState?.status === 'checking'}
                  className="px-3.5 py-2 rounded-xl bg-white/[0.08] hover:bg-white/15 disabled:opacity-55 text-white text-xs font-medium flex items-center gap-1.5 cursor-pointer"
                >
                  {updateState?.status === 'checking' ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin text-accent" />
                  ) : (
                    <RefreshCw className="w-3.5 h-3.5 text-sky-300" />
                  )}
                  {updateState?.status === 'checking' ? '检测中...' : '检查更新'}
                </button>
              </>
            )}

            <button
              type="button"
              onClick={() =>
                window.kizuna.openExternalUrl(
                  updateState?.release?.htmlUrl || `https://github.com/${updateState?.repo || 'Wuchen057/kizuna-acgmn'}/releases`,
                )
              }
              className="px-3 py-2 rounded-xl bg-white/[0.05] hover:bg-white/12 text-slate-300 text-xs flex items-center gap-1 cursor-pointer"
              title="在浏览器打开 GitHub Releases 页面"
            >
              <ExternalLink className="w-3.5 h-3.5" />
              发布页
            </button>
          </div>
        </div>

        {/* Live Download Progress Bar */}
        {updateState?.status === 'downloading' && (
          <div className="p-3.5 rounded-2xl bg-black/35 border border-sky-400/25 space-y-2 text-xs">
            <div className="flex items-center justify-between text-slate-200 tabular-nums">
              <span className="truncate">{updateState.release?.assetName || '正在下载安装包...'}</span>
              <span className="font-semibold text-sky-300 shrink-0 ml-3">
                {updateState.percent}% · {formatBytes(updateState.downloadedBytes)}
                {updateState.totalBytes > 0 ? ` / ${formatBytes(updateState.totalBytes)}` : ''}
                {updateState.speedBytesPerSec > 0 ? ` · ${formatBytes(updateState.speedBytesPerSec)}/s` : ''}
              </span>
            </div>
            <div className="h-2 rounded-full bg-white/10 overflow-hidden">
              <div
                className="h-full bg-gradient-to-r from-sky-400 to-indigo-500 transition-all duration-200"
                style={{ width: `${Math.max(2, updateState.percent)}%` }}
              />
            </div>
          </div>
        )}

        {/* Error or Install Notice */}
        {updateState?.error && (
          <div className="px-3.5 py-2.5 rounded-xl bg-rose-500/12 border border-rose-500/30 text-xs text-rose-200 flex items-start gap-2">
            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-rose-300" />
            <span>错误详情：{updateState.error}</span>
          </div>
        )}
        {installNotice && (
          <div className="px-3.5 py-2.5 rounded-xl bg-emerald-500/12 border border-emerald-400/30 text-xs text-emerald-200">
            {installNotice}
          </div>
        )}

        {/* Release Details & Changelog */}
        {updateState?.release && (updateState.status === 'available' || updateState.status === 'downloaded') && (
          <div className="p-4 rounded-2xl bg-white/[0.035] border border-white/[0.08] space-y-2 text-xs">
            <div className="flex flex-wrap items-center justify-between gap-2 text-slate-300">
              <div className="font-semibold text-white">
                {updateState.release.name}
                {updateState.release.assetName && (
                  <span className="ml-2 text-[11px] font-mono text-sky-300">{updateState.release.assetName}</span>
                )}
              </div>
              {updateState.release.publishedAt && (
                <span className="text-[11px] text-slate-400">
                  发布于 {updateState.release.publishedAt.slice(0, 10)}
                </span>
              )}
            </div>
            {updateState.release.releaseNotes && (
              <pre className="text-[11px] text-slate-300 whitespace-pre-wrap font-sans leading-relaxed max-h-40 overflow-y-auto bg-black/25 rounded-xl p-3 border border-white/[0.05]">
                {updateState.release.releaseNotes}
              </pre>
            )}
          </div>
        )}

        {/* Auto-check toggle + Optional GitHub Mirror */}
        <div className="pt-3 border-t border-white/[0.07] grid grid-cols-1 md:grid-cols-12 gap-3 items-center text-xs">
          <div className="md:col-span-5 flex items-center justify-between p-3 rounded-xl bg-white/[0.03] border border-white/[0.06]">
            <div>
              <div className="text-slate-200 font-medium">启动时自动检查更新</div>
              <div className="text-[10px] text-slate-500 mt-0.5">静默检测新版本并在左侧设置栏提示</div>
            </div>
            <button
              type="button"
              onClick={() => onUpdatePreferences({ autoCheckUpdate: !preferences.autoCheckUpdate })}
              className={`w-11 h-6 rounded-full p-0.5 transition cursor-pointer shrink-0 ${
                preferences.autoCheckUpdate ? 'bg-accent' : 'bg-white/15'
              }`}
            >
              <div
                className={`w-5 h-5 rounded-full bg-white transition-transform ${
                  preferences.autoCheckUpdate ? 'translate-x-5' : 'translate-x-0'
                }`}
              />
            </button>
          </div>

          <form onSubmit={handleSaveUpdateMirror} className="md:col-span-7 flex items-center gap-2">
            <input
              value={updateMirrorDraft}
              onChange={(e) => setUpdateMirrorDraft(e.target.value)}
              placeholder="可选：GitHub 下载加速镜像前缀（如 https://ghfast.top/，留空直连）"
              className="flex-1 px-3 py-2.5 rounded-xl bg-black/35 border border-white/10 text-xs text-white placeholder:text-slate-500 focus:outline-none focus:border-accent"
            />
            <button
              type="submit"
              className="px-3.5 py-2.5 rounded-xl bg-white/[0.08] hover:bg-white/15 text-xs text-slate-200 font-medium shrink-0 cursor-pointer"
            >
              {mirrorSaved ? '✓ 已保存' : '保存镜像'}
            </button>
          </form>
        </div>
      </section>

      {/* 1. Visual Personalization Studio */}
      <section className="p-6 rounded-3xl bg-[#131724]/82 backdrop-blur-md border border-white/[0.08] space-y-6">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-xl bg-accent/20 text-accent flex items-center justify-center">
            <Palette className="w-5 h-5" />
          </div>
          <div>
            <h2 className="text-base font-semibold text-white">视觉与个性化定制</h2>
            <p className="text-xs text-slate-400">动态海报取色 + 自定义高清二次元壁纸 + 毛玻璃氛围调节</p>
          </div>
        </div>

        {/* Dynamic Theme Extraction Toggle */}
        <div className="flex items-center justify-between p-4 rounded-2xl bg-white/[0.04] border border-white/[0.06]">
          <div className="space-y-0.5">
            <div className="text-sm font-medium text-white flex items-center gap-1.5">
              <Sparkles className="w-4 h-4 text-accent" />
              随作品海报 / 专辑封面动态取色
            </div>
            <div className="text-xs text-slate-400">
              浏览作品详情或播放音乐时，自动提取封面主色调点亮全站按钮、光晕与进度条
            </div>
          </div>
          <button
            onClick={() => onUpdatePreferences({ dynamicTheme: !preferences.dynamicTheme })}
            className={`w-12 h-6 rounded-full p-0.5 transition cursor-pointer ${
              preferences.dynamicTheme ? 'bg-accent' : 'bg-white/15'
            }`}
          >
            <div
              className={`w-5 h-5 rounded-full bg-white transition-transform ${
                preferences.dynamicTheme ? 'translate-x-6' : 'translate-x-0'
              }`}
            />
          </button>
        </div>

        {/* Preset Accent Swatches */}
        <div className="space-y-2.5">
          <div className="text-xs font-medium text-slate-300">默认强调色主题</div>
          <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-6 gap-2.5">
            {THEME_PRESETS.map((preset) => {
              const active = preferences.accentPreset === preset.id;
              return (
                <button
                  key={preset.id}
                  onClick={() => onUpdatePreferences({ accentPreset: preset.id })}
                  className={`p-2.5 rounded-xl border text-xs flex items-center gap-2 transition cursor-pointer ${
                    active
                      ? 'bg-white/10 border-white/40 text-white font-semibold'
                      : 'bg-white/[0.03] border-white/[0.07] text-slate-300 hover:bg-white/[0.07]'
                  }`}
                >
                  <span className="w-4 h-4 rounded-full shrink-0" style={{ backgroundColor: preset.hex }} />
                  <span className="truncate">{preset.name}</span>
                </button>
              );
            })}
          </div>
        </div>

        {/* Wallpaper Picker + Opacity & Blur Sliders */}
        <div className="space-y-4 pt-4 border-t border-white/[0.07]">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="text-xs font-medium text-slate-300 flex items-center gap-1.5">
              <ImageIcon className="w-4 h-4 text-accent" />
              自定义主页背景壁纸
            </div>
            <button
              onClick={handlePickWallpaper}
              className="px-4 py-2 rounded-xl bg-accent hover:brightness-110 text-white text-xs font-medium flex items-center gap-1.5 cursor-pointer"
            >
              <FolderOpen className="w-3.5 h-3.5" />
              从本地选择自定义壁纸图片
            </button>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            {BUILTIN_WALLPAPERS.map((wp) => {
              const active = preferences.wallpaperMode === 'builtin' && preferences.wallpaperBuiltin === wp.id;
              return (
                <button
                  key={wp.id}
                  onClick={() => onUpdatePreferences({ wallpaperMode: 'builtin', wallpaperBuiltin: wp.id })}
                  className={`h-20 rounded-2xl border overflow-hidden relative flex items-end p-2.5 text-left transition cursor-pointer ${
                    active ? 'border-white ring-2 ring-indigo-400/50' : 'border-white/10 hover:border-white/25'
                  }`}
                  style={{ background: wp.css || '#0b0d14' }}
                >
                  <span className="text-xs font-medium text-white drop-shadow">{wp.name}</span>
                </button>
              );
            })}
          </div>

          {preferences.wallpaperCustomPath && (
            <div className="flex items-center justify-between px-3.5 py-2.5 rounded-xl bg-white/[0.04] border border-white/10 text-xs">
              <span className="text-slate-300 truncate">
                当前自定义壁纸：{preferences.wallpaperCustomPath}
              </span>
              <button
                onClick={() => onUpdatePreferences({ wallpaperMode: 'custom' })}
                className={`px-2.5 py-1 rounded-lg ml-3 shrink-0 cursor-pointer ${
                  preferences.wallpaperMode === 'custom' ? 'bg-accent text-white' : 'bg-white/10 text-slate-300'
                }`}
              >
                {preferences.wallpaperMode === 'custom' ? '使用中' : '启用'}
              </button>
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-5 text-xs">
            <div>
              <div className="flex justify-between text-slate-300 mb-1.5">
                <span>壁纸不透明度</span>
                <span>{Math.round(preferences.wallpaperOpacity * 100)}%</span>
              </div>
              <input
                type="range"
                min={0.05}
                max={0.7}
                step={0.02}
                value={preferences.wallpaperOpacity}
                onChange={(e) => onUpdatePreferences({ wallpaperOpacity: Number(e.target.value) })}
                className="w-full accent-indigo-500"
              />
            </div>
            <div>
              <div className="flex justify-between text-slate-300 mb-1.5">
                <span>背景毛玻璃模糊度</span>
                <span>{preferences.wallpaperBlur} px</span>
              </div>
              <input
                type="range"
                min={0}
                max={24}
                step={1}
                value={preferences.wallpaperBlur}
                onChange={(e) => onUpdatePreferences({ wallpaperBlur: Number(e.target.value) })}
                className="w-full accent-indigo-500"
              />
            </div>
          </div>
        </div>
      </section>

      {/* 1.5 Bilibili Account QR Login (Unlocks Hi-Res FLAC / 192K Audio & Faster CDN) */}
      <section className="p-6 rounded-3xl bg-[#131724]/82 backdrop-blur-md border border-white/[0.08] space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-pink-500/20 text-pink-300 flex items-center justify-center">
              <QrCode className="w-5 h-5" />
            </div>
            <div>
              <h2 className="text-base font-semibold text-white">哔哩哔哩账号打通（可选 · 解锁高音质与极速节点）</h2>
              <p className="text-xs text-slate-400">
                不登录也可免费播放完整版音乐；使用 B站官方扫码登录后，可解锁 192K / Hi-Res 无损音频与更快的 CDN 节点（凭证仅存在你本地 SQLite 中）。
              </p>
            </div>
          </div>

          {preferences.biliSessdata ? (
            <div className="flex items-center gap-3 bg-white/[0.05] px-3.5 py-2 rounded-2xl border border-emerald-500/30">
              {preferences.biliUserAvatar && (
                <img src={preferences.biliUserAvatar} alt="" className="w-8 h-8 rounded-full object-cover" />
              )}
              <div className="text-xs">
                <div className="text-white font-semibold">{preferences.biliUserName || '已登录 B站账号'}</div>
                <div className="text-emerald-400 text-[10px]">✓ 已打通高音质音频流</div>
              </div>
              <button
                onClick={handleLogoutBili}
                className="ml-2 px-2.5 py-1 rounded-lg bg-white/10 hover:bg-rose-500/25 text-xs text-slate-300 hover:text-rose-200 flex items-center gap-1 cursor-pointer"
              >
                <LogOut className="w-3 h-3" />
                退出
              </button>
            </div>
          ) : (
            <button
              onClick={handleStartBiliQr}
              disabled={qrLoading}
              className="px-4 py-2 rounded-xl bg-pink-500 hover:bg-pink-400 text-white text-xs font-medium flex items-center gap-1.5 cursor-pointer"
            >
              {qrLoading ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <QrCode className="w-3.5 h-3.5" />}
              B站 App 扫码登录
            </button>
          )}
        </div>

        {qrState && (
          <div className="p-5 rounded-2xl bg-black/35 border border-white/10 flex flex-col sm:flex-row items-center gap-5">
            <div className="w-40 h-40 rounded-2xl bg-white p-2 shrink-0 flex items-center justify-center">
              <img
                src={`https://api.qrserver.com/v1/create-qr-code/?size=180x180&data=${encodeURIComponent(qrState.url)}`}
                alt="B站登录二维码"
                className="w-full h-full object-contain"
              />
            </div>
            <div className="space-y-2 text-xs">
              <div className="text-sm font-semibold text-white">{qrState.message}</div>
              <p className="text-slate-400">
                打开手机「哔哩哔哩」App → 首页右上角扫一扫 → 确认登录后此处会自动刷新生效。
              </p>
              <div className="flex gap-2 pt-1">
                <button
                  onClick={handleStartBiliQr}
                  className="px-3 py-1.5 rounded-lg bg-white/10 hover:bg-white/15 text-slate-200 cursor-pointer"
                >
                  刷新二维码
                </button>
                <button
                  onClick={() => setQrState(null)}
                  className="px-3 py-1.5 rounded-lg bg-white/[0.05] text-slate-400 cursor-pointer"
                >
                  取消
                </button>
              </div>
            </div>
          </div>
        )}
      </section>

      {/* 2. Danmaku API Configuration */}
      <section className="p-6 rounded-3xl bg-[#131724]/82 backdrop-blur-md border border-white/[0.08] space-y-4">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-xl bg-sky-500/20 text-sky-300 flex items-center justify-center">
            <MessageSquare className="w-5 h-5" />
          </div>
          <div>
            <h2 className="text-base font-semibold text-white">弹幕接口配置</h2>
            <p className="text-xs text-slate-400">
              播放器已内置「B站 CID 直连拉取」与「本地 XML/JSON 弹幕导入」；如需自动按番剧名匹配弹弹play 弹幕，可在此配置密钥或自定义弹幕服务器。
            </p>
          </div>
        </div>

        <form onSubmit={handleSaveDanmakuConfig} className="grid grid-cols-1 md:grid-cols-3 gap-3 items-end">
          <div>
            <label className="block text-[11px] text-slate-400 mb-1">弹弹play AppId（可选）</label>
            <input
              value={dandanAppId}
              onChange={(e) => setDandanAppId(e.target.value)}
              placeholder="从弹弹play 开放平台申请"
              className="w-full px-3 py-2 rounded-xl bg-black/35 border border-white/10 text-xs text-white focus:outline-none focus:border-indigo-500"
            />
          </div>
          <div>
            <label className="block text-[11px] text-slate-400 mb-1">弹弹play AppSecret（可选）</label>
            <input
              type="password"
              value={dandanAppSecret}
              onChange={(e) => setDandanAppSecret(e.target.value)}
              placeholder="签名密钥"
              className="w-full px-3 py-2 rounded-xl bg-black/35 border border-white/10 text-xs text-white focus:outline-none focus:border-indigo-500"
            />
          </div>
          <div>
            <label className="block text-[11px] text-slate-400 mb-1">自定义兼容弹幕 API 地址（可选）</label>
            <input
              value={customDanmakuApi}
              onChange={(e) => setCustomDanmakuApi(e.target.value)}
              placeholder="默认 https://api.dandanplay.net"
              className="w-full px-3 py-2 rounded-xl bg-black/35 border border-white/10 text-xs text-white focus:outline-none focus:border-indigo-500"
            />
          </div>
          <div className="md:col-span-3 flex items-center justify-end gap-3">
            {savedNotice && <span className="text-xs text-emerald-400">已保存弹幕配置</span>}
            <button
              type="submit"
              className="px-4 py-2 rounded-xl bg-accent hover:brightness-110 text-white text-xs font-medium cursor-pointer"
            >
              保存弹幕接口设置
            </button>
          </div>
        </form>
      </section>

      {/* 3. Content Sources Registry */}
      <section className="p-6 rounded-3xl bg-[#131724]/82 backdrop-blur-md border border-white/[0.08] space-y-5">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-xl bg-fuchsia-500/20 text-fuchsia-300 flex items-center justify-center">
            <Plug className="w-5 h-5" />
          </div>
          <div>
            <h2 className="text-base font-semibold text-white">在线搜片源与本地内容源管理</h2>
            <p className="text-xs text-slate-400">
              动画板块支持任意标准 MacCMS v10 JSON 接口（如 `https://xxx/api.php/provide/vod/`），启用的源会自动参与聚合搜片！
            </p>
          </div>
        </div>

        <div className="space-y-2">
          {sources.map((src) => {
            const meta = MEDIA_TYPE_META[src.mediaType];
            return (
              <div
                key={src.id}
                className="flex items-center justify-between gap-4 p-3.5 rounded-2xl bg-white/[0.03] border border-white/[0.06]"
              >
                <div className="flex items-center gap-3 min-w-0">
                  <div className="w-8 h-8 rounded-lg bg-black/40 flex items-center justify-center text-slate-300">
                    {src.kind === 'local' ? (
                      <FolderOpen className="w-4 h-4 text-emerald-400" />
                    ) : src.kind === 'stream' ? (
                      <Globe className="w-4 h-4 text-sky-400" />
                    ) : (
                      <Layers className="w-4 h-4 text-fuchsia-400" />
                    )}
                  </div>
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <span className="text-sm font-medium text-white truncate">{src.name}</span>
                      <span className={`text-[10px] px-1.5 py-0.5 rounded border ${meta.badgeClass}`}>
                        {meta.label}
                      </span>
                      <span className="text-[10px] px-1.5 py-0.5 rounded bg-white/[0.06] text-slate-400 uppercase">
                        {src.kind}
                      </span>
                    </div>
                    {src.baseUrl && (
                      <div className="text-[11px] text-slate-500 truncate mt-0.5 font-mono">{src.baseUrl}</div>
                    )}
                  </div>
                </div>

                <div className="flex items-center gap-2 shrink-0">
                  <button
                    onClick={() => handleToggle(src)}
                    className={`px-3 py-1 rounded-lg text-xs font-medium cursor-pointer transition ${
                      src.enabled
                        ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/30'
                        : 'bg-white/[0.05] text-slate-400'
                    }`}
                  >
                    {src.enabled ? '已启用' : '已停用'}
                  </button>
                  <button
                    onClick={() => handleDelete(src.id)}
                    className="p-1.5 rounded-lg text-slate-500 hover:text-rose-400 hover:bg-rose-500/10 transition cursor-pointer"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              </div>
            );
          })}
        </div>

        {/* Add Custom Source Form */}
        <form
          onSubmit={handleAddSource}
          className="pt-4 border-t border-white/[0.07] grid grid-cols-1 md:grid-cols-12 gap-3 items-end"
        >
          <div className="md:col-span-3">
            <label className="block text-[11px] text-slate-400 mb-1">源名称</label>
            <input
              required
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="例如：自定义 MacCMS 源"
              className="w-full px-3 py-2 rounded-xl bg-black/35 border border-white/10 text-xs text-white focus:outline-none focus:border-indigo-500"
            />
          </div>
          <div className="md:col-span-2">
            <label className="block text-[11px] text-slate-400 mb-1">板块</label>
            <select
              value={mediaType}
              onChange={(e) => setMediaType(e.target.value as MediaType)}
              className="w-full px-2.5 py-2 rounded-xl bg-black/35 border border-white/10 text-xs text-white"
            >
              <option value="anime" className="bg-[#131724]">动画</option>
              <option value="comic" className="bg-[#131724]">漫画</option>
              <option value="music" className="bg-[#131724]">音乐</option>
              <option value="novel" className="bg-[#131724]">小说</option>
            </select>
          </div>
          <div className="md:col-span-2">
            <label className="block text-[11px] text-slate-400 mb-1">类型</label>
            <select
              value={kind}
              onChange={(e) => setKind(e.target.value as ContentSource['kind'])}
              className="w-full px-2.5 py-2 rounded-xl bg-black/35 border border-white/10 text-xs text-white"
            >
              <option value="stream" className="bg-[#131724]">在线源</option>
              <option value="local" className="bg-[#131724]">本地目录</option>
              <option value="plugin" className="bg-[#131724]">规则插件</option>
            </select>
          </div>
          <div className="md:col-span-3">
            <label className="block text-[11px] text-slate-400 mb-1">API 地址 / 根目录</label>
            <input
              value={baseUrl}
              onChange={(e) => setBaseUrl(e.target.value)}
              placeholder="https://.../api.php/provide/vod/"
              className="w-full px-3 py-2 rounded-xl bg-black/35 border border-white/10 text-xs text-white focus:outline-none focus:border-indigo-500"
            />
          </div>
          <div className="md:col-span-2">
            <button
              type="submit"
              className="w-full py-2 rounded-xl bg-accent hover:brightness-110 text-white text-xs font-medium flex items-center justify-center gap-1 cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" />
              添加源
            </button>
          </div>
        </form>
      </section>

      {/* 4. Performance Engine, MPV + Anime4K & Local SQLite Database Card */}
      <section className="p-6 rounded-3xl bg-[#131724]/82 backdrop-blur-md border border-white/[0.08] space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-emerald-500/20 text-emerald-300 flex items-center justify-center">
              <Cpu className="w-5 h-5" />
            </div>
            <div>
              <h2 className="text-base font-semibold text-white">高性能播放内核 (MPV + Anime4K) 与本地存储引擎</h2>
              <p className="text-xs text-slate-400">
                原生增量 WAL SQLite + 虚拟滚动海报墙 + 原生缩略图缓存 + 可选 MPV 硬解 ASS 字幕与 Anime4K 超分
              </p>
            </div>
          </div>
          <button
            onClick={() => window.kizuna.openDataFolder()}
            className="px-4 py-2 rounded-xl bg-white/[0.08] hover:bg-white/[0.14] text-xs text-white flex items-center gap-1.5 cursor-pointer"
          >
            <FolderOpen className="w-4 h-4 text-accent" />
            打开本地数据目录
          </button>
        </div>

        {/* MPV Engine Panel */}
        <div className="p-4 rounded-2xl bg-white/[0.04] border border-white/[0.07] space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="space-y-1">
              <div className="flex items-center gap-2 text-sm font-semibold text-white">
                <Play className="w-4 h-4 text-emerald-400" />
                <span>MPV 外部高性能播放器内核</span>
                {mpvStatus?.installed ? (
                  <span className="text-[10px] px-2 py-0.5 rounded-full bg-emerald-500/20 text-emerald-300 border border-emerald-500/30">
                    ✓ 已就绪
                  </span>
                ) : (
                  <span className="text-[10px] px-2 py-0.5 rounded-full bg-amber-500/20 text-amber-300 border border-amber-500/30">
                    未检测到 mpv.exe
                  </span>
                )}
              </div>
              <p className="text-xs text-slate-400">
                {mpvStatus?.installed
                  ? `${mpvStatus.version} · 路径：${mpvStatus.resolvedPath}`
                  : '安装 MPV 后可完美硬解本地 10bit HEVC MKV、内封 ASS 特效字幕，并自动双向同步观看进度。'}
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                onClick={async () => {
                  const chosen = await window.kizuna.pickMpvExecutable();
                  if (chosen) {
                    await onUpdatePreferences({ mpvPath: chosen });
                    await loadData();
                  }
                }}
                className="px-3 py-1.5 rounded-xl bg-accent hover:brightness-110 text-xs text-white font-medium cursor-pointer"
              >
                选择 mpv.exe 路径
              </button>
              <button
                onClick={() => window.kizuna.openShadersFolder()}
                className="px-3 py-1.5 rounded-xl bg-white/[0.08] hover:bg-white/15 text-xs text-slate-200 cursor-pointer"
              >
                着色器目录 ({mpvStatus?.shaderCount ?? 1})
              </button>
              {!mpvStatus?.installed && (
                <button
                  onClick={() => window.kizuna.openExternalUrl('https://mpv.io/installation/')}
                  className="px-3 py-1.5 rounded-xl bg-white/[0.08] hover:bg-white/15 text-xs text-sky-300 flex items-center gap-1 cursor-pointer"
                >
                  <ExternalLink className="w-3 h-3" />
                  下载 MPV
                </button>
              )}
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs pt-2 border-t border-white/[0.06]">
            {[
              {
                key: 'preferMpvForLocal' as const,
                label: '本地视频默认使用 MPV',
                desc: '点击播放本地 MKV/MP4 时直连 MPV',
              },
              {
                key: 'mpvHardwareDecode' as const,
                label: 'GPU 硬件解码加速',
                desc: '自动开启 --hwdec=auto-safe',
              },
              {
                key: 'mpvAnime4K' as const,
                label: 'Anime4K 动漫超分增强',
                desc: '自动挂载 shaders 目录下的 GLSL',
              },
            ].map((opt) => (
              <button
                key={opt.key}
                type="button"
                onClick={() => onUpdatePreferences({ [opt.key]: !preferences[opt.key] })}
                className={`p-3 rounded-xl border text-left transition cursor-pointer flex items-start justify-between gap-2 ${
                  preferences[opt.key]
                    ? 'bg-emerald-500/12 border-emerald-400/35 text-white'
                    : 'bg-black/25 border-white/[0.06] text-slate-400'
                }`}
              >
                <div>
                  <div className="font-medium">{opt.label}</div>
                  <div className="text-[10px] opacity-75 mt-0.5">{opt.desc}</div>
                </div>
                <span
                  className={`text-[10px] px-1.5 py-0.5 rounded shrink-0 ${
                    preferences[opt.key] ? 'bg-emerald-500 text-white' : 'bg-white/10 text-slate-400'
                  }`}
                >
                  {preferences[opt.key] ? '开' : '关'}
                </span>
              </button>
            ))}
          </div>
        </div>

        {/* SQLite Engine + Native Thumbnail Cache Stats */}
        {settings && (
          <div className="space-y-3">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
              <div className="p-3.5 rounded-2xl bg-black/30 border border-white/[0.06] flex items-center justify-between">
                <div>
                  <div className="text-slate-400 flex items-center gap-1.5">
                    <Database className="w-3.5 h-3.5 text-emerald-400" />
                    当前 SQLite 持久化引擎
                  </div>
                  <div className="text-white font-semibold mt-1">{settings.dbEngine}</div>
                </div>
              </div>
              <div className="p-3.5 rounded-2xl bg-black/30 border border-white/[0.06] flex items-center justify-between gap-3">
                <div>
                  <div className="text-slate-400">海报缩略图缓存（nativeImage 360px）</div>
                  <div className="text-white font-semibold mt-1">
                    {settings.thumbCount} 张 · {settings.thumbSizeMB.toFixed(2)} MB
                  </div>
                  {thumbMsg && <div className="text-emerald-400 text-[10px] mt-0.5">{thumbMsg}</div>}
                </div>
                <button
                  onClick={async () => {
                    const res = await window.kizuna.clearThumbCache();
                    setThumbMsg(`已清理 ${res.cleared} 张缩略图缓存`);
                    await loadData();
                    setTimeout(() => setThumbMsg(null), 2500);
                  }}
                  className="px-3 py-1.5 rounded-xl bg-white/[0.08] hover:bg-white/15 text-slate-200 shrink-0 cursor-pointer"
                >
                  清理缩略图
                </button>
              </div>
            </div>

            <div className="grid grid-cols-1 gap-2 text-xs bg-black/30 rounded-2xl p-4 border border-white/[0.05] font-mono">
              <div className="flex gap-3">
                <span className="text-slate-500 w-24 shrink-0">SQLite 路径</span>
                <span className="text-slate-300 break-all">{settings.dbPath}</span>
              </div>
              <div className="flex gap-3">
                <span className="text-slate-500 w-24 shrink-0">海报原图目录</span>
                <span className="text-slate-300 break-all">{settings.cacheDir}</span>
              </div>
              <div className="flex gap-3">
                <span className="text-slate-500 w-24 shrink-0">观影截图目录</span>
                <span className="text-slate-300 break-all">{settings.screenshotsDir}</span>
              </div>
            </div>
          </div>
        )}
      </section>
    </div>
  );
};
