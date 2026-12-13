// 阶段4 · 学习者画像检索/回写插件（宿主半）
// 把 profile-core.mjs 的四步检索 + 前置依赖 + 颗粒度 + 回写规则
// 注册成 agent 可直接调用的两个工具，不依赖 shell。
// show_visual 是 root 全局工具，本插件注册的工具在 study 作用域可见（同 inline-visual 范式）。

import { lookup, writeback, recordEvidence, masteryOf } from './profile-core.mjs';

export const name = 'dsh-study-profile';
// tools 声明确保 apply() 在工具服务就绪后运行
export const inject = ['tools'];

// 参数 schema：真实 JSON Schema（与 show_visual 一致，注册表会校验）
const lookupTool = {
  name: 'profile_lookup',
  description:
    '按四步检索学习者的错点与画像：' +
    '定位学科章节的版图状态 → 在 04 按错点做条目级匹配 → 给出错因码与高频标记 → ' +
    '检查 08 前置依赖是否未稳（防止把没学会的前置概念默认为已知）→ 给出讲解颗粒度建议与提示阶梯。' +
    '提示阶梯按分档给出起点层与上限层（0给方向 / 1点概念 / 2关键一步 / 3完整解答），' +
    '★强项从第0层起、上限第1层；K类高频病灶才允许到第3层。' +
    '同时返回该概念的 08 状态（★/✔/△/生/欠/○/—/?）、轮次（1初学/2专题/3套卷）、复习到期提醒。' +
    '用 视角 按角色裁画像：plan 排计划、teach 讲课、quiz 出题、review 复盘，默认 general 全量。' +
    '写新错题、讲题、出题前都应先调用它。参数可只给一部分。',
  parameters: {
    type: 'object',
    additionalProperties: false,
    properties: {
      学科: { type: 'string', description: '如 数学/物理/化学/生物/英语/语文' },
      章节: { type: 'string', description: '如 水溶液、解析几何、恒定电流；对应 03/04 的板块名' },
      错点: { type: 'string', description: '错点关键词，做条目级匹配（支持部分匹配）' },
      概念: { type: 'string', description: '要讲的概念节点名，用于查 08 前置依赖链' },
      视角: {
        type: 'string',
        enum: ['general', 'plan', 'teach', 'quiz', 'review'],
        description:
          '按角色裁画像，只返回该角色要用的那部分：general=全量（默认）；' +
          'plan=排计划（版图/前置/到期/弱点状态）；teach=讲课（颗粒度/主因码/命中错点/存疑）；' +
          'quiz=出题（弱点状态/主因码/前置）；review=复盘（到期/弱点状态/高频病灶）',
      },
    },
  },
  output: {
    schema: { type: 'object' },
    render: (_args, value) => [{ type: 'text', text: JSON.stringify(value, null, 2) }],
  },
  execute: async (args) => lookup(args || {}),
  handler: async (args) => lookup(args || {}),
};

const writebackTool = {
  name: 'profile_writeback',
  description:
    '把新错点回写画像：同一错点已存在则只把次数 +1（改数字不新增行）；' +
    '新错点必须提供 原始条目（一句话结论，先写进原始易错点文件），再在 04 加一行索引，' +
    '否则会被阻断并告知原因。只在确认是新错点/重复错点后调用，不要用它记无关内容。',
  parameters: {
    type: 'object',
    additionalProperties: false,
    properties: {
      学科: { type: 'string', description: '如 化学' },
      章节: { type: 'string', description: '如 水溶液；用于定位 04 插入位置' },
      错点: { type: 'string', description: '一句话错点（不含解释）' },
      码: { type: 'string', enum: ['K1', 'K2', 'K3', 'P1', 'P2', 'P3', 'M1', 'M2', '待定'], description: '错因码，判不出来写待定' },
      来源: { type: 'string', description: '来源简称+条目号，如 数学易错点 12 / 期中 化-12' },
      原始条目: { type: 'string', description: '新错点必填：写进原始易错点文件的一句话结论（只留结论不加解释）' },
      原始文件: {
        type: 'string',
        description:
          '新错点写进哪个原始易错点文件（相对数据根目录的路径，如 数学/易错点/数学易错点.md）。' +
          '不填就按 来源 里的科目/文件简称自动认，认不出来会阻断并列出候选',
      },
      日期: { type: 'string', description: '可选，YYYY-MM-DD，默认今天' },
    },
    required: ['错点'],
  },
  output: {
    schema: { type: 'object' },
    render: (_args, value) => [{ type: 'text', text: JSON.stringify(value, null, 2) }],
  },
  execute: async (args) => writeback(args || {}),
  handler: async (args) => writeback(args || {}),
};

// 证据分级：记录一条可观测掌握证据，避免聊一次就判定已掌握
const evidenceTool = {
  name: 'profile_evidence',
  description:
    '记录学习者对某概念的"可观测证据"：答对(correct)/答错(wrong)/自报还卡(confused)/自报会了(known)。' +
    '掌握度必须由证据支撑——ask_user 里他说"还卡"记 confused。' +
    '判"学会"要 2 个不同场景各答对：correct 一定要带 场景（换题型/换情境/换表征都算），' +
    '同一场景重复答对只算「同一情境又对一次」，不结案；再犯（wrong/confused）会退回 active。' +
    '概念名要写依赖图上的单元名或步骤名（见 08_依赖图），这样证据才挂得上图；' +
    '返回值里的「依赖图对齐」说明命中了哪一级（index-alias / unit-name / step-name / unmapped），' +
    'unmapped 会附警告——那种概念依赖图上永远不显示，要么换名要么先重建索引。' +
    '查当前掌握度用 profile_mastery。',
  parameters: {
    type: 'object',
    additionalProperties: false,
    properties: {
      概念: { type: 'string', description: '概念名，如 水溶液中的离子平衡' },
      类型: { type: 'string', enum: ['correct', 'wrong', 'confused', 'known'], description: '证据类型' },
      错点: { type: 'string', description: '关联的错点，可空' },
      码: { type: 'string', enum: ['K1', 'K2', 'K3', 'P1', 'P2', 'P3', 'M1', 'M2', '待定'], description: '错因码，默认待定' },
      场景: { type: 'string', description: '这条证据换的是哪个情境（如 套卷B-选择题 / 变式-滴定曲线图 / 迁移-工业流程）。correct 不带场景只算「同一情境又对一次」，不能用来结案；判 resolved 需要 2 个不同场景各答对' },
      日期: { type: 'string', description: '可选 YYYY-MM-DD，默认今天' },
    },
    required: ['概念', '类型'],
  },
  output: {
    schema: { type: 'object' },
    render: (_args, value) => [{ type: 'text', text: JSON.stringify(value, null, 2) }],
  },
  execute: async (args) => recordEvidence(args || {}),
  handler: async (args) => recordEvidence(args || {}),
};

const masteryTool = {
  name: 'profile_mastery',
  description:
    '查某概念当前是否可视为已掌握：08 静态状态（8 档，含 生/欠）+ 近 30 天证据分级 + 弱点状态。' +
    '近期自报还卡=明确未掌握；近期错≥3=高频未攻克；' +
    '判"待确认已掌握"要 2 个不同场景各答对（同一场景连对多次不算），并返回 弱点状态(resolved/active 与已攻克场景)。' +
    '绝不自动标✔。讲题/判掌握前调用它。生=当年懂后来忘（限时唤醒即可），欠=当年没听懂（要回起点重讲），两者处置相反。',
  parameters: {
    type: 'object',
    additionalProperties: false,
    properties: {
      概念: { type: 'string', description: '概念名' },
      静态状态: { type: 'string', description: '可选，08 里的状态：★强项 / ✔稳 / △不稳 / 生 生疏（当年会久不用忘）/ 欠 欠账（当年没听懂）/ ○在学 / —未学 / ? 未标注；不传则只读动态证据' },
    },
    required: ['概念'],
  },
  output: {
    schema: { type: 'object' },
    render: (_args, value) => [{ type: 'text', text: JSON.stringify(value, null, 2) }],
  },
  execute: async (args) => masteryOf((args || {}).概念 || '', (args || {}).静态状态 || ''),
  handler: async (args) => masteryOf((args || {}).概念 || '', (args || {}).静态状态 || ''),
};

export function apply(ctx) {
  try {
    ctx.effect(() => ctx.tools.register(lookupTool), 'dsh-study-profile: lookup tool');
    ctx.effect(() => ctx.tools.register(writebackTool), 'dsh-study-profile: writeback tool');
    ctx.effect(() => ctx.tools.register(evidenceTool), 'dsh-study-profile: evidence tool');
    ctx.effect(() => ctx.tools.register(masteryTool), 'dsh-study-profile: mastery tool');
  } catch (error) {
    // 不让单个工具失败拖垮整个 fiber
    void error;
  }
}
