<div align="center">

# ✨ Kizuna（绊）— 个人 ACGMN 二次元文化鉴赏与收藏桌面端

**打造属于自己的本地优先（Local-First）、高颜值、跨媒介联动的二次元私人基地**

![Electron](https://img.shields.io/badge/Electron-36-47848F?logo=electron&logoColor=white)
![React](https://img.shields.io/badge/React-19-61DAFB?logo=react&logoColor=black)
![TypeScript](https://img.shields.io/badge/TypeScript-5.8-3178C6?logo=typescript&logoColor=white)
![TailwindCSS](https://img.shields.io/badge/Tailwind_CSS-v4-06B6D4?logo=tailwindcss&logoColor=white)
![SQLite](https://img.shields.io/badge/SQLite-Local--First-003B57?logo=sqlite&logoColor=white)

</div>

---

## 📖 项目简介

**Kizuna（绊）** 是一款面向 PC 桌面端（Windows / macOS / Linux）的 **ACGMN（动画 Anime · 漫画 Comic · 音乐 Music · 轻小说 Novel）** 一站式文化鉴赏、收藏管理与沉浸式播放/阅读软件。

相比将追番记录、看番、看漫画、听 OST、读轻小说分散在五六个不同软件中，Kizuna 致力于将它们统一在同一个高颜值二次元基地里，并通过**元数据与内容源彻底解耦**的设计，兼顾「资料完整度」「本地数据自主权」与「开箱即用的在线/本地体验」。

---

## 🌟 核心特性

### 1. 🗂️ 四大文化馆藏与时间轴海报墙
- **Bangumi 开放数据库实时刮削**：一键搜索并拉取动画、漫画、音乐、轻小说的高清海报（自动缓存至本地）、Bangumi 评分、简介、标签、Staff 制作人员、角色与 CV 声优表、分集目录。
- **跨媒介 IP 联动**：自动拉取同一 IP 下的原作漫画、轻小说、OST 专辑与续作关联，支持库内直达或一键收入基地。
- **自动时间轴海报墙**：支持按放送季度（春/夏/秋/冬）或发售年份自动归档，支持状态筛选、实时搜索，以及按时间轴、个人评分、Bangumi 评分排序。
- **海报墙快捷管理与多选批处理**：悬停任意作品海报即可一键**编辑**、**删除**或**续播**；支持「**批量多选**」模式（含 `Shift` 连选与全选），可一次性批量修改收藏状态或批量删除；滚动时自动浮现**快速返回顶部按钮**与右侧**可拖动时间轴定位滑块**（实时显示当前年份/季度气泡）。

### 2. 🎬 动画影院（在线聚合搜源 + 本地播放 + 60fps 弹幕）
- **多源聚合搜片与 M3U8 实时测活**：内置标准 MacCMS v10 JSON 聚合搜片引擎，按标题匹配度与动漫分类智能排序，并自动探测 M3U8 线路可用性；支持在设置中自由启停或扩充更多源。
- **清晰度检测与线路切换**：实时展示画面真实分辨率（如 `1080P` / `720P`），支持 HLS 多码率切换及播放器内随时「在线换源」。
- **60fps Canvas 实时弹幕引擎**：支持滚动/顶部/底部弹幕、自定义颜色与实时发弹幕（持久化存库）、B站 CID 直连拉取真实 XML 弹幕、本地 `.xml`/`.json` 弹幕导入，以及弹弹play/自定义弹幕 API 自动匹配；支持透明度、字号、显示区域调节。
- **本地视频库 & MPV 高性能内核**：一键绑定本地动画文件夹自动按集数匹配视频；支持内置播放器与**外部 MPV 内核**自由切换（Named Pipe 双向实时进度同步、自动点格子、GPU 硬解、`MKV` 内封 ASS 特效字幕，并内置 **Anime4K 动漫超分着色器**支持）；观影时可一键截取名场面存入鉴赏笔记。

### 3. 📚 专属沉浸式漫画阅读器
- **在线漫画直读**：接入 **MangaDex 官方开放 API**，内置主进程代理直连图床（解决防盗链裂图），支持极速图源/无损原图切换与中/日/英章节直读。
- **本地零解压直读**：原生支持 `.cbz` / `.zip` 漫画压缩包（通过 `kizuna-media://zip` 协议零解压流式加载）与本地分话图片文件夹。
- **三种阅读模式**：支持**条漫无缝下拉**、**日漫双页（从右向左 RTL）**、**单页精读**一键切换，支持缩放、背景色调切换、键盘翻页与目录抽屉。

### 4. 🎵 专属 ACG 音乐播放器
- **全局常驻播放栏**：底部迷你播放栏跨页面常驻，浏览动画、漫画或轻小说时音乐无缝续播。
- **沉浸式全屏唱片殿堂**：点击封面展开旋转黑胶唱片视图，配备 **Web Audio API 实时音频频谱可视化** 与 **中日双语同步滚动 LRC 歌词**（支持点击歌词跳转）。
- **完整版在线搜歌 + 本地无损库**：接入 B站完整版音频流与网易云中日双语同步歌词（支持在设置中通过 **B站官方 App 扫码登录** 解锁 Hi-Res 无损 / 192K 高音质与高速节点），同时支持导入本地 `FLAC / MP3 / WAV / M4A` 与同目录 `.lrc` 歌词。

### 5. 📖 专属轻小说阅读器
- **原版日轻文库在线直读**：接入 Novelia 原版日轻文库源，支持搜索正版出版轻小说中文 EPUB 分卷，首次点击自动下载缓存到本地，之后永久离线秒开。
- **轻小说专属「插画画廊」**：原生解析本地与在线缓存的 `.epub` / `.txt`（智能兼容 UTF-8 / GB18030 并自动分章），自动提取 EPUB 中的全部彩插与黑白插图，支持灯箱全屏欣赏。
- **精致排版与辅助功能**：内置 4 套护眼阅读主题（夜蓝墨韵 / 羊皮纸 / OLED 纯黑 / 淡青纸感）、字体/字号/行距/版心自由调节、选中文字一键摘录金句到鉴赏笔记，以及内置 **TTS 语音听书**。

### 6. ⏯️ 全板块源与进度一键续播
- 自动持久化记录每部动画（本地文件或在线 M3U8 源 + 精确播放秒数）、漫画（在线/本地章节 + 页码 + 阅读模式 + 滚动位置）、轻小说（EPUB 卷 + 章节 + 滚动位置）的上次阅读/观看进度。
- 在**首页总览**、**海报墙卡片**与**作品详情页**均可一键按上次源和进度继续鉴赏。

### 7. 📊 双维度年度看板 & 个性化视觉定制
- **双维度盘点看板**：清晰区分「**年度观看看板**」（按实际入库/观看年份统计）与「**作品发布看板**」（按正式放送/发售年份统计），支持 **1990 ~ 至今** 任意年份筛选。
- **多维可视化图表**：包含**仅针对动画的 Bangumi 评分分布直方图与平均分**、**≥ 8.0 分高分殿堂**、52 周二次元鉴赏日历热力图、月度趋势柱状图、ACGMN 四板块占比环形图、个人评分分布、二次元属性 DNA 标签排行及最常相遇声优/制作人榜单。
- **个性化基地**：支持**随作品海报 / 专辑封面动态提取主题色**（也可手动切换 6 套二次元主题色），支持上传自定义高清二次元壁纸并实时调节透明度与毛玻璃模糊度。

### 8. ⚡ 底层性能与工程架构优化
- **原生 C++ `node:sqlite` WAL 增量持久化**：优先启用 Electron 36 内置 Node 22 原生 `node:sqlite`（`PRAGMA journal_mode = WAL`）实现增量写盘（彻底告别全库序列化落盘），并在低版本环境下自动降级为防抖批量落盘的 `sql.js`。
- **首屏代码分割与精细分包**：基于 `React.lazy` + Vite `manualChunks` 将四大播放器/阅读器、`hls.js`、年度看板与设置页全部按需懒加载，应用主入口 JS 压缩至 ~49 KB（gzip ~15 KB），冷启动速度显著提升。
- **海报墙虚拟滚动 + 原生 C++ 缩略图缓存**：基于 `ResizeObserver` 实现响应式多列时间轴虚拟滚动（仅挂载视口及缓冲行），配合 Electron `nativeImage` 协议 `kizuna-media://thumb` 自动将高清海报按需压缩为 ~25 KB 缩略图缓存，轻松流畅承载上千部馆藏。
- **MPV + Anime4K 外挂内核**：通过 Windows Named Pipe / Unix Socket 实现与外部 `mpv` 的 JSON IPC 双向进度同步，完美应对 10bit HEVC MKV 与 ASS 特效字幕。

---

## 🏗️ 系统架构

Kizuna 采用 **元数据层 / 内容源层 / 本地存储层** 三层解耦架构：

```mermaid
flowchart LR
    UI["React 19 + Tailwind v4\n海报墙 / 影院 / 漫画 / 轻小说 / 音乐 / 年度看板"]
    IPC["Electron Preload ContextBridge\n类型安全 IPC 通信"]
    Main["Electron Main Process"]
    Meta["元数据刮削层\nBangumi API v0"]
    Src["内容源与代理层\nMacCMS M3U8 / MangaDex / Bilibili / Novelia\nkizuna-media:// 本地流 & ZIP & 代理协议"]
    DB["本地持久化层 (Local-First)\nSQLite 单文件 + 本地海报/EPUB/截图缓存"]

    UI <--> IPC <--> Main
    Main --> Meta
    Main --> Src
    Main <--> DB
```

---

## 📁 目录结构

```text
kizuna-acgmn/
├── electron/
│   ├── main.ts                  # Electron 主进程、自定义 kizuna-media:// 协议、网络头净化与 IPC
│   ├── preload.ts               # ContextBridge 预加载脚本
│   ├── db/
│   │   └── database.ts          # SQLite 本地数据库（自动迁移、续播状态、双维度年度统计）
│   └── services/
│       ├── bangumi.ts           # Bangumi API v0 刮削与海报本地缓存
│       ├── onlineSources.ts     # 在线动画 M3U8、MangaDex、B站音频/扫码、双语歌词、Novelia 轻小说
│       ├── danmaku.ts           # 弹幕解析引擎（B站 XML / 弹弹play / 本地文件）
│       └── localMedia.ts        # 本地 CBZ/ZIP 漫画、EPUB/TXT 轻小说及音频扫描解析
├── shared/
│   └── types.ts                 # 前后端共享 TypeScript 类型定义
├── src/
│   ├── App.tsx                  # 应用主框架、动态主题取色、壁纸层与统一续播调度
│   ├── lib/
│   │   ├── constants.ts         # 板块配置、状态标签与辅助工具
│   │   └── theme.ts             # Canvas 海报主色提取算法与主题预设
│   └── components/
│       ├── Sidebar.tsx          # 侧边导航栏
│       ├── DashboardView.tsx    # 基地总览与快捷续播
│       ├── PosterWallView.tsx   # 时间轴海报墙（含快捷编辑/删除/续播）
│       ├── MediaDetailView.tsx  # 作品详情页（剧集/在线源/CV/跨媒介联动/鉴赏笔记）
│       ├── AddMediaModal.tsx    # Bangumi 实时刮削与手动新建弹窗
│       ├── EditMediaModal.tsx   # 作品信息快捷编辑弹窗
│       ├── VideoPlayerModal.tsx # 动画播放器（HLS 多清晰度 + 60fps Canvas 弹幕 + 截图笔记）
│       ├── ComicReaderModal.tsx # 漫画阅读器（条漫/日漫双页 RTL/单页）
│       ├── NovelReaderModal.tsx # 轻小说阅读器（EPUB 插画画廊 + 护眼排版 + TTS）
│       ├── MusicPlayerBar.tsx   # 全局常驻音乐栏与全屏黑胶频谱歌词页
│       ├── AnnualReportView.tsx # 双维度年度看板（观看盘点 / 发布盘点）
│       └── SourcesSettingsView.tsx # 个性化壁纸、动态主题、B站扫码登录、弹幕与内容源管理
└── scripts/
    ├── build-electron.mjs       # esbuild 打包主进程与预加载脚本
    └── dev.mjs                  # 一键并行启动 Vite 与 Electron 开发环境
```

---

## 🚀 快速开始

### 环境要求
- **Node.js** >= 20（推荐使用 Node.js 22+）
- **npm** >= 10

### 安装与运行

```bash
# 1. 克隆仓库
git clone https://github.com/Wuchen057/kizuna-acgmn.git
cd kizuna-acgmn

# 2. 安装依赖
npm install

# 3. 构建并启动桌面客户端
npm run build
npm start
```

> **开发模式（热更新）**：
> ```bash
> npm run dev
> ```
>
> **国内网络提示**：如果 `npm install` 下载 Electron 二进制较慢，可在 PowerShell 中配置镜像加速：
> ```powershell
> $env:ELECTRON_MIRROR="https://npmmirror.com/mirrors/electron/"
> npm install --registry=https://registry.npmmirror.com
> ```

---

## 💾 本地数据存储说明

所有收藏档案、个人评分、鉴赏笔记、观影截图、本地弹幕、缓存封面、缓存轻小说 EPUB 及个人偏好设置均保存在你的本地设备中，不会上传至任何第三方服务器：

- **Windows**：`%APPDATA%\kizuna-acgmn\kizuna-data\`
  - `kizuna.sqlite` — 核心单文件数据库（可直接复制备份）
  - `cache/covers/` — 刮削缓存的海报封面
  - `screenshots/` — 观影一键截图笔记图片
  - `novels/` — 离线缓存的轻小说 EPUB 分卷
  - `wallpapers/` — 自定义本地壁纸

也可在客户端左下角「**个性化 / 内容源与设置**」中一键打开本地数据目录。

---

## ⚠️ 免责声明

- 本项目为个人学习、技术交流与 ACGMN 文化本地收藏管理开发的开源桌面工具。
- 软件本体不存储、不托管任何受版权保护的影视、漫画、音乐或小说资源；在线内容源均通过公开接口或用户自行配置的规则源实时获取，请尊重原作者与正版版权，合理合规使用。
