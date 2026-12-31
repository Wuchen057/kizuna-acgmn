import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import type { AppUpdateReleaseInfo, AppUpdateState } from '../../shared/types';

export const KIZUNA_GITHUB_REPO = 'Wuchen057/kizuna-acgmn';
const USER_AGENT = 'Kizuna-ACGMN-Desktop-Updater/1.0';

function getElectronModule(): typeof import('electron') | null {
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    return require('electron') as typeof import('electron');
  } catch {
    return null;
  }
}

function getRuntimeFetch(): typeof fetch {
  const el = getElectronModule();
  if (el?.net?.fetch) {
    return el.net.fetch.bind(el.net) as typeof fetch;
  }
  return fetch;
}

export function resolveCurrentAppVersion(): string {
  const el = getElectronModule();
  const candidates: string[] = [];
  try {
    if (el?.app?.getAppPath) {
      candidates.push(path.join(el.app.getAppPath(), 'package.json'));
    }
  } catch {
    // ignore
  }
  candidates.push(path.resolve(__dirname, '../package.json'));
  candidates.push(path.resolve(process.cwd(), 'package.json'));

  for (const pkgPath of candidates) {
    try {
      if (fs.existsSync(pkgPath)) {
        const parsed = JSON.parse(fs.readFileSync(pkgPath, 'utf8'));
        if (typeof parsed?.version === 'string' && parsed.version.trim()) {
          return parsed.version.trim();
        }
      }
    } catch {
      // try next
    }
  }
  try {
    return el?.app?.getVersion?.() || '0.1.0';
  } catch {
    return '0.1.0';
  }
}

/**
 * Compares two SemVer strings (e.g. "v0.2.0" vs "0.1.0").
 * Returns > 0 if a > b, < 0 if a < b, 0 if equal.
 */
export function compareSemver(aRaw: string, bRaw: string): number {
  const normalize = (v: string) => {
    const clean = String(v || '').trim().replace(/^v/i, '');
    const [core, pre = ''] = clean.split('-', 2);
    const nums = core.split('.').map((n) => {
      const parsed = Number.parseInt(n, 10);
      return Number.isFinite(parsed) ? parsed : 0;
    });
    while (nums.length < 3) nums.push(0);
    return { nums, pre };
  };

  const a = normalize(aRaw);
  const b = normalize(bRaw);

  for (let i = 0; i < Math.max(a.nums.length, b.nums.length); i++) {
    const av = a.nums[i] ?? 0;
    const bv = b.nums[i] ?? 0;
    if (av !== bv) return av - bv;
  }

  // Stable version > prerelease version of same numeric core
  if (!a.pre && b.pre) return 1;
  if (a.pre && !b.pre) return -1;
  return a.pre.localeCompare(b.pre);
}

function selectBestWindowsAsset(
  assets: Array<{ name?: string; size?: number; browser_download_url?: string }>,
): {
  assetName: string | null;
  assetSize: number;
  downloadUrl: string | null;
  assetKind: 'exe' | 'msi' | 'zip' | 'none';
} {
  if (!Array.isArray(assets) || assets.length === 0) {
    return { assetName: null, assetSize: 0, downloadUrl: null, assetKind: 'none' };
  }

  const candidates = assets
    .filter((a) => typeof a?.name === 'string' && typeof a?.browser_download_url === 'string')
    .map((a) => {
      const name = String(a.name);
      const lower = name.toLowerCase();
      let score = -1000;
      let kind: 'exe' | 'msi' | 'zip' | 'none' = 'none';

      if (lower.endsWith('.blockmap') || lower.endsWith('.yml') || lower.endsWith('.yaml') || lower.endsWith('.sha256')) {
        return { a, score, kind };
      }

      if (lower.endsWith('.exe')) {
        kind = 'exe';
        score = 100;
        if (lower.includes('setup') || lower.includes('install')) score += 45;
        if (lower.includes('x64') || lower.includes('win64') || lower.includes('win')) score += 15;
        if (lower.includes('arm64') && process.arch !== 'arm64') score -= 60;
        if (lower.includes('ia32') || lower.includes('x86')) score -= 20;
        if (lower.includes('portable')) score -= 10;
      } else if (lower.endsWith('.msi')) {
        kind = 'msi';
        score = 85;
        if (lower.includes('x64') || lower.includes('win')) score += 10;
      } else if (lower.endsWith('.zip') && !lower.includes('mac') && !lower.includes('darwin') && !lower.includes('linux')) {
        kind = 'zip';
        score = 50;
        if (lower.includes('win') || lower.includes('x64')) score += 15;
      }

      return { a, score, kind };
    })
    .filter((c) => c.kind !== 'none' && c.score > 0)
    .sort((x, y) => y.score - x.score);

  const best = candidates[0];
  if (!best) {
    return { assetName: null, assetSize: 0, downloadUrl: null, assetKind: 'none' };
  }

  return {
    assetName: String(best.a.name),
    assetSize: Number(best.a.size ?? 0),
    downloadUrl: String(best.a.browser_download_url),
    assetKind: best.kind,
  };
}

function applyDownloadMirror(rawUrl: string, mirrorPrefix: string): string {
  const m = mirrorPrefix.trim();
  if (!m) return rawUrl;
  const normalized = m.endsWith('/') ? m : `${m}/`;
  return `${normalized}${rawUrl}`;
}

function sanitizeFileName(name: string): string {
  return name.replace(/[<>:"/\\|?*\x00-\x1F]/g, '_');
}

async function fetchLatestReleaseViaWebFallback(runtimeFetch: typeof fetch): Promise<any | null> {
  const latestPageRes = await runtimeFetch(`https://github.com/${KIZUNA_GITHUB_REPO}/releases/latest`, {
    headers: { 'User-Agent': USER_AGENT },
    redirect: 'follow',
  });
  if (!latestPageRes.ok) return null;
  const finalUrl = latestPageRes.url || '';
  const tagMatch = finalUrl.match(/\/releases\/tag\/([^/?#]+)/);
  if (!tagMatch?.[1]) return null;
  const tagName = decodeURIComponent(tagMatch[1]);

  const assets: Array<{ name: string; size: number; browser_download_url: string }> = [];
  try {
    const assetsRes = await runtimeFetch(
      `https://github.com/${KIZUNA_GITHUB_REPO}/releases/expanded_assets/${encodeURIComponent(tagName)}`,
      { headers: { 'User-Agent': USER_AGENT } },
    );
    if (assetsRes.ok) {
      const html = await assetsRes.text();
      const re = new RegExp(`href="(/${KIZUNA_GITHUB_REPO}/releases/download/[^"]+)"`, 'gi');
      const seen = new Set<string>();
      for (const m of html.matchAll(re)) {
        const rel = m[1];
        if (seen.has(rel)) continue;
        seen.add(rel);
        const rawName = decodeURIComponent(rel.split('/').pop() || '');
        if (!rawName) continue;
        assets.push({
          name: rawName,
          size: 0,
          browser_download_url: `https://github.com${rel}`,
        });
      }
    }
  } catch {
    // ignore asset scrape errors; release tag itself is still valid
  }

  return {
    tag_name: tagName,
    name: `Kizuna ${tagName}`,
    published_at: '',
    body: '',
    html_url: finalUrl,
    assets,
  };
}

export class KizunaUpdater {
  private updatesDir: string;
  private onStateChange: (state: AppUpdateState) => void;
  private state: AppUpdateState;
  private activeAbort: AbortController | null = null;
  private activePartPath: string | null = null;

  constructor(updatesDir: string, onStateChange: (state: AppUpdateState) => void) {
    this.updatesDir = updatesDir;
    this.onStateChange = onStateChange;
    const el = getElectronModule();
    this.state = {
      status: 'idle',
      currentVersion: resolveCurrentAppVersion(),
      repo: KIZUNA_GITHUB_REPO,
      isPackaged: Boolean(el?.app?.isPackaged),
      checkedAt: null,
      release: null,
      downloadedBytes: 0,
      totalBytes: 0,
      percent: 0,
      speedBytesPerSec: 0,
      downloadedFilePath: null,
      message: '点击「检查更新」检测 GitHub 最新安装包版本',
      error: null,
    };
  }

  getState(): AppUpdateState {
    return { ...this.state };
  }

  private emit(patch: Partial<AppUpdateState>): AppUpdateState {
    this.state = { ...this.state, ...patch };
    try {
      this.onStateChange(this.getState());
    } catch {
      // ignore listener errors
    }
    return this.getState();
  }

  async checkForUpdates(): Promise<AppUpdateState> {
    if (this.state.status === 'downloading') {
      return this.getState();
    }

    const currentVersion = resolveCurrentAppVersion();
    this.emit({
      status: 'checking',
      currentVersion,
      error: null,
      message: '正在连接 GitHub Releases 检测最新版本...',
    });

    const runtimeFetch = getRuntimeFetch();
    const headers = {
      'User-Agent': USER_AGENT,
      Accept: 'application/vnd.github+json',
    };

    try {
      let releaseData: any = null;
      const latestRes = await runtimeFetch(`https://api.github.com/repos/${KIZUNA_GITHUB_REPO}/releases/latest`, {
        headers,
      });

      if (latestRes.status === 404) {
        // Fallback to list releases (includes prereleases or empty repo releases)
        const listRes = await runtimeFetch(`https://api.github.com/repos/${KIZUNA_GITHUB_REPO}/releases?per_page=1`, {
          headers,
        });
        if (listRes.ok) {
          const arr: any = await listRes.json();
          if (Array.isArray(arr) && arr.length > 0) {
            releaseData = arr[0];
          }
        }
      } else if (latestRes.ok) {
        releaseData = await latestRes.json();
      } else if (latestRes.status === 403 || latestRes.status === 429) {
        // Shared VPN/NAT IPs often hit GitHub REST API's 60 req/hr unauthenticated limit —
        // seamlessly fall back to GitHub's rate-limit-free web releases redirect!
        releaseData = await fetchLatestReleaseViaWebFallback(runtimeFetch);
      } else {
        // Try web fallback before failing
        releaseData = await fetchLatestReleaseViaWebFallback(runtimeFetch);
        if (!releaseData) {
          throw new Error(`GitHub 接口返回 HTTP ${latestRes.status}`);
        }
      }

      if (!releaseData) {
        return this.emit({
          status: 'up-to-date',
          checkedAt: new Date().toISOString(),
          release: null,
          downloadedBytes: 0,
          totalBytes: 0,
          percent: 0,
          speedBytesPerSec: 0,
          downloadedFilePath: null,
          message: `当前已是最新 v${currentVersion}（GitHub 仓库尚未发布正式安装包 Release）`,
          error: null,
        });
      }

      const tagName = String(releaseData?.tag_name || '').trim();
      const latestVersion = tagName.replace(/^v/i, '') || String(releaseData?.name || '').replace(/^v/i, '').trim();
      const asset = selectBestWindowsAsset(Array.isArray(releaseData?.assets) ? releaseData.assets : []);

      const releaseInfo: AppUpdateReleaseInfo = {
        version: latestVersion || currentVersion,
        tagName: tagName || `v${latestVersion || currentVersion}`,
        name: String(releaseData?.name || tagName || `Kizuna v${latestVersion}`),
        publishedAt: String(releaseData?.published_at || ''),
        releaseNotes: String(releaseData?.body || '').trim(),
        htmlUrl: String(releaseData?.html_url || `https://github.com/${KIZUNA_GITHUB_REPO}/releases`),
        assetName: asset.assetName,
        assetSize: asset.assetSize,
        downloadUrl: asset.downloadUrl,
        assetKind: asset.assetKind,
      };

      const isNewer = latestVersion ? compareSemver(latestVersion, currentVersion) > 0 : false;
      const checkedAt = new Date().toISOString();

      if (!isNewer) {
        return this.emit({
          status: 'up-to-date',
          checkedAt,
          release: releaseInfo,
          downloadedBytes: 0,
          totalBytes: 0,
          percent: 0,
          speedBytesPerSec: 0,
          downloadedFilePath: null,
          message: `当前版本 v${currentVersion} 已是最新（最新发布：${releaseInfo.tagName}）`,
          error: null,
        });
      }

      // Check if this exact installer was already downloaded previously
      if (releaseInfo.assetName) {
        const existingPath = path.join(this.updatesDir, sanitizeFileName(releaseInfo.assetName));
        if (fs.existsSync(existingPath)) {
          const stat = fs.statSync(existingPath);
          if (stat.size > 1024 && (releaseInfo.assetSize === 0 || stat.size === releaseInfo.assetSize)) {
            return this.emit({
              status: 'downloaded',
              checkedAt,
              release: releaseInfo,
              downloadedBytes: stat.size,
              totalBytes: stat.size,
              percent: 100,
              speedBytesPerSec: 0,
              downloadedFilePath: existingPath,
              message: `发现新版本 ${releaseInfo.tagName}，安装包已就绪，点击「立即安装」即可更新`,
              error: null,
            });
          }
        }
      }

      return this.emit({
        status: 'available',
        checkedAt,
        release: releaseInfo,
        downloadedBytes: 0,
        totalBytes: releaseInfo.assetSize,
        percent: 0,
        speedBytesPerSec: 0,
        downloadedFilePath: null,
        message: releaseInfo.downloadUrl
          ? `发现新版本 ${releaseInfo.tagName}，可一键下载安装包并更新！`
          : `发现新版本 ${releaseInfo.tagName}，但该 Release 暂未附带 Windows 安装包（可前往 GitHub 查看）`,
        error: null,
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      return this.emit({
        status: 'error',
        checkedAt: new Date().toISOString(),
        message: '检查更新失败，请检查网络连接或稍后重试',
        error: msg,
      });
    }
  }

  async downloadUpdate(mirrorUrl = ''): Promise<AppUpdateState> {
    if (this.state.status === 'downloading') {
      return this.getState();
    }
    const release = this.state.release;
    if (!release?.downloadUrl || !release.assetName) {
      return this.emit({
        status: 'error',
        error: '当前没有可供下载的 Windows 安装包链接',
        message: '无法开始下载',
      });
    }

    fs.mkdirSync(this.updatesDir, { recursive: true });
    const safeName = sanitizeFileName(release.assetName);
    const finalPath = path.join(this.updatesDir, safeName);
    const partPath = `${finalPath}.part`;

    // Skip download if exact file already exists
    if (fs.existsSync(finalPath)) {
      const stat = fs.statSync(finalPath);
      if (stat.size > 1024 && (release.assetSize === 0 || stat.size === release.assetSize)) {
        return this.emit({
          status: 'downloaded',
          downloadedBytes: stat.size,
          totalBytes: stat.size,
          percent: 100,
          speedBytesPerSec: 0,
          downloadedFilePath: finalPath,
          message: `安装包 ${safeName} 已下载完成，点击「立即安装」开始更新`,
          error: null,
        });
      }
    }

    const controller = new AbortController();
    this.activeAbort = controller;
    this.activePartPath = partPath;

    this.emit({
      status: 'downloading',
      downloadedBytes: 0,
      totalBytes: release.assetSize,
      percent: 0,
      speedBytesPerSec: 0,
      downloadedFilePath: null,
      message: `正在下载 ${safeName}...`,
      error: null,
    });

    const candidateUrls = mirrorUrl.trim()
      ? [applyDownloadMirror(release.downloadUrl, mirrorUrl), release.downloadUrl]
      : [release.downloadUrl];

    const runtimeFetch = getRuntimeFetch();
    let lastErr: unknown = null;

    for (const targetUrl of candidateUrls) {
      if (controller.signal.aborted) break;
      let writeStream: fs.WriteStream | null = null;
      try {
        const res = await runtimeFetch(targetUrl, {
          headers: { 'User-Agent': USER_AGENT },
          redirect: 'follow',
          signal: controller.signal,
        });
        if (!res.ok || !res.body) {
          throw new Error(`下载服务器返回 HTTP ${res.status}`);
        }

        const headerLen = Number(res.headers.get('content-length') || 0);
        const totalBytes = headerLen > 0 ? headerLen : release.assetSize;

        if (fs.existsSync(partPath)) fs.unlinkSync(partPath);
        writeStream = fs.createWriteStream(partPath);

        const reader = res.body.getReader();
        let downloadedBytes = 0;
        let lastEmitAt = Date.now();
        let lastEmitBytes = 0;

        while (true) {
          const { done, value } = await reader.read();
          if (done) break;
          if (value && value.byteLength > 0) {
            downloadedBytes += value.byteLength;
            if (!writeStream.write(value)) {
              await new Promise<void>((resolve) => writeStream!.once('drain', resolve));
            }
            const now = Date.now();
            if (now - lastEmitAt >= 180) {
              const dtSec = Math.max(0.05, (now - lastEmitAt) / 1000);
              const speedBytesPerSec = Math.round((downloadedBytes - lastEmitBytes) / dtSec);
              const percent = totalBytes > 0 ? Math.min(99, Math.round((downloadedBytes / totalBytes) * 100)) : 0;
              this.emit({
                status: 'downloading',
                downloadedBytes,
                totalBytes,
                percent,
                speedBytesPerSec,
                message: `正在下载 ${safeName} (${percent}%)`,
              });
              lastEmitAt = now;
              lastEmitBytes = downloadedBytes;
            }
          }
        }

        await new Promise<void>((resolve, reject) => {
          writeStream!.end((err?: Error | null) => (err ? reject(err) : resolve()));
        });
        writeStream = null;

        if (downloadedBytes < 1024) {
          throw new Error('下载的安装包文件不完整（体积过小）');
        }

        if (fs.existsSync(finalPath)) fs.unlinkSync(finalPath);
        fs.renameSync(partPath, finalPath);

        this.activeAbort = null;
        this.activePartPath = null;

        return this.emit({
          status: 'downloaded',
          downloadedBytes,
          totalBytes: Math.max(totalBytes, downloadedBytes),
          percent: 100,
          speedBytesPerSec: 0,
          downloadedFilePath: finalPath,
          message: `安装包 ${safeName} 下载完成，点击「立即安装」即可更新！`,
          error: null,
        });
      } catch (err) {
        if (writeStream) {
          try {
            writeStream.destroy();
          } catch {
            // ignore
          }
        }
        try {
          if (fs.existsSync(partPath)) fs.unlinkSync(partPath);
        } catch {
          // ignore
        }
        lastErr = err;
        if (controller.signal.aborted) break;
      }
    }

    const wasAborted = controller.signal.aborted;
    this.activeAbort = null;
    this.activePartPath = null;

    if (wasAborted) {
      return this.emit({
        status: 'available',
        downloadedBytes: 0,
        percent: 0,
        speedBytesPerSec: 0,
        message: '已取消下载，可随时重新开始下载安装包',
        error: null,
      });
    }

    return this.emit({
      status: 'error',
      speedBytesPerSec: 0,
      message: '下载安装包失败，可配置 GitHub 加速镜像后重试或前往浏览器手动下载',
      error: lastErr instanceof Error ? lastErr.message : String(lastErr),
    });
  }

  cancelDownload(): AppUpdateState {
    if (this.activeAbort) {
      this.activeAbort.abort();
      this.activeAbort = null;
    }
    if (this.activePartPath) {
      try {
        if (fs.existsSync(this.activePartPath)) fs.unlinkSync(this.activePartPath);
      } catch {
        // ignore
      }
      this.activePartPath = null;
    }
    return this.emit({
      status: this.state.release ? 'available' : 'idle',
      downloadedBytes: 0,
      percent: 0,
      speedBytesPerSec: 0,
      message: '已取消安装包下载',
      error: null,
    });
  }

  async installDownloadedUpdate(): Promise<{ ok: boolean; message: string }> {
    const filePath = this.state.downloadedFilePath;
    if (!filePath || !fs.existsSync(filePath)) {
      return { ok: false, message: '未找到已下载的安装包，请重新下载' };
    }

    const el = getElectronModule();
    const ext = path.extname(filePath).toLowerCase();

    if (ext === '.exe') {
      const child = spawn(filePath, [], {
        detached: true,
        stdio: 'ignore',
        windowsHide: false,
      });
      child.unref();
      if (el?.app) {
        setTimeout(() => {
          el.app.quit();
        }, 450);
      }
      return { ok: true, message: '已启动新版本安装程序，Kizuna 即将自动退出以完成覆盖安装...' };
    }

    if (ext === '.msi') {
      if (el?.shell) {
        const errText = await el.shell.openPath(filePath);
        if (errText) return { ok: false, message: `启动 MSI 安装程序失败：${errText}` };
      }
      if (el?.app) {
        setTimeout(() => {
          el.app.quit();
        }, 450);
      }
      return { ok: true, message: '已启动 MSI 安装程序，Kizuna 即将自动退出...' };
    }

    // Portable .zip or other archive: highlight in Explorer so user can extract cleanly
    if (el?.shell) {
      el.shell.showItemInFolder(filePath);
    }
    return { ok: true, message: '已在文件夹中定位到新版本压缩包，请解压覆盖即可完成更新' };
  }
}
