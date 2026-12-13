// 学习流专用收窄，只在 study preset 的作用域里生效（所以标准模式不受影响）。
//
// 工具：tools.restrict 会把工具从发给模型的 wireSchemas 里删掉，这才是真的省
// token；calendar-off 那种 guard 只挡执行、工具仍留在表里。它只能拦「继承来的」
// 全局工具，本 preset 自己注册的 exam_read / profile_* / pdf_read 不受影响。
// restrict 会对名字做校验，未知名字直接抛错，所以这里按报错里点名的未知工具剔除
// 后重试，而不是写死一份跟版本绑定的名单。
//
// 卡片：genui 全局章节里写着「解释原理、日常问答不需要卡片」，而学习流干的正是
// 这两件事，模型于是每轮都在思考里权衡然后决定不出卡（实测 0 次）。这里加一条
// 作用域章节把学习场景显式划到「有信息要展示」那一侧。
//
// 进度：study-plan.json 以前只写在 persona 的规则里，模型从没落盘过，于是每次新
// 会话都从「你想干什么」重新问。这里把它变成两层硬机制：状态每轮自动注入提示词
// 末尾（不占 persona 那个缓存前缀），写回走 study_progress 工具而不是让模型手写
// json。

import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { studyRoot, requireStudyRoot } from '@dsh-study-kit/study-config';

export const name = 'dsh-study-scope';

export const inject = ['tools', 'systemPrompt'];

const DENY = [
  // 日历：calendar-off 已经用 guard 挡掉执行，这里再把它们从模型工具表里摘掉。
  'calendar_add',
  'calendar_done',
  'calendar_list',
  'calendar_remove',
  // IM 群文件与群历史：学习流用不到。
  'dsh_im_group_file',
  'dsh_im_group_history',
  'dsh_im_return_file',
  // 社区插件的状态自检 / 提示词规则管理 / 本机备份回滚。
  'purge_apply',
  'purge_revert',
  'purge_status',
  // 诊断与追踪。
  'acp_cache',
  'acp_status',
  'session_trace',
  'session_event_trace',
  // billion-context 存原图的那条回读口：学习流里没用到过（讲题贴图走 read_image
  // 或消息里的图），留着只会让模型在图看不清时多绕一圈。
  'acp_read_original_image',
  // worktree 与依赖装载。
  'create_worktree',
  'load_workspace_dependencies',
  // ego 浏览器里学习流用不到的那一半：登录导入、验证码、CDP、拖拽、悬停、
  // 上传、回放、doctor/help/cli/dialog/check/script/verify、等待人工。
  // 导航 / 快照 / JS / 截图 / 取元素 / 点击 / 填写 / 等待选择器这些留着——找
  // 真卷时 curl 吃 403，全靠浏览器兜底（session-a54368d7 实测用过 31 次）。
  'ego_auth_flush',
  'ego_captcha',
  'ego_cdp',
  'ego_check',
  'ego_cli',
  'ego_dialog',
  'ego_doctor',
  'ego_drag',
  'ego_help',
  'ego_hover',
  'ego_login_import',
  'ego_replay',
  'ego_script',
  'ego_upload',
  'ego_verify',
  'ego_wait_for_human',
];

const GENUI_STUDY = `【学习流 · 卡片是默认输出，不是可选项】
上面 genui 章节里「解释原理、日常问答不需要卡片」那一条，在学习流里不适用：讲题、错点、进度、选项分析都属于「有信息要展示」，一律出卡。
出不出卡不要在思考里权衡。命中下面任意一条，就在回复正文里写一个 \`\`\`schemaJson 代码块，前后不加说明文字：
① 讲题要点对照（左边他的思路、右边断点）
② 错点清单 / 复习到期清单（知识点 / 状态 / 错因码 / 来源）
③ 进度汇总（今天讲了什么、他到哪一步、下次从哪接）
④ 选择题逐项分析（每一项为什么对、为什么错）
⑤ 阶段诊断（各板块失分对比，用图表）
只有两种情况不出卡：一句话就能答完；纯概念的一句话问答。
格式规则以上面 genui 章节为准，最小形状：
\`\`\`schemaJson
{ "componentName": "Page", "state": {}, "methods": {}, "children": [ { "componentName": "p", "children": "…" } ] }
\`\`\`
组件只用这些：TinyCard、TinyGrid、TinyForm、TinyInput、TinySelect、TinyButton、Text、h3、p、ul、li、TinyHuichartsRing、TinyHuichartsHistogram、TinyHuichartsLine、TinyTabs、TinyTabItem。
卡片里不写 LaTeX（会原样显示），化学式用 Unicode 下标；不写颜色和背景；不杜撰图片与链接地址。`;

// 进度文件固定在数据根目录下的 _agent/state/study-plan.json；根目录只有 study-config
// 一个来源（向导写的 config.json），这里不写死任何路径。解析放在函数里：没初始化时
// 读路径走「没有进度记录」，写路径抛共享包那句中文错误，加载期不会崩。
const PLAN_RELATIVE = path.join('_agent', 'state', 'study-plan.json');

function planFile() {
  const root = studyRoot();
  return root ? path.join(root, PLAN_RELATIVE) : null;
}

function readPlan() {
  try {
    const file = planFile();
    if (!file || !existsSync(file)) return null;
    const plan = JSON.parse(readFileSync(file, 'utf8'));
    return plan && typeof plan === 'object' ? plan : null;
  } catch (error) {
    return null;
  }
}

// 提示词里 {{name}} 是变量引用，解析不到就把整次组装炸掉；进度内容是模型自己写
// 的自由文本，注入前把花括号换掉。
function safe(text) {
  return String(text ?? '').replaceAll('{{', '(').replaceAll('}}', ')');
}

function nowLabel() {
  const now = new Date();
  const pad = (value) => String(value).padStart(2, '0');
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())} ${pad(now.getHours())}:${pad(now.getMinutes())}`;
}

const PROGRESS_EMPTY = `【上次学到哪】没有进度记录：这是本工作区第一次用学习流，或者之前的进度没落盘。
别问「你想干什么」就完事——先调 profile_lookup（视角 plan），按 08 里 △/生/欠 的节点和复习到期给三条以内的建议让他挑。

讲完一块、或他中途离开时，用 study_progress 工具把「上次停在哪 / 下次从哪接」写回去。`;

// 没初始化时注入这句，而不是 PROGRESS_EMPTY——后者会让模型去调 profile_lookup 拿一份空画像。
const PROGRESS_NOT_READY = `【学习流还没初始化】这个工作区没配置过学习流，没有进度可接。
先让 agent 跑一次 study_setup（省份、教材版本、年级、选科、段位、错题本目录），再开始学习流。`;

function renderProgress() {
  if (!studyRoot()) return PROGRESS_NOT_READY;
  const plan = readPlan();
  if (!plan) return PROGRESS_EMPTY;
  const pending = Array.isArray(plan['未讲完']) ? plan['未讲完'].filter(Boolean) : [];
  const recent = Array.isArray(plan['近三次']) ? plan['近三次'].slice(-3) : [];
  const lines = [
    '【上次学到哪 · 每轮自动注入，不用去读文件】',
    `更新时间：${safe(plan.updated) || '未知'}`,
    `上次停在哪：${safe(plan['上次停在哪']) || '（没写）'}`,
    `下次从哪接：${safe(plan['下次从哪接']) || '（没写）'}`,
    `未讲完：${pending.length > 0 ? pending.map(safe).join('；') : '无'}`,
  ];
  for (const entry of recent) {
    if (!entry || typeof entry !== 'object') continue;
    lines.push(`近三次·${safe(entry.date)}：${safe(entry['内容'])} → ${safe(entry['结果'])}`);
  }
  lines.push('他问「今天学什么 / 接下来干什么 / 还有哪些没弄完」时，从这里接，不要从头问一遍；讲完一块就调 study_progress 写回。');
  return lines.join('\n');
}

function writeProgress(args) {
  // 没初始化就停：进度不能落到猜出来的目录上，抛共享包那句中文错误。
  const file = path.join(requireStudyRoot(), PLAN_RELATIVE);
  const plan = readPlan() ?? {};
  const next = {
    ...plan,
    updated: nowLabel(),
    '上次停在哪': String(args['上次停在哪'] ?? plan['上次停在哪'] ?? '').trim(),
    '下次从哪接': String(args['下次从哪接'] ?? plan['下次从哪接'] ?? '').trim(),
    '未讲完': Array.isArray(args['未讲完'])
      ? args['未讲完'].map((item) => String(item).trim()).filter(Boolean)
      : (Array.isArray(plan['未讲完']) ? plan['未讲完'] : []),
  };
  const content = String(args['本次内容'] ?? '').trim();
  if (content) {
    const history = Array.isArray(plan['近三次']) ? plan['近三次'] : [];
    next['近三次'] = [
      ...history,
      { date: nowLabel().slice(0, 10), '内容': content, '结果': String(args['本次结果'] ?? '').trim() },
    ].slice(-3);
  } else if (Array.isArray(plan['近三次'])) {
    next['近三次'] = plan['近三次'];
  }
  mkdirSync(path.dirname(file), { recursive: true });
  writeFileSync(file, `${JSON.stringify(next, null, 2)}\n`, 'utf8');
  return { 已写入: file, ...next };
}

const progressTool = {
  name: 'study_progress',
  description:
    '把学习进度写进 _agent/state/study-plan.json，下次开新会话会自动注入提示词，不用再问一遍「上次学到哪」。' +
    '讲完一块、或他中途要离开时调用一次；「上次停在哪」「下次从哪接」必填，' +
    '「未讲完」是还没讲完的题或知识点，「本次内容」「本次结果」填了才会进近三次记录（只留最近三条）。' +
    '进度内容每轮已经自动注入提示词，不要为了读它再调工具或读文件。',
  parameters: {
    type: 'object',
    additionalProperties: false,
    required: ['上次停在哪', '下次从哪接'],
    properties: {
      上次停在哪: { type: 'string', description: '一句话：这次讲到哪里、卡在哪一步' },
      下次从哪接: { type: 'string', description: '一句话：下次开场从哪一句接' },
      未讲完: {
        type: 'array',
        items: { type: 'string' },
        description: '还没讲完的题或知识点，每条一句；没有就留空数组',
      },
      本次内容: { type: 'string', description: '这次讲了什么（进近三次记录）' },
      本次结果: { type: 'string', description: '这次的结果：他答对没有、状态改没改、留了什么尾巴' },
    },
  },
  output: {
    schema: { type: 'object' },
    render: (_args, value) => [{ type: 'text', text: JSON.stringify(value, null, 2) }],
  },
  execute: async (args) => writeProgress(args || {}),
  handler: async (args) => writeProgress(args || {}),
};

function unknownNamesFrom(message) {
  const match = /names unknown global tools? (.+?); known global tools:/.exec(message);
  if (!match) return new Set();
  return new Set([...match[1].matchAll(/"([^"]+)"/g)].map((entry) => entry[1]));
}

export function apply(ctx) {
  ctx.effect(
    () => ctx.systemPrompt.section({ name: 'genui:study', order: 85, text: GENUI_STUDY }),
    'dsh-study-scope: genui study section',
  );

  ctx.effect(
    () => ctx.systemPrompt.section({ name: 'study:progress', order: 90, text: renderProgress }),
    'dsh-study-scope: progress section',
  );

  try {
    ctx.effect(() => ctx.tools.register(progressTool), 'dsh-study-scope: study_progress tool');
  } catch (error) {
    ctx.logger.warn('dsh-study-scope: study_progress tool registration failed', error);
  }

  let names = [...DENY];
  while (names.length > 0) {
    let disposer;
    try {
      disposer = ctx.tools.restrict({ deny: names });
    } catch (error) {
      const unknown = unknownNamesFrom(String(error?.message ?? ''));
      if (unknown.size === 0) {
        ctx.logger.warn('dsh-study-scope: tool restriction skipped', error);
        return;
      }
      names = names.filter((name) => !unknown.has(name));
      continue;
    }
    ctx.effect(() => disposer, 'dsh-study-scope: tool restriction');
    return;
  }
}
