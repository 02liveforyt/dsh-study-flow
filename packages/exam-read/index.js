// exam_read · host 侧
//
// 为什么要有这个工具：学习流的 agent 讲一道题之前得先知道「这题在第几页、题干在哪、
// 题图叫什么名字」。这三件事分散在三处——考卷索引表、_agent/ocr/<页>.txt、_slices 目录，
// agent 每次都要 grep → read → glob 走三轮，翻索引和拼路径的往返比讲题本身还费。
//
// 索引和 OCR 都是已经生成好的静态文件，所以这里只做「查表 + 截取 + 拼路径」：
// 不重新 OCR、不重新切图、不改任何数据源。找不到就如实报，并且分清楚是
// 「索引里没这个题号」还是「索引里有但图文件不见了」——这两种情况对 agent 的
// 下一步动作完全不同（前者换科目/换题号，后者只能看整页图或让用户重切）。

import fs from 'node:fs';
import path from 'node:path';
import { requireStudyRoot } from '@dsh-study-kit/study-config';

export const name = 'dsh-exam-read';
export const inject = ['tools'];

// 考卷目录不写死：它由用户自己放在数据根目录下，只要里面有 _agent/考卷索引.md 就认。
// 目录名可能是「期中-2026秋」这种，也可能是别的，所以这里只认结构不认名字。
const INDEX_DIR = '_agent';
const INDEX_NAME = '考卷索引.md';

// 根目录只有一个来源：study-config（向导写下的 config.json），这里不写死任何路径。
// 没初始化时 requireStudyRoot 会抛带中文说明的错，由 runExamRead 统一接住转成
// 工具返回值，所以加载期不会崩。
function studyRoot() {
  return requireStudyRoot();
}

// 扫数据根目录（最多往下两层），找出带考卷索引的目录，返回相对根目录的路径。
function discoverExams(root) {
  const found = [];
  const walk = (dir, depth) => {
    if (depth > 2) return;
    let entries;
    try {
      entries = fs.readdirSync(dir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const entry of entries) {
      if (!entry.isDirectory() || entry.name.startsWith('.') || entry.name === 'node_modules') continue;
      const full = path.join(dir, entry.name);
      if (fs.existsSync(path.join(full, INDEX_DIR, INDEX_NAME))) {
        found.push(toPosix(path.relative(root, full)));
        continue;
      }
      walk(full, depth + 1);
    }
  };
  walk(root, 1);
  return found;
}

// 定下这次查哪份考卷：给了名字就按名字找，没给就在根目录里扫。
function resolveExamDir(root, name) {
  if (name) {
    const dir = path.join(root, name);
    if (!fs.existsSync(path.join(dir, INDEX_DIR, INDEX_NAME))) {
      return { error: `指定的考卷目录里没有 ${INDEX_DIR}/${INDEX_NAME}：${toPosix(dir)}` };
    }
    return { dir, name: toPosix(path.relative(root, dir)) || name };
  }
  const found = discoverExams(root);
  if (found.length === 1) return { dir: path.join(root, found[0]), name: found[0] };
  if (!found.length) {
    return {
      error:
        `数据根目录下没找到考卷。每份考卷要放在自己的目录里，并且带 ${INDEX_DIR}/${INDEX_NAME}` +
        '（索引里要有「## 页码表」和「## 题号表」两张表）。',
    };
  }
  return { error: `数据根目录下有多份考卷：${found.join('、')}。请用 考卷 参数指定其中一份` };
}

// 返回给 agent 的路径一律正斜杠：它要直接塞进 Markdown 图片语法，
// Windows 的反斜杠在 ![](...) 里会被当转义符吃掉。
function toPosix(p) {
  return String(p).replace(/\\/g, '/');
}

// 同一轮里多题常常落在同一页，重复读同一个 OCR 文件纯属浪费。
// 用 mtime+size 做键，索引被重新生成后缓存自动失效，不会读到旧数据。
const fileCache = new Map();

function readCached(file) {
  try {
    const st = fs.statSync(file);
    const key = `${file}|${st.mtimeMs}|${st.size}`;
    const hit = fileCache.get(key);
    if (hit !== undefined) return hit;
    const text = fs.readFileSync(file, 'utf8');
    if (fileCache.size > 64) fileCache.clear();
    fileCache.set(key, text);
    return text;
  } catch {
    return null;
  }
}

function cleanCell(s) {
  return String(s == null ? '' : s).replace(/`/g, '').trim();
}

// 索引里整张原卷的页写成「?（原卷整张）」，把它归一成 "?"，
// 这样它能和页码表里页号那一列写成 ? 的那一行对上。
function normPage(p) {
  const t = String(p == null ? '' : p).trim();
  if (!t) return '';
  if (t.startsWith('?')) return '?';
  return t;
}

// "7" / "7-9" / "3,7,9-12" → [7] / [7,8,9] / ...，和 study-pdf 的 parsePageSpec 同口径
// （容忍全角逗号、范围反着写自动顺过来）；看不懂就返回 null。
function parseNumSpec(spec) {
  const out = [];
  for (const part of String(spec == null ? '' : spec).replace(/，/g, ',').split(',')) {
    const token = part.trim();
    if (!token) continue;
    const range = /^(\d+)\s*[-~－]\s*(\d+)$/.exec(token);
    if (range) {
      let from = Number(range[1]);
      let to = Number(range[2]);
      if (from > to) [from, to] = [to, from];
      for (let n = from; n <= to; n += 1) out.push(n);
      continue;
    }
    if (!/^\d+$/.test(token)) return null;
    out.push(Number(token));
  }
  return out.length ? out : null;
}

// 「本页题号」列写成「5、8、14」；没检测到的时候写成「（未检测到）」。
function splitNos(s) {
  const out = [];
  for (const part of String(s == null ? '' : s).replace(/[（）()]/g, ' ').split(/[、,，\s]+/)) {
    const m = /^(\d{1,2})$/.exec(part.trim());
    if (m) out.push(String(Number(m[1])));
  }
  return out;
}

function cells(line) {
  const t = String(line || '').trim();
  if (!t.startsWith('|')) return null;
  const body = t.replace(/^\|/, '').replace(/\|$/, '');
  return body.split('|').map(cleanCell);
}

// 索引是「## 表名 + 一张 markdown 表」的结构，按二级标题切段再按表头切列。
// 不用正则整体匹配表格：题号列里混着全角顿号、破折号、括号，正则很难写对，
// 逐行 split('|') 反而稳。
function parseIndex(text) {
  const pages = [];
  const questions = [];
  let mode = '';
  let headerSeen = false;
  for (const raw of String(text).split(/\r?\n/)) {
    const line = raw.trimEnd();
    const h = /^##\s+(.*)$/.exec(line);
    if (h) {
      const title = h[1].trim();
      mode = title.startsWith('页码') ? 'pages' : title.startsWith('题号') ? 'questions' : '';
      headerSeen = false;
      continue;
    }
    if (!mode) continue;
    const c = cells(line);
    if (!c) continue;
    if (!headerSeen) {
      headerSeen = true;
      continue;
    }
    // 表头下面那条 |---|---| 分隔行
    if (c.every((x) => x === '' || /^:?-{2,}:?$/.test(x))) continue;
    if (mode === 'pages') {
      // | 科目 | 页 | 图片 | OCR 文本 | 本页题号 | A 选项行 |
      pages.push({
        科目: c[0] || '',
        页: c[1] || '',
        图片: c[2] || '',
        ocr: c[3] || '',
        题号: splitNos(c[4] || ''),
      });
    } else {
      // | 题号 | 科目 | 页 | 图片 | 题图（切好的一题一张） |
      const no = String(Number(c[0] || ''));
      if (!no || no === 'NaN') continue;
      questions.push({
        题号: no,
        科目: c[1] || '',
        页: c[2] || '',
        图片: c[3] || '',
        题图: c[4] || '',
      });
    }
  }
  return { pages, questions };
}

function loadIndex(examDir) {
  const file = path.join(examDir, INDEX_DIR, INDEX_NAME);
  const text = readCached(file);
  if (text == null) return { error: `读不到考卷索引：${toPosix(file)}` };
  const index = parseIndex(text);
  if (index.questions.length === 0) {
    return { error: `索引里没解析出题号表，可能格式变了：${toPosix(file)}` };
  }
  return { index };
}

// 索引里实际出现了哪些科目、每科题号范围——用来校验参数和报错，不写死任何一份考卷的科目。
function subjectsOf(index) {
  const names = new Set();
  for (const row of index.pages) if (row.科目) names.add(row.科目);
  for (const row of index.questions) if (row.科目) names.add(row.科目);
  return [...names];
}

function rangeOf(index, subject) {
  const nos = index.questions
    .filter((x) => x.科目 === subject)
    .map((x) => Number(x.题号))
    .filter((n) => Number.isFinite(n))
    .sort((x, y) => x - y);
  if (!nos.length) return null;
  return { 起: nos[0], 止: nos[nos.length - 1], 共: nos.length };
}

function describeRanges(index) {
  return subjectsOf(index)
    .map((name) => {
      const r = rangeOf(index, name);
      return r ? `${name} ${r.起}-${r.止}` : `${name}（没有题号表）`;
    })
    .join('、');
}

// OCR 文本每行是「  y   x  文字」。前两行是 # 开头的注释，跳过。
// 坐标只用来定位，不进题干——题干要能直接贴给用户看。
function parseOcrLines(text) {
  const out = [];
  for (const raw of String(text).split(/\r?\n/)) {
    const line = raw.replace(/\s+$/, '');
    if (!line.trim()) continue;
    if (line.trimStart().startsWith('#')) continue;
    const m = /^\s*(\d+)\s+(\d+)\s+(.*)$/.exec(line);
    if (m) out.push({ y: Number(m[1]), x: Number(m[2]), text: m[3].trim() });
    else out.push({ y: null, x: null, text: line.trim() });
  }
  return out;
}

// OCR 把题号的点识别成三种：半角 . 、全角 ．、中文句号 。，还有顿号 、。
// 后面紧跟数字的要排除——「1.0」「0.8」这类图注刻度会被误当成第 1、0 题。
const QNUM = /^(\d{1,2})\s*[.．。、]\s*(?!\d)/;

function qnumOf(text) {
  const m = QNUM.exec(text);
  if (!m) return null;
  const n = Number(m[1]);
  if (!(n >= 1 && n <= 99)) return null;
  return n;
}

// 页面上的题号行，自上而下。这里做了单调过滤（后一个必须比前一个大），
// 这一步专门用来挡 OCR 噪声：坐标图里的刻度「1.0」「0.8」「0.6」单看行首都像「1.」「0.」，
// 但它们出现在后面的题号之后，不满足递增，被丢掉。
function questionAnchors(lines) {
  const anchors = [];
  let last = 0;
  for (let i = 0; i < lines.length; i += 1) {
    const n = qnumOf(lines[i].text);
    if (n === null || n <= last) continue;
    anchors.push({ no: n, index: i });
    last = n;
  }
  return anchors;
}

// 页脚行（「第2页共8页」「试卷第1页（共10页）」）不属于题干，从尾部剔掉。
// 只剔尾部：正文中间不会出现这种行，误删风险为零。
const FOOTER = /^((试卷)?第\s*\d+\s*页|共\s*\d+\s*页)/;

function sliceQuestion(lines, anchors, no) {
  const pos = anchors.findIndex((a) => a.no === no);
  if (pos < 0) return null;
  const start = anchors[pos].index;
  const next = anchors[pos + 1];
  const end = next ? next.index : lines.length;
  const body = lines.slice(start, end).map((l) => l.text);
  while (body.length && FOOTER.test(body[body.length - 1])) body.pop();
  return { text: body.join('\n'), lineCount: body.length, toPageEnd: !next };
}

function findPageRow(index, subject, pageKey) {
  return index.pages.find((r) => r.科目 === subject && normPage(r.页) === pageKey) || null;
}

// 索引里有些题的「题图」列写的是 —（生成索引时没匹配上），但 _slices/questions 里其实有
// <科目>_qNN_*.jpg。按「科目_qNN_」前缀找一次，唯一命中就用，并在说明里讲明来源不是索引。
function findSliceByNumber(examDir, subject, no) {
  const dir = path.join(examDir, '_slices', 'questions');
  const prefix = `${subject}_q${String(no).padStart(2, '0')}_`;
  try {
    const hit = fs.readdirSync(dir).filter((f) => f.startsWith(prefix) && f.toLowerCase().endsWith('.jpg'));
    if (hit.length) return path.join(dir, hit[0]);
  } catch {
    /* 目录不在就当没有 */
  }
  return null;
}

// 切好的题图文件名里带着真实页号（如 <科目>_q07_p12.jpg），这是比索引反查表更硬的证据：
// 索引对落在「整张原卷」上的题只写 ?（原卷整张），拿它去翻 OCR 会翻到试卷说明页里的
// 「在草稿纸上答题无效」这类文字。从文件名反推页号就能取到真正那一页。
function pageFromSlicePath(p) {
  const m = /_p(\d{1,2})\.jpg$/i.exec(String(p || ''));
  return m ? String(Number(m[1])) : '';
}

function buildQuestionItem(q, index, notes, examDir) {
  const exam = examDir;
  const no = Number(q.题号);
  const item = {
    科目: q.科目,
    题号: String(no),
    页: q.页,
    题图: null,
    题图存在: false,
    题图来源: 'none',
    整页图: null,
    整页图存在: false,
    题干: '',
    行数: 0,
  };

  const sliceRel = cleanCell(q.题图);
  if (sliceRel && sliceRel !== '—' && sliceRel !== '-' && sliceRel !== '?') {
    const full = path.join(exam, sliceRel);
    item.题图 = toPosix(full);
    item.题图存在 = fs.existsSync(full);
    item.题图来源 = 'index';
    if (!item.题图存在) {
      notes.push(`${q.科目} 第 ${no} 题：索引里记了题图但文件不存在（${toPosix(full)}），只能看整页图`);
    }
  } else {
    const found = findSliceByNumber(examDir, q.科目, no);
    if (found) {
      item.题图 = toPosix(found);
      item.题图存在 = true;
      item.题图来源 = 'slices-dir';
      notes.push(`${q.科目} 第 ${no} 题：索引里没写题图，按文件名在 _slices/questions 里匹配到 ${path.basename(found)}`);
    } else {
      notes.push(`${q.科目} 第 ${no} 题：索引和 _slices 里都没有这题的题图，只能看整页图`);
    }
  }

  // 索引页号是「?」或页码表里查不到这一行时，用题图文件名里的页号补上。
  // 「?」要无条件替换：页码表里那条「? 原卷整张」确实有 OCR，但那是整张原卷的
  // 大长条（混着封面、说明页、别的科目），拿它截题会截到说明页上的答题须知。
  // 题图文件名里的页号指向分页扫描，比它可靠。
  let pageKey = normPage(q.页);
  let pageRow = findPageRow(index, q.科目, pageKey);
  if ((!pageRow || !pageRow.ocr || pageKey === '?') && item.题图) {
    const derived = pageFromSlicePath(item.题图);
    const derivedRow = derived ? findPageRow(index, q.科目, derived) : null;
    if (derivedRow && derivedRow.ocr) {
      pageKey = derived;
      pageRow = derivedRow;
      item.页 = derived;
      notes.push(`${q.科目} 第 ${no} 题：索引里这题只记了「${q.页}」，页号按题图文件名补成第 ${derived} 页`);
    }
  }

  // 整页图优先用页码表那一行的图：页号修正以后它才是对的整页，
  // 索引反查表里那条「原卷整张」是条大长条，能不用就不用。
  const pageImgRel = cleanCell(pageRow && pageRow.图片 ? pageRow.图片 : q.图片);
  if (pageImgRel && pageImgRel !== '—' && pageImgRel !== '-') {
    const full = path.join(exam, pageImgRel);
    item.整页图 = toPosix(full);
    item.整页图存在 = fs.existsSync(full);
    if (!item.整页图存在) {
      notes.push(`${q.科目} 第 ${no} 题：整页图文件不存在（${toPosix(full)}）`);
    }
  }

  if (!pageRow || !pageRow.ocr) {
    notes.push(`${q.科目} 第 ${no} 题：索引页码表里找不到这一页的 OCR 文本，题干为空`);
    return item;
  }

  const ocrFile = path.join(exam, pageRow.ocr);
  const text = readCached(ocrFile);
  if (text == null) {
    notes.push(`${q.科目} 第 ${no} 题：OCR 文件读不到（${toPosix(ocrFile)}），题干为空`);
    return item;
  }

  const lines = parseOcrLines(text);
  const anchors = questionAnchors(lines);
  const hit = sliceQuestion(lines, anchors, no);
  if (hit) {
    item.题干 = hit.text;
    item.行数 = hit.lineCount;
    if (hit.toPageEnd) {
      notes.push(`${q.科目} 第 ${no} 题：题干一直截到页尾，可能续到下一页，必要时看整页图确认`);
    }
  } else {
    // OCR 把题号识别漏了（印在页边、和上一行粘住）。这时候猜边界只会切错，
    // 干脆给整页原文，让 agent 自己找——宁可多给，不可少给。
    item.题干 = lines.map((l) => l.text).join('\n');
    item.行数 = lines.length;
    notes.push(`第 ${no} 题的起始行没识别出来，这是整页文本`);
  }
  return item;
}

function buildPageItem(pageRow, index, notes, examDir) {
  const exam = examDir;
  const item = {
    科目: pageRow.科目,
    页: pageRow.页,
    整页图: null,
    整页图存在: false,
    题号: pageRow.题号,
    OCR全文: '',
    行数: 0,
  };

  const pageImgRel = cleanCell(pageRow.图片);
  if (pageImgRel && pageImgRel !== '—' && pageImgRel !== '-') {
    const full = path.join(exam, pageImgRel);
    item.整页图 = toPosix(full);
    item.整页图存在 = fs.existsSync(full);
    if (!item.整页图存在) {
      notes.push(`第 ${pageRow.页} 页（${pageRow.科目}）：整页图文件不存在（${toPosix(full)}）`);
    }
  }

  if (!pageRow.ocr) {
    notes.push(`第 ${pageRow.页} 页（${pageRow.科目}）：索引里没有 OCR 文本`);
    return item;
  }
  const ocrFile = path.join(exam, pageRow.ocr);
  const text = readCached(ocrFile);
  if (text == null) {
    notes.push(`第 ${pageRow.页} 页（${pageRow.科目}）：OCR 文件读不到（${toPosix(ocrFile)}）`);
    return item;
  }
  const lines = parseOcrLines(text);
  item.OCR全文 = lines.map((l) => l.text).join('\n');
  item.行数 = lines.length;
  // 题号以 OCR 现场扫出来的为准（和题干截取同一口径）；扫不出来才退回索引表里那一列。
  const anchors = questionAnchors(lines);
  if (anchors.length) item.题号 = anchors.map((a) => String(a.no));
  return item;
}

function runExamRead(args) {
  const a = args || {};
  const subject = String(a.科目 == null ? '' : a.科目).trim();
  const noSpec = String(a.题号 == null ? '' : a.题号).trim();
  const pageSpec = String(a.页码范围 == null ? '' : a.页码范围).trim();
  const examName = String(a.考卷 == null ? '' : a.考卷).trim();

  if (!subject && !noSpec && !pageSpec) {
    return { ok: false, error: '至少给一个参数：科目 / 题号 / 页码范围' };
  }

  let root;
  try {
    root = studyRoot();
  } catch (error) {
    return { ok: false, error: error.message };
  }

  const resolved = resolveExamDir(root, examName);
  if (resolved.error) return { ok: false, error: resolved.error };
  const examDir = resolved.dir;

  const loaded = loadIndex(examDir);
  if (loaded.error) return { ok: false, error: loaded.error };
  const index = loaded.index;

  const subjects = subjectsOf(index);
  if (subject && !subjects.includes(subject)) {
    return {
      ok: false,
      error: `这份考卷里没有「${subject}」。索引里的科目是：${subjects.join('、') || '（没解析出科目）'}`,
    };
  }
  if (noSpec && !subject) {
    return {
      ok: false,
      error: `题号是按科目各自从 1 编号的，查题号必须同时给科目。这份考卷的题号范围：${describeRanges(index)}`,
    };
  }

  const notes = [];

  if (noSpec) {
    const nos = parseNumSpec(noSpec);
    if (nos === null) {
      return { ok: false, error: `看不懂的题号：${noSpec}（写法如 7 / 7-9 / 3,7,9-12）` };
    }
    const wanted = [...new Set(nos)].sort((x, y) => x - y);
    const items = [];
    const missing = [];
    for (const no of wanted) {
      const q = index.questions.find((x) => x.科目 === subject && Number(x.题号) === no);
      if (!q) {
        missing.push(no);
        continue;
      }
      items.push(buildQuestionItem(q, index, notes, examDir));
    }

    if (items.length === 0) {
      const all = index.questions
        .filter((x) => x.科目 === subject)
        .map((x) => Number(x.题号))
        .sort((x, y) => x - y);
      const span = all.length ? `${all[0]}-${all[all.length - 1]}` : '（没有该科目）';
      return {
        ok: false,
        error: `索引里没有 ${subject} 第 ${missing.join('、')} 题。${subject}的题号范围是 ${span}，共 ${all.length} 道`,
      };
    }

    if (missing.length) {
      notes.push(`索引里没有 ${subject} 第 ${missing.join('、')} 题，已跳过`);
    }
    if (pageSpec) {
      notes.push(`同时给了题号和页码范围，按题号处理，页码范围「${pageSpec}」没用到`);
    }
    return { ok: true, 考卷: resolved.name, items, 说明: notes.join('；') };
  }

  // 只给页码范围：返回该页全部题号 + 整页 OCR 全文。
  // 注意不同科目的页号会重号（同一份卷子里第 9 页可能既是数学也是化学），不给科目就全部返回。
  const pages = parseNumSpec(pageSpec);
  if (pages === null) {
    return { ok: false, error: `看不懂的页码范围：${pageSpec}（写法如 12 / 12-13 / 3,7）` };
  }
  const wantedPages = [...new Set(pages)].sort((x, y) => x - y);
  const rows = [];
  const notFound = [];
  for (const p of wantedPages) {
    const hits = index.pages.filter((r) => normPage(r.页) === String(p) && (!subject || r.科目 === subject));
    if (!hits.length) {
      notFound.push(p);
      continue;
    }
    rows.push(...hits);
  }

  if (!rows.length) {
    const scope = subject ? `${subject}的` : '';
    return { ok: false, error: `索引里没有${scope}第 ${notFound.join('、')} 页` };
  }
  if (notFound.length) notes.push(`索引里没有第 ${notFound.join('、')} 页，已跳过`);

  const items = rows.map((r) => buildPageItem(r, index, notes, examDir));
  return { ok: true, 考卷: resolved.name, items, 说明: notes.join('；') };
}

function pageLabel(p) {
  return String(p == null ? '' : p).startsWith('?') ? '整张原卷' : `第 ${p} 页`;
}

function render(_args, value) {
  if (!value || value.ok !== true) {
    const msg = (value && value.error) || (value && value.说明) || 'exam_read 失败';
    return [{ type: 'text', text: String(msg) }];
  }
  const parts = [];
  for (const it of value.items || []) {
    if (Object.prototype.hasOwnProperty.call(it, '题干')) {
      parts.push(`### ${it.科目} 第 ${it.题号} 题 · ${pageLabel(it.页)}`);
      if (it.题图) parts.push(`![](${it.题图})`);
      else parts.push('（没有切好的题图，看整页图）');
      parts.push(it.题干 || '（题干为空）');
    } else {
      parts.push(`### ${pageLabel(it.页)}${it.科目 ? ` · ${it.科目}` : ''}`);
      if (it.整页图) parts.push(`![](${it.整页图})`);
      parts.push(`本页题号：${(it.题号 || []).join('、') || '（未检测到）'}`);
      parts.push(it.OCR全文 || '（没有 OCR 文本）');
    }
    parts.push('');
  }
  if (value.说明) parts.push(`> ${value.说明}`);
  return [{ type: 'text', text: parts.join('\n').trim() }];
}

const examReadTool = {
  name: 'exam_read',
  description:
    '讲某道题之前先调它，一次拿到题干和题图。不要自己 grep 考卷索引、不要自己 read _agent/ocr 下的文本、' +
    '不要自己拼 _slices 路径——那套要走三次往返，这个工具一次给全。' +
    '返回的「题图」是已经切好的一题一张图（绝对路径、正斜杠），直接塞进 Markdown 图片语法 ![](题图) 贴给用户看，' +
    '不用再 read_image；只有题图缺失、或题目带图形/表格/学生笔迹要看清时，才看「整页图」。' +
    '「题干」是 OCR 文本，公式和符号可能有误（如 MnO2 的下标、上下标、化学式里的数字），讲之前按学科常识判断，拿不准就看题图。' +
    '一次可以查多题（题号写 "3,7,9-12"），不要一题一次调用。' +
    '题号按科目各自从 1 编号，查题号必须同时给科目；只给「页码范围」时返回该页全部题号 + 整页 OCR 全文。' +
    '不同科目的页号会重号，只查页时建议带上科目。' +
    '科目名以这份考卷的索引里出现的为准；数据根目录下有多份考卷时用「考卷」指定哪一份。',
  parameters: {
    type: 'object',
    additionalProperties: false,
    properties: {
      考卷: {
        type: 'string',
        description: '考卷目录名（数据根目录下的相对路径，如 期中-2026秋）。只有一份考卷时可以省略',
      },
      科目: {
        type: 'string',
        description: '科目名，以考卷索引里出现的为准。查题号时必填（题号各科独立编号）',
      },
      题号: {
        anyOf: [{ type: 'string' }, { type: 'number' }],
        description: '题号，支持 7 / 7-9 / 3,7,9-12（全角逗号也认）。一次给多题，别一题一次调用',
      },
      页码范围: {
        anyOf: [{ type: 'string' }, { type: 'number' }],
        description: '不想查题号、只想看某页时用：12 / 12-13 / 3,7。返回该页全部题号 + 整页 OCR 全文',
      },
    },
    required: [],
  },
  output: {
    schema: {
      type: 'object',
      properties: {
        ok: { type: 'boolean' },
        items: { type: 'array', items: { type: 'object' } },
        说明: { type: 'string' },
        error: { type: 'string' },
      },
      required: ['ok'],
    },
    render: (_args, value) => render(_args, value),
  },
  execute: runExamRead,
};
examReadTool.handler = examReadTool.execute;

export function apply(ctx) {
  try {
    ctx.effect(() => ctx.tools.register(examReadTool), 'dsh-exam-read: exam_read tool');
  } catch (error) {
    // 单个工具注册失败不该拖垮整个 fiber
    ctx.logger?.error?.('dsh-exam-read: register failed', error);
  }
}
