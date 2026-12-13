// @dsh-study-kit/study-explain
//
// 一题一图三步：把「讲题脚本」编译成一个自带语音的 HTML 播放器，右栏常驻一张卡。
//
// 分工是刻意的，三件事互不猜：
//   · 模型只写脚本 —— 这一步说什么、圈哪个词（文字锚点），不报坐标；
//   · 坐标由 RapidOCR 在构建时算 —— 把锚点吸到真实词框上；
//   · 时长由 edge-tts 每句话的真实秒数决定 —— 动画跟着音频走，不估。
//
// 构建走数据根目录下的 `_agent/tools/explain_build.py`（纯函数式，读 spec 出 HTML）。
// 宿主只负责：收 spec → 落盘 → spawn 构建 → 提供只读分发路由。
// 存的东西和别的面板分开（各自读自己的目录），互不牵连。
//
// 根目录从 study-config 拿（向导写的 config.json），这里不写死任何路径：
// 读接口没初始化就返回空结果，写接口和工具把 study-config 的中文说明原样带回，
// 加载期不碰文件系统、不会崩。

import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { studyRoot, requireStudyRoot } from '@dsh-study-kit/study-config';

export const name = 'dsh-study-explain';
export const inject = ['webServer', 'tools'];

const API = '/api/dsh-study-explain';
const LATEST_PATH = `${API}/latest`;
const HISTORY_PATH = `${API}/history`;
const BUILD_PATH = `${API}/build`;
const APPEND_PATH = `${API}/append`;
const STATE_PATH = `${API}/state`;
// 不带尾斜杠。宿主的 prefix 匹配是 `pathname === prefix || pathname.startsWith(prefix + '/')`，
// 写成 `${API}/get/` 时真实路径 `/api/dsh-study-explain/get/chem-q3` 既不等也不满足
// `startsWith('/api/dsh-study-explain/get//')`，于是掉进鉴权层直接 401 —— 就是那个 not found。
const GET_PREFIX = `${API}/get`;
const LOOPBACK = new Set(['127.0.0.1', '::1', '::ffff:127.0.0.1']);
// 允许连字符：手写的样例卡（chem-q3）和构建出来的时间戳 id 都要能列出来。
const ID_RE = /^[a-z0-9][a-z0-9-]{4,31}$/;
const HISTORY_LIMIT = 12;
const BODY_LIMIT = 64 * 1024;

const CLIENT_LOG_MAX = 256 * 1024;

// 数据根目录下的布局和本地版完全一致，只是改成调用时按 study-config 的根目录拼。
function layout(root) {
  return {
    root,
    outDir: path.join(root, '_agent', 'scratch', 'explain'),
    // 讲题是按需开的模式，不是常驻 tab：默认关，用户说「讲讲这道」时构建一次并打开。
    stateFile: path.join(root, '_agent', 'state', 'study-explain-state.json'),
    builder: path.join(root, '_agent', 'tools', 'explain_build.py'),
    // 两种卡：图片卡（截图 + OCR 锚点）与矢量图卡（代码重画几何图形，可拖着转）。
    // 后者不碰截图，点和线都是算出来的，所以图形永远清晰、视角能随便转。
    figBuilder: path.join(root, '_agent', 'tools', 'figbuild.py'),
    clientLog: path.join(root, '_agent', 'state', 'study-explain-client.log'),
  };
}

/** 读路径用：没初始化返回 null，调用方按空结果处理。 */
function readLayout() {
  const root = studyRoot();
  return root ? layout(root) : null;
}

/** 写路径用：没初始化时抛 study-config 的中文说明。 */
function requireLayout() {
  return layout(requireStudyRoot());
}

function errorText(error) {
  return String((error && error.message) || error || '未知原因');
}

function pythonBin() {
  return process.env.PYTHON || 'python';
}

function isLoopback(req) {
  const addr = (req.socket && req.socket.remoteAddress) || '';
  return LOOPBACK.has(addr);
}

function sendJson(res, status, body) {
  res.statusCode = status;
  res.setHeader('content-type', 'application/json; charset=utf-8');
  res.setHeader('cache-control', 'no-store');
  res.end(JSON.stringify(body));
}

function readBody(req, limit = BODY_LIMIT) {
  return new Promise((resolve) => {
    let data = '';
    let settled = false;
    const finish = (value) => {
      if (settled) return;
      settled = true;
      resolve(value);
    };
    req.on('data', (chunk) => {
      data += chunk;
      if (data.length > limit) finish(data.slice(0, limit));
    });
    req.on('end', () => finish(data));
    req.on('error', () => finish(data));
  });
}

function appendClientLog(line) {
  const p = readLayout();
  if (!p) return; // 没初始化就没地方记，不该拖垮插件
  try {
    fs.mkdirSync(path.dirname(p.clientLog), { recursive: true });
    try {
      if (fs.statSync(p.clientLog).size > CLIENT_LOG_MAX) fs.writeFileSync(p.clientLog, '');
    } catch { /* 还没有文件 */ }
    fs.appendFileSync(p.clientLog, `${line}\n`);
  } catch { /* 记不下来也不该拖垮插件 */ }
}

// 讲题是「用户要求才开」的模式：构建成功后往状态文件里放一个 open 请求，
// 前端看到新请求才去右栏把 tab 打开。平时 tab 不出现，不抢注意力。
function readState() {
  const p = readLayout();
  if (!p) return {};
  try {
    const raw = fs.readFileSync(p.stateFile, 'utf8');
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

function writeState(next) {
  const p = readLayout();
  if (!p) return next;
  try {
    fs.mkdirSync(path.dirname(p.stateFile), { recursive: true });
    fs.writeFileSync(p.stateFile, JSON.stringify(next, null, 2), 'utf8');
    return next;
  } catch {
    return next;
  }
}

function readTitle(dir, id) {
  try {
    return (fs.readFileSync(path.join(dir, `${id}.title`), 'utf8') || '').trim();
  } catch {
    return '';
  }
}

// 扫目录取最近若干张。只看 .html 的 mtime，
// title 只读真正要返回的那几张，避免大目录里反复读小文件。
function scanCards(limit) {
  const p = readLayout();
  if (!p) return [];
  let names;
  try {
    names = fs.readdirSync(p.outDir);
  } catch {
    return [];
  }
  const rows = [];
  for (const entry of names) {
    if (!entry.endsWith('.html')) continue;
    const id = entry.slice(0, -5);
    if (!ID_RE.test(id)) continue;
    let stat;
    try {
      stat = fs.statSync(path.join(p.outDir, entry));
    } catch {
      continue;
    }
    if (!stat.isFile()) continue;
    rows.push({ id, mtimeMs: stat.mtimeMs });
  }
  rows.sort((a, b) => (b.mtimeMs - a.mtimeMs) || (a.id < b.id ? 1 : a.id > b.id ? -1 : 0));
  return rows.slice(0, limit).map((row) => ({
    id: row.id,
    url: `${GET_PREFIX}/${row.id}`,
    title: readTitle(p.outDir, row.id),
    mtime: new Date(row.mtimeMs).toISOString(),
  }));
}

function newId() {
  const now = new Date();
  const pad = (n, w = 2) => String(n).padStart(w, '0');
  const stamp = `${now.getFullYear()}${pad(now.getMonth() + 1)}${pad(now.getDate())}`
    + `${pad(now.getHours())}${pad(now.getMinutes())}${pad(now.getSeconds())}`;
  const rand = Math.random().toString(36).slice(2, 6);
  return `${stamp}${rand}`.toLowerCase();
}

// spec 的合法性在构建脚本里再验一遍；这里只挡明显不成形的，免得 spawn 一个必然失败的任务。
// 图片卡要 image（截图），矢量图卡要 figure（点/线/圆的定义），二者给一个即可。
function isFigureSpec(spec) {
  return !!spec && typeof spec.figure === 'object' && spec.figure !== null;
}

function checkSpec(spec) {
  if (!spec || typeof spec !== 'object') return 'spec must be an object';
  if (!isFigureSpec(spec) && (!spec.image || typeof spec.image !== 'string')) {
    return 'spec.image 或 spec.figure 至少给一个';
  }
  if (!Array.isArray(spec.steps) || spec.steps.length === 0) return 'spec.steps must be a non-empty array';
  if (spec.steps.length > 12) return 'spec.steps too many (max 12)';
  for (const [i, st] of spec.steps.entries()) {
    if (!st || typeof st.say !== 'string' || !st.say.trim()) return `steps[${i}].say required`;
    if (st.say.length > 400) return `steps[${i}].say too long (max 400)`;
    if (st.ops !== undefined && !Array.isArray(st.ops)) return `steps[${i}].ops must be an array`;
  }
  return null;
}

function build(spec) {
  let p;
  try {
    p = requireLayout();
  } catch (error) {
    return { ok: false, error: errorText(error) };
  }
  fs.mkdirSync(p.outDir, { recursive: true });
  const id = newId();
  const specPath = path.join(p.outDir, `${id}.json`);
  const htmlPath = path.join(p.outDir, `${id}.html`);
  fs.writeFileSync(specPath, JSON.stringify(spec, null, 2), 'utf8');

  const builder = isFigureSpec(spec) ? p.figBuilder : p.builder;
  const r = spawnSync(
    pythonBin(),
    ['-X', 'utf8', builder, specPath, '-o', htmlPath],
    { encoding: 'utf8', cwd: p.root, timeout: 180000, windowsHide: true },
  );
  const log = `${r.stdout || ''}${r.stderr || ''}`.trim();
  if (r.error) return { ok: false, error: String(r.error.message || r.error), log };
  if (r.status !== 0) return { ok: false, error: `builder exit ${r.status}`, log };
  if (!fs.existsSync(htmlPath)) return { ok: false, error: 'builder produced no html', log };

  const title = String(spec.title || '').slice(0, 120);
  fs.writeFileSync(path.join(p.outDir, `${id}.title`), title, 'utf8');
  // 构建成功＝用户要讲这道，顺手置一个「打开」请求；前端消费后自己关掉。
  const state = readState();
  writeState({ ...state, open: { id, at: new Date().toISOString() } });
  return { ok: true, id, title, log, url: `${GET_PREFIX}/${id}`, bytes: fs.statSync(htmlPath).size };
}

// 追加讲解：把新的一段接到已有卡片的末尾，不新开一张。
// 用户没听懂某一步时走这条路 —— 原来的三步还在，接着往下讲就行。
function appendSteps(id, spec) {
  let p;
  try {
    p = requireLayout();
  } catch (error) {
    return { ok: false, error: errorText(error) };
  }
  const htmlPath = path.join(p.outDir, `${id}.html`);
  if (!fs.existsSync(htmlPath)) return { ok: false, error: 'card not found' };
  // 原卡是哪种类型决定用哪个 builder：图片卡要 image，矢量图卡要 figure。
  let prev = null;
  try {
    prev = JSON.parse(fs.readFileSync(path.join(p.outDir, `${id}.json`), 'utf8'));
  } catch { /* 原 spec 丢了就只能让调用方把定义补全 */ }
  const figure = spec.figure || (prev && prev.figure);
  const figureCard = !!figure;
  let image = spec.image || (prev && prev.image);
  if (figureCard) {
    // 图卡追加时把 figure 一起写进 append spec：figbuild 要用它重算锚点坐标。
    if (!figure || typeof figure !== 'object') return { ok: false, error: 'figure required' };
  } else if (!image) {
    return { ok: false, error: 'image required (original spec missing)' };
  }
  fs.mkdirSync(p.outDir, { recursive: true });
  const specPath = path.join(p.outDir, `${id}.append.json`);
  const payload = figureCard ? { ...spec, figure } : { ...spec, image };
  fs.writeFileSync(specPath, JSON.stringify(payload, null, 2), 'utf8');
  const r = spawnSync(
    pythonBin(),
    ['-X', 'utf8', figureCard ? p.figBuilder : p.builder, specPath, '--append', htmlPath],
    { encoding: 'utf8', cwd: p.root, timeout: 180000, windowsHide: true },
  );
  const log = `${r.stdout || ''}${r.stderr || ''}`.trim();
  if (r.error) return { ok: false, error: String(r.error.message || r.error), log };
  if (r.status !== 0) return { ok: false, error: `builder exit ${r.status}`, log };
  const bytes = fs.statSync(htmlPath).size;
  // 追加也要把右栏叫出来：从用户卡住那一步接着放。
  const state = readState();
  writeState({
    ...state,
    open: { id, from: Math.max(1, Number(spec.from) || 1), at: new Date().toISOString() },
  });
  return { ok: true, id, log, url: `${GET_PREFIX}/${id}`, bytes, from: Math.max(1, Number(spec.from) || 1) };
}

// 模型侧入口：卡里提问之后，用它把「重讲这一段」接到原卡上。
// 不新开一张卡，右栏会跳到卡住那一步接着放。
const appendTool = {
  name: 'explain_append',
  description:
    '给已有的讲题卡追加一段讲解（用户在某一步说没听懂时用）。不新开卡，' +
    'steps 里每一句都要能独立听懂，第一句先回应他的疑问。' +
    'id 用讲题卡 id（构建时返回的，如 chem-q3）；from 是他卡住的那一步（1 起），' +
    '右栏会从这一步接着放。图片卡不用传 image、矢量图卡不用传 figure，都从原卡里取。',
  parameters: {
    type: 'object',
    additionalProperties: false,
    properties: {
      id: { type: 'string', description: '讲题卡 id' },
      from: { type: 'number', description: '从第几步开始重讲（1 起），缺省 1' },
      image: { type: 'string', description: '图片路径，省略则沿用原卡' },
      steps: {
        type: 'array',
        description: '追加的讲解步骤，每步 say 是这一句要说的话',
        items: {
          type: 'object',
          additionalProperties: false,
          properties: {
            say: { type: 'string', description: '这一步要说的那句话，口语，不超过 400 字' },
            ops: {
              type: 'array',
              description: '这一步要在图上画的笔迹，可省',
              items: {
                type: 'object',
                additionalProperties: false,
                properties: {
                  op: {
                    type: 'string',
                    enum: ['circle', 'strike', 'highlight', 'box', 'underline'],
                    description: '画什么',
                  },
                  anchor: { type: 'string', description: '图上已有的文字，坐标由 OCR 算' },
                  color: { type: 'string', description: '颜色，省略用默认' },
                },
                required: ['op'],
              },
            },
          },
          required: ['say'],
        },
      },
    },
    required: ['id', 'steps'],
  },
  output: {
    schema: { type: 'object' },
    // 工具结果只给一句话：追加成功就是「右边已经接上了」，别让模型以为还要再讲一遍。
    render: (_args, value) => {
      const v = value || {};
      if (v.ok !== true) return [{ type: 'text', text: `追加失败：${v.error || '未知原因'}` }];
      return [{
        type: 'text',
        text: `已接在卡 ${v.id} 上，共 ${v.bytes} 字节，右栏会从第 ${v.from} 步接着放。`
          + '现在只需回一句「重讲好了，看右边」，不要在对话里再讲一遍。',
      }];
    },
  },
  execute: async (args) => {
    const a = args || {};
    const id = String(a.id || '').trim();
    if (!ID_RE.test(id)) return { ok: false, error: 'bad id' };
    const spec = { steps: a.steps };
    if (a.image) spec.image = String(a.image);
    // 矢量图卡：调用方给了 figure 定义就走图卡校验（不需要 image）。
    const bad = a.figure && typeof a.figure === 'object'
      ? checkSpec({ figure: a.figure, steps: a.steps })
      : checkSpec({ image: spec.image || 'inherit', steps: spec.steps });
    if (bad) return { ok: false, error: bad };
    if (a.figure && typeof a.figure === 'object') spec.figure = a.figure;
    // 矢量图卡不用传 image：appendSteps 会从原卡 spec 里取 figure 重算锚点。
    const out = appendSteps(id, { ...spec, from: a.from });
    return out;
  },
};
appendTool.handler = appendTool.execute;

// 模型侧入口：新建一张讲题卡。两种 spec 都吃——
//   图片卡：{ title, image, steps }，锚点按 OCR 词框吸附；
//   矢量图卡：{ title, figure, steps }，点和线由代码重画，能拖着转、能拖点重算。
// spec 写文件里再传路径，比在工具参数里塞一大坨几何定义省事也省 token。
const cardTool = {
  name: 'explain_card',
  description:
    '新建一张讲题卡，右栏会打开它并逐步播放。两种 spec 二选一：\n' +
    '① 图片卡 { title, image, steps }：image 是题目截图路径，板书用 anchor 写图上已有的文字，坐标由 OCR 算。\n' +
    '② 矢量图卡 { title, figure, steps }：figure 用点/线/圆/椭圆描述几何图形，板书 anchor 写点名或图形名，' +
    '转动视角、拖动点时圈会自动跟着元素走。几何题优先用这种，图永远清晰。\n' +
    'steps 每步 { say, ops? }，say 是这一句要说的话（口语，400 字内），ops 是这一步要在图上画的笔迹。\n' +
    'spec 一般先写到文件里，再把路径传进来。',
  parameters: {
    type: 'object',
    additionalProperties: false,
    properties: {
      spec_path: { type: 'string', description: 'spec JSON 的路径（工作区相对或绝对），与 spec 二选一' },
      spec: { type: 'object', description: '内联 spec 对象，与 spec_path 二选一' },
    },
  },
  output: {
    schema: { type: 'object' },
    render: (_args, value) => {
      const v = value || {};
      if (v.ok !== true) return [{ type: 'text', text: `出卡失败：${v.error || '未知原因'}` }];
      return [{
        type: 'text',
        text: `卡 ${v.id} 已生成（${v.bytes} 字节），右栏正在打开。`
          + '现在只需回一句「做好了，看右边」，不要在对话里把题再讲一遍。',
      }];
    },
  },
  execute: async (args) => {
    const a = args || {};
    let spec = a.spec;
    if (!spec && a.spec_path) {
      // 相对路径按数据根目录解析；没初始化时把 study-config 的中文说明原样带回。
      let specPath;
      try {
        specPath = path.isAbsolute(a.spec_path)
          ? a.spec_path
          : path.join(requireStudyRoot(), a.spec_path);
      } catch (error) {
        return { ok: false, error: errorText(error) };
      }
      try {
        spec = JSON.parse(fs.readFileSync(specPath, 'utf8').replace(/^\uFEFF/, ''));
      } catch (error) {
        return { ok: false, error: `读不到 spec：${String(error.message || error)}` };
      }
    }
    const bad = checkSpec(spec);
    if (bad) return { ok: false, error: bad };
    return build(spec);
  },
};
cardTool.handler = cardTool.execute;

function serveHtml(req, res, id) {
  const p = readLayout();
  if (!p) return sendJson(res, 404, { ok: false, error: 'not found' });
  const file = path.join(p.outDir, `${id}.html`);
  let body;
  try {
    body = fs.readFileSync(file);
  } catch {
    return sendJson(res, 404, { ok: false, error: 'not found' });
  }
  res.statusCode = 200;
  res.setHeader('content-type', 'text/html; charset=utf-8');
  res.setHeader('cache-control', 'no-store');
  if (req.method === 'HEAD') {
    res.end();
    return undefined;
  }
  res.end(body);
  return undefined;
}

export function apply(ctx) {
  try {
    ctx.effect(() => ctx.tools.register(appendTool), 'dsh-study-explain: explain_append tool');
  } catch (error) {
    ctx.logger?.error?.('dsh-study-explain: tool register failed', error);
  }
  try {
    ctx.effect(() => ctx.tools.register(cardTool), 'dsh-study-explain: explain_card tool');
  } catch (error) {
    ctx.logger?.error?.('dsh-study-explain: card tool register failed', error);
  }

  const latestHandler = (req, res) => {
    if (!isLoopback(req)) return sendJson(res, 403, { ok: false, error: 'loopback only' });
    if (req.method !== 'GET' && req.method !== 'HEAD') {
      return sendJson(res, 405, { ok: false, error: 'method not allowed' });
    }
    if (req.method === 'HEAD') {
      res.statusCode = 200;
      res.setHeader('content-type', 'application/json; charset=utf-8');
      res.end();
      return undefined;
    }
    return sendJson(res, 200, { ok: true, latest: scanCards(1)[0] || null });
  };

  const historyHandler = (req, res) => {
    if (!isLoopback(req)) return sendJson(res, 403, { ok: false, error: 'loopback only' });
    if (req.method !== 'GET' && req.method !== 'HEAD') {
      return sendJson(res, 405, { ok: false, error: 'method not allowed' });
    }
    if (req.method === 'HEAD') {
      res.statusCode = 200;
      res.setHeader('content-type', 'application/json; charset=utf-8');
      res.end();
      return undefined;
    }
    return sendJson(res, 200, { ok: true, limit: HISTORY_LIMIT, history: scanCards(HISTORY_LIMIT) });
  };

  const buildHandler = (req, res) => {
    if (!isLoopback(req)) return sendJson(res, 403, { ok: false, error: 'loopback only' });
    if (req.method !== 'POST') return sendJson(res, 405, { ok: false, error: 'method not allowed' });
    void readBody(req).then((raw) => {
      let spec;
      try {
        spec = JSON.parse(raw);
      } catch {
        sendJson(res, 400, { ok: false, error: 'invalid json' });
        return;
      }
      const bad = checkSpec(spec);
      if (bad) {
        sendJson(res, 400, { ok: false, error: bad });
        return;
      }
      const out = build(spec);
      sendJson(res, out.ok ? 200 : 500, out);
    });
  };

  const appendHandler = (req, res) => {
    if (!isLoopback(req)) return sendJson(res, 403, { ok: false, error: 'loopback only' });
    if (req.method !== 'POST') return sendJson(res, 405, { ok: false, error: 'method not allowed' });
    void readBody(req).then((raw) => {
      let body;
      try {
        body = JSON.parse(raw);
      } catch {
        sendJson(res, 400, { ok: false, error: 'invalid json' });
        return;
      }
      const id = body && typeof body.id === 'string' ? body.id.trim() : '';
      if (!ID_RE.test(id)) {
        sendJson(res, 400, { ok: false, error: 'bad id' });
        return;
      }
      // 两种写法都认：{id, from, steps} 直接给，或 {id, from, spec:{image|figure, steps}}。
      const spec = (body && body.spec) || { image: body && body.image, figure: body && body.figure, steps: body && body.steps };
      // 追加时图片可以不传（沿用原卡那张图），所以校验用占位符过 image 那一关。
      const bad = checkSpec(spec.figure
        ? { figure: spec.figure, steps: spec.steps }
        : { image: spec.image || 'inherit', steps: spec.steps });
      if (bad) {
        sendJson(res, 400, { ok: false, error: bad });
        return;
      }
      const out = appendSteps(id, { ...spec, from: body.from });
      sendJson(res, out.ok ? 200 : 500, out);
    });
  };

  const getHandler = (req, res) => {
    if (!isLoopback(req)) return sendJson(res, 403, { ok: false, error: 'loopback only' });
    if (req.method !== 'GET' && req.method !== 'HEAD') {
      return sendJson(res, 405, { ok: false, error: 'method not allowed' });
    }
    const url = req.url || '';
    const tail = url.slice(url.indexOf(GET_PREFIX) + GET_PREFIX.length).split('?')[0];
    // 前缀不带尾斜杠，所以真实路径到这里是 `/chem-q3`（也可能带前导斜杠与 query）。
    const id = tail.replace(/^\/+/, '');
    if (!ID_RE.test(id)) return sendJson(res, 400, { ok: false, error: 'bad id' });
    return serveHtml(req, res, id);
  };

  // 前端轮询这个：只有构建成功过（＝用户要讲这道）才带 open，前端据此把右栏打开。
  const stateHandler = (req, res) => {
    if (!isLoopback(req)) return sendJson(res, 403, { ok: false, error: 'loopback only' });
    if (req.method === 'GET' || req.method === 'HEAD') {
      if (req.method === 'HEAD') {
        res.statusCode = 200;
        res.setHeader('content-type', 'application/json; charset=utf-8');
        res.end();
        return undefined;
      }
      return sendJson(res, 200, { ok: true, state: readState() });
    }
    if (req.method !== 'POST') return sendJson(res, 405, { ok: false, error: 'method not allowed' });
    void readBody(req, 4096).then((raw) => {
      let parsed = null;
      try { parsed = JSON.parse(raw); } catch { parsed = null; }
      const state = readState();
      // 只允许清掉 open 请求（前端消费完自己关），不接受外部写入任意字段。
      if (parsed && parsed.consumed) delete state.open;
      writeState(state);
      try { sendJson(res, 200, { ok: true, state }); } catch { /* 连接已断 */ }
    });
  };

  const logHandler = (req, res) => {
    if (!isLoopback(req)) return sendJson(res, 403, { ok: false, error: 'loopback only' });
    if (req.method !== 'POST') return sendJson(res, 405, { ok: false, error: 'method not allowed' });
    void readBody(req, 4096).then((raw) => {
      let parsed = null;
      try { parsed = JSON.parse(raw); } catch { parsed = null; }
      const step = parsed && typeof parsed.step === 'string' ? parsed.step.slice(0, 80) : 'unparsed';
      const detail = parsed && parsed.detail !== null && parsed.detail !== undefined
        ? String(parsed.detail).slice(0, 400)
        : '';
      appendClientLog(`${new Date().toISOString()}\t${step}\t${detail}`);
      try { sendJson(res, 200, { ok: true }); } catch { /* 连接已断 */ }
    });
  };

  ctx.effect(
    () => ctx.webServer.register({ kind: 'exact', path: LATEST_PATH, handler: latestHandler }),
    'dsh-study-explain: latest-route',
  );
  ctx.effect(
    () => ctx.webServer.register({ kind: 'exact', path: HISTORY_PATH, handler: historyHandler }),
    'dsh-study-explain: history-route',
  );
  ctx.effect(
    () => ctx.webServer.register({ kind: 'exact', path: BUILD_PATH, handler: buildHandler }),
    'dsh-study-explain: build-route',
  );
  ctx.effect(
    () => ctx.webServer.register({ kind: 'exact', path: APPEND_PATH, handler: appendHandler }),
    'dsh-study-explain: append-route',
  );
  ctx.effect(
    () => ctx.webServer.register({ kind: 'prefix', path: GET_PREFIX, handler: getHandler }),
    'dsh-study-explain: get-route',
  );
  ctx.effect(
    () => ctx.webServer.register({ kind: 'exact', path: `${API}/log`, handler: logHandler }),
    'dsh-study-explain: log-route',
  );
  ctx.effect(
    () => ctx.webServer.register({ kind: 'exact', path: STATE_PATH, handler: stateHandler }),
    'dsh-study-explain: state-route',
  );
}
