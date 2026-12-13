// 概念依赖图面板（宿主侧）：读写数据根目录下的依赖图 JSON、概念索引与英语错题统计。
//
// 根目录从 study-config 拿（向导写的 config.json），这里不写死任何路径；
// 没初始化时各接口返回空结果 / 中文错误，绝不在加载期崩。
// 数据根目录下的相对路径：
//   学习者画像/08_依赖图.json      —— 图本身，可读可写
//   学习者画像/10_概念索引.json    —— 只读（派生数据）
//   英语错题统计 MD                —— 只读，每次请求直接解析；路径是扫出来的，不写死

import { promises as fs } from 'node:fs';
import path from 'node:path';
import { requireStudyRoot } from '@dsh-study-kit/study-config';

export const name = 'dsh-study-graph';
export const inject = ['webServer'];

const API = '/api/dsh-study-graph';
const LOOPBACK = new Set(['127.0.0.1', '::1', '::ffff:127.0.0.1']);
const MAX_BODY_BYTES = 2 * 1024 * 1024;

// 数据根目录下的相对路径（顺序即目录层级）。
const GRAPH_REL = ['学习者画像', '08_依赖图.json'];
// 题库 / 易错点 / 证据 挂在哪些格子上：唯一真源是 10_概念索引.json。
// 这里只读它，绝不回写 08_依赖图.json —— 索引是派生数据，重跑
// _agent/scratch/build_concept_index.py 就会重建，混进图文件会互相打架。
const CONCEPT_INDEX_REL = ['学习者画像', '10_概念索引.json'];
// 英语错题统计 MD 由用户自己维护，路径不写死：先找 英语/错误统计/，再找 英语/易错点/。
const ENGLISH_DIRS = [['英语', '错误统计'], ['英语', '易错点']];

async function findEnglishStats(root) {
  for (const parts of ENGLISH_DIRS) {
    const dir = path.join(root, ...parts);
    let names;
    try {
      names = await fs.readdir(dir);
    } catch {
      continue;
    }
    const mds = names.filter((n) => /\.md$/i.test(n));
    if (!mds.length) continue;
    // 一个目录里有好几份时，优先挑名字里带「统计/错题/错因」的
    const rank = (n) => (/统计/.test(n) ? 0 : /错题|错因/.test(n) ? 1 : 2);
    const pick = [...mds].sort((a, b) => rank(a) - rank(b) || a.localeCompare(b))[0];
    return { file: path.join(dir, pick), rel: [...parts, pick].join('/') };
  }
  return null;
}

// 根目录只在请求进来时解析：没初始化就抛带中文说明的错，由各路由自己决定
// 返回空结果还是报错。
function dataFile(parts) {
  return path.join(requireStudyRoot(), ...parts);
}

function notInitialized(error) {
  return {
    error: 'not-initialized',
    message: String((error && error.message) || error),
  };
}

let covCache = { mtimeMs: 0, value: null };

// 导出给离线渲染测试用：把索引算成「每个图节点挂了多少题/易错点/证据」。
export function buildCoverage(idx) {
  const units = {};
  const byUid = {};
  const ensure = (id) => {
    if (!units[id]) units[id] = { bankN: 0, e04: 0, evidence: 0, steps: [] };
    return units[id];
  };
  for (const u of idx.units || []) {
    if (!u || typeof u.id !== 'string') continue;
    const rec = ensure(u.id);
    rec.uid = u.uid;
    rec.name = u.name || '';
    rec.subject = u.subject || '';
    rec.bankN = (u.coverage && u.coverage.bankN) || (u.bank && u.bank.n) || 0;
    rec.e04 = (u.coverage && u.coverage.e04) || 0;
    rec.evidence = (u.coverage && u.coverage.evidence) || 0;
    byUid[u.uid] = u.id;
  }
  const stepRows = new Map();
  for (const s of idx.steps || []) {
    if (!s || typeof s.uid !== 'string') continue;
    stepRows.set(s.uid, {
      uid: s.uid, name: s.name || '', seq: s.seq || 0,
      bankN: (s.bank && s.bank.n) || 0, e04: 0, evidence: 0,
      unitId: byUid[s.unitUid] || '',
    });
  }
  // 易错点：索引里 unit.coverage.e04 已经是「挂到本单元的 unit/chapter 级 + 挂到本单元步骤的 step 级」合计，
  // 所以不能再自己加一遍。步骤上的 e04 只作为「其中挂到步骤的」子集展示，不参与合计。
  for (const rec of Object.values(units)) rec.e04OnSteps = 0;
  for (const r of idx.e04Rows || []) {
    const t = r && r.target;
    if (!t || t.layer !== 'step' || !t.uid) continue;
    const row = stepRows.get(t.uid);
    if (row) row.e04 += 1;
  }
  for (const row of stepRows.values()) {
    if (!row.unitId || !units[row.unitId]) continue;
    units[row.unitId].e04OnSteps += row.e04;
  }
  // 证据：一条证据可能同时挂单元和步骤，按 uid 分别累加（必须先累加再汇总到单元，
  // 否则 evidenceOnSteps 恒为 0 —— 这个顺序错过一次）
  for (const e of idx.evidence || []) {
    for (const s of e.step || []) {
      const row = stepRows.get(s.uid);
      if (row) row.evidence += 1;
    }
  }
  // 证据：unit.coverage.evidence 是「带单元坐标的证据条数」；步骤坐标是另一套，
  // 同一条证据的步骤可能落在别的单元，所以步骤上的证据只能当子集看，
  // 不能跟单元合计比大小。
  for (const rec of Object.values(units)) rec.evidenceOnSteps = 0;
  for (const row of stepRows.values()) {
    if (!row.unitId || !units[row.unitId]) continue;
    units[row.unitId].evidenceOnSteps += row.evidence;
  }
  for (const row of stepRows.values()) {
    if (!row.unitId || !units[row.unitId]) continue;
    units[row.unitId].steps.push({
      uid: row.uid, name: row.name, seq: row.seq,
      bankN: row.bankN, e04: row.e04, evidence: row.evidence,
    });
  }
  for (const rec of Object.values(units)) rec.steps.sort((a, b) => a.seq - b.seq);
  return {
    ok: true,
    updated: idx.updated || '',
    counts: idx.counts || {},
    coverage: idx.coverage || {},
    units,
  };
}

async function loadCoverage() {
  let file;
  try {
    file = dataFile(CONCEPT_INDEX_REL);
  } catch (error) {
    return { ok: false, ...notInitialized(error) };
  }
  let st;
  try {
    st = await fs.stat(file);
  } catch (error) {
    if (error && error.code === 'ENOENT') return { ok: false, error: 'missing-index' };
    throw error;
  }
  if (covCache.value && covCache.mtimeMs === st.mtimeMs) return covCache.value;
  const raw = await fs.readFile(file, 'utf8');
  const value = buildCoverage(JSON.parse(raw));
  covCache = { mtimeMs: st.mtimeMs, value };
  return value;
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

async function readJsonBody(req, limit) {
  const chunks = [];
  let total = 0;
  for await (const chunk of req) {
    total += chunk.length;
    if (total > limit) {
      const err = new Error('body too large');
      err.status = 413;
      throw err;
    }
    chunks.push(chunk);
  }
  return JSON.parse(Buffer.concat(chunks).toString('utf8'));
}

function createQueue() {
  let tail = Promise.resolve();
  return (task) => {
    const run = tail.then(task, task);
    tail = run.catch(() => {});
    return run;
  };
}

const enqueue = createQueue();

async function writeGraph(data) {
  const file = dataFile(GRAPH_REL);
  await fs.mkdir(path.dirname(file), { recursive: true });
  const tmp = file + '.tmp';
  const body = JSON.stringify(data, null, 2) + '\n';
  const handle = await fs.open(tmp, 'w');
  try {
    await handle.writeFile(body, 'utf8');
    await handle.sync();
  } finally {
    await handle.close();
  }
  await fs.rename(tmp, file);
}

const DEFAULT_STATUS_LEGEND = {
  '★': '强项',
  '✔': '稳',
  '△': '不稳',
  '生': '生疏（当年会，久不用忘了）',
  '欠': '欠账（当年没听懂）',
  '○': '在学',
  '—': '未学',
  '?': '未标注',
};
const DEFAULT_ROUND_LEGEND = {
  '1': '初学（第一次系统学）',
  '2': '专题（加深 / 一轮按专题过）',
  '3': '套卷（二轮三轮，整卷训练）',
  '—': '未到',
};
const STATUS_ORDER = ['★', '✔', '△', '生', '欠', '○', '—', '?'];
// 学科顺序 / 课外科目不写死：图文件自带 subjectOrder / extraSubjects，
// 没带就退回空表，由客户端按节点里出现的学科排。
const SUBJECT_ORDER = [];
const EXTRA_SUBJECTS = [];

function normalizeGraph(value) {
  if (!value || typeof value !== 'object') {
    return {
      version: 4, title: '概念依赖图', nodes: [], edges: [],
      statusLegend: DEFAULT_STATUS_LEGEND, roundLegend: DEFAULT_ROUND_LEGEND, statusOrder: STATUS_ORDER,
      subjectOrder: SUBJECT_ORDER, extraSubjects: EXTRA_SUBJECTS,
    };
  }
  const nodes = Array.isArray(value.nodes)
    ? value.nodes.filter((n) => n && typeof n.id === 'string').map((n) => ({
        ...n,
        status: typeof n.status === 'string' && n.status ? n.status : '?',
        round: typeof n.round === 'string' && n.round ? n.round : '—',
      }))
    : [];
  const ids = new Set(nodes.map((n) => n.id));
  const edges = Array.isArray(value.edges)
    ? value.edges.filter((e) => e && ids.has(e.from) && ids.has(e.to))
    : [];
  return {
    version: value.version || 4,
    title: value.title || '概念依赖图',
    updated: value.updated || new Date().toISOString().slice(0, 10),
    note: value.note || '',
    // v5 起的结构定义（节点宽度、行高、边种类说明）：原样透传，
    // 漏了它客户端保存一次就丢，下次打开节点尺寸与图例全回默认。
    layout: value.layout && typeof value.layout === 'object' ? value.layout : undefined,
    edgeKinds: value.edgeKinds && typeof value.edgeKinds === 'object' ? value.edgeKinds : undefined,
    // 8 档状态：合并默认值，客户端保存时即使只传了部分也要补齐，避免图例缺项
    statusLegend: { ...DEFAULT_STATUS_LEGEND, ...(value.statusLegend || {}) },
    roundLegend: { ...DEFAULT_ROUND_LEGEND, ...(value.roundLegend || {}) },
    statusOrder: Array.isArray(value.statusOrder) && value.statusOrder.length ? value.statusOrder : STATUS_ORDER,
    // 学科顺序 / 课外科目必须原样带回，否则客户端保存后筛选栏顺序会乱、课外标记会丢
    subjectOrder: Array.isArray(value.subjectOrder) && value.subjectOrder.length ? value.subjectOrder : SUBJECT_ORDER,
    extraSubjects: Array.isArray(value.extraSubjects) ? value.extraSubjects : EXTRA_SUBJECTS,
    nodes,
    edges,
  };
}

function normalizeEnglish(value) {
  if (!value || typeof value !== 'object') {
    return { version: 1, title: '英语错题统计', 题型顺序: [], 总表: [], 汇总: [], 错因: [], 统计: {} };
  }
  return {
    version: value.version || 1,
    title: value.title || '英语错题统计',
    updated: value.updated || '',
    source: value.source || '',
    note: value.note || '',
    题型顺序: Array.isArray(value.题型顺序) ? value.题型顺序 : [],
    总表: Array.isArray(value.总表) ? value.总表 : [],
    汇总: Array.isArray(value.汇总) ? value.汇总 : [],
    错因: Array.isArray(value.错因) ? value.错因 : [],
    统计: value.统计 && typeof value.统计 === 'object' ? value.统计 : {},
  };
}

// ── 英语错题统计：每次请求直接解析 MD ────────────────────────────────────────
// MD 是唯一真源（用户手工维护），不再依赖中间 JSON 快照。
// 期望的结构：
//   总表 | 套号 | 听力(20) | 阅读A(3) | ... | 合计错题 |
//   汇总读数（源文件留空，本模块按总表算）
//   一、听力 / 二、阅读A ...：每节一个 ### 记录表 + 一个 ### 错因清单
// 记录表目前不上面板（口径从简），只解析总表 + 错因清单。
// 列名 → 内部键。用户会随手改列名（比如把「完形」改成「语篇填空（完形）」），
// 所以不做精确匹配，而是先剥掉 <br> 角标与所有括号注释再按关键词认，认不出来才丢。
// 口径（长期有效）：
//   语篇填空 = 给空、四选一（旧称完形填空）；语法填空 = 给词、变形。两者不是一个题型。
// 内部键直接用「语篇填空」，这样面板上写的就是用户自己的叫法。
const EN_MARK_ALIAS = { 语篇填空: '语篇填空', 完形: '语篇填空', 完形填空: '语篇填空', 语法: '语法填空' };
const EN_ORDER = ['听力', '阅读A', '阅读B', '阅读C', '阅读D', '七选五', '语篇填空', '语法填空', '应用文', '读后续写'];

function enNormName(s) {
  return String(s || '')
    .replace(/<br\s*\/?>.*$/i, '') // 去掉 <br>(15) 这类角标
    .replace(/[（(][^）)]*[）)]/g, '') // 去掉括号注释：（完形）（给词变形）
    .replace(/\s+/g, '')
    .trim();
}

function enMapName(s) {
  const n = enNormName(s);
  if (!n) return null;
  if (n.includes('七选五')) return '七选五';
  if (n.includes('听力')) return '听力';
  if (n.includes('应用文')) return '应用文';
  if (n.includes('续写')) return '读后续写';
  if (n.includes('语篇') || n.includes('完形')) return '语篇填空';
  if (n.includes('语法')) return '语法填空';
  const m = /^阅读([ABCD])$/.exec(n);
  if (m) return '阅读' + m[1];
  return EN_MARK_ALIAS[n] || null;
}

// EN_FULL_MARK 是「题数」（听力 20 题、阅读A 3 题…），不是分数。分数在下面这张表里。
const EN_FULL_MARK = {
  听力: 20, 阅读A: 3, 阅读B: 4, 阅读C: 4, 阅读D: 4,
  七选五: 5, 语篇填空: 15, 语法填空: 10, 应用文: null, 读后续写: null,
};

// ── 算分口径（用户拍板）────────────────────────────────────
// 新高考 150 分制，板块拆分：
//   听力 20×1.5=30 / 阅读 A3+B4+C4+D4=15 题×2.5=37.5 / 七选五 5×2.5=12.5
//   合计阅读板块 50 / 语篇填空 15×1=15 / 语法填空 10×1.5=15
//   语言知识运用 30 / 应用文 15 / 读后续写 25 / 写作 40 —— 总计 150
const EN_SCORE_FULL = {
  听力: 30, 阅读A: 7.5, 阅读B: 10, 阅读C: 10, 阅读D: 10,
  七选五: 12.5, 语篇填空: 15, 语法填空: 15,
};
const EN_ESSAY_FULL = { 应用文: 15, 读后续写: 25 };
const EN_TOTAL_FULL = 150;
// 作文整篇没写时的扣分（应用文 3、续写 3，合计扣 6）
const EN_ESSAY_BLANK_LOST = 3;

// ── 什么时候才允许出总分（用户追加的口径）──────────────────
// 起因：只填了阅读 A，面板按「没记录的板块不计入基数」算，得到的只是
// 「已记录部分」的分——数字本身没错，但被当成整卷分看就完全是误导。
// 所以定死：除听力与作文外的 7 个客观题板块全部有记录（填 0 也算记录）才出总分。
// 听力不在条件里（没填按全对，用户点名要的），作文不在条件里（没写按扣 3）。
const EN_OBJ_SECTIONS = Object.keys(EN_SCORE_FULL).filter((k) => k !== '听力');
const EN_TOTAL_NEED = EN_OBJ_SECTIONS.length;

const round1 = (n) => Math.round(n * 10) / 10;

// 给一套卷子算分。返回 null 表示这套一格都没填，不该出总分。
// rec.题型 里只有填过的格子才有键（0 也算填过，所以能区分「0 题错」与「没记录」）。
//
// 三个缺口口径不同，别混：
//   · 听力没填 → 按全对算满分（用户点名要的）
//   · 其他客观题没填 → 当「没记录」，该板块满分不计入基数，否则分数会虚高
//   · 作文没填 → 当没写，每篇扣 3 分（用户点名要的）
//
// 出不出总分由 可算 决定：7 个客观题板块（听力除外）全有记录才算出总分。
// 不满的时候总分照样算出来放在 已记录分 里，但 总分 字段是 null，
// 面板显示「还差 N 个板块」，免得把只做了阅读 A 的那部分分当成整卷分。
function scoreOfSet(rec) {
  const t = rec.题型 || {};
  const objKeys = Object.keys(EN_SCORE_FULL).filter((k) => k in t);
  const essayKeys = Object.keys(EN_ESSAY_FULL).filter((k) => k in t);
  if (!objKeys.length && !essayKeys.length) return null;

  const detail = [];
  let objScore = 0;
  let objFull = 0;
  let partial = false;
  const missing = [];
  for (const k of Object.keys(EN_SCORE_FULL)) {
    const full = EN_SCORE_FULL[k];
    const recorded = k in t;
    // 听力是唯一允许「没填=全对」的板块
    const assumeFull = !recorded && k === '听力';
    const wrong = recorded ? (t[k] || 0) : 0;
    const per = EN_FULL_MARK[k] ? full / EN_FULL_MARK[k] : 0;
    const got = Math.max(0, full - wrong * per);
    if (recorded || assumeFull) {
      objScore += got;
      objFull += full;
    } else {
      partial = true;
    }
    if (!recorded && EN_OBJ_SECTIONS.indexOf(k) >= 0) missing.push(k);
    detail.push({
      题型: k, 满分: full, 错题: wrong, 得分: round1(got),
      未记录: !recorded && !assumeFull,
      按全对算: assumeFull,
    });
  }

  // 作文：填了填的是「扣几分」；没填就是没写，按每篇扣 3 算
  const essays = [];
  let essayScore = 0;
  let essayFull = 0;
  let assumed = false;
  for (const k of Object.keys(EN_ESSAY_FULL)) {
    const full = EN_ESSAY_FULL[k];
    const blank = !(k in t);
    const lost = blank ? EN_ESSAY_BLANK_LOST : Math.min(full, Math.max(0, t[k]));
    if (blank) assumed = true;
    essayScore += full - lost;
    essayFull += full;
    essays.push({ 题型: k, 满分: full, 扣分: round1(lost), 得分: round1(full - lost), 按没写算: blank });
  }

  const total = round1(objScore + essayScore);
  const base = round1(objFull + essayFull);
  // 7 个客观题板块（听力除外）全有记录才允许把 total 当整卷分
  const missingCount = missing.length;
  const canScore = missingCount === 0;
  return {
    总分: canScore ? total : null,
    可算: canScore,
    缺板块: missing,
    缺板块数: missingCount,
    // 不满条件时保留「已记录部分」的分，面板要明说这不是整卷分
    已记录分: total,
    已记录基数: base,
    基数: base,
    部分记录: partial,
    客观得分: round1(objScore),
    作文得分: round1(essayScore),
    // 扣分按 150 算没意义（基数不满时），所以扣分只报「基数内扣了多少」
    扣分: round1(base - total),
    作文含假设: assumed,
    明细: detail,
    作文: essays,
  };
}

function enCells(line) {
  const s = line.trim();
  if (!s.startsWith('|')) return null;
  return s.replace(/^\||\|$/g, '').split('|').map((c) => c.trim());
}

function enIsSep(row) {
  const real = row.filter((c) => c !== null && c !== undefined);
  return real.length > 0 && real.every((c) => /^:?-{2,}:?$/.test(c));
}

function enNum(v) {
  const s = (v || '').trim();
  if (!s) return null;
  const n = Number.parseFloat(s);
  return Number.isFinite(n) ? Math.trunc(n) : null;
}

// 作文填的是「扣几分」，允许 2.5 这种半分，所以不能走 enNum 的截断。
// 题数那一侧保持整数：写了 4.5 道错题本身就说明填料填错了，截断更不容易骗人。
function enNumF(v) {
  const s = (v || '').trim();
  if (!s) return null;
  const n = Number.parseFloat(s);
  return Number.isFinite(n) ? Math.round(n * 10) / 10 : null;
}

export function parseEnglishMd(text, mtime, source = '') {
  const raw = String(text || '').replace(/^\uFEFF/, '');
  const lines = raw.split(/\r?\n/);

  let title = '英语错题统计';
  const mt = /^#\s+(.+)$/.exec(lines.find((l) => /^#\s+/.test(l)) || '');
  if (mt) title = mt[1].trim();

  // ---- 总表 ----
  let header = null;
  const perSet = [];
  for (const line of lines) {
    const row = enCells(line);
    if (!row) continue;
    if (header === null) {
      if (row[0] === '套号') header = row.map(enMapName);
      continue;
    }
    if (enIsSep(row)) continue;
    if (row[0].startsWith('**合计**') || row[0] === '合计') break;
    if (!/^第\d+套$/.test(row[0])) continue;
    const rec = { 套号: row[0], 题型: {}, 合计错题: null, 合计来源: '源文件' };
    header.forEach((key, i) => {
      if (!key) return; // 认不出的列（含「合计错题」所在的那格）直接跳过
      if (i >= row.length) return;
      // 作文两列填的是扣分，可以有半分；其余列填的是错几题，取整
      const isEssay = key in EN_ESSAY_FULL;
      const v = isEssay ? enNumF(row[i]) : enNum(row[i]);
      if (v !== null) rec.题型[key] = v;
    });
    rec.合计错题 = row.length ? enNum(row[row.length - 1]) : null;
    // 源文件的合计格可以空着；空就用各题型求和补上，避免整行被算成 0
    if (rec.合计错题 === null && Object.keys(rec.题型).length) {
      rec.合计错题 = Object.values(rec.题型).reduce((a, b) => a + b, 0);
      rec.合计来源 = '求和';
    }
    // 总分只在面板算，不回写 MD（用户定的口径）。
    // 一格都没填的套返回 null，前端显示 —，免得没做的卷子算出一个上限分来当噪音。
    rec.总分 = scoreOfSet(rec);
    if (Object.keys(rec.题型).length || rec.合计错题 !== null) perSet.push(rec);
  }

  // ---- 汇总（按总表算）----
  const summary = EN_ORDER.map((node) => {
    const hits = perSet.filter((r) => node in r.题型).map((r) => r.题型[node]);
    const total = hits.reduce((a, b) => a + b, 0);
    const isEssay = node in EN_ESSAY_FULL;
    const cnt = EN_FULL_MARK[node];
    const pts = isEssay ? EN_ESSAY_FULL[node] : EN_SCORE_FULL[node];
    // 失分：客观题按「错 n 题 × 单题分」，作文按填的扣分原样累加。
    // 面板那条横杠要按失分占满分的比例画，所以这里得把两种口径先算成同一个量。
    const lostSum = isEssay
      ? round1(total)
      : round1(cnt ? total * (pts / cnt) : 0);
    return {
      题型: node,
      // 满分保留旧语义（题数），已有断言依赖它，别改
      满分: EN_FULL_MARK[node],
      题数: cnt,
      // 分值：客观题这一板块总共多少分；作文是满分
      分值: pts,
      单题分: isEssay ? null : round1(pts / cnt),
      错题总数: total,
      失分合计: lostSum,
      涉及套数: hits.filter((h) => h > 0).length,
      平均每套: hits.length ? round1(total / hits.length) : 0,
      平均失分: hits.length ? round1(lostSum / hits.length) : 0,
    };
  });

  // ---- 各节错因清单 ----
  const reasons = [];
  let cur = null;
  let inList = false;
  for (const line of lines) {
    const m = /^##\s+[一二三四五六七八九十]+、(.+)$/.exec(line);
    if (m) {
      cur = m[1].trim();
      inList = false;
      continue;
    }
    if (line.trim() === '### 错因清单') {
      inList = true;
      continue;
    }
    if (line.startsWith('#')) {
      inList = false;
      continue;
    }
    if (!inList || cur === null) continue;
    const s = line.trim();
    if (!s.startsWith('-')) continue;
    let body = s.replace(/^-+/, '').trim();
    if (!body || body.includes('暂无')) continue;
    let times = null;
    const tn = /[（(]\s*(\d+)\s*次\s*[）)]\s*$/.exec(body);
    if (tn) {
      times = Number(tn[1]);
      body = body.slice(0, tn.index).trim();
    }
    reasons.push({ 题型: cur, 错因: body.replace(/[。；;，,]+$/, ''), 次数: times });
  }

  const grouped = [];
  for (const node of EN_ORDER) {
    // 小节标题同样会改名（「七、语篇填空（完形）」），跟总表列名走同一套归一
    const items = reasons.filter((r) => enMapName(r.题型) === node);
    if (items.length) grouped.push({ 题型: node, 条目: items.map((i) => ({ 错因: i.错因, 次数: i.次数 })) });
  }

  // 有总分的套：只算真正的整卷——听力与作文以外 7 个客观题板块全部有记录。
  // 只填了阅读 A 的套 总分 是 null，但 已记录分 还在，面板显示「还差 N 个板块」。
  const scored = perSet.filter((r) => r.总分 && r.总分.可算);
  const scores = scored.map((r) => r.总分.总分);
  const partialSets = perSet.filter((r) => r.总分 && !r.总分.可算);

  return {
    version: 1,
    title,
    updated: mtime ? new Date(mtime).toISOString() : '',
    source,
    note: '每次请求直接解析 MD，改完刷新面板即可；汇总与合计由本模块按总表算，不回写 MD。总分同样只在面板算。',
    题型顺序: EN_ORDER,
    总表: perSet,
    汇总: summary,
    错因: grouped,
    统计: {
      有数据的套数: perSet.length,
      错题总数: perSet.reduce((a, r) => a + (r.合计错题 || 0), 0),
      错因条数: reasons.length,
      有总分的套数: scored.length,
      未成卷套数: partialSets.length,
      最高分: scores.length ? Math.max(...scores) : null,
      最低分: scores.length ? Math.min(...scores) : null,
      平均分: scores.length ? round1(scores.reduce((a, b) => a + b, 0) / scores.length) : null,
    },
    算分口径: {
      满分: EN_TOTAL_FULL,
      客观题: EN_SCORE_FULL,
      作文: EN_ESSAY_FULL,
      作文没写扣: EN_ESSAY_BLANK_LOST,
      出总分条件: EN_OBJ_SECTIONS,
      出总分需填: EN_TOTAL_NEED,
      说明: '听力与客观题按错题数折算；作文栏填的是扣几分，没填按每篇扣 3 分（听力按全对算）。除听力与作文外，7 个客观题板块全部有记录才出总分；缺板块的套只报「已记录部分」的分，不当整卷分。',
    },
  };
}

export function apply(ctx) {
  const getRoute = {
    kind: 'exact',
    path: API + '/get',
    handler: async (req, res) => {
      if (!isLoopback(req)) return fail(res, 403, 'loopback only');
      let file;
      try {
        file = dataFile(GRAPH_REL);
      } catch (error) {
        // 没初始化：给空图 + 中文说明，面板照常能开
        return sendJson(res, 200, { ...normalizeGraph(null), ...notInitialized(error) });
      }
      try {
        const raw = await fs.readFile(file, 'utf8');
        return sendJson(res, 200, normalizeGraph(JSON.parse(raw)));
      } catch (error) {
        if (error && error.code === 'ENOENT') return sendJson(res, 200, normalizeGraph(null));
        return fail(res, 500, String(error && error.message ? error.message : error));
      }
    },
  };

  const saveRoute = {
    kind: 'exact',
    path: API + '/save',
    handler: async (req, res) => {
      if (!isLoopback(req)) return fail(res, 403, 'loopback only');
      try {
        const body = await readJsonBody(req, MAX_BODY_BYTES);
        if (!body || !Array.isArray(body.nodes) || !Array.isArray(body.edges)) {
          return fail(res, 400, 'need nodes[] and edges[]');
        }
        const data = normalizeGraph({ ...body, updated: new Date().toISOString().slice(0, 10) });
        await enqueue(() => writeGraph(data));
        return sendJson(res, 200, { ok: true, nodes: data.nodes.length, edges: data.edges.length });
      } catch (error) {
        if (error && error.status === 413) return fail(res, 413, 'body too large');
        // 没初始化时 writeGraph 抛的是带中文说明的错，原样回给用户
        return fail(res, 400, String(error && error.message ? error.message : error));
      }
    },
  };

  const englishRoute = {
    kind: 'exact',
    path: API + '/english',
    handler: async (req, res) => {
      if (!isLoopback(req)) return fail(res, 403, 'loopback only');
      let root;
      try {
        root = requireStudyRoot();
      } catch (error) {
        return sendJson(res, 200, { ...normalizeEnglish(null), ...notInitialized(error) });
      }
      const found = await findEnglishStats(root);
      if (!found) {
        return sendJson(res, 200, {
          ...normalizeEnglish(null),
          error: 'missing-source',
          message: `数据根目录下没找到英语错题统计 MD（找过 ${ENGLISH_DIRS.map((p) => p.join('/') + '/').join(' 和 ')}）`,
        });
      }
      try {
        const [raw, st] = await Promise.all([fs.readFile(found.file, 'utf8'), fs.stat(found.file)]);
        res.setHeader('cache-control', 'no-store');
        return sendJson(res, 200, parseEnglishMd(raw, st.mtimeMs, found.rel));
      } catch (error) {
        if (error && error.code === 'ENOENT') {
          return sendJson(res, 200, { ...normalizeEnglish(null), error: 'missing-source' });
        }
        return fail(res, 500, String(error && error.message ? error.message : error));
      }
    },
  };

  const coverageRoute = {
    kind: 'exact',
    path: API + '/coverage',
    handler: async (req, res) => {
      if (!isLoopback(req)) return fail(res, 403, 'loopback only');
      try {
        return sendJson(res, 200, await loadCoverage());
      } catch (error) {
        return fail(res, 500, String(error && error.message ? error.message : error));
      }
    },
  };

  ctx.effect(() => ctx.webServer.register(getRoute), 'study-graph-get');
  ctx.effect(() => ctx.webServer.register(englishRoute), 'study-graph-english');
  ctx.effect(() => ctx.webServer.register(saveRoute), 'study-graph-save');
  ctx.effect(() => ctx.webServer.register(coverageRoute), 'study-graph-coverage');
}
