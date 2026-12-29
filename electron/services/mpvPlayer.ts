import { execFileSync, spawn, type ChildProcess } from 'node:child_process';
import fs from 'node:fs';
import net from 'node:net';
import path from 'node:path';
import type { MpvStatusInfo, UserPreferences } from '../../shared/types';

// Built-in lightweight Anime line-art sharpening & contrast GLSL hook (works out of the box with MPV!)
// Users can also drop official Anime4K_*.glsl files into the shaders directory and Kizuna auto-loads them.
const BUILTIN_ANIME_SHARPEN_GLSL = `//!HOOK MAIN
//!BIND HOOKED
//!DESC Kizuna Anime4K-Lite Adaptive Line Sharpen

vec4 hook() {
    vec2 pt = HOOKED_pt;
    vec4 c = HOOKED_texOff(0);
    vec4 n = HOOKED_texOff(vec2(0.0, -1.0));
    vec4 s = HOOKED_texOff(vec2(0.0, 1.0));
    vec4 e = HOOKED_texOff(vec2(1.0, 0.0));
    vec4 w = HOOKED_texOff(vec2(-1.0, 0.0));

    vec4 blur = (n + s + e + w) * 0.25;
    vec4 highpass = c - blur;
    float edge = length(highpass.rgb);
    float strength = clamp(edge * 2.2, 0.0, 0.42);
    return vec4(clamp(c.rgb + highpass.rgb * (0.45 + strength), 0.0, 1.0), c.a);
}
`;

export function ensureAnime4kShaders(shaderDir: string): string[] {
  fs.mkdirSync(shaderDir, { recursive: true });
  const existing = fs
    .readdirSync(shaderDir)
    .filter((f) => f.toLowerCase().endsWith('.glsl'))
    .sort();

  if (existing.length === 0) {
    const builtinPath = path.join(shaderDir, 'Kizuna_AnimeSharpen.glsl');
    fs.writeFileSync(builtinPath, BUILTIN_ANIME_SHARPEN_GLSL, 'utf8');
    return [builtinPath];
  }

  return existing.map((f) => path.join(shaderDir, f));
}

export function detectMpvExecutable(customPath?: string): string | null {
  if (customPath?.trim() && fs.existsSync(customPath.trim())) {
    return customPath.trim();
  }

  const candidates: string[] = [];
  if (process.platform === 'win32') {
    const userProfile = process.env.USERPROFILE || '';
    const localAppData = process.env.LOCALAPPDATA || '';
    candidates.push(
      'C:\\mpv\\mpv.exe',
      'C:\\Program Files\\mpv\\mpv.exe',
      'C:\\Program Files (x86)\\mpv\\mpv.exe',
      path.join(userProfile, 'scoop', 'shims', 'mpv.exe'),
      path.join(userProfile, 'scoop', 'apps', 'mpv', 'current', 'mpv.exe'),
      path.join(localAppData, 'Microsoft', 'WinGet', 'Links', 'mpv.exe'),
      'C:\\ProgramData\\chocolatey\\bin\\mpv.exe',
    );
  } else {
    candidates.push('/usr/bin/mpv', '/usr/local/bin/mpv', '/opt/homebrew/bin/mpv');
  }

  for (const c of candidates) {
    if (c && fs.existsSync(c)) return c;
  }

  // Fallback: check PATH via where / which
  try {
    const cmd = process.platform === 'win32' ? 'where' : 'which';
    const out = execFileSync(cmd, ['mpv'], { encoding: 'utf8', timeout: 2500 }).trim();
    const first = out.split(/\r?\n/)[0]?.trim();
    if (first && fs.existsSync(first)) return first;
  } catch {
    // not in PATH
  }

  return null;
}

export function getMpvStatus(prefs: UserPreferences, shaderDir: string): MpvStatusInfo {
  const shaders = ensureAnime4kShaders(shaderDir);
  const resolved = detectMpvExecutable(prefs.mpvPath);
  let version: string | null = null;
  if (resolved) {
    try {
      const out = execFileSync(resolved, ['--version'], { encoding: 'utf8', timeout: 2500 });
      version = out.split(/\r?\n/)[0]?.trim() || 'mpv';
    } catch {
      version = 'mpv';
    }
  }
  return {
    installed: Boolean(resolved),
    resolvedPath: resolved,
    version,
    shaderDir,
    shaderCount: shaders.length,
  };
}

let activeMpvProc: ChildProcess | null = null;

export interface MpvPlaybackCallbacks {
  onProgress: (positionSec: number, durationSec: number, finished: boolean) => void;
}

/**
 * Launch MPV with bidirectional JSON IPC over Windows Named Pipe / Unix Socket
 * so playback progress syncs cleanly back to Kizuna SQLite and auto-marks episodes watched.
 */
export function launchMpvWithIpc(
  opts: {
    target: string;
    title: string;
    startSec: number;
    prefs: UserPreferences;
    shaderDir: string;
  },
  callbacks: MpvPlaybackCallbacks,
): { launched: boolean; message: string } {
  const mpvBin = detectMpvExecutable(opts.prefs.mpvPath);
  if (!mpvBin) {
    return {
      launched: false,
      message: '未检测到本地 MPV 播放器，请在「个性化 / 内容源与设置」中指定 mpv.exe 路径或先安装 MPV。',
    };
  }

  if (activeMpvProc && !activeMpvProc.killed) {
    try {
      activeMpvProc.kill();
    } catch {
      // ignore
    }
    activeMpvProc = null;
  }

  const pipeName =
    process.platform === 'win32'
      ? `\\\\.\\pipe\\kizuna-mpv-${Date.now()}`
      : `/tmp/kizuna-mpv-${Date.now()}.sock`;

  const args: string[] = [
    `--input-ipc-server=${pipeName}`,
    `--force-media-title=${opts.title}`,
    '--keep-open=no',
    '--save-position-on-quit=no',
    '--osc=yes',
    '--sub-auto=fuzzy',
    '--slang=chs,chi,zh,zho,sc,jpn',
  ];

  if (opts.prefs.mpvHardwareDecode) {
    args.push('--hwdec=auto-safe');
  }

  if (opts.startSec > 3) {
    args.push(`--start=${Math.floor(opts.startSec)}`);
  }

  if (opts.prefs.mpvAnime4K) {
    const shaders = ensureAnime4kShaders(opts.shaderDir);
    if (shaders.length > 0) {
      const sep = process.platform === 'win32' ? ';' : ':';
      args.push(`--glsl-shaders=${shaders.join(sep)}`);
    }
  }

  args.push(opts.target);

  const proc = spawn(mpvBin, args, {
    detached: false,
    stdio: 'ignore',
  });
  activeMpvProc = proc;

  let lastPos = opts.startSec || 0;
  let lastDur = 0;
  let pollTimer: ReturnType<typeof setInterval> | null = null;
  let ipcSocket: net.Socket | null = null;
  let reqId = 1;
  const pendingReq = new Map<number, 'time-pos' | 'duration'>();

  const connectPipe = (attemptsLeft = 18) => {
    if (proc.killed || proc.exitCode !== null) return;
    const sock = net.createConnection(pipeName);
    let buffer = '';

    sock.on('connect', () => {
      ipcSocket = sock;
      const sendProp = (prop: 'time-pos' | 'duration') => {
        if (!sock.writable) return;
        const id = reqId++;
        pendingReq.set(id, prop);
        sock.write(JSON.stringify({ command: ['get_property', prop], request_id: id }) + '\n');
      };

      sendProp('duration');
      pollTimer = setInterval(() => {
        sendProp('time-pos');
        if (lastDur <= 0) sendProp('duration');
      }, 3000);
    });

    sock.on('data', (chunk) => {
      buffer += chunk.toString('utf8');
      let nl = buffer.indexOf('\n');
      while (nl !== -1) {
        const line = buffer.slice(0, nl).trim();
        buffer = buffer.slice(nl + 1);
        if (line) {
          try {
            const msg = JSON.parse(line);
            const prop = pendingReq.get(Number(msg.request_id));
            if (prop) {
              pendingReq.delete(Number(msg.request_id));
              if (msg.error === 'success' && typeof msg.data === 'number' && Number.isFinite(msg.data)) {
                if (prop === 'time-pos') {
                  lastPos = msg.data;
                  const finished = lastDur > 30 && lastPos / lastDur >= 0.88;
                  callbacks.onProgress(lastPos, lastDur, finished);
                } else if (prop === 'duration') {
                  lastDur = msg.data;
                }
              }
            }
          } catch {
            // ignore non-json line
          }
        }
        nl = buffer.indexOf('\n');
      }
    });

    sock.on('error', () => {
      sock.destroy();
      if (attemptsLeft > 0 && proc.exitCode === null) {
        setTimeout(() => connectPipe(attemptsLeft - 1), 350);
      }
    });
  };

  setTimeout(() => connectPipe(), 400);

  proc.on('exit', () => {
    if (pollTimer) clearInterval(pollTimer);
    if (ipcSocket) ipcSocket.destroy();
    if (activeMpvProc === proc) activeMpvProc = null;
    if (lastPos > 2) {
      const finished = lastDur > 30 && lastPos / lastDur >= 0.88;
      callbacks.onProgress(lastPos, lastDur, finished);
    }
  });

  return {
    launched: true,
    message: opts.prefs.mpvAnime4K
      ? '已通过 MPV 内核启动播放（已启用 Anime4K 画质增强与实时进度同步）'
      : '已通过 MPV 内核启动播放（支持 MKV / ASS 特效字幕与实时进度同步）',
  };
}
