import { spawn } from 'node:child_process';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '..');
const isWin = process.platform === 'win32';

function waitForUrl(url, retries = 60, delayMs = 400) {
  return new Promise((resolve, reject) => {
    let attempts = 0;
    const check = () => {
      attempts++;
      const req = http.get(url, (res) => {
        res.resume();
        resolve();
      });
      req.on('error', () => {
        if (attempts >= retries) {
          reject(new Error(`Timeout waiting for ${url}`));
        } else {
          setTimeout(check, delayMs);
        }
      });
    };
    check();
  });
}

function runCmd(cmd, args, extraEnv = {}) {
  return spawn(cmd, args, {
    cwd: rootDir,
    stdio: 'inherit',
    shell: isWin,
    env: { ...process.env, ...extraEnv },
  });
}

async function main() {
  // 1. Build electron first so dist-electron/main.cjs exists
  await new Promise((resolve, reject) => {
    const p = runCmd('node', ['scripts/build-electron.mjs']);
    p.on('exit', (code) => (code === 0 ? resolve() : reject(new Error(`electron build failed: ${code}`))));
  });

  // 2. Start Vite dev server and Electron watcher
  const viteProc = runCmd('npx', ['vite', '--port', '5173']);
  const watchProc = runCmd('node', ['scripts/build-electron.mjs', '--watch']);

  const cleanup = () => {
    viteProc.kill();
    watchProc.kill();
  };
  process.on('SIGINT', () => {
    cleanup();
    process.exit(0);
  });

  await waitForUrl('http://localhost:5173');

  // 3. Launch Electron
  const electronProc = runCmd('npx', ['electron', '.'], {
    VITE_DEV_SERVER_URL: 'http://localhost:5173',
  });

  electronProc.on('exit', (code) => {
    cleanup();
    process.exit(code ?? 0);
  });
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
