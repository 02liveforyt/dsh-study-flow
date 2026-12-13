import { spawn } from 'node:child_process';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { requireStudyRoot } from '@dsh-study-kit/study-config';

export const name = 'dsh-screenshot';
export const inject = ['webServer'];

const HERE = path.dirname(fileURLToPath(import.meta.url));
const SCRIPT = path.join(HERE, 'capture.ps1');
const API = '/api/dsh-screenshot';

const LOOPBACK = new Set(['127.0.0.1', '::1', '::ffff:127.0.0.1']);
const POWERSHELL = process.env.DSH_SCREENSHOT_POWERSHELL || 'powershell.exe';
const CAPTURE_TIMEOUT_MS = 20000;

// 截图存放目录跟着数据根目录走：根目录只有一个来源——study-config（向导写下的
// config.json），这里不写死任何路径。没初始化时 requireStudyRoot 抛带中文说明的错，
// 由路由的 try/catch 接住回给前端，所以加载期不会崩。
function outDir() {
  return path.join(requireStudyRoot(), '_agent', 'tmp', 'screenshot');
}

function sendJson(res, status, value) {
  const body = JSON.stringify(value);
  res.writeHead(status, {
    'content-type': 'application/json; charset=utf-8',
    'content-length': Buffer.byteLength(body),
    'cache-control': 'no-store',
  });
  res.end(body);
}

function fail(res, status, message) {
  sendJson(res, status, { ok: false, error: message });
}

function isLoopback(req) {
  const address = req.socket?.remoteAddress ?? '';
  return LOOPBACK.has(address);
}

function stamp() {
  const now = new Date();
  const pad = (value, size = 2) => String(value).padStart(size, '0');
  return (
    `${now.getFullYear()}${pad(now.getMonth() + 1)}${pad(now.getDate())}` +
    `-${pad(now.getHours())}${pad(now.getMinutes())}${pad(now.getSeconds())}` +
    `-${pad(now.getMilliseconds(), 3)}`
  );
}

function lastJsonLine(text) {
  const lines = String(text ?? '')
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line.startsWith('{') && line.endsWith('}'));
  if (lines.length === 0) return null;
  try {
    return JSON.parse(lines[lines.length - 1]);
  } catch {
    return null;
  }
}

function runCapture(outPath) {
  return new Promise((resolve) => {
    const args = [
      '-NoProfile',
      '-NonInteractive',
      '-ExecutionPolicy',
      'Bypass',
      '-File',
      SCRIPT,
      '-OutPath',
      outPath,
      '-ProcessName',
      'DeepSeek Harness',
      '-WindowMatch',
      '*DeepSeek Harness*',
    ];
    let stdout = '';
    let stderr = '';
    let settled = false;
    const child = spawn(POWERSHELL, args, { windowsHide: true });

    const finish = (result) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      resolve(result);
    };

    const timer = setTimeout(() => {
      try {
        child.kill();
      } catch {}
      finish({ ok: false, stage: 'timeout', error: `capture exceeded ${CAPTURE_TIMEOUT_MS}ms` });
    }, CAPTURE_TIMEOUT_MS);

    child.stdout?.on('data', (chunk) => {
      stdout += chunk.toString('utf8');
    });
    child.stderr?.on('data', (chunk) => {
      stderr += chunk.toString('utf8');
    });
    child.on('error', (err) => {
      finish({ ok: false, stage: 'spawn', error: err.message });
    });
    child.on('close', (code) => {
      const parsed = lastJsonLine(stdout);
      if (parsed === null) {
        finish({
          ok: false,
          stage: 'output',
          error: stderr.trim() || `powershell exited with code ${code} and no result`,
        });
        return;
      }
      finish(parsed);
    });
  });
}

async function handleCapture(res) {
  const dir = outDir();
  await fsp.mkdir(dir, { recursive: true });
  const file = path.join(dir, `${stamp()}.png`);
  const result = await runCapture(file);
  if (result?.ok !== true) {
    try {
      await fsp.rm(file, { force: true });
    } catch {}
    sendJson(res, 200, {
      ok: false,
      stage: result?.stage ?? 'capture',
      error: result?.error ?? 'capture failed',
      desktop: result?.desktop ?? null,
    });
    return;
  }
  sendJson(res, 200, {
    ok: true,
    path: file,
    name: path.basename(file),
    width: result.width ?? null,
    height: result.height ?? null,
    bytes: result.bytes ?? null,
  });
}

async function handleImage(req, res) {
  const requested = new URL(req.url ?? '/', 'http://x').searchParams.get('path') ?? '';
  const resolved = path.resolve(requested);
  const root = path.resolve(outDir());
  if (resolved !== root && !resolved.startsWith(root + path.sep)) {
    fail(res, 400, 'path outside screenshot directory');
    return;
  }
  let stat;
  try {
    stat = await fsp.stat(resolved);
  } catch {
    fail(res, 404, 'screenshot not found');
    return;
  }
  if (!stat.isFile()) {
    fail(res, 404, 'screenshot not found');
    return;
  }
  res.writeHead(200, {
    'content-type': 'image/png',
    'content-length': stat.size,
    'cache-control': 'no-store',
  });
  fs.createReadStream(resolved).pipe(res);
}

export function apply(ctx) {
  const captureRoute = {
    kind: 'exact',
    path: `${API}/capture`,
    handler: async (req, res) => {
      if (!isLoopback(req)) return fail(res, 403, 'loopback only');
      if (req.method !== 'POST') return fail(res, 405, 'POST only');
      try {
        await handleCapture(res);
      } catch (err) {
        fail(res, 500, err?.message ?? 'capture failed');
      }
    },
  };

  const imageRoute = {
    kind: 'prefix',
    path: `${API}/image`,
    handler: async (req, res) => {
      if (!isLoopback(req)) return fail(res, 403, 'loopback only');
      try {
        await handleImage(req, res);
      } catch (err) {
        fail(res, 500, err?.message ?? 'image failed');
      }
    },
  };

  ctx.effect(() => ctx.webServer.register(captureRoute), 'screenshot-capture');
  ctx.effect(() => ctx.webServer.register(imageRoute), 'screenshot-image');
}
