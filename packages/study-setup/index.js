// 学习流初始化向导。
//
// 做五件事：把「省份 / 教材版本 / 年级 / 选科 / 段位 / 错题本目录」写进配置，
// 在错题本目录里生成一份用户可以手改的 persona.md，按他选的科目建科目级错题本骨架，
// 建空的依赖图与概念索引骨架，以及每轮把配置和 persona 注入提示词。
//
// 两条入口共用同一个 writeSetup：
//   · 图形界面：装上插件后 DSH 设置里的引导页（settings.onboarding）会弹出来，
//     填完直接落到 /api/dsh-study-setup/save；
//   · 对话：没初始化时提示词里注入引导文案，agent 用对话把几件事问完再调 study_setup。
// 界面那条是主路径，终端/无界面环境才走对话那条。
//
// 错题本只建到科目级：<根目录>/<科目>/易错点/<科目>易错点.md。章节和模块由他自己往里写，
// 向导不替他猜「圆锥曲线」这种粒度。
//
// 提示词里 {{name}} 是变量引用，注入前必须把花括号换掉，否则整次组装会炸。
// 配置目录走 DSH_STUDY_HOME，默认 ~/.dsh/study，跟错题本目录分开：错题本可以放
// 在任何地方，配置得放在固定位置才找得到。

import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';

export const name = 'dsh-study-setup';
export const inject = ['tools', 'systemPrompt'];

const CONFIG_VERSION = 1;
const FIRST_SUBJECTS = ['物理', '历史'];
const SECOND_SUBJECTS = ['化学', '生物', '政治', '地理'];
// 3+1+2 里人人都有的三科：错题本默认带上，选科再按他选的加。
const BASE_SUBJECTS = ['语文', '数学', '英语'];
// 依赖图和题库只有这几科有内容；选到别的照常初始化，但要提示，别让 agent 编题。
const COVERED_SUBJECTS = new Set(['数学', '语文', '英语', '物理', '化学', '生物']);
const PERSONA_INJECT_LIMIT = 6000;
const MISTAKE_DIR = '易错点';
const PROFILE_DIR = '学习者画像';
const GRAPH_FILE = '08_依赖图.json';
const CONCEPT_INDEX_FILE = '10_概念索引.json';
const API = '/api/dsh-study-setup';
const LOOPBACK = new Set(['127.0.0.1', '::1', '::ffff:127.0.0.1']);
const BODY_LIMIT = 64 * 1024;

const ONBOARD = `【学习流还没初始化】
这个工作区没配置过学习流。图形界面里会弹「学习流引导页」，让他在那一页填完就行，别在对话里重复问一遍；
只有在终端里用、或者他明确说想在这里填，才用对话把下面四件事一次问完（别一条一条挤牙膏）：
① 省份和教材版本（人教版 / 鲁科版 / 苏教版…；教材版本不对，章节和题库都对不上）
② 年级和选科（3+1+2：物理或历史首选，再从化学、生物、政治、地理里选两科）
③ 段位（用一句话说他现在什么水平，比如「函数基本会，立体几何还没学」）
④ 错题本存哪：给一个绝对路径。明确告诉他会在这个目录里写错题、截图和证据，全部留在本机、不上传；他点头才算同意。
顺带确认一句他装没装 dsh-genui（出卡用的）：没有或不确定，就把 出卡 填 false。
错题本默认只建到科目级（语数外 + 他选的三科），他不要哪科就在 错题本科目 里去掉。
依赖图不用问：向导会顺手建空的依赖图和概念索引骨架，节点由他自己或让 agent 往里加。
问完调一次 study_setup 写进去，然后告诉他 persona.md 在哪、可以直接改。
他没点头之前不要写任何文件。`;

function configHome() {
  return process.env.DSH_STUDY_HOME || path.join(os.homedir(), '.dsh', 'study');
}

function configFile() {
  return path.join(configHome(), 'config.json');
}

function readConfig() {
  try {
    const parsed = JSON.parse(readFileSync(configFile(), 'utf8'));
    return parsed && typeof parsed === 'object' ? parsed : null;
  } catch {
    return null;
  }
}

function writeAtomic(file, text) {
  mkdirSync(path.dirname(file), { recursive: true });
  const temp = `${file}.tmp-${process.pid}-${Date.now()}`;
  writeFileSync(temp, text, 'utf8');
  renameSync(temp, file);
}

function safe(text) {
  return String(text ?? '').replaceAll('{{', '(').replaceAll('}}', ')');
}

function nowLabel() {
  const now = new Date();
  const pad = (value) => String(value).padStart(2, '0');
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())} ${pad(now.getHours())}:${pad(now.getMinutes())}`;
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

function isLoopback(req) {
  const addr = (req.socket && req.socket.remoteAddress) || '';
  return LOOPBACK.has(addr);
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

// 科目名会直接当目录名用，所以先挡掉路径穿越和 Windows 不让用的字符。
// 这个入口是本机 HTTP，用户自己在自己机器上点，但写错一个「..」就能把文件写到根目录外面，
// 挡一下比事后解释便宜。
function badSubject(value) {
  const name = String(value ?? '').trim();
  if (!name) return '科目名不能为空';
  if (name.length > 20) return `科目名太长：${name}`;
  if (name.includes('..')) return `科目名里不能有「..」：${name}`;
  if (/[\\/:*?"<>|\r\n]/.test(name)) return `科目名里有不能当目录名的字符：${name}`;
  return null;
}

function defaultSubjects(config) {
  const chosen = [config?.['首选科目'], ...(Array.isArray(config?.['再选科目']) ? config['再选科目'] : [])];
  return [...new Set([...BASE_SUBJECTS, ...chosen.filter(Boolean)])];
}

function mistakeFile(root, subject) {
  return path.join(root, subject, MISTAKE_DIR, `${subject}${MISTAKE_DIR}.md`);
}

function renderMistakeBook(subject) {
  return [
    `# ${subject} ${MISTAKE_DIR}`,
    '',
    '<!-- 只记错误点，不记整道题；每条写一句话结论。 -->',
    '<!-- 章节自己加二级标题（## 章节名）。易错点写在 A 下面，易忘知识写在 B 下面，条目写成「1. 一句话结论」。 -->',
    '',
    '### A. 易错点',
    '',
    '### B. 易忘知识',
    '',
  ].join('\n');
}

function renderMistakeIndex(subjects) {
  const lines = [
    '# 高频出错点明细',
    '',
    '<!-- 每个学科一个二级标题，下面是「错点 | 码 | 来源 | 次数」四列表。 -->',
    '<!-- 码：K1/K2/K3 知识层，P1/P2/P3 过程层，M1/M2 状态层；判不出来写 待定。 -->',
    '<!-- 来源写错题本里的文件名或科目名加条目号，例如「化学易错点 12」。 -->',
  ];
  for (const subject of subjects) {
    lines.push('', `## ${subject}`, '', '| 错点 | 码 | 来源 | 次数 |', '| --- | --- | --- | --- |');
  }
  lines.push('');
  return lines.join('\n');
}

// 依赖图和概念索引只建空骨架：节点、边、单元得他自己或 agent 往里写，
// 向导不替他猜「函数」「圆锥曲线」这种粒度。图例由依赖图面板读的时候自动补。
function renderGraphSkeleton() {
  return `${JSON.stringify({
    version: 5,
    title: '概念依赖图',
    updated: '',
    note: '空图：节点和边由你自己或 agent 往里加。',
    nodes: [],
    edges: [],
  }, null, 2)}\n`;
}

function renderConceptIndexSkeleton() {
  return `${JSON.stringify({
    version: 1,
    updated: '',
    note: '派生数据，别手改：等依赖图和题库都有内容了再重建。',
    units: [],
    steps: [],
    evidence: [],
    e04Rows: [],
  }, null, 2)}\n`;
}

// 已存在的文件一律不覆盖：他可能已经往里写了东西，向导不该踩。
function createSkeleton(root, subjects) {
  const books = { 已建: [], 已存在: [] };
  for (const subject of subjects) {
    const file = mistakeFile(root, subject);
    if (existsSync(file)) {
      books.已存在.push(subject);
      continue;
    }
    writeAtomic(file, renderMistakeBook(subject));
    books.已建.push(subject);
  }

  const profile = { 已建: [], 已存在: [] };
  const indexFile = path.join(root, PROFILE_DIR, '04_高频出错点明细.md');
  if (existsSync(indexFile)) profile.已存在.push('04_高频出错点明细.md');
  else {
    writeAtomic(indexFile, renderMistakeIndex(subjects));
    profile.已建.push('04_高频出错点明细.md');
  }
  const evidenceFile = path.join(root, PROFILE_DIR, '09_掌握证据.json');
  if (existsSync(evidenceFile)) profile.已存在.push('09_掌握证据.json');
  else {
    writeAtomic(evidenceFile, `${JSON.stringify({ version: 1, updated: '', evidence: {} }, null, 2)}\n`);
    profile.已建.push('09_掌握证据.json');
  }
  const graphFile = path.join(root, PROFILE_DIR, GRAPH_FILE);
  if (existsSync(graphFile)) profile.已存在.push(GRAPH_FILE);
  else {
    writeAtomic(graphFile, renderGraphSkeleton());
    profile.已建.push(GRAPH_FILE);
  }
  const conceptFile = path.join(root, PROFILE_DIR, CONCEPT_INDEX_FILE);
  if (existsSync(conceptFile)) profile.已存在.push(CONCEPT_INDEX_FILE);
  else {
    writeAtomic(conceptFile, renderConceptIndexSkeleton());
    profile.已建.push(CONCEPT_INDEX_FILE);
  }

  return { 错题本: books, 画像: profile };
}

function uncoveredSubjects(config) {
  const second = Array.isArray(config?.['再选科目']) ? config['再选科目'] : [];
  const chosen = [config?.['首选科目'], ...second];
  return chosen.filter((subject) => subject && !COVERED_SUBJECTS.has(subject));
}

function sectionNames(layer) {
  const sections = layer?.sections;
  if (!sections || typeof sections.values !== 'function') return [];
  return [...sections.values()].map((section) => String(section?.name ?? ''));
}

// systemPrompt 只暴露 section() 注册，没有查询接口，所以只能读它的 layers 读已注册
// 的章节名来确认 genui 在不在。读不到就返回 null，当作检测不了，不猜。
// 不能读 ctx.scope：没注入 scope 的上下文里读它会直接抛错，把检测拖成「检测不了」。
// 全局层加上所有已存在的作用域层，genui 的章节注册在哪层都算装上了。
function genuiAvailable(ctx) {
  try {
    const layers = ctx?.systemPrompt?.layers;
    if (!layers) return null;
    const scoped = typeof layers.scoped?.values === 'function' ? [...layers.scoped.values()] : [];
    return [layers.global, ...scoped].some((layer) => sectionNames(layer).some((name) => name.startsWith('genui:')));
  } catch {
    return null;
  }
}

function cardLine(config, ctx) {
  if (config['出卡'] === false) return '出卡：关。不要输出 ```schemaJson 代码块。';
  const detected = genuiAvailable(ctx);
  if (detected === true) return '出卡：开（已检测到 genui）。';
  if (detected === false) {
    return '出卡：想开，但没检测到 dsh-genui 的提示词章节，卡片渲染不出来。告诉他装上 dsh-genui，或者让他说一声把 config.json 里的 出卡 改成 false；在那之前不要输出 ```schemaJson 代码块。';
  }
  return '出卡：开（没法检测 genui 装没装）。如果出了 schemaJson 但右侧没卡片，说明没装 dsh-genui，告诉他装上或把 出卡 关掉。';
}

function validate(args) {
  if (args['同意落盘'] !== true) return '他还没同意落盘，没有写任何文件。';
  const root = String(args['数据根目录'] ?? '').trim();
  if (!root) return '缺「数据根目录」：给一个绝对路径。';
  if (!path.isAbsolute(root)) return `「数据根目录」得是绝对路径，收到的是：${root}`;
  for (const key of ['省份', '教材版本', '年级', '段位']) {
    if (!String(args[key] ?? '').trim()) return `缺「${key}」。`;
  }
  if (!FIRST_SUBJECTS.includes(args['首选科目'])) {
    return `「首选科目」只能是 ${FIRST_SUBJECTS.join(' 或 ')}，收到的是：${args['首选科目'] ?? '（空）'}。`;
  }
  const second = Array.isArray(args['再选科目']) ? args['再选科目'] : [];
  if (second.length !== 2) return `「再选科目」要正好两科，收到 ${second.length} 科。`;
  if (new Set(second).size !== 2) return '「再选科目」里有重复的。';
  for (const subject of second) {
    if (!SECOND_SUBJECTS.includes(subject)) return `「再选科目」里有不认识的：${subject}。`;
  }
  if (args['错题本科目'] !== undefined && args['错题本科目'] !== null) {
    if (!Array.isArray(args['错题本科目'])) return '「错题本科目」得是数组。';
    for (const subject of args['错题本科目']) {
      const bad = badSubject(subject);
      if (bad) return bad;
    }
  }
  return null;
}

function renderPersona(config, extra) {
  const note = String(extra ?? '').trim();
  return [
    '# 学习者档案与教学约定',
    '',
    '> 这个文件是初始化向导生成的，**你可以直接改**。agent 每次会话都会读它，改完不用重启。',
    '',
    '## 学习者档案',
    '',
    `- 省份：${config['省份']}`,
    `- 教材版本：${config['教材版本']}`,
    `- 年级：${config['年级']}`,
    `- 选科：${config['首选科目']} + ${config['再选科目'].join('、')}`,
    `- 段位：${config['段位']}`,
    `- 错题本目录：${config['数据根目录']}`,
    `- 错题本科目：${config['错题本科目'].join('、')}`,
    '',
    '## 教学约定',
    '',
    '- 讲题分步讲，一步一确认，不要一口气讲完。',
    '- 先给结论，再给理由；不确定就说不确定，不要编。',
    '- 错题记错因，不只记「粗心」。',
    '- 讲题默认在对话里讲，不要默认开右侧讲题卡。',
    '- 不说教，不写汇报腔。',
    '',
    '## 我自己的补充',
    '',
    note || '（在这里写你的偏好，随时可以加。）',
    '',
  ].join('\n');
}

function writeSetup(args) {
  const error = validate(args);
  if (error) return { 已初始化: false, 错误: error };

  const root = String(args['数据根目录']).trim();
  const config = {
    version: CONFIG_VERSION,
    initializedAt: nowLabel(),
    省份: String(args['省份']).trim(),
    教材版本: String(args['教材版本']).trim(),
    年级: String(args['年级']).trim(),
    首选科目: args['首选科目'],
    再选科目: [...args['再选科目']],
    段位: String(args['段位']).trim(),
    数据根目录: root,
    同意落盘: true,
    出卡: args['出卡'] !== false,
    personaFile: path.join(root, 'persona.md'),
  };
  const wanted = Array.isArray(args['错题本科目'])
    ? args['错题本科目'].map((subject) => String(subject).trim())
    : defaultSubjects(config);
  config['错题本科目'] = [...new Set(wanted)];

  mkdirSync(root, { recursive: true });
  writeAtomic(configFile(), `${JSON.stringify(config, null, 2)}\n`);

  const personaExisted = existsSync(config.personaFile);
  if (!personaExisted) {
    writeAtomic(config.personaFile, renderPersona(config, args['persona补充']));
  }

  const skeleton = createSkeleton(root, config['错题本科目']);

  const uncovered = uncoveredSubjects(config);
  const hints = [];
  if (personaExisted) hints.push('persona.md 已存在，没覆盖你的改动；里面的档案可能和配置不一致，想同步就自己改。');
  if (uncovered.length > 0) {
    hints.push(`${uncovered.join('、')} 目前没有依赖图和题库内容，这几科只能靠你自己拖卷子进来。`);
  }
  if (skeleton.画像.已建.includes(GRAPH_FILE) || skeleton.画像.已建.includes(CONCEPT_INDEX_FILE)) {
    hints.push('依赖图和概念索引建的是空骨架：节点要你自己或 agent 往里加，概念索引等图和题库有内容后再重建。');
  }
  return {
    已初始化: true,
    配置文件: configFile(),
    错题本目录: root,
    persona文件: config.personaFile,
    persona: personaExisted ? '已存在，未覆盖' : '已生成',
    错题本: skeleton.错题本,
    画像: skeleton.画像,
    未覆盖科目: uncovered.length > 0 ? uncovered : '无',
    提示: hints.length > 0 ? hints.join(' ') : '配置、persona 和科目级错题本骨架都写好了。',
  };
}

function renderSection(ctx) {
  const config = readConfig();
  if (!config) return ONBOARD;

  const personaFile = config.personaFile || path.join(String(config['数据根目录'] ?? ''), 'persona.md');
  let persona = '';
  try {
    persona = readFileSync(personaFile, 'utf8');
  } catch {
    persona = '';
  }

  const second = Array.isArray(config['再选科目']) ? config['再选科目'].join('、') : '（没写）';
  const books = Array.isArray(config['错题本科目']) ? config['错题本科目'].join('、') : '（没写）';
  const lines = [
    '【学习流配置 · 每轮自动注入，不用去读文件】',
    `省份/教材：${safe(config['省份'])} / ${safe(config['教材版本'])}`,
    `年级/选科：${safe(config['年级'])} / ${safe(config['首选科目'])} + ${safe(second)}`,
    `段位：${safe(config['段位'])}`,
    `错题本目录：${safe(config['数据根目录'])}`,
    `错题本科目：${safe(books)}`,
  ];

  const uncovered = uncoveredSubjects(config);
  if (uncovered.length > 0) {
    lines.push(`注意：${uncovered.join('、')} 没有依赖图和题库内容，别给这几科编题。`);
  }
  lines.push(cardLine(config, ctx));

  lines.push('', `persona 文件：${safe(personaFile)}（他可以直接改，改完下次会话生效）`, '');
  if (persona) {
    const body = persona.length > PERSONA_INJECT_LIMIT
      ? `${persona.slice(0, PERSONA_INJECT_LIMIT)}\n…（persona 较长，已截断，完整内容自己读文件）`
      : persona;
    lines.push(safe(body));
  } else {
    lines.push('（persona.md 读不到，先按上面的档案讲，提醒他补一份。）');
  }
  return lines.join('\n');
}

// 引导页要自己判断「该不该弹」，所以把状态原样给它：没初始化就弹，已经初始化就静默。
function readState() {
  const config = readConfig();
  return {
    initialized: Boolean(config),
    config,
    options: {
      基础科目: BASE_SUBJECTS,
      首选科目: FIRST_SUBJECTS,
      再选科目: SECOND_SUBJECTS,
      有内容科目: [...COVERED_SUBJECTS],
    },
    建议根目录: path.join(os.homedir(), 'study-data'),
  };
}

const stateRoute = {
  kind: 'exact',
  path: `${API}/state`,
  handler: (req, res) => {
    if (!isLoopback(req)) return sendJson(res, 403, { error: 'loopback only' });
    return sendJson(res, 200, readState());
  },
};

const saveRoute = {
  kind: 'exact',
  path: `${API}/save`,
  handler: (req, res) => {
    if (!isLoopback(req)) return sendJson(res, 403, { error: 'loopback only' });
    if (req.method !== 'POST') return sendJson(res, 405, { error: 'method not allowed' });
    void readBody(req).then((raw) => {
      let body;
      try {
        body = JSON.parse(raw);
      } catch {
        sendJson(res, 400, { 已初始化: false, 错误: '请求体不是 JSON。' });
        return;
      }
      const out = writeSetup(body && typeof body === 'object' ? body : {});
      sendJson(res, out.已初始化 ? 200 : 400, out);
    });
  },
};

const setupTool = {
  name: 'study_setup',
  description:
    '学习流初始化：把省份、教材版本、年级、选科、段位、错题本目录写进配置，生成一份可以手改的 persona.md，' +
    '并按科目建错题本骨架（<根目录>/<科目>/易错点/<科目>易错点.md）、画像索引骨架和空的依赖图 / 概念索引骨架。' +
    '只有他明确同意落盘（同意落盘=true）才会写文件；已经存在的 persona.md 和错题本文件不会被覆盖。' +
    '配置每轮已经自动注入提示词，不要为了读它再调工具。',
  parameters: {
    type: 'object',
    additionalProperties: false,
    required: ['省份', '教材版本', '年级', '首选科目', '再选科目', '段位', '数据根目录', '同意落盘'],
    properties: {
      省份: { type: 'string', description: '所在省份，写省份名' },
      教材版本: { type: 'string', description: '例如 人教版、鲁科版、苏教版；不确定就写「不确定」' },
      年级: { type: 'string', description: '例如 高二、初三' },
      首选科目: { type: 'string', enum: FIRST_SUBJECTS, description: '3+1+2 的「1」：物理或历史' },
      再选科目: {
        type: 'array',
        items: { type: 'string', enum: SECOND_SUBJECTS },
        minItems: 2,
        maxItems: 2,
        description: '3+1+2 的「2」：从化学、生物、政治、地理里选两科',
      },
      段位: { type: 'string', description: '一句话说他现在什么水平' },
      数据根目录: { type: 'string', description: '错题本目录的绝对路径' },
      同意落盘: { type: 'boolean', description: '他明确同意在这个目录里写错题、截图和证据才填 true；没点头填 false' },
      错题本科目: {
        type: 'array',
        items: { type: 'string' },
        description: '可选：要建错题本的科目，默认语数外 + 他选的三科；只到科目级，不要写章节或模块名',
      },
      出卡: { type: 'boolean', description: '他装了 dsh-genui 就填 true（默认）；没有或不确定填 false，免得模型输出没人渲染的 schemaJson' },
      persona补充: { type: 'string', description: '可选：他自己的学习偏好，会写进 persona.md 的「我自己的补充」' },
    },
  },
  output: {
    schema: { type: 'object' },
    render: (_args, value) => [{ type: 'text', text: JSON.stringify(value, null, 2) }],
  },
  execute: async (args) => writeSetup(args || {}),
  handler: async (args) => writeSetup(args || {}),
};

export function apply(ctx) {
  ctx.effect(
    () => ctx.systemPrompt.section({ name: 'study:onboarding', order: 90, text: () => renderSection(ctx) }),
    'dsh-study-setup: onboarding section',
  );
  try {
    ctx.effect(() => ctx.tools.register(setupTool), 'dsh-study-setup: study_setup tool');
  } catch (error) {
    ctx.logger.warn('dsh-study-setup: study_setup tool registration failed', error);
  }
  // webServer 不进 inject：终端/headless 环境里没有它，声明了会让整个插件永远 pending。
  // 用 ctx.inject 等它出现，图形界面里路由照常注册。
  if (typeof ctx.inject === 'function') {
    try {
      ctx.inject(['webServer'], (scoped) => {
        scoped.effect(() => scoped.webServer.register(stateRoute), 'dsh-study-setup: state-route');
        scoped.effect(() => scoped.webServer.register(saveRoute), 'dsh-study-setup: save-route');
      });
    } catch (error) {
      ctx.logger.warn('dsh-study-setup: web routes not registered', error);
    }
  }
}
