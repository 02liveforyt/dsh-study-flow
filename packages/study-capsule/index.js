import { promises as fs } from 'node:fs';
import path from 'node:path';
import { requireStudyRoot } from '@dsh-study-kit/study-config';

export const name = 'dsh-study-capsule';
export const inject = ['webServer'];

const API = '/api/dsh-study-capsule';
const MAX_BODY_BYTES = 256 * 1024;
const LOOPBACK = new Set(['127.0.0.1', '::1', '::ffff:127.0.0.1']);
const GROUPS = new Set(['engineering', 'study']);

// 状态文件固定放在数据根目录下的 `_agent/state/`，相对布局和本地版一致。
// 根目录从 study-config 拿（向导写的 config.json），这里不写死任何路径；
// 没初始化时抛的是带中文说明的错，由路由统一回给调用方，不在加载期崩。
function stateFile() {
  return path.join(requireStudyRoot(), '_agent', 'state', 'session-groups.json');
}

function isLoopback(req) {
  const address = req?.socket?.remoteAddress;
  return typeof address === 'string' && LOOPBACK.has(address);
}

function sendJson(res, status, payload) {
  const body = JSON.stringify(payload);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    'Content-Length': Buffer.byteLength(body),
  });
  res.end(body);
}

function fail(res, status, message) {
  sendJson(res, status, { error: message });
}

// 学习流还没初始化（拿不到数据根目录）时，接口直接回中文错误，不去猜目录。
// 返回 true 表示已经写过响应，调用方直接收手。
function uninitialized(res) {
  try {
    requireStudyRoot();
    return false;
  } catch (error) {
    fail(res, 503, String(error && error.message ? error.message : error));
    return true;
  }
}

function readJsonBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    let settled = false;
    const done = (fn, value) => {
      if (settled) return;
      settled = true;
      fn(value);
    };
    req.on('data', (chunk) => {
      if (settled) return;
      size += chunk.length;
      if (size > MAX_BODY_BYTES) {
        chunks.length = 0;
        done(reject, Object.assign(new Error('payload too large'), { statusCode: 413 }));
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      if (settled) return;
      const text = Buffer.concat(chunks).toString('utf8');
      if (!text.trim()) {
        done(resolve, {});
        return;
      }
      try {
        const parsed = JSON.parse(text);
        if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
          done(reject, Object.assign(new Error('body must be a JSON object'), { statusCode: 400 }));
          return;
        }
        done(resolve, parsed);
      } catch {
        done(reject, Object.assign(new Error('invalid JSON body'), { statusCode: 400 }));
      }
    });
    req.on('error', (error) => {
      done(reject, Object.assign(error instanceof Error ? error : new Error('request stream error'), { statusCode: 400 }));
    });
  });
}

function emptyStore() {
  return { version: 1, active: 'engineering', groups: {}, hiddenWorkspaces: {} };
}

function normalizeStore(value) {
  if (!value || typeof value !== 'object') return emptyStore();
  const groups = {};
  const raw = value.groups && typeof value.groups === 'object' ? value.groups : {};
  for (const [id, group] of Object.entries(raw)) {
    if (typeof id === 'string' && id && GROUPS.has(group)) groups[id] = group;
  }
  const hiddenWorkspaces = {};
  const rawHidden = value.hiddenWorkspaces && typeof value.hiddenWorkspaces === 'object' ? value.hiddenWorkspaces : {};
  for (const capsule of GROUPS) {
    const ids = rawHidden[capsule];
    if (ids && typeof ids === 'object' && !Array.isArray(ids)) {
      const kept = {};
      for (const [workspaceId, hidden] of Object.entries(ids)) {
        if (typeof workspaceId === 'string' && workspaceId && hidden === true) kept[workspaceId] = true;
      }
      hiddenWorkspaces[capsule] = kept;
    } else {
      hiddenWorkspaces[capsule] = {};
    }
  }
  return {
    version: 1,
    active: GROUPS.has(value.active) ? value.active : 'engineering',
    groups,
    hiddenWorkspaces,
  };
}

async function readStore() {
  let text;
  try {
    text = await fs.readFile(stateFile(), 'utf8');
  } catch (error) {
    if (error && error.code === 'ENOENT') return emptyStore();
    throw error;
  }
  try {
    return normalizeStore(JSON.parse(text));
  } catch {
    return emptyStore();
  }
}

async function writeStore(store) {
  const file = stateFile();
  await fs.mkdir(path.dirname(file), { recursive: true });
  const tmp = `${file}.tmp`;
  const payload = `${JSON.stringify(normalizeStore(store), null, 2)}\n`;
  const handle = await fs.open(tmp, 'w');
  try {
    await handle.writeFile(payload, 'utf8');
    await handle.sync();
  } finally {
    await handle.close();
  }
  await fs.rename(tmp, file);
}

function createQueue() {
  let tail = Promise.resolve();
  return (task) => {
    const run = tail.then(task, task);
    tail = run.then(
      () => undefined,
      () => undefined,
    );
    return run;
  };
}

export function apply(ctx) {
  const enqueue = createQueue();

  const stateRoute = async (req, res) => {
    if (!isLoopback(req)) return fail(res, 403, 'loopback only');
    if (uninitialized(res)) return undefined;
    try {
      sendJson(res, 200, normalizeStore(await readStore()));
    } catch (error) {
      ctx.logger?.error?.('study-capsule: state failed', error);
      fail(res, 500, 'failed to read state');
    }
  };

  const setGroupRoute = async (req, res) => {
    if (!isLoopback(req)) return fail(res, 403, 'loopback only');
    if (uninitialized(res)) return undefined;
    let body;
    try {
      body = await readJsonBody(req);
    } catch (error) {
      return fail(res, error?.statusCode || 400, error?.message || 'invalid request body');
    }
    if (typeof body.sessionId !== 'string' || !body.sessionId) return fail(res, 400, 'sessionId is required');
    if (!GROUPS.has(body.group)) return fail(res, 400, 'group must be engineering or study');
    const { sessionId, group } = body;
    try {
      const state = await enqueue(async () => {
        const store = await readStore();
        store.groups[sessionId] = group;
        await writeStore(store);
        return store;
      });
      sendJson(res, 200, normalizeStore(state));
    } catch (error) {
      ctx.logger?.error?.('study-capsule: set-group failed', error);
      fail(res, 500, 'failed to set group');
    }
  };

  const setActiveRoute = async (req, res) => {
    if (!isLoopback(req)) return fail(res, 403, 'loopback only');
    if (uninitialized(res)) return undefined;
    let body;
    try {
      body = await readJsonBody(req);
    } catch (error) {
      return fail(res, error?.statusCode || 400, error?.message || 'invalid request body');
    }
    if (!GROUPS.has(body.active)) return fail(res, 400, 'active must be engineering or study');
    try {
      const state = await enqueue(async () => {
        const store = await readStore();
        store.active = body.active;
        await writeStore(store);
        return store;
      });
      sendJson(res, 200, normalizeStore(state));
    } catch (error) {
      ctx.logger?.error?.('study-capsule: set-active failed', error);
      fail(res, 500, 'failed to set active');
    }
  };

  const setHiddenWorkspaceRoute = async (req, res) => {
    if (!isLoopback(req)) return fail(res, 403, 'loopback only');
    if (uninitialized(res)) return undefined;
    let body;
    try {
      body = await readJsonBody(req);
    } catch (error) {
      return fail(res, error?.statusCode || 400, error?.message || 'invalid request body');
    }
    if (!GROUPS.has(body.active)) return fail(res, 400, 'active must be engineering or study');
    if (typeof body.workspaceId !== 'string' || !body.workspaceId) return fail(res, 400, 'workspaceId is required');
    if (typeof body.hidden !== 'boolean') return fail(res, 400, 'hidden must be a boolean');
    const { active, workspaceId, hidden } = body;
    try {
      const state = await enqueue(async () => {
        const store = await readStore();
        if (!store.hiddenWorkspaces[active]) store.hiddenWorkspaces[active] = {};
        if (hidden) store.hiddenWorkspaces[active][workspaceId] = true;
        else delete store.hiddenWorkspaces[active][workspaceId];
        await writeStore(store);
        return store;
      });
      sendJson(res, 200, normalizeStore(state));
    } catch (error) {
      ctx.logger?.error?.('study-capsule: set-hidden-workspace failed', error);
      fail(res, 500, 'failed to set hidden workspace');
    }
  };

  const routes = [
    { path: `${API}/state`, handler: stateRoute, label: 'study-capsule-state' },
    { path: `${API}/set-group`, handler: setGroupRoute, label: 'study-capsule-set-group' },
    { path: `${API}/set-active`, handler: setActiveRoute, label: 'study-capsule-set-active' },
    { path: `${API}/set-hidden-workspace`, handler: setHiddenWorkspaceRoute, label: 'study-capsule-set-hidden-workspace' },
  ];

  for (const route of routes) {
    ctx.effect(
      () =>
        ctx.webServer.register({
          kind: 'exact',
          path: route.path,
          handler: (req, res) => {
            Promise.resolve(route.handler(req, res)).catch((error) => {
              ctx.logger?.error?.(`study-capsule: ${route.label} unhandled`, error);
              try {
                fail(res, 500, 'internal error');
              } catch {
                /* response already sent */
              }
            });
          },
        }),
      route.label,
    );
  }
}
