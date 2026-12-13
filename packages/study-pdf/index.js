// 泊PDF · host 侧
// 把 _agent/tools/pdfread.py 包成一个 agent 可直接调的 pdf_read 工具。
//
// 为什么要包：学习流的 agent 在 Windows 上常常不肯（或不会）拼 python 命令行，
// 于是宁可自己 read_image 整页——一页 1548×2188 约 5.6K token，同一张图读好几遍。
// pdfread 本来就能按页取字 / only-OCR-once / 裁剪降 token，但它是个 CLI，
// agent 得自己记得参数。包成工具以后只剩「action + 页」两个概念。
//
// 约定：
//   - 不改 pdfread.py，只做参数转发；它的 stdout 原文照回，不重排。
//   - 相对路径按 study-config 的数据根目录（向导写下的 config.json）解析，agent 不必写全路径。

import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { requireStudyRoot } from '@dsh-study-kit/study-config';

export const name = 'dsh-study-pdf';
export const inject = ['tools'];

const PY_SCRIPT_CANDIDATES = [
  '_agent/tools/pdfread.py',
  '_agent/tools/PDFread.py',
];

const ACTIONS = ['info', 'toc', 'find', 'text', 'md', 'img', 'ocr', 'qindex', 'slice'];

// 根目录只有一个来源：study-config（向导写下的 config.json），这里不写死任何路径。
// 没初始化时 requireStudyRoot 会抛带中文说明的错，由 execute 统一接住转成
// 工具返回值，所以加载期不会崩。
function studyRoot() {
  return requireStudyRoot();
}

function resolvePdf(input) {
  if (!input) return '';
  const raw = String(input).trim().replace(/^["']|["']$/g, '');
  if (!raw) return '';
  if (path.isAbsolute(raw)) return raw;
  return path.join(studyRoot(), raw);
}

function findScript() {
  const root = studyRoot();
  for (const rel of PY_SCRIPT_CANDIDATES) {
    const full = path.join(root, rel);
    if (fs.existsSync(full)) return full;
  }
  return path.join(root, PY_SCRIPT_CANDIDATES[0]);
}

function pythonBin() {
  // Windows 上多数环境只有 python；有 PYTHON 环境变量就听它的。
  return process.env.PYTHON || 'python';
}

function runPdfread(args) {
  const script = findScript();
  if (!fs.existsSync(script)) {
    return { ok: false, error: `找不到 pdfread.py：${script}` };
  }
  const res = spawnSync(pythonBin(), ['-X', 'utf8', script, ...args], {
    cwd: studyRoot(),
    encoding: 'utf8',
    maxBuffer: 64 * 1024 * 1024,
    windowsHide: true,
  });
  if (res.error) {
    return { ok: false, error: `启动 python 失败：${res.error.message}` };
  }
  const stdout = (res.stdout || '').trim();
  const stderr = (res.stderr || '').trim();
  const ok = res.status === 0;
  const out = { ok, action: args[0], stdout };
  if (stderr) out.stderr = stderr;
  if (!ok) out.exitCode = res.status;
  return out;
}

// "12" / "12-13" / "3,7,9-12" → [12] / [12,13] / ...，和 pdfread.py 的 parse_pages
// 同口径（容忍全角逗号、范围反着写自动顺过来）；看不懂就返回 null。
function parsePageSpec(spec) {
  const pages = [];
  for (const part of String(spec == null ? '' : spec).replace(/，/g, ',').split(',')) {
    const token = part.trim();
    if (!token) continue;
    const range = /^(\d+)\s*-\s*(\d+)$/.exec(token);
    if (range) {
      let from = Number(range[1]);
      let to = Number(range[2]);
      if (from > to) [from, to] = [to, from];
      for (let n = from; n <= to; n += 1) pages.push(n);
      continue;
    }
    if (!/^\d+$/.test(token)) return null;
    pages.push(Number(token));
  }
  return pages.length ? pages : null;
}

// slice：按题号批量裁题。
// 页码来源优先级：调用方给的 map > 卷子自带的 qindex.json > 现场跑 qindex 建一份。
// 早期版本只认 map，理由是「扫描件没文字层、定位不可靠」；后来 qindex 把 OCR 行
// 都缓存下来了，同一份卷子第二次起是免费的，自动定位才成为可能。
function qindexPath(pdf) {
  return path.join(path.dirname(pdf), '_pdftext', path.basename(pdf, path.extname(pdf)), 'qindex.json');
}

function readQindex(pdf) {
  try {
    const raw = fs.readFileSync(qindexPath(pdf), 'utf8');
    const data = JSON.parse(raw);
    if (data && data.map && typeof data.map === 'object') return data;
  } catch {
    /* 没建过或坏了，交给上层重跑 */
  }
  return null;
}

function buildQindex(pdf, extra) {
  const argv = ['qindex', pdf];
  if (extra && Number.isFinite(extra.dpi)) argv.push('--dpi', String(extra.dpi));
  if (extra && extra.fresh) argv.push('--fresh');
  const res = runPdfread(argv);
  const data = readQindex(pdf);
  return { res, data };
}

function hasBoxes(data) {
  const detail = data && data.detail;
  if (!detail) return false;
  return Object.values(detail).some((row) => row && Array.isArray(row.box));
}

function sliceQuestions(a, pdf) {
  let map = a.map;
  let indexNote = '';
  let indexData = null;

  if (!map || typeof map !== 'object' || Array.isArray(map)) {
    indexData = readQindex(pdf);
    // 早期版本的 qindex.json 只有「题号→页码」，没有纵向区间。这种索引会让
    // slice 退化成整页渲（一页 400KB+），所以见到就重建一次，别拿旧档凑合。
    if (indexData && !hasBoxes(indexData)) {
      indexData = null;
    }
    if (indexData) {
      indexNote = `（用已有 qindex，${Object.keys(indexData.map).length} 个题号）`;
    } else {
      const built = buildQindex(pdf, { dpi: a.dpi, fresh: a.fresh });
      indexData = built.data;
      if (!indexData) {
        return {
          ok: false,
          action: 'slice',
          error:
            '没给 map，自动建题号索引也失败了。' +
            ((built.res && (built.res.error || built.res.stderr || built.res.stdout)) || '') +
            '。可以改用 action=qindex 先看一眼，或直接传 map：{"1":"12","2":"12-13"}',
        };
      }
      indexNote = `（现场建索引，${Object.keys(indexData.map).length} 个题号）`;
    }
    map = indexData.map;
  }

  const entries = Object.entries(map)
    .map(([no, spec]) => [String(no).trim(), String(spec == null ? '' : spec).trim()])
    .filter(([no, spec]) => no && spec);
  if (entries.length === 0) {
    return {
      ok: false,
      action: 'slice',
      error: 'map 里没有可用的「题号→页码」，例如 {"1":"12"}',
    };
  }
  if (a.only != null) {
    // only: "1-5" / "3,7" —— 只想裁几道，别把整卷渲一遍。
    const want = parsePageSpec(String(a.only));
    if (want) {
      const keep = new Set(want.map(String));
      const filtered = entries.filter(([no]) => keep.has(no));
      if (filtered.length === 0) {
        return { ok: false, action: 'slice', error: `only=${a.only} 在索引里没有对应题号` };
      }
      entries.length = 0;
      entries.push(...filtered);
    }
  }

  const outDir = a.out
    ? resolvePdf(a.out)
    : path.join(studyRoot(), '_agent', 'scratch', 'pdf-slice', path.basename(pdf, path.extname(pdf)));
  try {
    fs.mkdirSync(outDir, { recursive: true });
  } catch (error) {
    return { ok: false, action: 'slice', error: `建不了输出目录：${outDir}（${(error && error.message) || error}）` };
  }

  const lines = [`[slice] ${pdf}${indexNote}`, `[slice] out=${outDir}`];
  const items = [];
  let failures = 0;

  for (const [no, spec] of entries) {
    const pages = parsePageSpec(spec);
    if (pages === null) {
      failures += 1;
      items.push({ no, pages: spec, file: null, bytes: 0, files: [], error: `看不懂的页码：${spec}` });
      lines.push(`题${no}  页 ${spec}  FAIL 看不懂的页码`);
      continue;
    }
    const safeNo = no.replace(/[^\w.-]+/g, '_');
    const files = [];
    const errors = [];
    // 索引里有纵向区间（box）就按它裁；没有就整页渲。
    // 裁完必须留一圈白边，否则题号会贴边，视觉读起来像被切掉。
    const hit = indexData && indexData.detail && indexData.detail[no];
    const autoBox = !a.box && hit && Array.isArray(hit.box) ? hit.box.join(',') : '';
    for (const page of pages) {
      const file = path.join(outDir, `q${safeNo}_p${page}.png`);
      const argv = ['img', pdf, String(page), '--dpi', String(Number.isFinite(a.dpi) ? a.dpi : 150), '--out', file];
      if (a.box) argv.push('--box', String(a.box));
      else if (autoBox && hit.page === page) argv.push('--box', autoBox);
      if (a.trim) argv.push('--trim');
      const res = runPdfread(argv);
      if (res && res.ok && fs.existsSync(file)) files.push(file);
      else errors.push(`p${page}: ${(res && (res.error || res.stderr || res.stdout)) || '渲染失败'}`);
    }
    const first = files[0] || null;
    let bytes = 0;
    if (first) {
      try {
        bytes = fs.statSync(first).size;
      } catch {
        bytes = 0;
      }
    }
    if (!first) failures += 1;
    const item = { no, pages: spec, file: first, bytes, files };
    if (errors.length) item.error = errors.join('; ');
    items.push(item);
    lines.push(
      `题${no}  页 ${spec}  →  ${first || '(没渲染出来)'}${first ? `  ${Math.round(bytes / 1024)} KB` : ''}` +
        (errors.length ? `  FAIL ${errors.join('; ')}` : ''),
    );
  }

  const value = { ok: failures === 0, action: 'slice', stdout: lines.join('\n'), items, out: outDir };
  if (failures !== 0) value.error = `${failures}/${entries.length} 道题没渲染出来，详见输出`;
  return value;
}

function render(value) {
  // 给模型看的正文：pdfread 的输出本身已经排版好了，别包成 JSON 再套一层。
  if (!value || value.ok !== true) {
    const msg = (value && (value.error || value.stderr || value.stdout)) || 'pdf_read 失败';
    return [{ type: 'text', text: String(msg) }];
  }
  return [{ type: 'text', text: value.stdout || '(没有输出)' }];
}

const pdfReadTool = {
  name: 'pdf_read',
  description:
    '省 token 地读 PDF。先 action=info 看页数与有没有文字层；有文字层就 text/md/find，' +
    '纯扫描件先 ocr（同一 PDF 同一页只 OCR 一次，之后免费），要看图形/表格/手写才 img。' +
    '整页太贵用 img + box 裁题 + trim 去白边。pdf 参数可写工作区相对路径。' +
    'qindex=建「题号→页码」索引：扫描件会 OCR 一遍（行级结果缓存，第二次免费），' +
    '输出每页有哪些题号、跳号、以及被丢掉的解析区重复题号；整卷只做一次。' +
    'slice=按题批量裁题：不给 map 就用 qindex.json 自动定位（没有就现场建一份），' +
    '给了 map 就按 map 来（map 优先，可覆盖个别题的页码）；' +
    '每题按索引里的纵向区间裁成一张 PNG（不是整页），输出到 out 目录' +
    '（缺省 _agent/scratch/pdf-slice/<PDF 名>/），返回 items: [{no,pages,file,bytes,files}]。',
  parameters: {
    type: 'object',
    additionalProperties: false,
    properties: {
      action: {
        type: 'string',
        enum: ACTIONS,
        description:
          'info=总览（页数/有无文字层/字符量/书签）；toc=列书签；find=文字层搜词只回页码；' +
          'text=取某页文字；md=某页转轻量 markdown；img=渲染某页 PNG；ocr=扫描件 OCR；' +
          'qindex=建题号索引；slice=按题号批量裁题（不给 map 就自动定位）',
      },
      pdf: { type: 'string', description: 'PDF 路径，可写工作区相对路径' },
      pages: {
        type: 'string',
        description: '页范围，如 "5" / "1-20" / "3,7,9-12"。img 只取第一页。info/toc 可省。qindex 可只扫部分页。',
      },
      keyword: { type: 'string', description: 'find 用的关键词' },
      dpi: { type: 'number', description: 'img/ocr/qindex/slice 的渲染 dpi，默认 150；看清字 120 就够，更省' },
      box: {
        type: 'string',
        description: 'img 的裁剪框 "x0,y0,x1,y1"，单位 PDF 点（1 点=1/72 英寸，A4 约 595×842）',
      },
      trim: { type: 'boolean', description: 'img 时自动去掉四周白边' },
      out: { type: 'string', description: 'img/md/slice 的输出路径；slice 是输出目录，可写工作区相对路径' },
      map: {
        type: 'object',
        additionalProperties: { type: 'string' },
        description:
          'slice 用：题号→页码/页码范围，如 {"1":"12","2":"12-13"}。不给就用 qindex 自动定位；给了就以它为准',
      },
      only: {
        type: 'string',
        description: 'slice 用：只裁这几道，如 "1-5" / "3,7"。缺省整卷都裁',
      },
      max_q: { type: 'number', description: 'qindex 用：最大题号，超过当噪声丢掉，默认 60' },
      join: { type: 'boolean', description: 'text 时不打印页标记' },
      clean: { type: 'boolean', description: 'text 时去页码与多余空行' },
      limit: { type: 'number', description: 'find 最多看多少页命中' },
      context: { type: 'number', description: 'find 每处命中返回的上下文字符数' },
      depth: { type: 'number', description: 'toc 的层级深度' },
      fresh: { type: 'boolean', description: 'ocr/qindex 时忽略缓存重做' },
    },
    required: ['action', 'pdf'],
  },
  output: {
    schema: { type: 'object' },
    render: (_args, value) => render(value),
  },
  execute: async (args) => {
    const a = args || {};
    const action = String(a.action || '').trim();
    if (!ACTIONS.includes(action)) {
      return { ok: false, error: `action 只能是 ${ACTIONS.join('/')}` };
    }
    try {
      requireStudyRoot();
    } catch (error) {
      return { ok: false, error: error.message };
    }
    const pdf = resolvePdf(a.pdf);
    if (!pdf) return { ok: false, error: '缺少 pdf 参数' };
    if (!fs.existsSync(pdf)) return { ok: false, error: `文件不存在：${pdf}` };

    // slice 不走位置参数的 pages：每题页码在 map 里各给各的。
    if (action === 'slice') return sliceQuestions(a, pdf);

    const argv = [action, pdf];
    const needsPages = ['text', 'md', 'img', 'ocr'].includes(action);
    if (needsPages) {
      const pages = String(a.pages || '').trim();
      if (!pages) return { ok: false, error: `${action} 需要 pages，例如 "5" 或 "3,7"` };
      argv.push(pages);
    }
    if (action === 'find') {
      const kw = String(a.keyword || '').trim();
      if (!kw) return { ok: false, error: 'find 需要 keyword' };
      argv.push(kw);
    }

    // 顺序按 argparse 的习惯排：位置参数在前，可选参数在后
    if (action === 'text') {
      if (a.join) argv.push('--join');
      if (a.clean) argv.push('--clean');
    } else if (action === 'find') {
      if (Number.isFinite(a.limit)) argv.push('--limit', String(a.limit));
      if (Number.isFinite(a.context)) argv.push('--context', String(a.context));
    } else if (action === 'toc') {
      if (Number.isFinite(a.depth)) argv.push('--depth', String(a.depth));
    } else if (action === 'img') {
      if (Number.isFinite(a.dpi)) argv.push('--dpi', String(a.dpi));
      if (a.box) argv.push('--box', String(a.box));
      if (a.trim) argv.push('--trim');
      if (a.out) argv.push('--out', resolvePdf(a.out));
    } else if (action === 'md') {
      if (a.out) argv.push('--out', resolvePdf(a.out));
    } else if (action === 'ocr') {
      if (Number.isFinite(a.dpi)) argv.push('--dpi', String(a.dpi));
      if (a.fresh) argv.push('--fresh');
    } else if (action === 'qindex') {
      if (a.pages) argv.push('--pages', String(a.pages).trim());
      if (Number.isFinite(a.dpi)) argv.push('--dpi', String(a.dpi));
      if (a.fresh) argv.push('--fresh');
      if (Number.isFinite(a.max_q)) argv.push('--max-q', String(a.max_q));
    }

    return runPdfread(argv);
  },
};
pdfReadTool.handler = pdfReadTool.execute;

export function apply(ctx) {
  try {
    ctx.effect(() => ctx.tools.register(pdfReadTool), 'dsh-study-pdf: pdf_read tool');
  } catch (error) {
    // 单个工具注册失败不该拖垮整个 fiber
    ctx.logger?.error?.('dsh-study-pdf: register failed', error);
  }
}
