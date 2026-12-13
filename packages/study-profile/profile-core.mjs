// 阶段4 · 学习者画像检索与回写核心逻辑
// 四步检索（版图状态 → 错点条目匹配 → 错因码/高频 → 前置依赖是否未稳）
// + 颗粒度规则 + 回写规则，实现为确定性函数，让 agent 不必每次手工翻整张表。
// 只读真实画像文件；回写通过显式参数，测试时可用 PROFILE_DIR 环境变量指向副本。

import fs from 'node:fs';
import path from 'node:path';
import { studyRoot, requireStudyRoot } from '@dsh-study-kit/study-config';

// 根目录只有 study-config 一个来源（study-setup 向导写的 config.json），这里不写死任何路径。
// 解析放在函数里而不是模块顶层：没初始化时 studyRoot() 返回 null，读路径按「文件不存在」
// 走空结果，写路径抛共享包那句中文错误，加载期不会崩。

/** 数据根目录；没初始化返回 null。 */
export function rootDir() {
  return studyRoot();
}

/** 画像目录；PROFILE_DIR 可覆盖（测试时指向副本），没初始化返回 null。 */
export function profileDir() {
  if (process.env.PROFILE_DIR) return process.env.PROFILE_DIR;
  const root = studyRoot();
  return root ? path.join(root, '学习者画像') : null;
}

/** 画像目录（写路径用）：拿不到就抛共享包那句「学习流还没初始化」。 */
function requireProfileDir() {
  if (process.env.PROFILE_DIR) return process.env.PROFILE_DIR;
  return path.join(requireStudyRoot(), '学习者画像');
}

const CODES = new Set(['K1', 'K2', 'K3', 'P1', 'P2', 'P3', 'M1', 'M2', '待定']);
// 08 v3 状态语义：把"学过/没学/不牢"拆成能指导讲法的五档
// 关键：生(生疏) 与 欠(欠账) 都是"学过但不行"，处置相反——生要限时唤醒，欠要回起点重讲
const STATUS_MEANING = {
  '★': '强项：跨轮次稳定，略讲',
  '✔': '稳：本轮测过没问题，点到为止',
  '△': '不稳：学过练过但一考就错，定向补漏',
  '生': '生疏：当年懂、久了没用忘了 → 限时唤醒，别从头讲',
  '欠': '欠账：当年就没听懂、底下是空的 → 回起点重讲，并查更早前置',
  '○': '在学：当前进度正在推，细讲但先确认前置',
  '—': '未学：教材还没覆盖，直接说明',
  '?': '未标注：依赖链中间节点，不得默认已知',
};
// 各状态的复习到期天数（09_掌握证据.json 的 lastReviewed 超过即提醒）
const REVIEW_DUE_DAYS = { '★': 90, '✔': 90, '△': 30, '生': 14, '欠': 0, '○': 21 };
// 原始易错点文件不写死：数据根目录下任何 <…>/易错点/*.md 都算，
// 由 study-setup 向导按科目建出来，也可能用户自己加了别的。
const MISTAKE_DIR = '易错点';
// 04 里标了「存疑 / 待核」的条目不能当确定知识用——按行内文字识别，不维护名单。
const DOUBTFUL_MARK = /存疑|待核/;

// 扫数据根目录（最多往下三层）里所有 易错点 目录下的 md，返回相对根目录的路径。
function discoverMistakeFiles(root) {
  const found = [];
  const walk = (dir, depth) => {
    if (depth > 3) return;
    let entries;
    try {
      entries = fs.readdirSync(dir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const entry of entries) {
      if (!entry.isDirectory() || entry.name.startsWith('.') || entry.name === 'node_modules') continue;
      const full = path.join(dir, entry.name);
      if (entry.name === MISTAKE_DIR) {
        let files;
        try {
          files = fs.readdirSync(full, { withFileTypes: true });
        } catch {
          continue;
        }
        for (const f of files) {
          if (f.isFile() && /\.md$/i.test(f.name)) found.push(path.relative(root, path.join(full, f.name)));
        }
        continue;
      }
      walk(full, depth + 1);
    }
  };
  walk(root, 1);
  return found;
}

// 新错点要写进哪个原始易错点文件：给了 原始文件 就按给的来，
// 否则拿 来源 串开头的非数字部分（科目名或文件简称）去匹配扫到的文件名/科目目录名，取最长命中。
function resolveOriginalFile(root, 来源, 原始文件) {
  const explicit = String(原始文件 || '').trim();
  if (explicit) {
    if (path.isAbsolute(explicit)) return { error: '原始文件要写相对数据根目录的路径' };
    const full = path.resolve(root, explicit);
    const base = path.resolve(root);
    if (full !== base && !full.startsWith(base + path.sep)) {
      return { error: '原始文件路径不能跳出数据根目录' };
    }
    return { file: explicit, 简称: '' };
  }
  const files = discoverMistakeFiles(root);
  if (!files.length) {
    return { error: `数据根目录下没有 ${MISTAKE_DIR} 目录，先让向导建好错题本骨架，或者直接给 原始文件 路径` };
  }
  const src = String(来源 || '').trim();
  const keys = [];
  for (const rel of files) {
    const parts = rel.split(/[\\/]/);
    const base = parts[parts.length - 1].replace(/\.md$/i, '');
    const subject = parts.length > 2 ? parts[parts.length - 3] : '';
    keys.push({ key: base, rel });
    if (subject && subject !== base) keys.push({ key: subject, rel });
  }
  // 先按「来源以简称开头」取最长命中；来源串里混着中文数字和连字符，
  // 用 /^[^\d]+/ 切前缀会把「化学七-」整个切出来，反而匹配不上。
  const byPrefix = keys.filter((k) => src.startsWith(k.key)).sort((a, b) => b.key.length - a.key.length)[0];
  const byContain = keys.filter((k) => src.includes(k.key)).sort((a, b) => b.key.length - a.key.length)[0];
  const hit = byPrefix || byContain;
  if (!hit) {
    return { error: `从来源「${来源}」认不出原始易错点文件，请直接给 原始文件 路径`, 候选: files };
  }
  return { file: hit.rel, 简称: hit.key };
}

function read(name) {
  const dir = profileDir();
  if (!dir) return '';
  const p = path.join(dir, name);
  if (!fs.existsSync(p)) return '';
  return fs.readFileSync(p, 'utf8');
}

// 把 | a | b | c | d | 形式的表行拆成单元格数组
function splitRow(line) {
  const s = line.trim();
  if (!s.startsWith('|')) return null;
  const cells = s.slice(1).replace(/\|\s*$/, '').split('|').map((c) => c.trim());
  // 03 是 3 列（板块｜状态｜说明），04 是 4 列，08 是 5 列——统一放宽到 >=3
  return cells.length >= 3 ? cells : null;
}

// 解析 04：返回所有错点行 {错点,码,来源,次数(N),高频,章节行}
//
// 列位不写死：04 里可能同时存在两种表头——
//   「错点 | 码 | 来源 | 次数」
//   「错点 | 章节 | 码 | 次数」（无「来源」列）
// 早期实现固定拿 cells[1] 当码，于是后一种表每行都因 CODES.has(cells[1]) 为假被丢掉，
// 整个学科在检索面里是 0 行。现在按表头名定位列，缺哪列就留空，不再整行丢弃。
export function parse04() {
  const md = read('04_高频出错点明细.md');
  const lines = md.split(/\r?\n/);
  const rows = [];
  let subject = '';
  let chapter = '';
  let col = null; // 当前表的列位映射
  const idxOf = (names) => {
    if (!col) return -1;
    for (const n of names) {
      const i = col.indexOf(n);
      if (i >= 0) return i;
    }
    return -1;
  };
  for (const line of lines) {
    const h2 = line.match(/^##\s+(.+)$/);
    if (h2) { subject = h2[1].trim(); chapter = ''; col = null; continue; }
    const h3 = line.match(/^###\s+(.+)$/);
    if (h3) { chapter = h3[1].trim(); col = null; continue; }
    const cells = splitRow(line);
    if (!cells) { col = null; continue; }
    // 表头行：记下这一张表的列位，后面按名字取
    if (cells[0] === '错点') { col = cells; continue; }
    if (/^-+$/.test(cells[0])) continue;
    if (!col) continue;
    const code = cells[idxOf(['码', '错因码'])];
    if (!CODES.has(code)) continue;
    // 「来源」与「章节/板块」是同一槽位的两种叫法，谁有取谁
    const srcIdx = idxOf(['来源', '章节', '板块']);
    const source = srcIdx >= 0 ? (cells[srcIdx] || '') : '';
    const timesCell = cells[idxOf(['次数'])];
    const times = Number(((timesCell || '').match(/×(\d+)/) || [])[1] || 1);
    rows.push({
      错点: cells[0], 码: code, 来源: source, 次数: times,
      高频: times >= 3, 学科: subject, 章节: chapter,
      存疑: cells.some((c) => DOUBTFUL_MARK.test(c)),
    });
  }
  return rows;
}

// 查 03：返回某学科/章节的状态与说明
// 只给学科不给章节时，返回整块版图（板块列表 + 各状态计数），
// 而不是 null——排计划/讲课时「这科哪几块弱」比单点状态更有用。
export function statusOf(subject, chapter) {
  const md = read('03_知识版图.md');
  if (!md) return null;
  const lines = md.split(/\r?\n/);
  let inSubject = false;
  const board = [];
  for (const line of lines) {
    if (/^##\s+/.test(line)) {
      const m = line.match(/^##\s+(.+)$/);
      inSubject = !!(m && m[1].trim().replace(/\s*（.*$/, '') === subject);
      continue;
    }
    if (!inSubject) continue;
    const cells = splitRow(line);
    if (!cells) continue;
    if (cells[0] === '板块' || /^-+$/.test(cells[0])) continue;
    if (chapter && cells[0].includes(chapter)) {
      return { 板块: cells[0], 状态: cells[1], 说明: cells[2] || '' };
    }
    if (!chapter) board.push({ 板块: cells[0], 状态: (cells[1] || '').trim(), 说明: cells[2] || '' });
  }
  if (!chapter && board.length) {
    const count = {};
    for (const b of board) count[b.状态] = (count[b.状态] || 0) + 1;
    return {
      学科: subject,
      板块数: board.length,
      状态计数: count,
      最弱: board.filter((b) => ['○', '△', '欠', '生'].includes(b.状态)),
      未学: board.filter((b) => b.状态 === '—').map((b) => b.板块),
      全部: board,
    };
  }
  return null;
}

// 解析 08 前置依赖表：返回某概念节点的依赖信息
// v3 表结构：概念节点 | 状态 | 轮次 | 前置依赖链 | 前置中未稳的 | 必须先确认
// 兼容旧的 5 列（无轮次）
export function prerequisitesOf(node) {
  const md = read('08_概念依赖与掌握状态.md');
  if (!md) return null;
  const lines = md.split(/\r?\n/);
  for (const line of lines) {
    const cells = splitRow(line);
    if (!cells) continue;
    if (cells[0] === '概念节点' || /^-+$/.test(cells[0])) continue;
    if (cells[0].includes(node) || node.includes(cells[0])) {
      if (cells.length >= 6) {
        return {
          节点: cells[0], 状态: cells[1], 轮次: cells[2], 前置链: cells[3],
          前置未稳: cells[4], 必须先确认: cells[5],
          状态含义: STATUS_MEANING[cells[1].trim()] || '未知状态',
        };
      }
      return {
        节点: cells[0], 状态: cells[1], 轮次: '—', 前置链: cells[2],
        前置未稳: cells[3], 必须先确认: cells[4],
        状态含义: STATUS_MEANING[cells[1].trim()] || '未知状态',
      };
    }
  }
  return null;
}

// 颗粒度分档：状态 × 错因码 × 次数 → 一个档位键。
// 分档只算一次，granularity()（讲多细）与 hintLadder()（提示能爬到第几层）都从它派生，
// 免得两处各写一套判定、日后改一处忘另一处。
export function granularityTier(status, code, times) {
  const s = status && (status['状态'] || '').trim();
  // 状态优先级高于错因码：欠账必须先补地基，不管错因是什么
  if (s === '—') return 'unlearned';
  if (s === '欠') return 'debt';
  if (s === '生') return 'rusty';
  if (s === '★' && times < 3) return 'strong-lowfreq';
  if (s === '✔' && times < 2) return 'stable-lowfreq';
  if (s === '○') return 'learning';
  if (['K1', 'K2', 'K3'].includes(code)) return times >= 3 ? 'k-hot' : 'k-cold';
  if (['P1', 'P2', 'P3'].includes(code)) return 'p';
  if (['M1', 'M2'].includes(code)) return 'm';
  if (s === '△') return 'unstable';
  return 'default';
}

// 颗粒度建议：版图状态 × 错因码 × 次数 → 讲多细
// v3：状态按"多轮夯实"模型分档，生/欠 分开处理
export function granularity(status, code, times) {
  const rnd = status && (status['轮次'] || '').trim();
  switch (granularityTier(status, code, times)) {
    case 'unlearned': return '未学：直接说这块还没学，不要硬讲';
    case 'debt': return '欠账：当年没听懂，回起点重讲，先补更早的前置，别在当前层打转';
    case 'rusty': return '生疏：当年会、久了忘。先给 3 分钟限时自测唤醒，会了就走，不要从头讲一遍';
    case 'strong-lowfreq': return '强项且低频：略讲，把时间留给弱项';
    case 'stable-lowfreq': return '稳且低频：点到为止，先给提示不给答案';
    case 'learning': return '在学：细讲并先确认前置，不要默认已知';
    case 'k-hot': return '高频知识病灶：细讲，按 K 类干预补边界/前置/表征，给多层理解';
    case 'k-cold': return '知识层错：中等颗粒，先补概念再做题';
    case 'p': return '过程层错：逐步留中间量，颗粒按步骤拆细（P1 最细）';
    case 'm': return '状态层错：不重讲知识，给机械化检查清单/时间预案';
    case 'unstable': return `不稳（第 ${rnd} 轮）：定向补漏，只打这个点，别重讲整章`;
    default: return '中等颗粒，先给提示';
  }
}

// 提示阶梯：把颗粒度分档接到 hint ladder 的上限。
//
// 阶梯沿用 study-mode 里已定的四层（第0层给20字方向 / 第1层点概念名 /
// 第2层给关键一步 / 第3层完整解答）。分档决定两件事：
//   起点层 —— 第一句就从哪层开始说，别对着强项也从头吊着；
//   上限层 —— 爬到这层就得停，不许自动滑到完整解答。
// 依据：硬约束「先给提示，卡住再逐级放开」，默认不给完整解答。
// 上限不等于禁令：他明确说"给完整解答"时仍可越过，但要回一句说明这是应他要求。
const LADDER = {
  //                起点 上限
  'strong-lowfreq': [0, 1],   // 强项：只给个方向，别浪费他时间
  'stable-lowfreq': [0, 2],   // 稳：方向→关键一步，最多到这一步
  'rusty': [0, 1],            // 生疏：先让他做限时自测，最多点出概念名
  'learning': [1, 2],         // 在学：从最小提示起步，可到关键一步
  'unstable': [1, 2],         // 不稳：最小提示→关键一步，定向补漏
  'k-hot': [1, 3],            // 高频知识病灶：光提示补不动缺口，允许讲到完整解答
  'k-cold': [1, 2],           // 一般知识层错：最小提示→关键一步
  'p': [1, 2],                // 过程层错：按步骤拆，关键一步为止
  'm': [0, 1],                // 状态层错：不重讲知识，给检查清单，别爬阶梯
  'unlearned': [3, 3],        // 未学：没有可提示的地基，直接讲清这块没学过
  'debt': [2, 3],             // 欠账：回起点重讲，从关键一步到完整
  'default': [1, 2],
};

const LADDER_TEXT = [
  '第0层【先让他试】20 字以内方向提示，让他再走一步',
  '第1层【最小提示】只点出卡住的概念或那一步的名称，不展开',
  '第2层【关键一步】给出突破口的那一句推导或转化',
  '第3层【完整解答】前三层都没用或他明确要答案时才给，给完补错因码',
];

export function hintLadder(status, code, times) {
  const tier = granularityTier(status, code, times);
  const [start, ceiling] = LADDER[tier] || LADDER.default;
  return {
    分档: tier,
    起点层: start,
    上限层: ceiling,
    起点说明: LADDER_TEXT[start],
    上限说明: LADDER_TEXT[ceiling],
    阶梯: LADDER_TEXT.map((t, i) => ({
      层: i,
      说明: t,
      可用: i >= start && i <= ceiling,
      可越过上限: i > ceiling,
    })),
    越过上限的条件: '他明确说"给完整解答/直接讲"；越过后回一句说明这是应他要求，并把错因码补上',
    理由: `${granularity(status, code, times)}（分档 ${tier} → 起点第 ${start} 层、上限第 ${ceiling} 层）`,
  };
}

// 复习到期检查：09 里 lastReviewed 距今超过该状态阈值 → 提醒过一遍
export function reviewDue(statusChar, lastReviewed) {
  const limit = REVIEW_DUE_DAYS[statusChar];
  if (limit === undefined || limit === 0) return null;
  if (!lastReviewed) return { 到期: true, 理由: '没有复习记录，从未在画像里记录过接触' };
  const days = daysAgo(lastReviewed);
  if (days > limit) {
    return { 到期: true, 距上次接触天数: Math.round(days), 阈值: limit, 理由: `${statusChar} 状态建议 ${limit} 天过一遍，已过 ${Math.round(days)} 天` };
  }
  return { 到期: false, 距上次接触天数: Math.round(days), 阈值: limit };
}

// 视角：同一个概念，不同角色只该看到不同切片。
// 依据 DeepTutor 的 role-specific profile excerpting——planner 拿会话史+弱点、
// writer 拿反思、idea agent 拿弱点；选择性注入是为了防上下文饱和，
// 也是为了让每个角色拿到的画像刚好是它要用的那部分。
// 这里把它落成四个视角，默认 general（全班）。
export const VIEWS = ['general', 'plan', 'teach', 'quiz', 'review'];

function project(result, view, mastery) {
  switch (view) {
    case 'plan':
      // 排学习计划：要版图状态、前置依赖、复习到期、弱点状态。不要逐条错点明细。
      return {
        视角: 'plan（排计划：看版图+前置+到期+弱点状态）',
        步骤1_版图: result.步骤1_版图,
        前置依赖: result.前置依赖,
        前置未稳禁止默认已知: result.前置未稳禁止默认已知,
        复习到期: result.复习到期,
        弱点状态: mastery ? mastery.弱点状态 : null,
        高频病灶: result.高频病灶,
        硬约束: result.硬约束,
      };
    case 'teach':
      // 讲题：要颗粒度、提示阶梯、主因码、命中错点、存疑提示、硬约束。不要复习到期（那是排期的事）。
      return {
        视角: 'teach（讲课：看颗粒度+阶梯上下限+主因码+命中错点+存疑）',
        步骤1_版图: result.步骤1_版图,
        掌握度证据: result.掌握度证据,
        步骤2_匹配: result.步骤2_匹配,
        步骤3_主因码: result.步骤3_主因码,
        颗粒度建议: result.颗粒度建议,
        提示阶梯: result.提示阶梯,
        前置未稳禁止默认已知: result.前置未稳禁止默认已知,
        存疑提示: result.存疑提示,
        硬约束: result.硬约束,
      };
    case 'quiz':
      // 出题：要弱点状态（决定考不考这个点）、主因码（决定出什么题型）、前置、阶梯上限（配题干用）。不要版图细节。
      return {
        视角: 'quiz（出题：看弱点状态+主因码+前置，决定考什么）',
        弱点状态: mastery ? mastery.弱点状态 : null,
        步骤3_主因码: result.步骤3_主因码,
        步骤2_匹配: result.步骤2_匹配.map((h) => ({ 错点: h.错点, 码: h.码, 次数: h.次数 })),
        前置依赖: result.前置依赖,
        前置未稳禁止默认已知: result.前置未稳禁止默认已知,
        提示阶梯上限: result.提示阶梯 ? result.提示阶梯.上限层 : null,
        新错点: result.新错点,
        存疑提示: result.存疑提示,
      };
    case 'review':
      // 复习复盘：要到期、弱点状态、高频病灶、错点明细。不要颗粒度（不讲课）。
      return {
        视角: 'review（复盘：看到期+弱点状态+高频病灶）',
        复习到期: result.复习到期,
        弱点状态: mastery ? mastery.弱点状态 : null,
        高频病灶: result.高频病灶,
        步骤2_匹配: result.步骤2_匹配,
        掌握度证据: result.掌握度证据,
      };
    default:
      // general：保持原样全量，向后兼容
      return result;
  }
}

// 06 四步检索（含 08 前置 + 颗粒度 + 视角裁剪）
export function lookup({ 学科 = '', 章节 = '', 错点 = '', 概念 = '', 视角 = 'general' } = {}) {
  const all = parse04();
  const status = 学科 ? statusOf(学科, 章节) : null;
  // 第2步：按错点列做关键词匹配（条目级）
  // 学科/章节是硬过滤，关键词是软匹配——先缩到这一科再找，避免跨科串味。
  let pool = all;
  if (学科) pool = pool.filter((r) => r.学科.includes(学科));
  if (章节) {
    const byChapter = pool.filter((r) => r.章节.includes(章节) || r.来源.includes(章节));
    if (byChapter.length) pool = byChapter;
  }
  const kw = 错点.trim();
  let hits = kw ? pool.filter((r) => r.错点.includes(kw) || kw.includes(r.错点)) : pool;
  if (!hits.length && 章节) hits = all.filter((r) => r.章节.includes(章节) || r.学科.includes(章节));
  // 命中太多时截断，按次数降序——画像检索是给人用的，不是给统计用的
  const truncated = hits.length > 40;
  if (truncated) hits = [...hits].sort((a, b) => b.次数 - a.次数).slice(0, 40);

  const pre = 概念 ? prerequisitesOf(概念) : (章节 ? prerequisitesOf(章节) : null);
  const doubtfulHit = hits.some((h) => h.存疑);
  const highFreq = hits.filter((h) => h.高频);
  const codes = [...new Set(hits.map((h) => h.码))];
  const primary = codes[0] || '待定';
  // 证据分级：查这个概念现在到底算不算掌握，不凭 03 静态状态或一次对话下结论
  const mastery = 概念 ? masteryOf(概念, status && status['状态']) : null;
  // 复习到期：用 09 里该概念的 lastReviewed 判断是否该过一遍
  const reviewed = 概念 ? (loadEvidence().evidence[概念] || {}).lastReviewed : '';
  const due = reviewDue(pre && pre['状态'], reviewed);

  const times = Math.max(0, ...hits.map((h) => h.次数));
  const tierSource = pre || status;
  const result = {
    步骤1_版图: status || { 说明: '未指定学科/章节，跳过版图检查' },
    掌握度证据: mastery,
    步骤2_匹配: hits.map((h) => ({ 错点: h.错点, 码: h.码, 来源: h.来源, 次数: `×${h.次数}`, 高频: h.高频, 存疑: h.存疑 })),
    步骤2_命中数: hits.length,
    步骤2_已截断: truncated ? '命中过多，只回前 40 条（按次数降序），要全量请带更具体的 错点 关键词' : null,
    步骤3_主因码: primary,
    新错点: hits.length === 0,
    前置依赖: pre,
    前置未稳禁止默认已知: !!(pre && pre.前置未稳 && pre.前置未稳 !== '无' && !/^无/.test(pre.前置未稳)),
    复习到期: due,
    颗粒度建议: granularity(tierSource, primary, times),
    提示阶梯: hintLadder(tierSource, primary, times),
    高频病灶: highFreq.map((h) => ({ 错点: h.错点, 码: h.码, 来源: h.来源, 次数: `×${h.次数}` })),
    存疑提示: doubtfulHit ? '命中的条目在 04 里标了存疑/待核，不得当作确定知识，先提示用户' : null,
    硬约束: ['不给完整解答作为第一反应，先给提示', '不确定就说不确定', '不重复用户笔记里已有的内容'],
  };
  // 按视角裁剪：不同角色只拿自己那一份，防止每次把整张画像灌进上下文
  return VIEWS.includes(视角) ? project(result, 视角, mastery) : result;
}

// 从某一行往上找它所属表格的表头，返回列位数组（找不到返回 null）。
// 04 里两种表头并存，写入时必须按目标表自己的列序拼行，不能固定写四列。
function headerAbove(lines, idx) {
  for (let i = idx; i >= 0; i--) {
    // 先判标题再判表行：标题行不是表格，splitRow 返回 null，
    // 若先 continue 就会越过本节标题，摸到上一节（别的学科）的表头。
    if (/^#{2,3}\s/.test(lines[i])) return null;
    const c = splitRow(lines[i]);
    if (!c) continue;
    if (c[0] === '错点') return c;
  }
  return null;
}

function buildRow(header, { 错点: name, 码, 来源: src, 次数, 章节 = '' }) {
  // 有的表没有「来源」列，只有「章节/板块」。直接把 "化学七-99" 这种来源串塞进章节列
  // 会把章节字段污染成来源串，按章节检索就再也命中不了。
  // 所以这几种表里改为从来源串里剥出章节号（化学七-99 → 七，生物3.1-99 → 3.1），
  // 剥不出来就退到调用方给的 章节。
  const chapterFromSrc = (() => {
    const m = String(src || '').match(/^(?:化学|物理|生物|英语|数学|语文)?\s*([一二三四五六七八九十百]+|\d+(?:\.\d+)*)/);
    return m ? m[1] : '';
  })();
  const cells = header.map((h) => {
    if (h === '错点') return name;
    if (h === '码' || h === '错因码') return 码;
    if (h === '来源') return src;
    if (h === '章节' || h === '板块') return chapterFromSrc || 章节 || src;
    if (h === '次数') return 次数;
    return '';
  });
  return `| ${cells.join(' | ')} |`;
}

// 回写规则：先写原始文件，再在 04 加索引；同错点改次数不新增行；带日期
export function writeback({ 学科 = '', 章节 = '', 错点 = '', 码 = '待定', 来源 = '', 原始条目 = '', 原始文件 = '', 日期 = '' } = {}) {
  // 没初始化就停：写路径不能落到猜出来的目录上，抛共享包那句中文错误。
  const ROOT = requireStudyRoot();
  const PROFILE_DIR = requireProfileDir();
  const when = 日期 || new Date().toISOString().slice(0, 10);
  if (!错点.trim()) throw new Error('错点不能为空');
  if (!CODES.has(码)) throw new Error('码必须是 K1/K2/K3/P1/P2/P3/M1/M2/待定 之一');
  const all = parse04();
  const existing = all.find((r) => r.错点 === 错点.trim() || r.错点.includes(错点.trim()));

  if (existing) {
    // 同一错点：改次数，不新增行
    const p = path.join(PROFILE_DIR, '04_高频出错点明细.md');
    let md = fs.readFileSync(p, 'utf8');
    const lines = md.split(/\r?\n/);
    const nextN = existing.次数 + 1;
    let target = -1;
    for (let i = 0; i < lines.length; i++) {
      const c = splitRow(lines[i]);
      if (!c || c[0] !== existing.错点) continue;
      const h = headerAbove(lines, i);
      if (!h || h.some((x) => x === '码' || x === '错因码')) { target = i; break; }
    }
    if (target < 0) throw new Error('未能定位待更新的 04 行');
    const cells = splitRow(lines[target]);
    const header = headerAbove(lines, target) || ['错点', '码', '来源', '次数'];
    const tIdx = header.indexOf('次数');
    if (tIdx < 0) throw new Error('目标表没有「次数」列');
    cells[tIdx] = `×${nextN}（${when}）`;
    lines[target] = `| ${cells.join(' | ')} |`;
    atomicWrite(p, lines.join('\n'));
    return { 动作: '改次数', 错点: existing.错点, 新次数: `×${nextN}`, 日期: when, 新增行: false };
  }

  // 新错点：先把结论写进原始易错点文件，再在 04 加索引
  const originalNote = 原始条目.trim();
  if (!originalNote) {
    return {
      动作: '阻断：需先写原始文件',
      原因: '新错点要先写进原始易错点文件，再在 04 加索引。请提供 原始条目（一句话结论）。',
    };
  }
  const resolved = resolveOriginalFile(ROOT, 来源, 原始文件);
  if (resolved.error) {
    return { 动作: '阻断：定位不到原始文件', 原因: resolved.error, 候选文件: resolved.候选 || null };
  }
  const originalFile = resolved.file;
  // 追加原始条目到原始文件（幂等：同句已存在则跳过）
  const origPath = path.join(ROOT, originalFile);
  if (!fs.existsSync(origPath)) {
    return { 动作: '阻断：原始文件不存在', 原因: `原始易错点文件不存在：${origPath}`, 推断的原始文件: originalFile };
  }
  let om = fs.readFileSync(origPath, 'utf8');
  if (!om.includes(originalNote)) {
    om = om.replace(/\s*$/, '') + `\n- ${originalNote}（${when}）\n`;
    atomicWrite(origPath, om);
  }
  // 在 04 的对应学科章节末尾追加索引行
  const p = path.join(PROFILE_DIR, '04_高频出错点明细.md');
  let md = fs.readFileSync(p, 'utf8');
  const lines = md.split(/\r?\n/);
  // 先框定学科大节的 [起, 止)，后面所有查找都在这个窗口里做。
  // 不框的话章节名（如「七」）可能先命中别的学科的同名小节，把行插错表。
  let subStart = 0, subEnd = lines.length;
  const subIdx = 学科
    ? lines.findIndex((l) => l.startsWith('## ') && !l.startsWith('### ') && l.includes(学科))
    : -1;
  if (subIdx >= 0) {
    subStart = subIdx;
    let j = subIdx + 1;
    while (j < lines.length && !/^##\s/.test(lines[j])) j++;
    subEnd = j;
  }
  let sectionEnd = -1;
  if (章节) {
    for (let i = subStart; i < subEnd; i++) {
      if (lines[i].startsWith('### ') && lines[i].includes(章节)) {
        let j = i + 1;
        while (j < subEnd && !/^#{2,3}\s/.test(lines[j])) j++;
        sectionEnd = j;
        break;
      }
    }
  }
  if (sectionEnd < 0 && subIdx >= 0) sectionEnd = subEnd;
  if (sectionEnd < 0) throw new Error('未能定位 04 插入位置（学科/章节不匹配）');
  // 落点必须是「该节最后一条表行的下一行」，不能落在节尾的 --- 或空行之后，
  // 否则新行会跑到表格外面（markdown 里就等于没进表）。
  let lastRow = -1;
  for (let i = sectionEnd - 1; i >= 0; i--) {
    if (/^#{2,3}\s/.test(lines[i])) break;
    if (lines[i].trim().startsWith('|')) { lastRow = i; break; }
  }
  if (lastRow < 0) throw new Error('目标章节里没有可追加的表格，无法插入索引行');
  const insertAt = lastRow + 1;
  // 按该表自己的表头拼行：有的表是「错点|章节|码|次数」，有的是「错点|码|来源|次数」。
  // 固定写四列会把值塞进错误的槽位。
  const header = headerAbove(lines, lastRow);
  if (!header) throw new Error('目标表格表头未识别，拒绝写入以免列错位');
  const row = buildRow(header, { 错点: 错点.trim(), 码, 来源: 来源.trim(), 次数: `×1（${when}）` });
  lines.splice(insertAt, 0, row);
  atomicWrite(p, lines.join('\n'));
  return { 动作: '新增行', 错点: 错点.trim(), 码, 来源: 来源.trim(), 次数: '×1', 日期: when, 原始文件: originalFile, 原始条目, 表头: header, 插入行号: insertAt + 1 };
}

function atomicWrite(p, text) {
  const tmp = `${p}.tmp`;
  const fd = fs.openSync(tmp, 'w');
  try { fs.writeFileSync(fd, text, 'utf8'); fs.fsyncSync(fd); } finally { fs.closeSync(fd); }
  fs.renameSync(tmp, p);
}

// ============ 证据分级：避免聊一次就判定"已掌握" ============
// 静态状态来自 03（版图）；动态证据来自 09_掌握证据.json（新文件，不碰契约七文件）。
// 原则：任何"已掌握"结论都要有可观测证据支撑；近期困惑/错次压过单次答对。
//
// 2026-11-25 改：弱点 resolved 的判据从「一次自测答对」改成「两次不同场景」。
// 依据是迁移效果研究的老结论——同一情境下再答一次，测的是记忆痕迹；
// 换情境还能对，才说明图式真的重建了。所以正确证据必须带「场景」标签，
// 两个不同的场景都答对才算修好；只有一个场景（哪怕连着对三次）仍是 active。
const EVIDENCE_FILE = '09_掌握证据.json';
const RECENCY_DAYS = 30;
const EVIDENCE_TYPES = new Set(['correct', 'wrong', 'confused', 'known']);
// 判 resolved 需要几个不同场景都答对
export const RESOLVE_REQUIRED_SCENES = 2;

// 一条证据的「场景」标签：换题型/换情境/换表征都算换场景。
// 空标签视为未标注，不能计入不同场景数（宁可多观察一轮，不要凭空结案）。
function sceneOf(entry) {
  return entry && entry.场景 ? String(entry.场景).trim() : '';
}

// 写路径用：拿不到画像目录就抛共享包那句「学习流还没初始化」。
function evidencePath() { return path.join(requireProfileDir(), EVIDENCE_FILE); }
const CONCEPT_INDEX_FILE = '10_概念索引.json';

// 10_概念索引.json 由 _agent/scratch/build_concept_index.py 生成，是「证据 ↔ 依赖图」
// 唯一的对齐依据。按 mtime 缓存，重建索引后不用重启进程。
let _idxCache = { mtime: 0, data: null };
export function loadConceptIndex() {
  const dir = profileDir();
  if (!dir) return null;
  const p = path.join(dir, CONCEPT_INDEX_FILE);
  if (!fs.existsSync(p)) return null;
  let mtime = 0;
  try { mtime = fs.statSync(p).mtimeMs; } catch { return null; }
  if (_idxCache.data && _idxCache.mtime === mtime) return _idxCache.data;
  try {
    const data = JSON.parse(fs.readFileSync(p, 'utf8'));
    _idxCache = { mtime, data };
    return data;
  } catch { return null; }
}

// 概念名 → 依赖图坐标。三级：索引别名表 → 单元名精确 → 步骤名精确。
// 全都对不上就返回 unmapped，让调用方显式知道这条证据挂不上图，
// 而不是像以前那样悄悄写进 09、在依赖图上永远看不见。
export function resolveConcept(概念) {
  const name = String(概念 || '').trim();
  if (!name) return { 概念: name, 命中: [], 来源: 'empty', 已对齐: false };
  const idx = loadConceptIndex();
  if (!idx) return { 概念: name, 命中: [], 来源: 'no-index', 已对齐: false };
  const hit = (idx.alias || {})[name];
  if (Array.isArray(hit) && hit.length) {
    return { 概念: name, 命中: hit, 来源: 'index-alias', 已对齐: true };
  }
  const u = (idx.units || []).find((x) => x.name === name);
  if (u) {
    return {
      概念: name, 来源: 'unit-name', 已对齐: true,
      命中: [{ uid: u.uid, layer: 'unit', confidence: 1 }],
    };
  }
  const s = (idx.steps || []).find((x) => x.name === name);
  if (s) {
    return {
      概念: name, 来源: 'step-name', 已对齐: true,
      命中: [{ uid: s.uid, layer: 'step', confidence: 1 }],
    };
  }
  return { 概念: name, 命中: [], 来源: 'unmapped', 已对齐: false };
}

export function loadEvidence() {
  // 没初始化按「没有证据文件」走空结果，不在读路径上抛。
  if (!profileDir()) return { version: 1, updated: '', evidence: {} };
  const p = evidencePath();
  if (!fs.existsSync(p)) return { version: 1, updated: '', evidence: {} };
  try { return JSON.parse(fs.readFileSync(p, 'utf8')); }
  catch { return { version: 1, updated: '', evidence: {} }; }
}

function daysAgo(dateStr) {
  if (!dateStr) return 9999;
  const t = Date.parse(dateStr);
  if (Number.isNaN(t)) return 9999;
  return (Date.now() - t) / 86400000;
}

// 记录一条可观测证据。
// 类型：correct(答对)/wrong(答错)/confused(自报还卡)/known(自报会了)
// confused/known 来自 ask_user 的自我报告；correct/wrong 来自实际答题或错点回写。
// 场景：这条证据换的是哪个情境（变式/新题型/新表征/迁移题）。
//       correct 证据不带场景只能记「一次答对」，不能用来结案。
export function recordEvidence({ 概念 = '', 类型 = '', 错点 = '', 码 = '待定', 日期 = '', 场景 = '' } = {}) {
  if (!概念.trim()) throw new Error('概念不能为空');
  if (!EVIDENCE_TYPES.has(类型)) throw new Error('类型必须是 correct/wrong/confused/known 之一');
  if (!CODES.has(码)) throw new Error('码不合法');
  const when = 日期 || new Date().toISOString().slice(0, 10);
  // 写之前先对齐依赖图。挂不上的概念照写（证据本身有效），但必须回传
  // 对齐结果，让 agent 当场知道「这条在图上不存在」，而不是事后才发现对不上。
  const 对齐 = resolveConcept(概念);
  const d = loadEvidence();
  const e = d.evidence[概念] || { history: [], correct: 0, wrong: 0, selfReports: [], lastReviewed: '' };
  if (!Array.isArray(e.selfReports)) e.selfReports = [];
  const rec = { date: when, type: 类型, 错点, 码 };
  if (场景.trim()) rec.场景 = 场景.trim();
  e.history.push(rec);
  if (类型 === 'correct') e.correct += 1;
  if (类型 === 'wrong') e.wrong += 1;
  if (类型 === 'confused' || 类型 === 'known') e.selfReports.push({ date: when, level: 类型 });
  e.lastReviewed = when;
  d.evidence[概念] = e;
  d.updated = when;
  atomicWrite(evidencePath(), JSON.stringify(d, null, 2) + '\n');
  const out = {
    动作: '证据已记录', 概念, 类型, 日期: when, 场景: 场景 || null,
    累计: { correct: e.correct, wrong: e.wrong, selfReports: e.selfReports.length },
    依赖图对齐: 对齐.来源,
  };
  if (对齐.已对齐) {
    out.图坐标 = 对齐.命中.map((h) => ({ uid: h.uid, layer: h.layer }));
  } else {
    out.警告 = '这个概念在 10_概念索引.json 里找不到对应单元/步骤，证据写进去了但依赖图上不会出现。'
      + '要么改用图上的单元名/步骤名，要么重建索引（数据根目录下有 _agent/scratch/build_concept_index.py 就跑它）。';
  }
  return out;
}

// 场景统计：近 RECENCY_DAYS 天里，答对证据覆盖了几个不同场景。
// 没标场景的 correct 不计入——它是「同一情境又对了一次」，不是迁移成功。
function scenesCleared(history) {
  const set = new Set();
  for (const x of history) {
    if (x.type !== 'correct' || daysAgo(x.date) > RECENCY_DAYS) continue;
    const s = sceneOf(x);
    if (s) set.add(s);
  }
  return set;
}

// 弱点条目状态：active(仍活) / resolved(已修好)。
// 判据（2026-11-25 改）：resolved 需要 >= RESOLVE_REQUIRED_SCENES 个不同场景各答对至少一次，
// 且这些正确证据之后没有新的 wrong/confused。只在一个场景里连着对，仍算 active。
// 再犯则回退 active——这条和 DeepTutor 的 Dw 弱点诊断一致。
export function weaknessStatus(概念) {
  const e = loadEvidence().evidence[概念];
  const h = ((e && e.history) || []).slice();
  const cleared = scenesCleared(h);
  // 找最后一个非 correct 证据的位置；只有它之后的场景正确才算数
  let lastSetback = -1;
  h.forEach((x, i) => { if (x.type === 'wrong' || x.type === 'confused') lastSetback = i; });
  const afterSetback = lastSetback >= 0 ? h.slice(lastSetback + 1) : h;
  const clearedAfter = scenesCleared(afterSetback);
  const resolved = clearedAfter.size >= RESOLVE_REQUIRED_SCENES;
  return {
    概念,
    状态: resolved ? 'resolved' : 'active',
    已攻克场景: [...clearedAfter],
    已攻克场景数: clearedAfter.size,
    需要场景数: RESOLVE_REQUIRED_SCENES,
    累计场景: [...cleared],
    最近挫折: lastSetback >= 0 ? { 日期: h[lastSetback].date, 类型: h[lastSetback].type, 错点: h[lastSetback].错点 } : null,
    说明: resolved
      ? `已在 ${clearedAfter.size} 个不同场景各答对（>=${RESOLVE_REQUIRED_SCENES}），可判修好；再犯会退回 active`
      : clearedAfter.size === 0
        ? '还没有任何标了场景的答对证据——单次自测不算，换情境再验一次'
        : `只攻克了 ${clearedAfter.size} 个场景（${[...clearedAfter].join('/')}），还需 ${RESOLVE_REQUIRED_SCENES - clearedAfter.size} 个不同情境才结案`,
  };
}

// 证据分级：静态状态 + 近 30 天动态证据 → 现在到底算不算掌握。
export function masteryOf(概念, 静态状态 = '') {
  const e = loadEvidence().evidence[概念];
  const h = (e && e.history) || [];
  const recent = h.filter((x) => daysAgo(x.date) <= RECENCY_DAYS);
  const cnt = (t) => recent.filter((x) => x.type === t).length;
  const recentWrong = cnt('wrong'), recentCorrect = cnt('correct');
  const recentConfused = cnt('confused'), recentKnown = cnt('known');
  // 2026-11-25：判掌握看的是「几个不同场景对的」，不是「对了几次」
  const scenes = scenesCleared(recent);

  let 证据等级 = '证据不足';
  let 可视为已掌握 = false;
  let 说明 = '没有近期证据，沿用 03 静态状态；不要凭一次对话就判定已掌握';

  if (recentConfused > 0) {
    证据等级 = '明确未掌握';
    说明 = '近期自我报告"还卡"，不管静态状态是什么都不要当已掌握';
  } else if (recentWrong >= 3) {
    证据等级 = '高频未攻克';
    说明 = `近期错了 ${recentWrong} 次，属反复卡点，按高频病灶处理`;
  } else if (recentWrong > 0) {
    证据等级 = '不稳';
    说明 = `近期错过 ${recentWrong} 次，先按不稳处理，讲前确认前置`;
  } else if (scenes.size >= RESOLVE_REQUIRED_SCENES) {
    证据等级 = '证据支持已掌握（待确认）';
    可视为已掌握 = true;
    说明 = `已在 ${scenes.size} 个不同场景各答对（${[...scenes].join('/')}），可问一句确认，别自动标✔`;
  } else if (scenes.size === 1) {
    证据等级 = '同一场景答对（不足以下结论）';
    说明 = `只在「${[...scenes][0]}」这个场景对过，换一种题型/情境再验一次才结案；同一情境重复对不算`;
  } else if (recentCorrect > 0) {
    证据等级 = '答对但未标场景（不足以下结论）';
    说明 = `有 ${recentCorrect} 次答对但没记场景，无法判断是不是迁移成功；下次记场景再判`;
  } else if (recentKnown > 0) {
    证据等级 = '仅自报会了（不足以下结论）';
    说明 = '只有自我报告"会了"，没有答对证据，不要当已掌握';
  }

  return {
    概念, 静态状态, 证据等级, 可视为已掌握,
    依据: {
      近30天_错: recentWrong, 近30天_对: recentCorrect,
      近30天_自报卡: recentConfused, 近30天_自报会: recentKnown,
      近30天_不同场景数: scenes.size, 需要场景数: RESOLVE_REQUIRED_SCENES,
    },
    弱点状态: weaknessStatus(概念),
    总累计: e ? { correct: e.correct, wrong: e.wrong } : { correct: 0, wrong: 0 },
    说明,
  };
}
