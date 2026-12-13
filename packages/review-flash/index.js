// 错题点闪卡：agent 思考时在输入框上方随机翻一条易错点 / 易忘知识。
//
// 数据来源是笔记根目录下所有叫「易错点」的目录里的 md 合集，条目按
// `A. 易错点` / `B. 易忘知识` 分两类收——只记错误点，不记整道题。
// 根目录从 study-config 拿（向导写的 config.json），这里不写死任何路径。

import { promises as fs } from 'node:fs';
import path from 'node:path';
import { studyRoot } from '@dsh-study-kit/study-config';

export const name = 'dsh-review-flash';
export const inject = ['webServer'];

const API = '/api/dsh-review-flash';
const LOOPBACK = new Set(['127.0.0.1', '::1', '::ffff:127.0.0.1']);
const MISTAKE_DIR = '易错点';
const MAX_DEPTH = 4;

// 目录名用英文的，闪卡上显示中文学科名，颜色和排序才认得。
const SUBJECT_ALIASES = {
  Math: '数学',
  Chinese: '语文',
  English: '英语',
  Physics: '物理',
  Chemistry: '化学',
  Biology: '生物',
};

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

// `### A. 易错点` → 易错点；`#### B. 易忘知识` → 易忘知识；`### 1.1 走近细胞` → 节名
function headingKind(text) {
  const t = text.trim();
  if (/^[A-Z][.、]\s*易错点/.test(t)) return { kind: '易错点' };
  if (/^[A-Z][.、]\s*易忘知识/.test(t)) return { kind: '易忘知识' };
  return null;
}

function stripHeadingPrefix(text) {
  return text.trim().replace(/^[一二三四五六七八九十百]+、\s*/, '').replace(/^\d+(\.\d+)*\s+/, '').trim();
}

// 去掉 markdown 粗体、行内代码、列表符号
function cleanInline(text) {
  return String(text)
    .replace(/^\s*[-*+]\s+/, '')
    .replace(/\*\*(.+?)\*\*/g, '$1')
    .replace(/`([^`]+)`/g, '$1')
    .trim();
}

export function parseMistakes(raw, subject, fallbackChapter) {
  const lines = String(raw).split(/\r?\n/);
  const out = [];
  let chapter = fallbackChapter || '';
  let section = '';
  let kind = '';

  for (const line of lines) {
    const h4 = /^####\s+(.*)$/.exec(line);
    if (h4) {
      const hit = headingKind(h4[1]);
      if (hit) kind = hit.kind;
      else section = stripHeadingPrefix(h4[1]);
      continue;
    }
    const h3 = /^###\s+(.*)$/.exec(line);
    if (h3) {
      const hit = headingKind(h3[1]);
      if (hit) kind = hit.kind;
      else section = stripHeadingPrefix(h3[1]);
      continue;
    }
    const h2 = /^##\s+(.*)$/.exec(line);
    if (h2) {
      const hit = headingKind(h2[1]);
      if (hit) kind = hit.kind;
      else { chapter = stripHeadingPrefix(h2[1]); section = ''; }
      continue;
    }
    if (!kind) continue;
    const item = /^\d+[.、)]\s+(.*)$/.exec(line);
    if (item) {
      let text = cleanInline(item[1]);
      if (text.length < 4) continue;
      out.push({ subject, chapter, section, kind, text });
      continue;
    }
    // 续行：缩进的 `   - xxx` 子项，或紧跟在条目后面的非缩进段落。
    // 只在「上一条刚收过、且还没遇到新标题」时并入，避免把正文段落错接。
    if (!out.length) continue;
    const last = out[out.length - 1];
    const continuation = /^\s+[-*+]\s+(.*)$/.exec(line) || /^\s*[-*+]\s+(.*)$/.exec(line);
    if (continuation) {
      const extra = cleanInline(continuation[1]);
      if (extra.length < 4) continue;
      last.lines = last.lines || [last.text];
      last.lines.push(extra);
      continue;
    }
    // 非缩进、非列表的整段文字：只在紧邻上一行时并入（中间不能隔空行）
    if (!/^\s/.test(line) && /^[^\s#>|]/.test(line)) {
      const extra = cleanInline(line);
      if (extra.length < 8) continue;
      last.lines = last.lines || [last.text];
      last.lines.push(extra);
    }
  }
  return out;
}

// 扫出根目录下所有「易错点」目录里的 md。学科名取根目录下的第一层目录名，
// 没有 ## 章标题的文件用文件名兜底，免得闪卡上那行路径是空的。
async function findSources(root) {
  const sources = [];

  async function walk(dir, depth, top) {
    if (depth > MAX_DEPTH) return;
    let entries;
    try {
      entries = await fs.readdir(dir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const entry of entries) {
      if (entry.name.startsWith('.') || entry.name === 'node_modules') continue;
      const full = path.join(dir, entry.name);
      if (!entry.isDirectory()) continue;
      if (entry.name === MISTAKE_DIR) {
        let files;
        try {
          files = await fs.readdir(full, { withFileTypes: true });
        } catch {
          continue;
        }
        for (const file of files) {
          if (!file.isFile() || !file.name.endsWith('.md')) continue;
          sources.push({
            file: path.join(full, file.name),
            subject: SUBJECT_ALIASES[top] || top || '',
            chapter: file.name.replace(/\.md$/, ''),
          });
        }
        continue;
      }
      await walk(full, depth + 1, top || entry.name);
    }
  }

  await walk(root, 0, '');
  return sources;
}

let cache = { stamp: '', items: [] };

async function loadAll() {
  const root = studyRoot();
  if (!root) return { items: [], error: '学习流还没初始化：先让 agent 跑一次 study_setup。' };

  const sources = await findSources(root);
  const stamps = [];
  for (const src of sources) {
    try {
      const st = await fs.stat(src.file);
      stamps.push(`${src.file}:${st.mtimeMs}:${st.size}`);
    } catch {
      stamps.push(`${src.file}:missing`);
    }
  }
  const stamp = stamps.join('|');
  if (stamp === cache.stamp) return { items: cache.items };

  const items = [];
  for (const src of sources) {
    try {
      const raw = await fs.readFile(src.file, 'utf8');
      items.push(...parseMistakes(raw, src.subject, src.chapter));
    } catch {
      // 缺一份不影响其余的
    }
  }
  cache = { stamp, items };
  return { items };
}

export function apply(ctx) {
  const listRoute = {
    kind: 'exact',
    path: API + '/list',
    handler: async (req, res) => {
      if (!isLoopback(req)) return fail(res, 403, 'loopback only');
      try {
        const { items, error } = await loadAll();
        return sendJson(res, 200, { items, total: items.length, ...(error ? { error } : {}) });
      } catch (error) {
        return fail(res, 500, String(error && error.message ? error.message : error));
      }
    },
  };
  ctx.effect(() => ctx.webServer.register(listRoute), 'review-flash-list');
}
