import { promises as fs } from 'node:fs';
import path from 'node:path';
import { Readable } from 'node:stream';
import { createGunzip } from 'node:zlib';
import { studyRoot, requireStudyRoot } from '@dsh-study-kit/study-config';

export const name = 'dsh-question-bank';
export const inject = ['webServer', 'tools'];

const API = '/api/dsh-question-bank';
const LOOPBACK = new Set(['127.0.0.1', '::1', '::ffff:127.0.0.1']);

const MIME = {
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.png': 'image/png',
  '.webp': 'image/webp',
  '.gif': 'image/gif',
};

// 题库根目录：默认 <数据根目录>/题库，可用 QUESTION_BANK_DIR 覆盖。
// 数据根目录只从 study-config 拿（向导写的 config.json）；没初始化时
// requireStudyRoot() 抛中文错，由调用方（接口/工具）转成看得懂的错误，
// 模块加载期不碰文件系统，所以不会一加载就崩。
function bankRoot() {
  if (process.env.QUESTION_BANK_DIR) return path.resolve(process.env.QUESTION_BANK_DIR);
  return path.join(requireStudyRoot(), '题库');
}

function bankFile() {
  return path.join(bankRoot(), '题库.json');
}

// 图片只允许从 题库/图片 下取，且解析后必须仍在图片目录内
function imageRoot() {
  return path.join(bankRoot(), '图片');
}

function sendJson(res, status, value) {
  const body = Buffer.from(JSON.stringify(value), 'utf8');
  res.writeHead(status, {
    'content-type': 'application/json; charset=utf-8',
    'content-length': body.length,
    'cache-control': 'no-store',
  });
  res.end(body);
}

function fail(res, status, message) {
  sendJson(res, status, { error: message });
}

function isLoopback(req) {
  const addr = (req.socket && req.socket.remoteAddress) || '';
  return LOOPBACK.has(addr);
}

function query(req) {
  try {
    return new URL(req.url || '/', 'http://127.0.0.1').searchParams;
  } catch {
    return new URLSearchParams();
  }
}

// 多值参数：同 key 可重复（?学科=化学&学科=数学），也接受逗号分隔
function multi(params, key) {
  const out = [];
  for (const raw of params.getAll(key)) {
    for (const piece of String(raw).split(',')) {
      const v = piece.trim();
      if (v && v !== '全部' && v !== 'all') out.push(v);
    }
  }
  return out;
}

let cache = { mtimeMs: 0, data: null };

// ── 依赖图坐标 ────────────────────────────────────────────────
// 题库的「知识点」是题库自己的口径（如「解三角形-正余弦定理与面积」），
// 依赖图用的是单元名/步骤名（如「三角函数与解三角形」/「正余弦定理」），
// 两套命名以前各说各话。10_概念索引.json 是它们之间的桥：
// 里面每个 unit/step 都带 bank.kps，把知识点折算回图上的坐标。
// 按 mtime 缓存，重建索引后不用重启宿主。
// 没初始化（拿不到数据根目录）时返回 null：下游 coordsOf 已经按「没有索引」
// 处理（返回空坐标列表），所以这里不需要抛错。
function conceptIndexFile() {
  const root = studyRoot();
  return root ? path.join(root, '学习者画像', '10_概念索引.json') : null;
}

let idxCache = { mtimeMs: 0, byKp: null, units: [], steps: [] };

async function loadConceptIndex() {
  const file = conceptIndexFile();
  if (!file) return null;
  let stat;
  try {
    stat = await fs.stat(file);
  } catch {
    return null;
  }
  if (idxCache.byKp && idxCache.mtimeMs === stat.mtimeMs) return idxCache;
  let parsed;
  try {
    parsed = JSON.parse(await fs.readFile(file, 'utf8'));
  } catch {
    return null;
  }
  const byKp = new Map();
  const units = [];
  const steps = [];
  const push = (kp, coord) => {
    const short = String(kp).split('|').pop();
    if (!short) return;
    const list = byKp.get(short) || [];
    if (!list.some((x) => x.uid === coord.uid)) list.push(coord);
    byKp.set(short, list);
  };
  for (const u of parsed.units || []) {
    const coord = { uid: u.uid, layer: 'unit', unit: u.name, unitUid: u.uid, step: null, stepUid: null };
    units.push(coord);
    for (const kp of ((u.bank || {}).kps) || []) push(kp, coord);
  }
  for (const s of parsed.steps || []) {
    const coord = { uid: s.uid, layer: 'step', unit: s.unit, unitUid: s.unitUid, step: s.name, stepUid: s.uid };
    steps.push(coord);
    for (const kp of ((s.bank || {}).kps) || []) push(kp, coord);
  }
  idxCache = { mtimeMs: stat.mtimeMs, byKp, units, steps };
  return idxCache;
}

// 一道题可能同时挂在单元和步骤上；返回去重后的坐标列表（步骤优先）。
function coordsOf(idx, kp) {
  if (!idx || !kp) return [];
  const list = idx.byKp.get(String(kp)) || [];
  return list.slice().sort((a, b) => (a.layer === 'step' ? -1 : 1) - (b.layer === 'step' ? -1 : 1));
}

function coordLabel(c) {
  return c.layer === 'step' ? `${c.unit} / ${c.step}` : c.unit;
}

async function loadBank() {
  const file = bankFile();
  const stat = await fs.stat(file);
  if (cache.data && cache.mtimeMs === stat.mtimeMs) return cache.data;
  const raw = await fs.readFile(file, 'utf8');
  const parsed = JSON.parse(raw);
  const questions = Array.isArray(parsed.questions) ? parsed.questions : [];
  cache = { mtimeMs: stat.mtimeMs, data: { version: parsed.version || 1, updated: parsed.updated || '', questions } };
  return cache.data;
}

function summaryOf(q, idx) {
  const text = String(q['题干'] || '').replace(/\s+/g, ' ').trim();
  const images = Array.isArray(q['图片']) ? q['图片'] : [];
  const coords = coordsOf(idx, q['知识点']);
  return {
    id: q.id,
    学科: q['学科'] || '',
    年级: q['年级'] || '',
    分册: q['分册'] || '',
    章节: q['章节'] || '',
    知识点: q['知识点'] || '',
    依赖图: coords.map(coordLabel),
    题型: q['题型'] || '',
    难度: q['难度'] || '',
    答案状态: q['答案状态'] || '',
    标签: Array.isArray(q['标签']) ? q['标签'] : [],
    题干摘要: text.length > 150 ? text.slice(0, 150) + '…' : text,
    图片: images[0] || '',
    图片数: images.length,
    来源类型: (q['来源'] && q['来源']['类型']) || '',
    来源标题: (q['来源'] && q['来源']['标题']) || '',
  };
}

function matches(q, f, idx) {
  if (f.学科.length && !f.学科.includes(q['学科'] || '')) return false;
  if (f.年级.length && !f.年级.includes(q['年级'] || '')) return false;
  if (f.分册.length && !f.分册.includes(q['分册'] || '')) return false;
  if (f.题型.length && !f.题型.includes(q['题型'] || '')) return false;
  if (f.难度.length && !f.难度.includes(q['难度'] || '')) return false;
  if (f.答案状态.length && !f.答案状态.includes(q['答案状态'] || '')) return false;
  if (f.知识点.length) {
    const kp = q['知识点'] || '';
    if (!f.知识点.some((k) => kp === k || kp.includes(k))) return false;
  }
  // 按依赖图的单元名/步骤名筛题：允许部分匹配（「水溶液」能命中「水溶液中的离子平衡」）
  if (f.单元.length || f.步骤.length) {
    const coords = coordsOf(idx, q['知识点']);
    if (!coords.length) return false;
    if (f.单元.length && !coords.some((c) => f.单元.some((k) => (c.unit || '').includes(k)))) return false;
    if (f.步骤.length && !coords.some((c) => c.step && f.步骤.some((k) => c.step.includes(k)))) return false;
  }
  if (f.q) {
    const needle = f.q.toLowerCase();
    const hay = [q.id, q['题干'], q['知识点'], q['章节'], (q['标签'] || []).join(' ')]
      .join(' ')
      .toLowerCase();
    if (!hay.includes(needle)) return false;
  }
  return true;
}

function countBy(list, key) {
  const map = new Map();
  for (const q of list) {
    const v = q[key];
    if (!v) continue;
    map.set(v, (map.get(v) || 0) + 1);
  }
  return map;
}

// 年级按学段顺序、分册按教材册序、难度按由易到难，其余按出现次数降序
// 册序按人教版（2019）：必修一 → 必修二 → 必修三 → 选必一 → 选必二 → 选必三。
// 只有物理有必修第三册（静电场/恒定电流/电路/电磁感应初步），化学数学没有这册，缺册不影响排序。
const GRADE_ORDER = ['高一', '高二', '高三'];
const BOOK_ORDER = ['必修第一册', '必修第二册', '必修第三册', '选择性必修第一册', '选择性必修第二册', '选择性必修第三册'];
const DIFF_ORDER = ['基础', '较易', '中等', '较难', '压轴', '竞赛'];

function orderedKeys(map, preferred) {
  const keys = Array.from(map.keys());
  if (preferred) {
    const known = preferred.filter((k) => map.has(k));
    const rest = keys.filter((k) => !preferred.includes(k)).sort((a, b) => map.get(b) - map.get(a));
    return known.concat(rest);
  }
  return keys.sort((a, b) => (map.get(b) - map.get(a)) || a.localeCompare(b, 'zh'));
}

// ── bank_search：给学习流用的真工具 ────────────────────────────────
// 为什么要有它：prompt 里写「先去题库查」是软的，模型照样会顺嘴编题。
// 有了工具，「查过没查过」就变成一次可观测的调用；查不到会明确回 0，
// 模型没有「反正我能编」的退路。查询口径与 题库工具.py 的 random/find 对齐。
const BANK_TOOL = {
  name: 'bank_search',
  description:
    '查本地题库（库里有哪些学科以查询结果为准，没导入的学科查不到）。' +
    '出题、自检、练习、复习抽题之前必须先调它，不要凭记忆编题。' +
    'action=random 按条件随机抽（默认，最常用）；find 按关键词模糊找；show 取一道题的完整内容。' +
    '筛题两种口径：知识点（题库自己的说法，如「氧化还原-氧化还原反应与电子转移」）或' +
    '单元/步骤（依赖图上的名字，如「水溶液中的离子平衡」「离子浓度大小比较」）——讲题时用后者，' +
    '跟画像、错点、证据同一套命名，不会对不上号。' +
    '返回题干全文、答案（如有）、知识点、依赖图坐标、来源、图片相对路径；抽不到会明确回 0 条并告诉你库里有哪些学科。',
  parameters: {
    type: 'object',
    additionalProperties: false,
    properties: {
      action: {
        type: 'string',
        enum: ['random', 'find', 'show'],
        description: 'random=按条件随机抽几道（默认）；find=按关键词找；show=取一道完整题目',
      },
      学科: { type: 'string', description: '学科名，如 数学 / 化学 / 物理 / 生物；库里没有的学科查不到' },
      知识点: { type: 'string', description: '知识点关键词，模糊匹配，如「氧化还原」「导数」' },
      单元: { type: 'string', description: '依赖图的单元名（08_依赖图），模糊匹配，如「水溶液」「化学反应速率与化学平衡」。与「知识点」二选一，这个口径和画像/依赖图一致' },
      步骤: { type: 'string', description: '依赖图的步骤名，模糊匹配，如「离子浓度大小比较」「正余弦定理」' },
      年级: { type: 'string', description: '高一 / 高二 / 高三' },
      分册: { type: 'string', description: '如「必修第一册」「选择性必修第二册」' },
      难度: { type: 'string', description: '基础 / 较易 / 中等 / 较难 / 压轴' },
      关键词: { type: 'string', description: 'find 用：在题干/知识点/章节/标签里搜这个词' },
      id: { type: 'string', description: 'show 用：题目 ID，如 Q0590' },
      有答案: { type: 'boolean', description: '只要带标准答案的题，默认 true' },
      n: { type: 'number', description: 'random 抽几道，默认 3，最多 10' },
    },
  },
  output: {
    schema: { type: 'object' },
    render: (_args, value) => {
      if (!value || value.ok !== true) {
        return [{ type: 'text', text: String((value && value.error) || '题库查询失败') }];
      }
      return [{ type: 'text', text: value.text }];
    },
  },
  execute: async (args) => {
    const a = args || {};
    const action = String(a.action || 'random').trim();
    let bank;
    try {
      bank = await loadBank();
    } catch (error) {
      if (error && error.code === 'ENOENT') {
        return { ok: false, error: `题库文件不存在：${bankFile()}` };
      }
      return { ok: false, error: `读题库失败：${(error && error.message) || error}` };
    }
    const all = bank.questions || [];
    const idx = await loadConceptIndex();

    if (action === 'show') {
      const id = String(a.id || '').trim();
      if (!id) return { ok: false, error: 'show 需要 id' };
      const q = all.find((x) => x.id === id);
      if (!q) return { ok: false, error: `没有这道题：${id}` };
      return { ok: true, count: 1, text: formatFull(q, idx), items: [q] };
    }

    const filter = {
      学科: a.学科 ? [String(a.学科).trim()] : [],
      年级: a.年级 ? [String(a.年级).trim()] : [],
      分册: a.分册 ? [String(a.分册).trim()] : [],
      题型: [],
      难度: a.难度 ? [String(a.难度).trim()] : [],
      答案状态: a.有答案 === false ? [] : ['有答案'],
      知识点: a.知识点 ? [String(a.知识点).trim()] : [],
      单元: a.单元 ? [String(a.单元).trim()] : [],
      步骤: a.步骤 ? [String(a.步骤).trim()] : [],
      q: a.关键词 ? String(a.关键词).trim() : '',
    };

    let hit = all.filter((q) => matches(q, filter, idx));

    // 抽不到就放宽：去掉答案限制、再把知识点降级成正文关键词。
    // 目的是让模型拿到「近似题」而不是「0 条 → 我自己编」。
    let relaxed = '';
    if (!hit.length && filter.答案状态.length) {
      filter.答案状态 = [];
      hit = all.filter((q) => matches(q, filter, idx));
      if (hit.length) relaxed = '放宽了「只要有答案的题」';
    }
    // 单元/步骤是按索引折算的，图上没有对应坐标的知识点永远筛不到；
    // 这时退回题库原生的知识点名去模糊撞，总比回 0 条好。
    if (!hit.length && (filter.单元.length || filter.步骤.length)) {
      const kw = filter.单元[0] || filter.步骤[0];
      filter.单元 = [];
      filter.步骤 = [];
      filter.知识点 = [kw];
      hit = all.filter((q) => matches(q, filter, idx));
      if (hit.length) relaxed = `依赖图里没有「${kw}」这个坐标的题，退回按题库知识点模糊匹配`;
    }
    if (!hit.length && filter.知识点.length) {
      const kw = filter.知识点[0];
      filter.知识点 = [];
      filter.q = kw;
      hit = all.filter((q) => matches(q, filter, idx));
      if (hit.length) relaxed = `知识点「${kw}」没有精确命中，改成全文搜这个词`;
    }

    if (!hit.length) {
      const avail = Array.from(new Set(all.map((q) => q['学科']))).join('/');
      return {
        ok: true,
        count: 0,
        text:
          `题库里没有符合条件的题（条件：${describeFilter(a)}）。\n` +
          `库里现有学科：${avail || '（空）'}。这几个学科之外的题库里没有。\n` +
          '换一个更宽的知识点再查一次；确实没有就明说「题库里没有这类的，这道是我写的」，不要冒充真题。',
        items: [],
      };
    }

    let picked;
    if (action === 'find') {
      picked = hit.slice(0, Math.min(Number(a.n) || 5, 10));
    } else {
      const n = Math.min(Math.max(Number(a.n) || 3, 1), 10);
      picked = shuffle(hit).slice(0, n);
    }

    const head = [`命中 ${hit.length} 道，给出 ${picked.length} 道。`];
    if (relaxed) head.push(`（${relaxed}）`);
    return {
      ok: true,
      count: picked.length,
      matched: hit.length,
      text: head.join('') + '\n\n' + picked.map((q) => formatFull(q, idx)).join('\n\n---\n\n'),
      items: picked,
    };
  },
};
BANK_TOOL.handler = BANK_TOOL.execute;

function shuffle(list) {
  const out = list.slice();
  for (let i = out.length - 1; i > 0; i -= 1) {
    const j = Math.floor(Math.random() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

function describeFilter(a) {
  const bits = [];
  for (const k of ['学科', '年级', '分册', '难度', '单元', '步骤', '知识点', '关键词']) {
    if (a[k]) bits.push(`${k}=${a[k]}`);
  }
  return bits.join(' ') || '无';
}

// 给模型看的题面：题干全文 + 答案 + 图片相对路径（不是 150 字摘要，
// 摘要没法拿来出题；这里的 token 花得值）。
function formatFull(q, idx) {
  const lines = [];
  lines.push(`【${q.id}】${q['学科'] || ''} · ${q['年级'] || ''} · ${q['分册'] || ''} · ${q['章节'] || ''}`);
  lines.push(`知识点：${q['知识点'] || '-'} ｜ 题型：${q['题型'] || '-'} ｜ 难度：${q['难度'] || '-'}`);
  // 依赖图坐标：让模型出题/讲题时直接拿到图上的单元与步骤名，
  // 不必自己把题库知识点翻译成依赖图的叫法（以前两套命名就是这么错开的）。
  const coords = coordsOf(idx, q['知识点']);
  if (coords.length) {
    lines.push(`依赖图：${coords.map(coordLabel).join('；')}`);
  } else {
    lines.push('依赖图：（题库这个知识点在图上没有对应单元/步骤）');
  }
  const src = q['来源'] || {};
  if (src['标题']) lines.push(`来源：${src['标题']}`);
  lines.push('');
  lines.push(String(q['题干'] || '').trim());
  const images = Array.isArray(q['图片']) ? q['图片'] : [];
  if (images.length) {
    lines.push('');
    lines.push('图片（可直接当 Markdown 渲染）：');
    for (const rel of images) lines.push('  ' + path.join(bankRoot(), rel));
  }
  lines.push('');
  const ans = String(q['标准答案'] || '').trim();
  if (ans) {
    lines.push(`标准答案：${ans.replace(/\n/g, '\n')}`);
    if (q['解析']) lines.push(`解析：${String(q['解析']).trim()}`);
  } else {
    lines.push('标准答案：（题库里没有，回答时要说这题没答案）');
  }
  return lines.join('\n');
}

// ── 下载默认题库 ──────────────────────────────────────────────
// 装完是空题库：给一个「下载默认题库」按钮，从发布页拉一份 tar.gz 解到题库根目录。
// DSH_DEFAULT_BANK_URL 优先，没设才用这个；发自己的包时把它改成你的 release 附件直链。
const DEFAULT_BANK_URL =
  'https://github.com/02liveforyt/dsh-study-flow/releases/download/v0.1.0/dsh-study-flow-default-bank.tar.gz';
const MAX_FILES = 200000;
const MAX_TOTAL_BYTES = 4 * 1024 * 1024 * 1024;
const MAX_FILE_BYTES = 1024 * 1024 * 1024;
const DOWNLOAD_TIMEOUT_MS = 30 * 60 * 1000;

function defaultBankUrl() {
  return String(process.env.DSH_DEFAULT_BANK_URL || DEFAULT_BANK_URL || '').trim();
}

function readJsonBody(req, limit = 64 * 1024) {
  return new Promise((resolve) => {
    let data = '';
    req.on('data', (chunk) => {
      data += chunk;
      if (data.length > limit) data = data.slice(0, limit);
    });
    req.on('end', () => {
      try {
        resolve(data ? JSON.parse(data) : {});
      } catch {
        resolve({});
      }
    });
    req.on('error', () => resolve({}));
  });
}

// tar 头里的数字：八进制文本，超过 8GB 的文件用 base-256（最高位为 1）
function tarNumber(field) {
  if (field[0] & 0x80) {
    let value = 0;
    for (let i = 1; i < field.length; i++) value = value * 256 + field[i];
    return value;
  }
  const text = field.toString('latin1').replace(/\0.*$/, '').trim();
  return text ? parseInt(text, 8) || 0 : 0;
}

function tarText(field) {
  const end = field.indexOf(0);
  return field.toString('utf8', 0, end === -1 ? field.length : end);
}

// pax 扩展头：<长度> <key>=<value>\n，长度是字节数且含自身和换行，
// 所以必须按字节切——路径里有中文时按字符切会错位
function parsePax(buf) {
  const out = {};
  let pos = 0;
  while (pos < buf.length) {
    const space = buf.indexOf(0x20, pos);
    if (space === -1) break;
    const len = parseInt(buf.toString('latin1', pos, space), 10);
    if (!Number.isFinite(len) || len <= 0 || pos + len > buf.length) break;
    const record = buf.toString('utf8', space + 1, pos + len - 1);
    const eq = record.indexOf('=');
    if (eq > 0) out[record.slice(0, eq)] = record.slice(eq + 1);
    pos += len;
  }
  return out;
}

// 按需拉流：包里单文件可能上百 MB，别整个读进内存
function createByteReader(source) {
  const iterator = source[Symbol.asyncIterator]();
  let buf = Buffer.alloc(0);
  let ended = false;
  const fill = async () => {
    if (ended) return;
    const next = await iterator.next();
    if (next.done) {
      ended = true;
      return;
    }
    buf = buf.length ? Buffer.concat([buf, next.value]) : Buffer.from(next.value);
  };
  return {
    async take(n) {
      while (buf.length < n) {
        await fill();
        if (ended && buf.length < n) return null;
      }
      const out = buf.subarray(0, n);
      buf = buf.subarray(n);
      return out;
    },
    async pump(n, handle) {
      let left = n;
      while (left > 0) {
        if (buf.length === 0) {
          await fill();
          if (ended && buf.length === 0) throw new Error('压缩包提前结束');
        }
        const piece = buf.subarray(0, Math.min(left, buf.length));
        buf = buf.subarray(piece.length);
        left -= piece.length;
        await handle.write(piece);
      }
    },
    async skip(n) {
      let left = n;
      while (left > 0) {
        if (buf.length === 0) {
          await fill();
          if (ended && buf.length === 0) throw new Error('压缩包提前结束');
        }
        const step = Math.min(left, buf.length);
        buf = buf.subarray(step);
        left -= step;
      }
    },
  };
}

// 条目名 → 题库根目录里的绝对路径；解不出去（绝对路径、盘符、..）就返回 null
function resolveEntry(root, entryName) {
  let rel = String(entryName || '').replace(/\\/g, '/').trim();
  if (rel.startsWith('题库/')) rel = rel.slice('题库/'.length); // 允许包里多套一层题库/
  if (path.isAbsolute(rel) || /^[A-Za-z]:/.test(rel)) return null;
  const segments = rel.split('/').filter((s) => s && s !== '.');
  if (!segments.length || segments.some((s) => s === '..')) return null;
  const target = path.resolve(root, ...segments);
  if (target !== root && !target.startsWith(root + path.sep)) return null;
  return target;
}

export async function extractTarGz(source, destRoot) {
  const root = path.resolve(destRoot);
  const reader = createByteReader(source);
  const out = { files: 0, bytes: 0, skipped: 0 };
  let paxPath = '';
  let longName = '';
  let zeroBlocks = 0;

  for (;;) {
    const header = await reader.take(512);
    if (!header) break;
    if (header.every((b) => b === 0)) {
      if (++zeroBlocks >= 2) break;
      continue;
    }
    zeroBlocks = 0;

    const size = tarNumber(header.subarray(124, 136));
    const flag = header[156] === 0 ? '0' : String.fromCharCode(header[156]);
    const pad = (512 - (size % 512)) % 512;

    if (flag === 'x' || flag === 'g') {
      const body = size > 0 ? await reader.take(size) : null;
      if (flag === 'x' && body) paxPath = parsePax(body).path || '';
      if (pad) await reader.skip(pad);
      continue;
    }
    if (flag === 'L' || flag === 'K') {
      const body = size > 0 ? await reader.take(size) : null;
      if (flag === 'L' && body) longName = body.toString('utf8').replace(/\0.*$/, '');
      if (pad) await reader.skip(pad);
      continue;
    }

    let name = tarText(header.subarray(0, 100));
    const prefix = tarText(header.subarray(345, 500));
    if (prefix) name = `${prefix}/${name}`;
    const entryName = paxPath || longName || name;
    paxPath = '';
    longName = '';

    if (flag === '5') {
      const target = resolveEntry(root, entryName);
      if (target) await fs.mkdir(target, { recursive: true });
      else out.skipped++;
      if (size) await reader.skip(size);
      if (pad) await reader.skip(pad);
      continue;
    }
    // 软硬链接、设备文件、fifo 一律不落地：链接能指到题库目录外面去
    if (flag !== '0') {
      out.skipped++;
      if (size) await reader.skip(size);
      if (pad) await reader.skip(pad);
      continue;
    }

    if (size > MAX_FILE_BYTES) throw new Error(`包里有超过 ${MAX_FILE_BYTES} 字节的单文件：${entryName}`);
    const target = resolveEntry(root, entryName);
    if (!target) {
      out.skipped++;
      if (size) await reader.skip(size);
      if (pad) await reader.skip(pad);
      continue;
    }
    await fs.mkdir(path.dirname(target), { recursive: true });
    const handle = await fs.open(target, 'w');
    try {
      if (size) await reader.pump(size, handle);
    } finally {
      await handle.close();
    }
    if (pad) await reader.skip(pad);
    out.files++;
    out.bytes += size;
    if (out.files > MAX_FILES) throw new Error(`包里的文件数超过 ${MAX_FILES}`);
    if (out.bytes > MAX_TOTAL_BYTES) throw new Error(`包解出来超过 ${MAX_TOTAL_BYTES} 字节`);
  }
  return out;
}

export function apply(ctx) {
  try {
    ctx.effect(() => ctx.tools.register(BANK_TOOL), 'dsh-question-bank: bank_search tool');
  } catch (error) {
    ctx.logger?.error?.('dsh-question-bank: register failed', error);
  }

  const listRoute = {
    kind: 'exact',
    path: API + '/list',
    handler: async (req, res) => {
      if (!isLoopback(req)) return fail(res, 403, 'loopback only');
      try {
        const params = query(req);
        const bank = await loadBank();
        const idx = await loadConceptIndex();
        const filter = {
          学科: multi(params, '学科'),
          年级: multi(params, '年级'),
          分册: multi(params, '分册'),
          知识点: multi(params, '知识点'),
          单元: multi(params, '单元'),
          步骤: multi(params, '步骤'),
          题型: multi(params, '题型'),
          难度: multi(params, '难度'),
          答案状态: multi(params, '答案状态'),
          q: (params.get('q') || '').trim(),
        };
        const hit = bank.questions.filter((q) => matches(q, filter, idx));
        const offset = Math.max(0, Number.parseInt(params.get('offset') || '0', 10) || 0);
        const limitRaw = Number.parseInt(params.get('limit') || '60', 10);
        const limit = Number.isFinite(limitRaw) && limitRaw > 0 ? Math.min(limitRaw, 200) : 60;
        return sendJson(res, 200, {
          ok: true,
          total: bank.questions.length,
          matched: hit.length,
          offset,
          limit,
          items: hit.slice(offset, offset + limit).map((q) => summaryOf(q, idx)),
        });
      } catch (error) {
        if (error && error.code === 'ENOENT') return fail(res, 404, '题库.json not found: ' + bankFile());
        return fail(res, 500, String(error && error.message ? error.message : error));
      }
    },
  };

  const statsRoute = {
    kind: 'exact',
    path: API + '/stats',
    handler: async (req, res) => {
      if (!isLoopback(req)) return fail(res, 403, 'loopback only');
      try {
        const bank = await loadBank();
        const all = bank.questions;
        // 学科是根选择：带了学科就只统计该学科的题，后面所有 facet 跟着收缩
        const rootPicked = multi(query(req), '学科');
        const scope = rootPicked.length ? rootPicked[0] : '';
        const qs = scope ? all.filter((q) => (q['学科'] || '') === scope) : all;
        const facetOf = (list, key, preferred) => {
          const map = countBy(list, key);
          return orderedKeys(map, preferred).map((k) => ({ value: k, count: map.get(k) }));
        };
        const facet = (key, preferred) => facetOf(qs, key, preferred);
        const answers = countBy(qs, '答案状态');
        const withImage = qs.filter((q) => Array.isArray(q['图片']) && q['图片'].length).length;
        // 知识点按学科 + 分册归类：{ 化学: { 必修第一册: [{value,count}], ... }, ... }
        const topicTree = {};
        for (const q of qs) {
          const subject = q['学科'] || '';
          const book = q['分册'] || '';
          const kp = q['知识点'] || '';
          if (!subject || !kp) continue;
          const byBook = (topicTree[subject] = topicTree[subject] || {});
          const bucket = (byBook[book] = byBook[book] || new Map());
          bucket.set(kp, (bucket.get(kp) || 0) + 1);
        }
        const topics = {};
        for (const subject of Object.keys(topicTree)) {
          const byBook = topicTree[subject];
          const books = [];
          const keys = Object.keys(byBook);
          const ordered = BOOK_ORDER.filter((b) => byBook[b]).concat(
            keys.filter((b) => !BOOK_ORDER.includes(b)).sort((a, b) => a.localeCompare(b, 'zh')),
          );
          for (const book of ordered) {
            const map = byBook[book];
            const list = orderedKeys(map).map((k) => ({ value: k, count: map.get(k) }));
            books.push({ book, count: list.reduce((n, x) => n + x.count, 0), topics: list });
          }
          topics[subject] = books;
        }
        return sendJson(res, 200, {
          ok: true,
          total: qs.length,
          scope,
          grandTotal: all.length,
          updated: bank.updated || '',
          withImage,
          有答案: answers.get('有答案') || 0,
          待补: answers.get('待补') || 0,
          学科: facetOf(all, '学科'),
          年级: facet('年级', GRADE_ORDER),
          分册: facet('分册', BOOK_ORDER),
          题型: facet('题型'),
          难度: facet('难度', DIFF_ORDER),
          知识点: facet('知识点'),
          知识点树: topics,
          章节: facet('章节'),
        });
      } catch (error) {
        if (error && error.code === 'ENOENT') return fail(res, 404, '题库.json not found: ' + bankFile());
        return fail(res, 500, String(error && error.message ? error.message : error));
      }
    },
  };

  const itemRoute = {
    kind: 'exact',
    path: API + '/item',
    handler: async (req, res) => {
      if (!isLoopback(req)) return fail(res, 403, 'loopback only');
      try {
        const id = (query(req).get('id') || '').trim();
        if (!id) return fail(res, 400, 'need id');
        const bank = await loadBank();
        const q = bank.questions.find((x) => x.id === id);
        if (!q) return fail(res, 404, 'no such question: ' + id);
        return sendJson(res, 200, { ok: true, item: q });
      } catch (error) {
        if (error && error.code === 'ENOENT') return fail(res, 404, '题库.json not found: ' + bankFile());
        return fail(res, 500, String(error && error.message ? error.message : error));
      }
    },
  };

  // 原图/缩略图：?path=图片/Q0001/1.jpg（相对题库根），解析后必须落在 图片 目录内
  const imageRoute = {
    kind: 'prefix',
    path: API + '/image',
    handler: async (req, res) => {
      if (!isLoopback(req)) return fail(res, 403, 'loopback only');
      const rel = (query(req).get('path') || '').trim();
      if (!rel) return fail(res, 400, 'need path');
      try {
        // 根目录解析放进 try：没初始化时 bankRoot() 抛中文错，这里能接住回给前端，
        // 而不是让 handler 抛出去把请求挂掉。
        const root = path.resolve(imageRoot());
        const target = path.resolve(bankRoot(), rel);
        const inside = target === root || target.startsWith(root + path.sep);
        if (!inside) return fail(res, 403, 'outside image root');
        const stat = await fs.stat(target);
        if (!stat.isFile()) return fail(res, 404, 'not a file');
        const ext = path.extname(target).toLowerCase();
        res.writeHead(200, {
          'content-type': MIME[ext] || 'application/octet-stream',
          'content-length': stat.size,
          'cache-control': 'no-cache',
        });
        const handle = await fs.open(target, 'r');
        try {
          await handle.readFile().then((buf) => res.end(buf));
        } finally {
          await handle.close();
        }
        return undefined;
      } catch (error) {
        if (error && error.code === 'ENOENT') return fail(res, 404, 'image not found');
        return fail(res, 500, String(error && error.message ? error.message : error));
      }
    },
  };

  // 下载默认题库：包里必须有 题库.json，解完才算装上；已有的题库要前端确认过才覆盖
  const defaultBankRoute = {
    kind: 'exact',
    path: API + '/default-bank',
    handler: async (req, res) => {
      if (!isLoopback(req)) return fail(res, 403, 'loopback only');
      if (req.method !== 'POST') return fail(res, 405, 'method not allowed');

      const url = defaultBankUrl();
      if (!url) {
        return fail(res, 400, '还没配置默认题库地址：把发布页上 tar.gz 的地址填进 DSH_DEFAULT_BANK_URL（或 index.js 里的 DEFAULT_BANK_URL）。');
      }
      let target;
      try {
        target = new URL(url);
      } catch {
        return fail(res, 400, `默认题库地址不是合法 URL：${url}`);
      }
      if (target.protocol !== 'http:' && target.protocol !== 'https:') {
        return fail(res, 400, '默认题库地址只支持 http/https');
      }

      let root;
      try {
        root = bankRoot();
      } catch (error) {
        return fail(res, 400, String((error && error.message) || error));
      }
      const bankJson = path.join(root, '题库.json');
      let exists = true;
      try {
        await fs.stat(bankJson);
      } catch {
        exists = false;
      }
      const body = await readJsonBody(req);
      if (exists && body['覆盖'] !== true) {
        return sendJson(res, 409, { error: '题库里已经有 题库.json，要覆盖就再确认一次。', 需要覆盖: true });
      }

      try {
        const response = await fetch(target, { redirect: 'follow', signal: AbortSignal.timeout(DOWNLOAD_TIMEOUT_MS) });
        if (!response.ok || !response.body) return fail(res, 502, `下载失败：HTTP ${response.status}`);
        await fs.mkdir(root, { recursive: true });
        const out = await extractTarGz(Readable.fromWeb(response.body).pipe(createGunzip()), root);
        try {
          await fs.stat(bankJson);
        } catch {
          return fail(res, 500, '包里没有 题库.json，题库没装上。');
        }
        cache = { mtimeMs: 0, data: null };
        return sendJson(res, 200, { ok: true, 目录: root, 文件数: out.files, 字节数: out.bytes, 跳过: out.skipped });
      } catch (error) {
        const message = String((error && error.message) || error);
        return fail(res, 500, `下载或解压失败：${message}（已经解出来的文件可能留在题库目录里，可以删掉重试）`);
      }
    },
  };

  ctx.effect(() => ctx.webServer.register(listRoute), 'question-bank-list');
  ctx.effect(() => ctx.webServer.register(statsRoute), 'question-bank-stats');
  ctx.effect(() => ctx.webServer.register(itemRoute), 'question-bank-item');
  ctx.effect(() => ctx.webServer.register(imageRoute), 'question-bank-image');
  ctx.effect(() => ctx.webServer.register(defaultBankRoute), 'question-bank-default-bank');
}

