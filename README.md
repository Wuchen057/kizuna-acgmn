<div align="center">

# ✨ Kizuna（绊）— 个人 ACGMN 二次元文化鉴赏与收藏桌面端

**打造属于自己的本地优先（Local-First）、高颜值、跨媒介联动的二次元私人基地**

![Electron](https://img.shields.io/badge/Electron-36-47848F?logo=electron&logoColor=white)
![React](https://img.shields.io/badge/React-19-61DAFB?logo=react&logoColor=black)
![TypeScript](https://img.shields.io/badge/TypeScript-5.8-3178C6?logo=typescript&logoColor=white)
![TailwindCSS](https://img.shields.io/badge/Tailwind_CSS-v4-06B6D4?logo=tailwindcss&logoColor=white)
![SQLite](https://img.shields.io/badge/SQLite-Local--First-003B57?logo=sqlite&logoColor=white)
[![Release](https://img.shields.io/github/v/release/Wuchen057/kizuna-acgmn?label=Windows%20安装包&color=22c55e)](https://github.com/Wuchen057/kizuna-acgmn/releases/latest)

</div>

---

## 📖 项目简介

**Kizuna（绊）** 是一款面向 PC 桌面端（Windows / macOS / Linux）的 **ACGMN（动画 Anime · 漫画 Comic · 音乐 Music · 轻小说 Novel）** 一站式文化鉴赏、收藏管理与沉浸式播放/阅读软件。

相比将追番记录、看番、看漫画、听 OST、读轻小说分散在五六个不同软件中，Kizuna 致力于将它们统一在同一个高颜值二次元基地里，并通过**元数据与内容源彻底解耦**的设计，兼顾「资料完整度」「本地数据自主权」与「开箱即用的在线/本地体验」。

---

## 🌟 核心特性

### 1. 🗂️ 四大文化馆藏、IMDb 单集评分与时间轴海报墙
- **Bangumi 开放数据库实时刮削**：一键搜索并拉取动画、漫画、音乐、轻小说的高清海报（自动缓存至本地）、Bangumi 评分、简介、标签、Staff 制作人员、角色与 CV 声优表、分集目录。
- **IMDb 官方单集评分 & 走势可视化**：在动画详情页支持一键导入 **IMDb 官方公开数据集**（`datasets.imdbws.com`，免 Key、首次缓存后 2 秒离线秒查）的 10 分制单集评分与投票数；顶部展示带集数标注的**单集评分走势柱形图**（高亮 `≥ 9.0` 神回巅峰并支持点击定位），每集条形框内对齐展示独立评分徽标，并支持按日/英文名手动校准 IMDb ID 与一键切季。
- **跨媒介 IP 联动**：基于 Bangumi 官方关联接口自动拉取同一 IP 下的续篇/前传动画、原作漫画、轻小说与 OP/ED/OST 专辑，支持旧作品静默自动补拉、按「全部 / 已在基地 / 动画 / 漫画 / 轻小说 / 音乐」分类筛选，以及库内直达或一键入库。
- **自动时间轴海报墙**：支持按放送季度（春/夏/秋/冬）或发售年份自动归档，支持状态筛选、实时搜索，以及按时间轴、个人评分、Bangumi 评分排序。
- **海报墙快捷管理与多选批处理**：悬停任意作品海报即可一键**编辑**、**删除**或**续播**；支持「**批量多选**」模式（含 `Shift` 连选与全选），可一次性批量修改收藏状态或批量删除；滚动时自动浮现**快速返回顶部按钮**与右侧**可拖动时间轴定位滑块**（实时显示当前年份/季度气泡）。

### 2. 🎬 动画影院（1080P 聚合搜源 + 免配置自动弹幕 + MPV 硬解）
- **1080P 聚合搜片与 M3U8 真实画质探测**：内置经实测筛选的动漫高清源池（如魔都动漫 1080P 高码率源、虎牙 1080P 高清源等），搜片时自动解析 M3U8 头部的真实分辨率与码率（如 `1080P · 5.2M`），**将真 1080P 高码率线路自动置顶**并在界面醒目标注清晰度徽标；支持在设置中自由启停或扩充更多 MacCMS 源。
- **清晰度检测与线路切换**：实时展示画面真实分辨率（如 `1080P` / `720P`），支持 HLS 多码率切换及播放器内随时「在线换源」。
- **60fps Canvas 弹幕引擎 + 免配置自动弹幕匹配**：
  - **开播自动挂弹幕（零配置）**：基于 `bangumi-data` 开源番剧索引自动精准匹配 **B站大陆正片** 与 **B站港澳台番剧**每集 CID，无需 AppId、无需登录即可自动拉取最高 3,600 条真实 XML 弹幕，并支持开关控制。
  - **时间轴微调与多源兼容**：支持 **`-30s ~ +30s` 弹幕时间轴偏移微调**（完美对齐不同在线片源与 B 站正片的片头差），同时保留 B站 CID 手动拉取、本地 `.xml`/`.json` 导入、弹弹play/自定义弹幕 API 兜底、实时发本地弹幕以及透明度/字号/显示区域调节。
- **本地视频库 & MPV 高性能内核**：一键绑定本地动画文件夹自动按集数匹配视频；支持内置播放器与**外部 MPV 内核**自由切换（Named Pipe 双向实时进度同步、自动点格子、GPU 硬解、`MKV` 内封 ASS 特效字幕，并内置 **Anime4K 动漫超分着色器**支持）；观影时可一键截取名场面存入鉴赏笔记。

### 3. 📚 专属沉浸式漫画阅读器
- **在线漫画直读**：接入 **MangaDex 官方开放 API**，内置主进程代理直连图床（解决防盗链裂图），支持极速图源/无损原图切换与中/日/英章节直读。
- **本地零解压直读**：原生支持 `.cbz` / `.zip` 漫画压缩包（通过 `kizuna-media://zip` 协议零解压流式加载）与本地分话图片文件夹。
- **三种阅读模式**：支持**条漫无缝下拉**、**日漫双页（从右向左 RTL）**、**单页精读**一键切换，支持缩放、背景色调切换、键盘翻页与目录抽屉。

### 4. 🎵 专属 ACG 音乐殿堂（歌单 + 多模态频谱 + 实时歌词校准 + B站评论区）
- **自定义歌单与默认「我喜欢」收藏**：在音乐板块可直接新建/重命名/删除歌单，在线搜歌一键加入任意歌单；歌单详情页支持 **5 种排序方式**（按添加时间、发布时间、歌名、歌手、时长）与 **多选批量编辑**（批量移出歌单、批量复制到其他歌单）。
- **跨重启常驻播放栏**：底部迷你播放栏跨页面常驻，暂停后关闭客户端会自动持久化当前队列与精确播放进度，下次启动自动还原，点击播放即可无缝接续。
- **4 种实时音频可视化模式**：基于 Web Audio API 对数人耳频段映射与 B站音频 CDN CORS 打通，在全屏黑胶唱片视图中支持自由切换 **对称律动柱**、**黑胶光环（360° 环形频谱）**、**流体声浪**、**赛博电平** 四种实时律动效果。
- **精准双语歌词 & 实时进度微调**：针对 B站 ACG 标题深度清洗匹配网易云双语歌词，支持手动搜词重配；点击顶部「**同步歌词**」可随时展开/收起微调面板，支持 **`-45s ~ +45s` 实时拖动滑块**、`±0.5s / ±1s / ±5s` 步进微调、悬停歌词一键 **「对齐到此句」** 以及按曲目持久化保存偏移量。
- **内置 B站原视频评论区**：全屏播放器右侧支持在「同步歌词」与「**B站评论区**」间一键切换（迷你栏亦提供快捷「评论」入口），直接拉取当前歌曲 BV 号对应的最热/最新评论、UP 置顶与楼中楼分页回复；在设置中扫码登录 B站账号后即可直接在播放器内点赞、发评论与回复楼中楼（同时解锁 Hi-Res / 192K 高音质音频流）。
- **全局快捷键 & 系统原生媒体键**：支持 `Space`、`Ctrl + ←/→/↑/↓/M` 全局控制与全屏页 `←/→`、`P/N`、`L`、`[/]` 快捷键，并接入 **Media Session API**，完美兼容键盘硬件多媒体按键与 Windows 系统媒体浮窗。

### 5. 📖 专属轻小说阅读器
- **原版日轻文库在线直读**：接入 Novelia 原版日轻文库源，支持搜索正版出版轻小说中文 EPUB 分卷，首次点击自动下载缓存到本地，之后永久离线秒开。
- **轻小说专属「插画画廊」**：原生解析本地与在线缓存的 `.epub` / `.txt`（智能兼容 UTF-8 / GB18030 并自动分章），自动提取 EPUB 中的全部彩插与黑白插图，支持灯箱全屏欣赏。
- **精致排版与辅助功能**：内置 4 套护眼阅读主题（夜蓝墨韵 / 羊皮纸 / OLED 纯黑 / 淡青纸感）、字体/字号/行距/版心自由调节、选中文字一键摘录金句到鉴赏笔记，以及内置 **TTS 语音听书**。

### 6. ⏯️ 全板块源与进度一键续播
- 自动持久化记录每部动画（本地文件或在线 M3U8 源 + 精确播放秒数）、漫画（在线/本地章节 + 页码 + 阅读模式 + 滚动位置）、轻小说（EPUB 卷 + 章节 + 滚动位置）的上次阅读/观看进度。
- 在**首页总览**、**海报墙卡片**与**作品详情页**均可一键按上次源和进度继续鉴赏。

### 7. 📊 双维度年度看板 & 个性化视觉定制
- **双维度盘点看板**：清晰区分「**年度观看看板**」（按实际入库/观看年份统计）与「**作品发布看板**」（按正式放送/发售年份统计），支持 **1990 ~ 至今** 任意年份筛选。
- **双 Top 10 精选榜单**：自动统计当前时间段内的 **IMDb 单集评分 Top 10** 与 **Bangumi 作品评分 Top 10**，点击任意条目可直接跳转至对应作品详情页。
- **多维可视化图表**：包含**仅针对动画的 Bangumi 评分分布直方图与平均分**、**≥ 8.0 分高分殿堂**、52 周二次元鉴赏日历热力图、月度趋势柱状图、ACGMN 四板块占比环形图、个人评分分布、二次元属性 DNA 标签排行及最常相遇声优/制作人榜单。
- **个性化基地**：支持**随作品海报 / 专辑封面动态提取主题色**（也可手动切换 6 套二次元主题色），支持上传自定义高清二次元壁纸并实时调节透明度与毛玻璃模糊度。

### 8. 🎮 趣味推理游戏：「角色猜猜」（单人版）
- **灵感致敬「二刺猿笑传之猜猜呗」**：内置于侧边栏「年度看板」下方，采用 Kizuna 统一的毛玻璃与动态主题色设计，本地持久化记录连胜数与总胜率。
- **磁盘持久化题库缓存 & 后台预取**：自动将已拉取的番剧与角色档案缓存到本地磁盘，并开启静默后台预取队列，重启客户端或连续开局可实现毫秒级秒开。
- **5 套预设 + Kizuna 专属「我的追番库」模式**：内置「入门新番」「冻鳗高手」「老番享受者」「地狱严选」以及 **Kizuna 专属「我的追番库」**（仅从你自己基地收藏的动画中抽题），并支持自定义年份范围、前 N 部热度、仅主角/含配角、猜测次数与每轮倒计时限时。
- **双搜索模式 & 7 维度推理比对表**：支持「搜角色名」与「搜作品选角色」双模式，每次提交实时比对**角色、性别、Bangumi 收藏热度、作品数/最高分、最晚/最早登场年份、作品标签 & 声优 (CV)、共同出演**，以绿/黄/灰 + `↑`/`↓` 箭头精准提示推理方向。
- **防剧透线索提示与结算档案**：支持按剩余次数自动解锁或手动提前解锁**脱敏文本线索**与 **Canvas 高斯模糊立绘线索**，猜中或投降后弹出完整角色档案卡。

### 9. ⚡ 底层性能架构 & 客户端在线自动更新
- **原生 C++ `node:sqlite` WAL 增量持久化**：优先启用 Electron 36 内置 Node 22 原生 `node:sqlite`（`PRAGMA journal_mode = WAL`）实现增量写盘（彻底告别全库序列化落盘），并在低版本环境下自动降级为防抖批量落盘的 `sql.js`。
- **首屏代码分割与精细分包**：基于 `React.lazy` + Vite `manualChunks` 将四大播放器/阅读器、`hls.js`、年度看板、角色猜猜与设置页全部按需懒加载，冷启动速度显著提升。
- **海报墙虚拟滚动 + 原生 C++ 缩略图缓存**：基于 `ResizeObserver` 实现响应式多列时间轴虚拟滚动（仅挂载视口及缓冲行），配合 Electron `nativeImage` 协议 `kizuna-media://thumb` 自动将高清海报按需压缩为 ~25 KB 缩略图缓存，轻松流畅承载上千部馆藏。
- **MPV + Anime4K 外挂内核**：通过 Windows Named Pipe / Unix Socket 实现与外部 `mpv` 的 JSON IPC 双向进度同步，完美应对 10bit HEVC MKV 与 ASS 特效字幕。
- **客户端内置检查更新与一键安装**：在设置页内置 **GitHub Releases 自动检测更新**（支持启动静默检测、侧边栏 `NEW` 提醒、防 API 403 限流网页直连兜底、可选 GitHub 下载加速镜像前缀、客户端内实时进度条下载与取消、一键启动安装程序并自动退出完成覆盖更新）。

---

## 🏗️ 系统架构

Kizuna 采用 **元数据层 / 内容源层 / 本地存储层** 三层解耦架构：

```mermaid
flowchart LR
    UI["React 19 + Tailwind v4\n海报墙 / 影院 / 漫画 / 轻小说 / 音乐 / 年度看板 / 角色猜猜"]
    IPC["Electron Preload ContextBridge\n类型安全 IPC 通信"]
    Main["Electron Main Process"]
    Meta["元数据与评分层\nBangumi API v0 / IMDb 官方公开数据集"]
    Src["内容源与弹幕引擎\n1080P M3U8 / MangaDex / B站免配置弹幕 & 音频 / Novelia\nkizuna-media:// 本地流 · 缩略图 · ZIP · 代理协议"]
    DB["本地持久化层 (Local-First)\nnode:sqlite (WAL) + 本地海报/缩略图/EPUB/IMDb 缓存"]

    UI <--> IPC <--> Main
    Main --> Meta
    Main --> Src
    Main <--> DB
```

---

## 📁 目录结构

```text
kizuna-acgmn/
├── .github/workflows/
│   └── release.yml              # GitHub Actions 推送 v* 标签自动构建 Windows 安装包并发布 Release
├── electron-builder.json        # Windows NSIS 安装包打包配置
├── electron/
│   ├── main.ts                  # Electron 主进程、自定义 kizuna-media:// 协议、网络头净化与 IPC
│   ├── preload.ts               # ContextBridge 预加载脚本
│   ├── db/
│   │   └── database.ts          # SQLite 本地数据库（node:sqlite WAL、自动迁移、续播、歌单、双维度看板）
│   └── services/
│       ├── bangumi.ts           # Bangumi API v0 刮削、跨媒介关联同步与海报本地缓存
│       ├── imdb.ts              # IMDb 条目自动匹配与官方公开数据集 (.tsv.gz) 流式单集评分解析
│       ├── onlineSources.ts     # 1080P M3U8 画质探测、MangaDex、B站音频/扫码/评论区、双语歌词、Novelia 轻小说
│       ├── danmaku.ts           # 免配置自动弹幕匹配引擎（bangumi-data + B站正片/港澳台 XML / 弹弹play）
│       ├── guessr.ts            # 「角色猜猜」题库磁盘缓存、后台预取、7 维度比对与防剧透线索服务
│       ├── mpvPlayer.ts         # 外部 MPV 启动、Anime4K 着色器释放与 Named Pipe 双向进度同步
│       ├── updater.ts           # GitHub Releases 自动检查更新、流式下载与一键安装引擎
│       └── localMedia.ts        # 本地 CBZ/ZIP 漫画、EPUB/TXT 轻小说及音频扫描解析
├── shared/
│   └── types.ts                 # 前后端共享 TypeScript 类型定义
├── src/
│   ├── App.tsx                  # 应用主框架、动态主题取色、壁纸层、代码分割、自动更新状态与统一续播调度
│   ├── lib/
│   │   ├── constants.ts         # 板块配置、状态标签与辅助工具
│   │   └── theme.ts             # Canvas 海报主色提取算法与主题预设
│   └── components/
│       ├── Sidebar.tsx          # 侧边导航栏（含新版本 NEW 提示徽章）
│       ├── DashboardView.tsx    # 基地总览与快捷续播
│       ├── PosterWallView.tsx   # 虚拟滚动时间轴海报墙（含多选批处理、返回顶部与拖动时间轴滑块）
│       ├── MediaDetailView.tsx  # 作品详情页（IMDb 单集评分走势/剧集/1080P 在线源/CV/跨媒介联动/笔记）
│       ├── AddMediaModal.tsx    # Bangumi 实时刮削与手动新建弹窗
│       ├── EditMediaModal.tsx   # 作品信息快捷编辑弹窗
│       ├── VideoPlayerModal.tsx # 动画播放器（HLS 多清晰度 + 免配置自动弹幕 + 时间轴微调 + MPV 硬解 + 截图）
│       ├── ComicReaderModal.tsx # 漫画阅读器（条漫/日漫双页 RTL/单页）
│       ├── NovelReaderModal.tsx # 轻小说阅读器（EPUB 插画画廊 + 护眼排版 + TTS）
│       ├── MusicPlayerBar.tsx   # 全局持久化音乐栏、全屏 4 模态频谱、实时歌词微调与全局快捷键
│       ├── MusicPlaylistsPanel.tsx # 自定义歌单与「我喜欢」管理（5 维度排序 + 多选批量编辑）
│       ├── BiliCommentsPanel.tsx # 音乐播放器内置 B站原视频评论区（热评/最新/楼中楼/点赞/回复）
│       ├── AnnualReportView.tsx # 双维度年度看板（观看盘点 / 发布盘点 + IMDb/Bangumi 双 Top 10）
│       ├── CharacterGuessrView.tsx # 「角色猜猜」单人推理小游戏模块
│       └── SourcesSettingsView.tsx # 客户端检查更新、个性化壁纸、动态主题、MPV/性能架构、B站扫码与内容源管理
└── scripts/
    ├── build-electron.mjs       # esbuild 打包主进程与预加载脚本
    └── dev.mjs                  # 一键并行启动 Vite 与 Electron 开发环境
```

---

## 🚀 快速开始

### 方式一：直接下载 Windows 安装包（推荐普通用户）
前往本仓库的 **[Releases 页面](https://github.com/Wuchen057/kizuna-acgmn/releases/latest)**，展开底部 **`Assets`** 下载 `Kizuna-Setup-x.x.x-x64.exe` 双击安装即可。后续有新版本时可在客户端「设置 → 客户端检查更新」中一键检测并下载安装。

### 方式二：从源码运行与本地打包（开发者）

#### 环境要求
- **Node.js** >= 20（推荐使用 Node.js 22+）
- **npm** >= 10

#### 安装、运行与打包

```bash
# 1. 克隆仓库
git clone https://github.com/Wuchen057/kizuna-acgmn.git
cd kizuna-acgmn

# 2. 安装依赖
npm install

# 3. 构建并启动桌面客户端
npm run build
npm start

# 4. 本地打包 Windows NSIS 安装包（输出至 release/ 目录）
npm run dist:win
```

> **开发模式（热更新）**：
> ```bash
> npm run dev
> ```
>
> **自动云端发版**：修改 `package.json` 的 `version` 并提交后，推送 `v` 开头标签（如 `git tag v0.2.0 && git push origin v0.2.0`），GitHub Actions 将自动编译并发布对应版本的 Windows 安装包。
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
  - `kizuna.sqlite` — 核心单文件数据库（WAL 增量模式，可直接复制备份）
  - `cache/covers/` & `cache/thumbs/` — 刮削缓存的原图封面与低占用缩略图
  - `cache/bangumi-data.json` — 免配置弹幕匹配索引缓存
  - `imdb-datasets/` — IMDb 官方公开单集评分数据包缓存（`title.ratings.tsv.gz` + `title.episode.tsv.gz`）
  - `screenshots/` — 观影一键截图笔记图片
  - `novels/` — 离线缓存的轻小说 EPUB 分卷
  - `shaders/` — MPV Anime4K 着色器目录
  - `wallpapers/` — 自定义本地壁纸
  - `updates/` — 客户端内下载的新版本安装包缓存目录

也可在客户端左下角「**个性化 / 内容源与设置**」中一键打开本地数据目录。

---

## ⚠️ 免责声明

- 本项目为个人学习、技术交流与 ACGMN 文化本地收藏管理开发的开源桌面工具。
- 软件本体不存储、不托管任何受版权保护的影视、漫画、音乐或小说资源；在线内容源均通过公开接口或用户自行配置的规则源实时获取，请尊重原作者与正版版权，合理合规使用。
