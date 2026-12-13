window.__ModuleLoader__.load({
  id: '@dsh-study-kit/study-graph',
  factory(require) {
    const React = require('react');
    const h = React.createElement;
    const { useState, useEffect, useRef, useCallback } = React;

    const PANEL_ID = 'dsh-study-graph';
    const NS = 'dsh-study-graph';
    const API = '/api/dsh-study-graph';
    // 测试替身里没有 IntersectionObserver，门控必须整体关掉，否则断言永远停在占位态。
    const CAN_GATE = typeof window !== 'undefined' && typeof window.IntersectionObserver === 'function';

    const MESSAGES = {
      zh: {
        panel: '依赖图', title: '概念依赖图',
        loading: '读取中…', loadErr: '读取失败', saved: '已保存', saving: '保存中…', saveErr: '保存失败',
        save: '保存到共享工作区', reset: '重新载入', addNode: '加节点', delNode: '删节点',
        addEdge: '连线模式', linkFrom: '点起点', linkTo: '再点终点', cancelLink: '取消连线',
        status: '掌握状态', label: '概念名', subject: '学科', note: '备注', mustConfirm: '必须先确认',
        round: '轮次', roundHint: '这个知识点推进到第几遍',
        inferred: '推断(待校准)', confirmed: '已校准', toggleInferred: '标为已校准',
        legend: '状态图例', filter: '按学科筛选', all: '全部', none: '无匹配',
        sideEmpty: '接下来先动哪一格', uncal: '待校准', uncalHint: '只看还没校准过的节点',
        confirmDel: '确认删除该节点及其连线？', seed: '还没有图数据', nodeCount: '{n} 节点 · {e} 条依赖',
        tabGraph: '依赖图', tabEnglish: '英语错题统计', extraTag: '课外',
        searchPh: '搜概念名…', steps: '展开步骤', stepsHint: '卡片上标出章内步骤数',
        stepsUnit: ' 步', zoomIn: '放大', zoomOut: '缩小', zoomReset: '回到 100%',
        focus: '只看前置', focusHint: '只看这一格和它的全部前置',
        softLegend: '流动虚线 硬先修　点线 软先修',
        kindHard: '硬', kindSoft: '软', blocked: '缺 {n} 个前置', mustPrefix: '必须先确认：',
        blockTitle: '前置没稳，先补', clearTitle: '前置都过关了，可以上',
        noPrereq: '没有先修要求', noNext: '暂时没有后续',
        prereq: '前置', next: '后续', stepsTitle: '这一格的章内顺序',
        startTitle: '现在能上的', startHint: '前置已过，按带动下游排序',
        notePh: '一句话说清卡在哪',
        levTag: '压 {n} 格', levHint: '没过会卡住的下游格数（硬 1、软 0.5）',
        urgTitle: '先动哪一格', urgHint: '杠杆 × 状态权重',
        gateWarnTitle: '状态对不上', gateWarnLine: '标成{st}，硬前置「{from}」还是{sst}',
        gateWarnHint: '退回 △，或先补前置',
        levSide: '压着下游', urgSide: '优先度',
        enEmpty: '还没有英语错题记录', enLoadErr: '读不到英语错题数据',
        enSets: '有数据的套数', enWrong: '错题总数', enLostPoint: '分',
        enType: '题型', enFull: '满分', enCount: '错题总数', enSetsHit: '涉及套数', enAvg: '平均每套',
        enScore: '扣分', enSummary: '题型汇总', enBySet: '按套明细',
        enNoRecord: '该题型暂无记录',
        enSetCol: '套号', enTotalCol: '合计错题',
        enReload: '重新载入', enReloading: '读取中…', enUpdated: '数据更新于 {t}',
        enReloadFail: '重新载入失败，源文件可能正在写入',
        // 总分与算分口径（用户 2026-12-05 定：作文没写各扣 3 分、听力按全对算）
        enAvgScore: '平均总分', enBest: '最高', enWorst: '最低', enSetsUnit: '套',
        enLost: '失分', enAvgLost: '平均失分', enLostSum: '失分合计',
        enScoreCol: '总分', enPartMark: '部分', enAssumeWrite: '作文按未写',
        enAvgScoreHint: '按成卷的套平均', enNoFull: '扣分制',
        enScoreNoteTitle: '算分口径',
        enScoreNote: '作文填扣分，空着按每篇扣 3 分；7 个客观板块齐了才出总分。',
        enNeedShort: '差 {n} 项',
        enNeedHint: '还差 {n} 个板块没填，这套不算整卷分',
        enPartialSets: '另有 {n} 套只做了部分板块，不算总分',
        // 图表的三个小标题
        enChartShare: '失分占比', enChartHeat: '套 × 题型', enChartRank: '平均失分排行',
        enChartShareHint: '按失分合计切分',
        enChartHeatHint: '格子越深错得越多',
        enChartRankHint: '每套平均失分',
        // 题库 / 易错点 / 证据挂在这一格上的数量（读 10_概念索引.json）
        covTitle: '挂在这一格上的', covBank: '题库', covE04: '易错点', covEvidence: '证据',
        covBankUnit: ' 题', covHint: '题库按知识点折算；易错点含单元与章节；证据来自画像。',
        covNone: '还没有挂题',        covSteps: '步骤上的分布', covStepBank: '{n} 题', covStepE04: '易错 {n}', covStepEv: '证据 {n}',
        covMissing: '读不到概念索引（学习者画像\\10_概念索引.json）',
        covMissingHint: '重建索引后刷新（数据根目录下有 _agent/scratch/build_concept_index.py 就跑它）',
        covRouteHint: '宿主还没提供 /coverage（重启桌面版后才有）',
        covTag: '题 {n}',
      },
      en: {
        panel: 'Graph', title: 'Concept dependency graph',
        loading: 'Loading…', loadErr: 'Load failed', saved: 'Saved', saving: 'Saving…', saveErr: 'Save failed',
        save: 'Save to shared board', reset: 'Reload', addNode: 'Add node', delNode: 'Delete node',
        addEdge: 'Connect', linkFrom: 'Pick source', linkTo: 'Now pick target', cancelLink: 'Cancel connect',
        status: 'Mastery', label: 'Concept', subject: 'Subject', note: 'Note', mustConfirm: 'Confirm first',
        round: 'Round', roundHint: 'Which pass through this topic',
        inferred: 'Inferred', confirmed: 'Confirmed', toggleInferred: 'Mark confirmed',
        legend: 'Legend', filter: 'Filter subject', all: 'All', none: 'No match',
        sideEmpty: 'What to do next', uncal: 'Unreviewed', uncalHint: 'Show only nodes not yet reviewed',
        confirmDel: 'Delete this node and its edges?', seed: 'No graph data yet', nodeCount: '{n} nodes · {e} edges',
        tabGraph: 'Graph', tabEnglish: 'English error stats', extraTag: 'Extra',
        searchPh: 'Search…', steps: 'Show steps', stepsHint: 'Show the in-chapter step count on each card',
        stepsUnit: ' steps', zoomIn: 'Zoom in', zoomOut: 'Zoom out', zoomReset: 'Reset to 100%',
        focus: 'Prereqs only', focusHint: 'Only this cell and its prerequisites',
        softLegend: 'flowing dashed hard · dotted soft',
        kindHard: 'hard', kindSoft: 'soft', blocked: '{n} missing', mustPrefix: 'Confirm first: ',
        blockTitle: 'Prerequisites not ready', clearTitle: 'Prerequisites clear — ready to go',
        noPrereq: 'No prerequisites', noNext: 'No successors yet',
        prereq: 'Prerequisites', next: 'Leads to', stepsTitle: 'In-chapter order',
        startTitle: 'Ready now', startHint: 'Prereqs passed, not passed yet',
        notePh: 'One line on where it breaks',
        levTag: 'unlocks {n}', levHint: 'Downstream cells held back (hard 1, soft 0.5)',
        urgTitle: 'What to touch first', urgHint: 'Leverage × status weight',
        gateWarnTitle: 'Status conflict', gateWarnLine: 'Marked {st}; hard prereq "{from}" is {sst}',
        gateWarnHint: 'Drop to △ or pass the prereq',
        levSide: 'Holds back', urgSide: 'Priority',
        enEmpty: 'No English error records yet', enLoadErr: 'Cannot read English error data',
        enSets: 'Sets with data', enWrong: 'Wrong answers', enLostPoint: 'pts',
        enType: 'Type', enFull: 'Full mark', enCount: 'Wrong', enSetsHit: 'Sets', enAvg: 'Avg / set',
        enScore: 'Lost pts', enSummary: 'By type', enBySet: 'By set',
        enNoRecord: 'No record for this type',
        enSetCol: 'Set', enTotalCol: 'Total wrong',
        enReload: 'Reload', enReloading: 'Loading…', enUpdated: 'Data as of {t}',
        enReloadFail: 'Reload failed — the source file may be mid-write',
        enAvgScore: 'Avg score', enBest: 'Best', enWorst: 'Lowest', enSetsUnit: 'sets',
        enLost: 'Lost', enAvgLost: 'Avg lost', enLostSum: 'Total lost',
        enScoreCol: 'Score', enPartMark: 'partial', enAssumeWrite: 'essay assumed unwritten',
        enAvgScoreHint: 'averaged over whole papers', enNoFull: 'points off',
        enScoreNoteTitle: 'How scores are computed',
        enScoreNote: 'Listening counts as perfect when blank; essays take the deduction you wrote, or 3 points each when blank. A set only gets a total when all 7 objective blocks besides listening and writing are recorded — a set with just one reading passage is not a whole paper.',
        enNeedShort: '{n} missing',
        enNeedHint: '{n} block(s) still unrecorded, so this set has no whole-paper score',
        enPartialSets: '{n} more set(s) only cover part of the paper and get no total',
        enChartShare: 'Share of lost points', enChartHeat: 'Set × type', enChartRank: 'Lost per set',
        enChartShareHint: 'split by total lost',
        enChartHeatHint: 'darker = more wrong',
        enChartRankHint: 'average per set',
        covTitle: 'Attached here', covBank: 'Questions', covE04: 'Error spots', covEvidence: 'Evidence',
        covBankUnit: '', covHint: 'Question counts mapped from bank knowledge points; error spots include unit and chapter rows; evidence from the profile.',
        covNone: 'Nothing attached yet',
        covSteps: 'On each step', covStepBank: '{n} q', covStepE04: 'err {n}', covStepEv: 'ev {n}',
        covMissing: 'Cannot read the concept index (学习者画像\\10_概念索引.json)',
        covMissingHint: 'Rebuild the index and refresh (run _agent/scratch/build_concept_index.py if your data root has it).',
        covRouteHint: 'The host does not serve /coverage yet (the plugin was just changed — restart the desktop app).',
        covTag: '{n} q',
      },
    };
    const i18n = { t: null };
    function tt(key, vars) {
      let s = (i18n.t && i18n.t(key)) || (MESSAGES.zh[key]) || key;
      if (vars) Object.keys(vars).forEach((k) => { s = s.replace('{' + k + '}', vars[k]); });
      return s;
    }

    const STATUS_COLORS = {
      '★': '#22c55e', '✔': '#4176e6', '△': '#f59e0b', '生': '#0ea5a4', '欠': '#e5484d',
      '○': '#e07a3c', '—': '#adb2b8', '?': '#c2c8d0',
    };
    // 节点宽度必须与 gen_graph_json.py 的 NODE_W 一致，否则边端点会错位
    const NODE_W = 200;

    // 只给通用学科上色；别的学科走 fallback，颜色不影响任何逻辑
    const SUBJECT_COLORS = {
      '数学': '#4176e6', '物理': '#8b5cf6', '化学': '#22c55e', '生物': '#e07a3c', '英语': '#d14b8f', '语文': '#0ea5a4',
    };

    const CSS = `
/* 提醒色统一走蓝紫，不用红橙：红在这张表里只该表示「错」，橙色又跟状态图例里的 △ 撞。
   一处定义，两个 tab 共用——依赖图的告警、英语表的短板都吃这一组。 */
.dsg-wrap{--alert:#6366f1;--alert-deep:#3730a3;--alert-line:#4338ca;--alert-bg:#eef0fe;--alert-bg-hover:#e3e7fd;--alert-bg-soft:#f5f6fe;font-family:var(--dsw-font-family,system-ui,-apple-system,"Segoe UI",sans-serif);color:var(--dsw-alias-label-primary,#0f1115);height:100%;display:flex;flex-direction:column;gap:16px;padding:26px 30px 20px;box-sizing:border-box}
/* 顶部只留标题与切换：说明句一律不放 */
.dsg-hero{display:flex;align-items:center;gap:14px;flex-wrap:nowrap;min-width:0}
.dsg-hero h2{margin:0;font-size:20px;font-weight:650;line-height:28px;letter-spacing:-.01em;color:var(--dsw-alias-label-primary,#0f1115);flex:none}
.dsg-toolbar{display:flex;flex-wrap:wrap;gap:8px;align-items:center;font-size:13px}
.dsg-btn{box-sizing:border-box;appearance:none;border:1px solid var(--dsw-alias-border-l2,rgba(0,0,0,.1));background:transparent;color:var(--dsw-alias-label-secondary,#5d6470);border-radius:var(--dsw-radius-sm,8px);height:30px;padding:0 12px;font:inherit;font-size:12px;line-height:20px;cursor:pointer;transition:background-color .12s ease,color .12s ease,border-color .12s ease;white-space:nowrap}
.dsg-btn:hover{background:var(--dsw-alias-interactive-bg-hover,rgba(38,49,72,.06));color:var(--dsw-alias-label-primary,#0f1115)}
.dsg-btn.primary{background:var(--dsw-alias-state-business-primary,#4176e6);border-color:var(--dsw-alias-state-business-primary,#4176e6);color:var(--dsw-alias-label-primary-foreground,#fff);font-weight:500}
.dsg-btn.primary:hover{opacity:.86;background:var(--dsw-alias-state-business-primary,#4176e6);color:var(--dsw-alias-label-primary-foreground,#fff)}
.dsg-btn.danger{color:var(--dsw-alias-state-error-primary,#e5484d);border-color:var(--dsw-alias-border-l2,rgba(0,0,0,.1))}
.dsg-btn.danger:hover{background:var(--dsw-alias-interactive-bg-hover-danger,rgba(236,19,19,.05))}
.dsg-btn.on{background:var(--dsw-alias-state-business-primary,#4176e6);border-color:var(--dsw-alias-state-business-primary,#4176e6);color:var(--dsw-alias-label-primary-foreground,#fff);font-weight:500}
.dsg-btn:focus-visible{outline:var(--dsw-focus-ring-width,2px) solid var(--dsw-alias-state-business-primary,#4176e6);outline-offset:1px}
.dsg-status{margin-left:auto;font-size:11px;color:var(--dsw-alias-label-caption,#adb2b8);min-width:56px;text-align:right;white-space:nowrap;font-variant-numeric:tabular-nums}
.dsg-select,.dsg-input,.dsg-textarea{box-sizing:border-box;border:1px solid var(--dsw-alias-border-l2,rgba(0,0,0,.1));background:var(--dsw-alias-bg-base,#fff);color:var(--dsw-alias-label-primary,#0f1115);border-radius:var(--dsw-radius-sm,8px);padding:6px 9px;font:inherit;font-size:12px;line-height:18px}
.dsg-select:focus,.dsg-input:focus,.dsg-textarea:focus{outline:none;border-color:var(--dsw-alias-label-primary,#0f1115)}
.dsg-subbar{display:flex;align-items:center;gap:12px;flex-wrap:wrap;min-height:30px}
/* 筛选条：不套灰底托盘，靠间距分组 */
.dsg-filter{display:flex;gap:2px;align-items:center;flex-wrap:wrap}
.dsg-chip{appearance:none;border:0;border-radius:var(--dsw-radius-sm,8px);height:28px;padding:0 11px;font:inherit;font-size:13px;line-height:26px;cursor:pointer;background:transparent;color:var(--dsw-alias-label-secondary,#5d6470);transition:background-color .12s ease,color .12s ease;display:inline-flex;align-items:center;gap:5px}
.dsg-chip:hover{background:var(--dsw-alias-interactive-bg-hover,rgba(38,49,72,.06));color:var(--dsw-alias-label-primary,#0f1115)}
.dsg-chip.active{background:var(--dsw-alias-state-business-tertiary,#e4edfd);color:var(--dsw-alias-state-business-primary,#4176e6);font-weight:600}
.dsg-body{flex:1;min-height:0;display:flex;gap:16px}
/* 画布要留 token 底色：dream skin 的玻璃是「半透明填充 + 背后模糊」两层，填成 transparent 就只剩线框 */
.dsg-canvas{position:relative;flex:1;min-width:0;border:1px solid var(--dsw-alias-border-l1,rgba(0,0,0,.04));border-radius:var(--dsw-radius-md,12px);background:var(--dsw-alias-bg-layer-2,#f9fafb);-webkit-backdrop-filter:blur(14px) saturate(140%);backdrop-filter:blur(14px) saturate(140%);overflow:auto}
/* 缩放层：stage 撑出缩放后的尺寸让滚动条正确，inner 用 transform 缩放内容 */
/* 图纸底：细点阵 + 每 4 格一条极淡的网格线。两层叠起来像坐标纸，
   不用发光也不用渐变就有「在图上作业」的感觉，而且不抢卡片。 */
.dsg-stage{position:relative;background-color:transparent;
  background-image:
    linear-gradient(to right,rgba(99,102,241,.055) 1px,transparent 1px),
    linear-gradient(to bottom,rgba(99,102,241,.055) 1px,transparent 1px),
    radial-gradient(circle at 1px 1px,rgba(99,102,241,.20) 1px,transparent 0);
  background-size:96px 96px,96px 96px,24px 24px;background-position:0 0,0 0,0 0}
.dsg-inner{position:relative}
.dsg-svg{position:absolute;left:0;top:0;pointer-events:none;overflow:visible}
.dsg-bandcount{font-family:var(--dsw-font-family,sans-serif);font-size:11px;fill:var(--dsw-alias-label-caption,#adb2b8);opacity:.7;font-variant-numeric:tabular-nums}
.dsg-edge{transition:opacity .12s ease,stroke-width .12s ease}
/* 硬先修的边让虚线走起来：方向感来自运动，不靠加粗或发光。
   软先修保持静止，两种边的区别就从「粗/细」变成「在动/不动」，一眼能分。 */
@keyframes dsg-flow{to{stroke-dashoffset:-15}}
.dsg-edge.is-flow{animation:dsg-flow 1.7s linear infinite}
.dsg-edge.is-flow.warm{animation-duration:.85s}
@media (prefers-reduced-motion:reduce){.dsg-edge.is-flow{animation:none}}
.dsg-bandlabel{font-family:var(--dsw-font-family,sans-serif);font-size:11px;font-weight:600;letter-spacing:.08em;fill:var(--dsw-alias-label-caption,#adb2b8);text-transform:none;opacity:.8}
/* 节点：概念名是主角，状态是唯一的色彩信号，其余压成极小的灰字 */
.dsg-node{position:absolute;width:200px;min-height:54px;border-radius:var(--dsw-radius-sm,8px);border:1px solid var(--dsw-alias-border-l1,rgba(0,0,0,.04));background:var(--dsw-alias-bg-layer-1,#fff);box-shadow:none;padding:9px 11px 9px 14px;box-sizing:border-box;cursor:grab;user-select:none;font-size:13px;transition:box-shadow .12s ease,border-color .12s ease}
/* 前置没稳：压暗 + 虚线边，告诉眼睛「这格现在上了会卡」
   完全没学过（—）：只降不透明度，不要抢注意力 */
.dsg-node.is-blocked{opacity:.62;border-style:dashed}
.dsg-node.is-blocked:hover{opacity:.85}
.dsg-node.is-todo .dsg-nlabel{color:var(--dsw-alias-label-secondary,#5d6470);font-weight:450}
.dsg-node:hover{border-color:var(--dsw-alias-border-l2,rgba(0,0,0,.1));box-shadow:var(--dsw-elevation-soft,0 1px 2px rgba(0,0,0,.05))}
.dsg-node:active{cursor:grabbing}
.dsg-node.sel{border-color:var(--dsw-alias-state-business-primary,#4176e6);box-shadow:0 0 0 1px var(--dsw-alias-state-business-primary,#4176e6)}
.dsg-node .dsg-bar{position:absolute;left:0;top:9px;bottom:9px;width:3px;border-radius:0 2px 2px 0}
/* 呼吸：只有「现在该动」的格子发光——已过关的、没学过的都不动。
   光晕用它自己的状态色，所以颜色仍然只表达状态这一件事。 */
@keyframes dsg-breathe{0%,100%{box-shadow:0 0 0 0 rgba(99,102,241,0)}50%{box-shadow:0 0 0 3px rgba(99,102,241,.16)}}
.dsg-node.is-next{border-color:rgba(99,102,241,.34);animation:dsg-breathe 2.6s ease-in-out infinite}
.dsg-node.is-next.sel{animation:none}
@media (prefers-reduced-motion:reduce){.dsg-node.is-next{animation:none}}
/* 面板不可见时（切到别的面板、滚出视口、窗口在后台）两套无限动画一起停。
   原来不管看不看都在跑，是渲染进程白烧 CPU 的主要来源之一。 */
.dsg-wrap:not(.is-live) .dsg-edge.is-flow,
.dsg-wrap:not(.is-live) .dsg-node.is-next{animation:none}
.dsg-node .dsg-nlabel{font-size:14px;font-weight:550;line-height:1.38;word-break:break-word;color:var(--dsw-alias-label-primary,#0f1115)}
.dsg-node .dsg-nmeta{margin-top:6px;display:flex;gap:7px;align-items:center;flex-wrap:wrap;color:var(--dsw-alias-label-caption,#adb2b8);font-size:11px;line-height:15px}
.dsg-dot{width:6px;height:6px;border-radius:50%;display:inline-block;flex:none}
.dsg-tag{display:inline-block;border-radius:var(--dsw-radius-xs,4px);padding:0 6px;background:var(--dsw-alias-bg-layer-2,#f2f3f5);color:var(--dsw-alias-label-caption,#adb2b8);font-size:11px;line-height:17px}
.dsg-tag.is-ok{background:var(--dsw-alias-state-success-tertiary,#e6faed);color:var(--dsw-alias-state-success-primary,#15803d);font-weight:500}
.dsg-node .dsg-nstate{color:var(--dsw-alias-label-tertiary,#81858c);font-weight:500}
.dsg-node.is-pending{background:var(--dsw-alias-bg-layer-2,#f9fafb);border-style:dashed;box-shadow:none}
.dsg-node.is-pending .dsg-nlabel{color:var(--dsw-alias-label-secondary,#5d6470);font-weight:400}
/* 侧栏：保留 token 底色当一块薄玻璃，只用左侧细线挂在工作面上 */
.dsg-side{width:272px;flex:0 0 272px;border:1px solid var(--dsw-alias-border-l1,rgba(0,0,0,.04));border-radius:var(--dsw-radius-md,12px);padding:12px 14px;box-sizing:border-box;overflow:auto;font-size:13px;background:var(--dsw-alias-bg-layer-2,#f9fafb);-webkit-backdrop-filter:blur(14px) saturate(140%);backdrop-filter:blur(14px) saturate(140%)}
.dsg-side h3{margin:0 0 14px;font-size:15px;font-weight:600;line-height:20px;color:var(--dsw-alias-label-primary,#0f1115)}
.dsg-field{display:flex;flex-direction:column;gap:5px;margin-bottom:12px}
.dsg-field label{color:var(--dsw-alias-label-caption,#adb2b8);font-size:12px;letter-spacing:.03em}
.dsg-input.wide,.dsg-textarea.wide,.dsg-select.wide{width:100%}
.dsg-textarea{min-height:56px;resize:vertical;font-family:inherit}
.dsg-legend{display:flex;flex-direction:column;gap:7px;margin-top:16px;padding-top:14px;border-top:1px solid var(--dsw-alias-border-l1,rgba(0,0,0,.04));font-size:12px;color:var(--dsw-alias-label-tertiary,#81858c)}
.dsg-legend>span{display:flex;align-items:center;gap:7px}
/* 卡片里的章内步骤：说明这一格内部还有几小步，不画成边 */
.dsg-steps{margin-top:7px;padding-top:7px;border-top:1px dashed var(--dsw-alias-border-l1,rgba(0,0,0,.06));display:flex;flex-direction:column;gap:2px}
.dsg-step{font-size:11px;line-height:16px;color:var(--dsw-alias-label-caption,#adb2b8);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.dsg-step::before{content:'· ';opacity:.6}
.dsg-step.last{color:var(--dsw-alias-label-tertiary,#81858c);font-weight:500}
.dsg-step.last::before{content:'▸ '}
/* 侧栏：关系行 + 结论条 */
.dsg-sidehead{display:flex;align-items:baseline;gap:8px;margin-bottom:14px}
.dsg-sidehead h3{margin:0;font-size:15px;font-weight:600;line-height:20px;color:var(--dsw-alias-label-primary,#0f1115);word-break:break-word}
.dsg-callout{border-radius:var(--dsw-radius-sm,8px);padding:9px 11px;font-size:12px;line-height:1.6;margin-bottom:14px;background:var(--dsw-alias-bg-layer-1,#fff);color:var(--dsw-alias-label-tertiary,#81858c);border:1px solid var(--dsw-alias-border-l1,rgba(0,0,0,.04))}
.dsg-callout.ok{background:var(--dsw-alias-state-success-tertiary,#e6faed);color:var(--dsw-alias-state-success-primary,#15803d);border-color:transparent}
.dsg-callout.bad{background:var(--alert-bg,#eef0fe);color:var(--alert-deep,#3730a3);border-color:transparent}
.dsg-block{margin-top:16px;padding-top:14px;border-top:1px solid var(--dsw-alias-border-l1,rgba(0,0,0,.04))}
.dsg-block h4{margin:0 0 9px;font-size:12px;font-weight:600;letter-spacing:.04em;color:var(--dsw-alias-label-caption,#adb2b8);font-variant-numeric:tabular-nums}
.dsg-rel{display:flex;flex-wrap:wrap;align-items:baseline;gap:4px 6px;margin-bottom:9px}
.dsg-relname{appearance:none;border:0;background:transparent;padding:0;font:inherit;font-size:13px;line-height:19px;color:var(--dsw-alias-label-primary,#0f1115);cursor:pointer;display:flex;align-items:baseline;gap:6px;text-align:left;flex:1 1 auto;min-width:0}
/* 名称必须能换行：右侧栏只有 200 出头，单行 ellipsis 会把「求值域（值域与最值）」这类长名截掉一半 */
.dsg-relname span:last-child{overflow-wrap:anywhere}
.dsg-relname:hover{color:var(--dsw-alias-state-business-primary,#4176e6)}
.dsg-relkind{display:inline-block;font-size:9px;line-height:14px;padding:0 5px;border-radius:var(--dsw-radius-xs,4px);margin-left:6px;vertical-align:1px}
.dsg-relkind.hard{background:var(--alert-bg,#eef0fe);color:var(--alert-deep,#3730a3)}
.dsg-relkind.soft{background:var(--dsw-alias-bg-layer-2,#f2f3f5);color:var(--dsw-alias-label-caption,#adb2b8)}
.dsg-relwhy{font-size:11px;line-height:1.6;color:var(--dsw-alias-label-caption,#adb2b8);margin-top:2px;padding-left:12px;flex:1 1 100%;min-width:0}
.dsg-muted{font-size:12px;line-height:1.7;color:var(--dsw-alias-label-caption,#adb2b8);margin-bottom:8px}
.dsg-ol{margin:0;padding-left:18px;font-size:12px;line-height:1.8;color:var(--dsw-alias-label-secondary,#5d6470)}
.dsg-ol li.last{color:var(--dsw-alias-label-primary,#0f1115);font-weight:550}
.dsg-tag.is-warn{background:var(--alert-bg,#eef0fe);color:var(--alert-deep,#3730a3)}
/* 杠杆：这一格没过会连带卡住多少下游。数值高的才出现，低的留白，免得满屏都是数字 */
.dsg-tag.is-lev{background:var(--dsw-alias-state-business-tertiary,#e4edfd);color:var(--dsw-alias-state-business-primary,#4176e6);font-variant-numeric:tabular-nums;font-weight:500}
.dsg-tag.is-lev[data-hot="1"]{background:var(--alert-bg,#eef0fe);color:var(--alert-deep,#3730a3)}
/* 题库覆盖：卡片上只写「题 N」，中性灰，不跟杠杆抢颜色 */
.dsg-tag.is-cov{background:transparent;color:var(--dsw-alias-label-tertiary,#81858c);border:1px solid var(--dsw-alias-border-l1,rgba(0,0,0,.06));font-variant-numeric:tabular-nums;padding:0 4px;line-height:14px}
/* 侧栏里的覆盖块：三个数字一排，下面列有数据的步骤 */
.dsg-block.cov{margin-top:12px;padding-top:12px}
.dsg-block.cov h4{margin:0 0 8px}
.dsg-covrow{display:flex;gap:16px;margin-bottom:6px}
.dsg-covrow .dsg-kpi b{font-size:17px;line-height:18px;font-variant-numeric:tabular-nums;color:var(--dsw-alias-label-primary,#0f1115)}
.dsg-covrow .dsg-kpi span{font-size:11px;color:var(--dsw-alias-label-caption,#adb2b8)}
.dsg-covsteps{margin-top:8px;display:flex;flex-direction:column;gap:3px}
.dsg-covstep{display:flex;justify-content:space-between;gap:10px;font-size:12px;line-height:16px}
.dsg-covstepname{color:var(--dsw-alias-label-secondary,#5d6470);overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.dsg-covstepnum{color:var(--dsw-alias-label-caption,#adb2b8);font-variant-numeric:tabular-nums;flex:none}
/* 状态对不上的角标：卡片右上一个小圆点，点开才看理由 */.dsg-warn-dot{position:absolute;top:6px;right:7px;width:6px;height:6px;border-radius:50%;background:var(--alert,#6366f1);box-shadow:0 0 0 2px var(--dsw-alias-bg-layer-1,#fff)}
.dsg-node .dsg-nmeta .dsg-num{font-variant-numeric:tabular-nums}
/* 侧栏两枚小指标：压着下游 / 优先度 */
.dsg-kpis{display:flex;gap:14px;margin-bottom:12px}
.dsg-kpi{display:flex;flex-direction:column;gap:1px}
.dsg-kpi b{font-size:19px;line-height:22px;font-weight:650;color:var(--dsw-alias-label-primary,#0f1115);font-variant-numeric:tabular-nums}
.dsg-kpi span{font-size:11px;line-height:14px;color:var(--dsw-alias-label-caption,#adb2b8)}
.dsg-warnrow{display:flex;flex-direction:column;gap:3px;margin-bottom:6px;font-size:11px;line-height:1.6;color:var(--alert-deep,#3730a3)}
.dsg-warnrow em{font-style:normal;color:var(--dsw-alias-label-caption,#adb2b8);font-size:10px}
.dsg-search{height:30px;min-width:150px;flex:0 1 190px;font-size:12px}
.dsg-zoom{display:flex;gap:2px;align-items:center}
.dsg-btn.sq{width:30px;padding:0;text-align:center;font-variant-numeric:tabular-nums}
.dsg-empty{display:flex;align-items:center;justify-content:center;height:100%;color:var(--dsw-alias-label-caption,#adb2b8);font-size:13px}
.dsg-tabs{display:flex;gap:2px;align-items:center}
.dsg-tab{appearance:none;border:0;background:transparent;border-radius:var(--dsw-radius-sm,8px);height:30px;padding:0 13px;font:inherit;font-size:13px;line-height:28px;font-weight:500;cursor:pointer;color:var(--dsw-alias-label-tertiary,#81858c);transition:background-color .12s ease,color .12s ease}
.dsg-tab:hover{background:var(--dsw-alias-interactive-bg-hover,rgba(38,49,72,.06));color:var(--dsw-alias-label-primary,#0f1115)}
.dsg-tab[aria-selected="true"]{background:var(--dsw-alias-state-business-tertiary,#e4edfd);color:var(--dsw-alias-state-business-primary,#4176e6)}
.dsg-tab:focus-visible{outline:var(--dsw-focus-ring-width,2px) solid var(--dsw-alias-state-business-primary,#4176e6);outline-offset:1px}
.dsg-extra{font-size:10px;line-height:15px;padding:0 5px;border-radius:var(--dsw-radius-xs,4px);background:var(--alert-bg,#eef0fe);color:var(--alert-deep,#3730a3);margin-left:2px}
/* 英语错题：大数字当指标，表格去框留线 */
/* 英语错题：页头一行、指标卡等分撑满、表格只剩横线、条形按失分占满分画 */
.en-wrap{flex:1;min-height:0;display:flex;flex-direction:column;gap:16px;overflow:auto;padding:2px 2px 18px}
.en-head{display:flex;align-items:baseline;gap:10px;flex-wrap:nowrap;min-height:26px;flex:none;min-width:0}
.en-head h3{margin:0;font-size:15px;line-height:22px;font-weight:600;color:var(--dsw-alias-label-primary,#0f1115);letter-spacing:-.01em}
.en-stamp{font-size:12px;line-height:18px;color:var(--dsw-alias-label-caption,#adb2b8);font-variant-numeric:tabular-nums}
.en-reload{flex:none;margin-left:auto;align-self:center}
/* 主卡撑大：总分是这张面板唯一要看的结论，其余两格都是注脚 */
/* 右栏实际只有 400–500px，KPI 三列并排会把数字挤成「1386910」，副标题被省略号切掉。
   默认让主卡独占一行，宽屏再拉回三列。 */
.en-kpis{display:grid;grid-template-columns:minmax(0,1fr);gap:10px;flex:none;align-items:stretch}
@media (min-width:700px){
  .en-kpis{grid-template-columns:minmax(0,1.45fr) minmax(0,1fr)}
}
.en-kpi{position:relative;border:1px solid var(--dsw-alias-border-l1,rgba(0,0,0,.05));border-radius:var(--dsw-radius-md,10px);background:var(--dsw-alias-bg-layer-2,#f9fafb);padding:11px 14px 12px;min-width:0;display:flex;flex-direction:column;justify-content:center}
.en-kpi.is-main{background:linear-gradient(180deg,var(--dsw-alias-state-business-tertiary,#eef4fe) 0%,var(--dsw-alias-bg-layer-1,#fff) 100%);border-color:var(--dsw-alias-state-business-secondary,#cfe0fb);padding:13px 18px 14px}
.en-kpi b{display:block;font-size:26px;line-height:32px;font-weight:650;color:var(--dsw-alias-label-primary,#0f1115);font-variant-numeric:tabular-nums;letter-spacing:-.02em}
.en-kpi.is-main b{font-size:42px;line-height:48px;color:var(--dsw-alias-state-business-primary,#2467d6)}
.en-kpi b em{font-style:normal;font-size:12px;font-weight:500;color:var(--dsw-alias-label-caption,#adb2b8);margin-left:3px}
.en-kpi.is-main b em{font-size:13px}
.en-kpi span{display:block;margin-top:4px;font-size:12px;line-height:16px;color:var(--dsw-alias-label-caption,#adb2b8);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
/* 右侧不再摆两张只剩一个数字的空卡：两枚注脚并成一条统计带，竖细线分隔 */
.en-statband{display:flex;align-items:stretch;gap:0}
.en-statband>.en-stat{flex:1 1 0;min-width:0;display:flex;flex-direction:column;justify-content:center;padding:2px 14px}
.en-statband>.en-stat:first-child{padding-left:2px}
.en-statband>.en-stat+.en-stat{border-left:1px solid var(--dsw-alias-border-l1,rgba(0,0,0,.07))}
.en-statband .en-stat b{display:block;font-size:28px;line-height:34px;font-weight:650;color:var(--dsw-alias-label-primary,#0f1115);font-variant-numeric:tabular-nums;letter-spacing:-.02em}
.en-statband .en-stat b em{font-style:normal;font-size:12px;font-weight:500;color:var(--dsw-alias-label-caption,#adb2b8);margin-left:3px}
.en-statband .en-stat span{display:block;margin-top:3px;font-size:12px;line-height:16px;color:var(--dsw-alias-label-caption,#adb2b8);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
/* 主卡底部三个注脚：最高 / 最低 / 套数。数字各自成节点，别拼成一句话 */
.en-sub{display:flex;flex-wrap:wrap;gap:8px 18px;margin-top:11px;padding-top:9px;border-top:1px dashed var(--dsw-alias-border-l2,rgba(0,0,0,.08))}
.en-sub>div{display:flex;flex-direction:column;gap:1px;min-width:0}
.en-sub b{font-size:17px;line-height:20px;font-weight:600;color:var(--dsw-alias-label-secondary,#5d6470);font-variant-numeric:tabular-nums}
.en-sub i{font-style:normal;font-size:12px;line-height:15px;color:var(--dsw-alias-label-caption,#adb2b8);white-space:nowrap}
/* 最低分不再用红：红在这张表里只该表示「错」，最低分只是「相对低」 */
.en-sub .is-low b{color:var(--alert-deep,#3730a3)}
.en-section{border:1px solid var(--dsw-alias-border-l1,rgba(0,0,0,.05));border-radius:var(--dsw-radius-md,12px);background:var(--dsw-alias-bg-layer-1,#fff);padding:16px 18px 18px;box-sizing:border-box;flex:none}
/* 两块内容都不重的并排放：左边看图，右边看排行，一屏之内能对上号。
   窄屏自动落回单列，不做横向滚动。 */
.en-grid{display:grid;grid-template-columns:minmax(0,1fr);gap:14px;flex:none}
@media (min-width:820px){.en-grid{grid-template-columns:minmax(0,1.05fr) minmax(0,1fr)}}
.en-grid>.en-section{display:flex;flex-direction:column;min-width:0}
.en-grid>.en-section.wide{grid-column:1 / -1}
.en-section>h4{margin:0 0 14px;font-size:13px;font-weight:600;letter-spacing:.04em;line-height:18px;color:var(--dsw-alias-label-secondary,#5d6470);display:flex;align-items:baseline;gap:8px}
/* 去竖线，只留行分隔；数字列固定宽度靠右 */
.en-table{width:100%;border-collapse:collapse;font-size:14px;font-variant-numeric:tabular-nums;table-layout:auto}
.en-table th{text-align:left;font-weight:500;font-size:13px;line-height:17px;color:var(--dsw-alias-label-caption,#adb2b8);padding:0 10px 8px 0;white-space:nowrap;border-bottom:1px solid var(--dsw-alias-border-l2,rgba(0,0,0,.07))}
.en-table td{padding:8px 10px 8px 0;border-bottom:1px solid var(--dsw-alias-border-l1,rgba(0,0,0,.045));color:var(--dsw-alias-label-secondary,#5d6470)}
.en-table tbody tr:hover td{background:var(--dsw-alias-interactive-bg-hover,rgba(29,108,193,.045))}
.en-table tr:last-child td{border-bottom:0}
.en-table td.num,.en-table th.num{text-align:right;padding-right:14px}
.en-table td.num:last-child,.en-table th.num:last-child{padding-right:0}
.en-table td:first-child{color:var(--dsw-alias-label-primary,#0f1115);font-weight:500;white-space:nowrap}
/* 题型格：名字下面挂满分。满分是背景信息，不该跟失分抢同一行的视觉 */
.en-tname{display:flex;flex-direction:column;gap:1px}
.en-tname b{font-weight:500;color:var(--dsw-alias-label-primary,#0f1115);font-size:14px;line-height:20px}
.en-tname i{font-style:normal;font-size:12px;line-height:15px;color:var(--dsw-alias-label-caption,#adb2b8);font-variant-numeric:tabular-nums}
/* 失分是这张表唯一要动的字段：字号加大、颜色加深，和错题数拉开层级 */
.en-lost{font-size:16px;line-height:22px;font-weight:600;color:var(--dsw-alias-label-primary,#0f1115);font-variant-numeric:tabular-nums}
.en-lost em{font-style:normal;font-size:10px;font-weight:400;color:var(--dsw-alias-label-caption,#adb2b8);margin-left:1px}
.en-table tr.en-row-hot .en-lost{color:var(--alert-deep,#3730a3)}
/* 短板三行给一层极淡的底，扫视时不用逐个读数字就能定位 */
.en-table tr.en-row-hot td{background:var(--alert-bg-soft,#f5f6fe)}
.en-table tbody tr.en-row-hot:hover td{background:var(--alert-bg-hover,#e3e7fd)}
.en-table td.is-dim{color:var(--dsw-alias-label-caption,#adb2b8)}
.en-zero{color:var(--dsw-alias-label-caption,#adb2b8);opacity:.5}
/* 条形按「失分 ÷ 满分」画，跟旁边那一列数字是同一个量 */
/* 轨道要给得看得见：#eef0f3 在白色卡片上等于没有，条形看起来就只剩一个点 */
.en-bar{position:relative;height:4px;min-width:60px;max-width:120px;margin-left:auto;border-radius:999px;background:var(--dsw-alias-border-l2,rgba(0,0,0,.09));overflow:hidden}
.en-bar i{position:absolute;left:0;top:0;bottom:0;border-radius:999px;background:linear-gradient(90deg,var(--alert,#6366f1) 0%,var(--alert-line,#4338ca) 100%);opacity:.85}
.en-bar.is-clear i{background:var(--dsw-alias-label-caption,#c9cdd4);opacity:.5}
/* 条形单独占一列，固定宽，别用百分比——auto 布局里百分比会跟列宽互相等，最后挤成一条缝 */
/* 汇总表用固定布局 + 收窄：auto 布局会把六个数字列平摊到整个面板宽，
   失分和它的表头隔着一整个屏幕，「重点字段突出」就无从谈起 */
/* 面板铺满：以前这里卡了 max-width:1020px，右栏一拉宽右边就空出一大片白。
   表格也跟着铺满——只铺外层、里面再留一条窄表，等于换个位置继续空。 */
.en-wrap{max-width:none}
.en-sumtable{table-layout:fixed;width:100%;max-width:none}
.en-table td.en-barcell{padding:2px 0 2px 4px;overflow:hidden}
.en-table th.en-barcell{padding-left:4px;text-align:left}
/* 右栏只有 400–500px，12% 的列约 50px 宽，写死 72px 会让条形直接顶出卡片 */
.en-barcell .en-bar{margin:0;width:100%;max-width:none;min-width:0}
/* 分数字体：总分用主色加重，部分记录淡一点 */
.en-score{font-weight:600;color:var(--dsw-alias-label-primary,#0f1115);font-variant-numeric:tabular-nums}
.en-score.is-partial{font-weight:500;color:var(--dsw-alias-label-secondary,#5d6470)}
/* 不满 7 个客观板块的套不出总分，只写「差 N 项」——比报一个「已记录部分」的分诚实得多 */
.en-score.is-incomplete{font-weight:400;font-size:13px;color:var(--dsw-alias-label-tertiary,#81858c);cursor:help}
.en-score .en-assume{font-size:10px;font-weight:400;color:var(--alert-line,#4338ca);margin-left:3px;vertical-align:1px}
.en-dash{color:var(--dsw-alias-label-caption,#c9cdd4)}
/* 三张图：环形占比 / 套×题型热力 / 平均失分排行 */
.en-chart-empty{font-size:14px;line-height:1.7;color:var(--dsw-alias-label-caption,#adb2b8);padding:6px 0}
.en-donut{display:flex;gap:20px;align-items:center;flex-wrap:wrap}
.en-donut-fig{display:flex;gap:16px;align-items:center;min-width:0;flex:1 1 auto}
.en-donut-fig svg{flex:none}
.en-donut-num{font-size:23px;font-weight:650;fill:var(--dsw-alias-label-primary,#0f1115);font-variant-numeric:tabular-nums}
.en-donut-unit{font-size:12px;fill:var(--dsw-alias-label-caption,#adb2b8)}
.en-legend{display:flex;flex-direction:column;gap:5px;min-width:0;flex:1 1 200px}
.en-legend-row{display:flex;align-items:center;gap:8px;font-size:14px;line-height:20px;color:var(--dsw-alias-label-secondary,#5d6470);min-width:0}
.en-legend-row i{flex:none;width:8px;height:8px;border-radius:2px}
.en-legend-row b{font-weight:500;color:var(--dsw-alias-label-primary,#0f1115);white-space:nowrap}
.en-legend-row span{margin-left:auto;color:var(--dsw-alias-label-caption,#adb2b8);font-variant-numeric:tabular-nums;white-space:nowrap}
.en-heat{display:grid;gap:4px;font-size:13px;font-variant-numeric:tabular-nums;align-items:center}
/* 联动：停在格子上，整行整列浮起来，其余退到背景。压暗用 opacity 而不是改颜色，
   格子本身的深浅还留着——两套信息（值的大小、所在的行列）叠在一张图上。 */
.en-heat .is-dim{opacity:.34;transition:opacity .12s ease}
.en-heat .is-hot{transition:opacity .12s ease}
.en-heat-col.is-hot{color:var(--alert-line,#4338ca);font-weight:600}
.en-heat-row.is-hot{color:var(--alert-deep,#3730a3);font-weight:600}
.en-heat-corner{color:var(--dsw-alias-label-caption,#adb2b8);font-size:12px}
.en-heat-col{text-align:center;color:var(--dsw-alias-label-caption,#adb2b8);font-size:12px;line-height:17px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.en-heat-row{color:var(--dsw-alias-label-primary,#0f1115);font-size:13px;line-height:26px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;padding-right:6px}
.en-heat-cell{height:26px;line-height:26px;text-align:center;border-radius:4px;font-size:12px;min-width:0}
.en-heat-cell.is-zero{background:var(--dsw-alias-bg-layer-2,#f4f5f7);color:var(--dsw-alias-label-caption,#c9cdd4)}
.en-heat-cell.is-none{background:transparent;border:1px dashed var(--dsw-alias-border-l2,rgba(0,0,0,.07))}
.en-rank{display:flex;flex-direction:column;gap:9px}
.en-rank-row{display:flex;align-items:center;gap:10px;font-size:14px;line-height:19px}
.en-rank-name{flex:0 0 112px;color:var(--dsw-alias-label-primary,#0f1115);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.en-rank-bar{flex:1 1 auto;height:8px;border-radius:999px;background:var(--dsw-alias-border-l2,rgba(0,0,0,.07));overflow:hidden;min-width:0}
.en-rank-bar i{display:block;height:100%;border-radius:999px;background:linear-gradient(90deg,var(--alert,#6366f1) 0%,var(--alert-line,#4338ca) 100%)}
.en-rank-val{flex:0 0 34px;text-align:right;font-weight:600;color:var(--alert-deep,#3730a3);font-variant-numeric:tabular-nums}
.en-muted{font-size:14px;line-height:1.7;color:var(--dsw-alias-label-caption,#adb2b8);padding:2px 0}
/* 口径说明挂在表格下面，别占主视觉 */
.en-note{margin-top:12px;font-size:13px;line-height:1.7;color:var(--dsw-alias-label-caption,#adb2b8)}
.en-note b{font-weight:600;color:var(--dsw-alias-label-secondary,#5d6470)}
`;

    function request(url, options) {
      return fetch(url, options).then((r) => r.json());
    }

    function cloneGraph(g) {
      return { version: g.version || 5, title: g.title, updated: g.updated, note: g.note,
        statusLegend: g.statusLegend, roundLegend: g.roundLegend, statusOrder: g.statusOrder,
        // 学科顺序和课外科目必须一起带，否则保存一次筛选栏顺序会乱、课外徽标会丢
        subjectOrder: g.subjectOrder, extraSubjects: g.extraSubjects,
        // 布局常量与边的种类说明同理：服务端 normalizeGraph 会原样透传，这里不漏才不丢
        layout: g.layout, edgeKinds: g.edgeKinds,
        nodes: (g.nodes || []).map((n) => ({ ...n })),
        edges: (g.edges || []).map((e) => ({ ...e })) };
    }

    function EnglishPanel() {
      const [data, setData] = useState(null);
      const [err, setErr] = useState('');
      const [busy, setBusy] = useState(false);
      // 热力图联动：鼠标停在哪一格，就把那一行（题型）和那一列（套）拎出来，
      // 其余压暗。不靠 tooltip 报数——一眼看出「这套这一块塌了」比读数字快。
      const [hot, setHot] = useState(null);   // {r: 题型, c: 套号} | null

      // 服务端每次请求都重读 MD，所以「重新载入」= 再打一次这个接口。
      // 用序号挡住乱序返回：点得快时后发的请求可能先回来，别让旧结果盖掉新的。
      const seqRef = useRef(0);
      const load = useCallback(() => {
        const my = ++seqRef.current;
        setBusy(true);
        setErr('');
        return request(API + '/english')
          .then((d) => { if (my === seqRef.current) { setData(d); setBusy(false); } })
          .catch(() => { if (my === seqRef.current) { setErr('fail'); setBusy(false); } });
      }, []);

      useEffect(() => { load(); }, [load]);

      if (!data && !err) return h('div', { className: 'dsg-empty' }, tt('loading'));
      if (!data && err) return h('div', { className: 'dsg-empty' }, tt('enLoadErr'));

      const order = (data.题型顺序 && data.题型顺序.length)
        ? data.题型顺序
        : Array.from(new Set((data.总表 || []).reduce((acc, r) => acc.concat(Object.keys(r.题型 || {})), [])));
      const sets = data.总表 || [];
      const summary = data.汇总 || [];
      const stat = data.统计 || {};
      const rule = data.算分口径 || {};

      if (!sets.length) return h('div', { className: 'dsg-empty' }, tt('enEmpty'));

      const fmt = (n) => {
        if (n === null || n === undefined) return '';
        return Number.isInteger(n) ? String(n) : String(Math.round(n * 10) / 10);
      };

      // 满分：客观题是分数，作文是「扣分制」所以不给满分，写个 — 更诚实
      const fullOf = (k) => {
        const v = (rule.客观题 || {})[k];
        if (typeof v === 'number') return v;
        const e = (rule.作文 || {})[k];
        return typeof e === 'number' ? e : null;
      };

      // 条形按行间相对大小画：用「失分占满分」的话最长的也只有一格的一成，
      // 十行全是小点，看不出短板在哪。分母取各行平均失分里的最大值。
      const barMax = summary.reduce((m, s) => Math.max(m, s.平均失分 || 0), 0);
      const barOf = (lost, full) => {
        const ratio = barMax > 0 ? Math.min(1, (lost || 0) / barMax) : 0;
        return h('div', { className: 'en-bar' + (lost > 0 ? '' : ' is-clear'),
          title: full ? fmt(lost) + ' / ' + fmt(full) + '（满分）' : fmt(lost) },
          h('i', { style: { width: Math.max(ratio * 100, lost > 0 ? 6 : 0) + '%' } }));
      };

      // 缺口口径统一用「平均失分」：表里排行、环形、热力图都读这一个量
      const lostOf = (s) => s.平均失分 || 0;
      // 合计必须跟环形图中心那个数是同一个口径（失分合计跨套累加），
      // 否则 KPI 写 10.3、环形中心写 85.5，同一张面板两个总数
      const lostTotal = summary.reduce((a, s) => a + (s.失分合计 || 0), 0);

      const hotRank = summary.slice()
        .filter((s) => lostOf(s) > 0)
        .sort((a, b) => lostOf(b) - lostOf(a))
        .slice(0, 3)
        .map((s) => s.题型);
      const isHot = (k) => hotRank.indexOf(k) >= 0;

      const sumRow = (s) => {
        // 服务端已经把两种口径都算成「失分」这一个量了，前端只管显示
        const isEssay = (rule.作文 || {})[s.题型] !== undefined;
        const pts = s.分值 === undefined ? null : s.分值;
        // 条形必须跟「满分」同单位：满分是每套的分值，所以分子也得是每套的失分，
        // 拿跨套累加的合计去比会把语法填空（18 错 / 15 分）画成满格。
        const perSet = s.平均失分 === undefined ? 0 : s.平均失分;
        const total = s.失分合计 === undefined ? 0 : s.失分合计;
        return h('tr', { key: s.题型, className: isHot(s.题型) ? 'en-row-hot' : undefined },
          // 题型格把满分收成副行，省一列，也让「失分」能靠左对齐成一条竖线
          h('td', null, h('div', { className: 'en-tname' },
            h('b', null, s.题型),
            h('i', null, pts === null ? tt('enNoFull') : fmt(pts) + ' 分'))),
          h('td', { className: 'num' }, h('span', { className: 'en-lost' },
            total ? fmt(total) : h('span', { className: 'en-zero' }, '0'),
            total ? h('em', null, isEssay ? ' 分' : ' 分') : null)),
          h('td', { className: 'num' }, h('span', { className: perSet ? 'en-lost' : 'en-zero', style: { fontSize: '12px', fontWeight: 500 } },
            perSet ? fmt(perSet) : '0')),
          h('td', { className: 'num is-dim' }, s.错题总数 || 0),
          h('td', { className: 'num is-dim' }, s.涉及套数 || 0),
          h('td', { className: 'en-barcell' }, barOf(perSet, pts)));
      };

      // ── 三张图：失分占比 / 套 × 题型 / 平均失分排行 ──
      // 同一族蓝紫，深浅拉开层级，不引入新色相
      const CHART_COLORS = ['#3730a3', '#4338ca', '#4f46e5', '#6366f1', '#7c6cf0', '#8b5cf6', '#a78bfa', '#c4b5fd'];

      // 占比按「失分合计」切：问的是总分里这块丢了多少
      const shareChart = () => {
        const rows = summary.filter((s) => (s.失分合计 || 0) > 0)
          .sort((a, b) => (b.失分合计 || 0) - (a.失分合计 || 0));
        const total = rows.reduce((a, s) => a + (s.失分合计 || 0), 0);
        if (!total) return h('div', { className: 'en-chart-empty' }, tt('enNoRecord'));
        const R = 58, r = 36, cx = 66, cy = 66;
        const pt = (ang, rad) => [cx + rad * Math.cos(ang), cy + rad * Math.sin(ang)];
        let acc = -Math.PI / 2;
        const arcs = rows.map((s, i) => {
          const frac = (s.失分合计 || 0) / total;
          const a0 = acc; const a1 = acc + frac * Math.PI * 2;
          acc = a1;
          const fill = CHART_COLORS[i % CHART_COLORS.length];
          if (frac > 0.9999) {
            return h('circle', { key: 'a' + i, cx, cy, r: (R + r) / 2, fill: 'none', stroke: fill, strokeWidth: R - r });
          }
          const p0 = pt(a0, R), p1 = pt(a1, R), p2 = pt(a1, r), p3 = pt(a0, r);
          const big = frac > 0.5 ? 1 : 0;
          return h('path', {
            key: 'a' + i, fill,
            stroke: '#fff', strokeWidth: 1.2,
            d: 'M' + p0[0] + ',' + p0[1] + ' A' + R + ',' + R + ' 0 ' + big + ' 1 ' + p1[0] + ',' + p1[1] +
               ' L' + p2[0] + ',' + p2[1] + ' A' + r + ',' + r + ' 0 ' + big + ' 0 ' + p3[0] + ',' + p3[1] + ' Z',
          });
        });
        return h('div', { className: 'en-donut' },
          h('div', { className: 'en-donut-fig' },
            h('svg', { width: 132, height: 132, viewBox: '0 0 132 132' }, arcs,
              h('text', { x: cx, y: cy - 2, 'text-anchor': 'middle', className: 'en-donut-num' }, fmt(total)),
              h('text', { x: cx, y: cy + 13, 'text-anchor': 'middle', className: 'en-donut-unit' }, tt('enLostPoint'))),
            h('div', { className: 'en-legend' }, rows.map((s, i) => h('div', { className: 'en-legend-row', key: s.题型 },
              h('i', { style: { background: CHART_COLORS[i % CHART_COLORS.length] } }),
              h('b', null, s.题型),
              h('span', null, fmt(s.失分合计) + '　' + Math.round((s.失分合计 || 0) / total * 100) + '%'))))));
      };

      // 热力：一行一个题型，一格一套；格子深浅 = 这套这块错了几道
      const heatChart = () => {
        const cols = sets.filter((r) => Object.keys(r.题型 || {}).length);
        const rows = summary.filter((s) => (s.错题总数 || 0) > 0);
        if (!cols.length || !rows.length) return h('div', { className: 'en-chart-empty' }, tt('enNoRecord'));
        let max = 0;
        rows.forEach((s) => cols.forEach((r) => {
          const v = (r.题型 || {})[s.题型];
          if (typeof v === 'number' && v > max) max = v;
        }));
        const short = (k) => k.replace(/^第/, '').replace(/套$/, '');
        // 联动高亮：停在格子上时整行整列亮起来，其余压暗到 .34。
        // 用 CSS 类而不是内联 opacity，悬停离开时能直接走 transition 回来。
        const on = !!hot;
        const mark = (r, c) => {
          const hitR = hot && hot.r === r;
          const hitC = hot && hot.c === c;
          if (!on) return '';
          return (hitR || hitC) ? ' is-hot' : ' is-dim';
        };
        return h('div', {
          className: 'en-heat',
          style: { gridTemplateColumns: '76px repeat(' + cols.length + ',minmax(0,1fr))' },
          onMouseLeave: () => setHot(null),
        },
          h('div', { className: 'en-heat-corner', key: 'corner' }, tt('enType')),
          cols.map((r) => h('div', {
            className: 'en-heat-col' + (on ? (hot.c === r.套号 ? ' is-hot' : ' is-dim') : ''),
            key: 'h' + r.套号, title: r.套号,
          }, short(r.套号))),
          rows.map((s) => [
            h('div', {
              className: 'en-heat-row' + (on ? (hot.r === s.题型 ? ' is-hot' : ' is-dim') : ''),
              key: 'r' + s.题型,
              title: s.题型 + '　' + tt('enCount') + ' ' + (s.错题总数 || 0),
              onMouseEnter: () => setHot({ r: s.题型, c: null }),
            }, s.题型),
            cols.map((r) => {
              const v = (r.题型 || {})[s.题型];
              const cls = 'en-heat-cell' + mark(s.题型, r.套号);
              const enter = () => setHot({ r: s.题型, c: r.套号 });
              if (typeof v !== 'number') {
                return h('div', { className: cls + ' is-none', key: r.套号 + s.题型, onMouseEnter: enter, title: r.套号 + ' · ' + s.题型 + '：' + tt('enNoRecord') }, '');
              }
              if (!v) {
                return h('div', { className: cls + ' is-zero', key: r.套号 + s.题型, onMouseEnter: enter, title: r.套号 + ' · ' + s.题型 + '：0' }, '0');
              }
              const t = max ? v / max : 0;
              return h('div', {
                className: cls, key: r.套号 + s.题型,
                onMouseEnter: enter,
                title: r.套号 + ' · ' + s.题型 + '：' + v,
                style: {
                  background: 'rgba(99,102,241,' + (0.12 + 0.66 * t).toFixed(2) + ')',
                  color: t > 0.55 ? '#fff' : '#3730a3',
                  fontWeight: 600,
                },
              }, v);
            }),
          ]));
      };

      // 排行：每套平均失分，跨套可比
      const rankChart = () => {
        const rows = summary.filter((s) => lostOf(s) > 0).sort((a, b) => lostOf(b) - lostOf(a));
        if (!rows.length) return h('div', { className: 'en-chart-empty' }, tt('enNoRecord'));
        const max = lostOf(rows[0]);
        return h('div', { className: 'en-rank' }, rows.map((s) => h('div', { className: 'en-rank-row', key: s.题型 },
          h('span', { className: 'en-rank-name', title: s.题型 }, s.题型),
          h('div', { className: 'en-rank-bar' },
            h('i', { style: { width: Math.max(lostOf(s) / max * 100, 5) + '%' } })),
          h('span', { className: 'en-rank-val' }, fmt(lostOf(s))))));
      };

      const scoreCell = (r) => {
        const s = r.总分;
        if (!s) return h('td', { className: 'num' }, h('span', { className: 'en-dash' }, '—'));
        // 不满「7 个客观题板块全填」的条件：不出总分，只说明还差什么
        if (!s.可算) {
          return h('td', { className: 'num' },
            h('span', { className: 'en-score is-incomplete', title: tt('enNeedHint', { n: s.缺板块数 }) + '：' + (s.缺板块 || []).join('、') },
              tt('enNeedShort', { n: s.缺板块数 })));
        }
        return h('td', { className: 'num' },
          h('span', { className: 'en-score' + (s.部分记录 ? ' is-partial' : ''),
            title: fmt(s.总分) + ' / ' + fmt(s.基数) + (s.部分记录 ? '（' + tt('enPartMark') + '）' : '') },
            fmt(s.总分),
            s.作文含假设 ? h('span', { className: 'en-assume' }, '*') : null));
      };

      const setRows = () => {
        const cols = order;
        return h('div', { style: { overflowX: 'auto' } }, h('table', { className: 'en-table' },
          h('thead', null, h('tr', null,
            h('th', null, tt('enSetCol')),
            cols.map((c) => h('th', { className: 'num', key: c }, c)),
            h('th', { className: 'num' }, tt('enTotalCol')),
            h('th', { className: 'num' }, tt('enScoreCol')))),
          h('tbody', null, sets.map((r) => h('tr', { key: r.套号 },
            h('td', null, r.套号),
            cols.map((c) => {
              const v = (r.题型 || {})[c];
              return h('td', { className: 'num', key: c }, (v === undefined || v === null)
                ? h('span', { className: 'en-dash' }, '·')
                : v);
            }),
            h('td', { className: 'num' }, r.合计错题 === null || r.合计错题 === undefined
              ? h('span', { className: 'en-dash' }, '·') : r.合计错题),
            scoreCell(r))))));
      };

      // MD 是手工在改的，别把「更新于」写成精确到秒的假精度，到分钟够用
      const stamp = (() => {
        if (!data.updated) return '';
        const d = new Date(data.updated);
        if (isNaN(d.getTime())) return '';
        const p = (n) => String(n).padStart(2, '0');
        return d.getFullYear() + '-' + p(d.getMonth() + 1) + '-' + p(d.getDate()) +
          ' ' + p(d.getHours()) + ':' + p(d.getMinutes());
      })();

      const avg = stat.平均分;

      return h('div', { className: 'en-wrap' },
        // 外层 GraphPanel 已经印了「概念依赖图」和两个 tab，这里只放一行元信息 + 重载
        h('div', { className: 'en-head' },
          h('h3', null, tt('tabEnglish')),
          stamp ? h('span', { className: 'en-stamp' }, tt('enUpdated', { t: stamp })) : null,
          h('button', {
            className: 'dsg-btn en-reload' + (busy ? ' on' : ''),
            type: 'button',
            disabled: busy ? true : undefined,
            title: tt('enReload'),
            onClick: load,
          }, busy ? tt('enReloading') : tt('enReload'))),
        err ? h('div', { className: 'en-muted' }, tt('enReloadFail')) : null,
        h('div', { className: 'en-kpis' },
          h('div', { className: 'en-kpi is-main', key: 'score' },
            h('b', null, avg === null || avg === undefined ? '—' : fmt(avg),
              h('em', null, ' / ' + fmt(rule.满分 || 150))),
            h('span', { title: tt('enAvgScoreHint') }, tt('enAvgScore')),
            h('div', { className: 'en-sub' },
              h('div', null, h('b', null, stat.最高分 === null || stat.最高分 === undefined ? '—' : fmt(stat.最高分)),
                h('i', null, tt('enBest'))),
              h('div', { className: 'is-low' },
                h('b', null, stat.最低分 === null || stat.最低分 === undefined ? '—' : fmt(stat.最低分)),
                h('i', null, tt('enWorst'))),
              h('div', null, h('b', null, stat.有总分的套数 || 0), h('i', null, tt('enSetsUnit'))))),
          // 右侧两枚注脚并成一条统计带：原来两张卡各只放一个数字，卡片撑到主卡那么高，全是留白
          h('div', { className: 'en-kpi', key: 'side' },
            h('div', { className: 'en-statband' },
              h('div', { className: 'en-stat' },
                h('b', null, stat.错题总数 || 0),
                h('span', { title: tt('enWrong') }, tt('enWrong'))),
              h('div', { className: 'en-stat' },
                h('b', null, fmt(lostTotal), h('em', null, tt('enLostPoint'))),
                h('span', { title: tt('enLostSum') }, tt('enLostSum')))))),
        // 环形和排行都不占宽，并排放；热力图要横向铺开才读得出趋势
        h('div', { className: 'en-grid' },
          h('div', { className: 'en-section' },
            h('h4', { title: tt('enChartShareHint') }, tt('enChartShare')),
            shareChart()),
          h('div', { className: 'en-section' },
            h('h4', { title: tt('enChartRankHint') }, tt('enChartRank')),
            rankChart())),
        h('div', { className: 'en-section' },
          h('h4', { title: tt('enChartHeatHint') }, tt('enChartHeat')),
          heatChart()),
        h('div', { className: 'en-section' },
          h('h4', { title: tt('enScoreNoteTitle') + '：' + tt('enScoreNote') }, tt('enSummary')),
          h('table', { className: 'en-table en-sumtable' },
            // 列宽：题型那列吃掉全部余量，数字列给死宽度。
            // 全用百分比的话面板一宽，数字列跟着等比放大，「失分」和它的表头被拉开半个屏幕。
            h('colgroup', null,
              // 题型列给死宽度，数字才紧跟在名字后面；余量全给条形那列，
              // 条形左对齐铺开，右边留白看着才像进度条而不是半截
              h('col', { style: { width: '170px' }, key: 'c1' }),
              h('col', { style: { width: '104px' }, key: 'c2' }),
              h('col', { style: { width: '104px' }, key: 'c3' }),
              h('col', { style: { width: '96px' }, key: 'c4' }),
              h('col', { style: { width: '96px' }, key: 'c5' }),
              h('col', { key: 'c6' })),
            h('thead', null, h('tr', null,
              h('th', null, tt('enType')),
              h('th', { className: 'num' }, tt('enLostSum')),
              h('th', { className: 'num' }, tt('enAvgLost')),
              h('th', { className: 'num' }, tt('enCount')),
              h('th', { className: 'num' }, tt('enSetsHit')),
              // 条形那列跟「平均失分」是同一件事的图形化，表头就不再重复写一次「失分」
              h('th', { className: 'en-barcell' }, ''))),
            h('tbody', null, summary.map(sumRow)))),
        h('div', { className: 'en-section' },
          h('h4', null, tt('enBySet')),
          setRows(),
          stat.未成卷套数
            ? h('div', { className: 'en-note' }, tt('enPartialSets', { n: stat.未成卷套数 }))
            : null,
          h('div', { className: 'en-note' },
            tt('enScoreCol') + ' * = ' + tt('enAssumeWrite'))));
    }

    function GraphPanel() {
      const [graph, setGraph] = useState(null);
      const [status, setStatus] = useState('');
      const [subject, setSubject] = useState('all');
      const [selected, setSelected] = useState(null);
      const [dirty, setDirty] = useState(false);
      const [tab, setTab] = useState('graph');
      const [q, setQ] = useState('');
      const [focus, setFocus] = useState(false);
      const [zoom, setZoom] = useState(1);
      const [showSteps, setShowSteps] = useState(true);
      // 题库/易错点/证据挂在这一格上的数量。索引是派生数据，读不到就退回不显示，不影响图本身。
      const [cov, setCov] = useState(null);
      const drag = useRef(null);
      const canvasRef = useRef(null);
      const wrapRef = useRef(null);
      // 进视口才干活：面板一挂上就拉数据 + 起动画，会让整张图在后台一直跑
      // （流动虚线、呼吸光晕都是 infinite 动画）。没 IntersectionObserver 的环境
      // （测试替身）直接放行，否则断言会永远停在占位态。
      const [seen, setSeen] = useState(!CAN_GATE);
      const [live, setLive] = useState(!CAN_GATE);

      useEffect(() => {
        if (!CAN_GATE) return undefined;
        const el = wrapRef.current;
        if (!el || typeof IntersectionObserver !== 'function') { setSeen(true); setLive(true); return undefined; }
        const io = new IntersectionObserver((rows) => {
          const hit = rows.some((r) => r.isIntersecting);
          setLive(hit);
          if (hit) setSeen(true);
        }, { root: null, rootMargin: '80px', threshold: 0 });
        io.observe(el);
        const onVis = () => setLive(document.visibilityState !== 'hidden');
        document.addEventListener('visibilitychange', onVis);
        return () => { io.disconnect(); document.removeEventListener('visibilitychange', onVis); };
      }, []);

      const load = useCallback(() => {
        setStatus(tt('loading'));
        request(API + '/get').then((data) => {
          setGraph(cloneGraph(data));
          setStatus('');
          setDirty(false);
        }).catch(() => setStatus(tt('loadErr')));
        request(API + '/coverage')
          .then((data) => setCov(data && data.ok ? data : { ok: false, error: (data && data.error) || 'bad' }))
          .catch(() => setCov({ ok: false, error: 'unreachable' }));
      }, []);

      useEffect(() => { if (seen) load(); }, [seen, load]);

      const save = useCallback(() => {
        if (!graph) return;
        setStatus(tt('saving'));
        request(API + '/save', {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify(graph),
        }).then((data) => {
          setStatus(data.ok ? tt('saved') : tt('saveErr'));
          if (data.ok) setDirty(false);
        }).catch(() => setStatus(tt('saveErr')));
      }, [graph]);

      const patchGraph = useCallback((fn) => {
        setGraph((g) => { const n = cloneGraph(g); fn(n); return n; });
        setDirty(true);
      }, []);

      // ── 图索引：前置 / 后继都带 kind 与 why，面板上要能说清「为什么卡」 ──
      const idx = React.useMemo(() => {
        const nodes = (graph && graph.nodes) || [];
        const byId = new Map(nodes.map((n) => [n.id, n]));
        const pre = new Map();
        const nxt = new Map();
        for (const e of (graph && graph.edges) || []) {
          const a = byId.get(e.from), b = byId.get(e.to);
          if (!a || !b) continue;
          if (!pre.has(b.id)) pre.set(b.id, []);
          pre.get(b.id).push({ node: a, kind: e.kind || 'soft', why: e.why || '' });
          if (!nxt.has(a.id)) nxt.set(a.id, []);
          nxt.get(a.id).push({ node: b, kind: e.kind || 'soft', why: e.why || '' });
        }
        return { byId, pre, nxt };
      }, [graph]);

      const PASSED = { '★': 1, '✔': 1 };
      // 一格「现在能不能上」：hard 前置全过关才行；soft 前置只提示会反复卡
      const gate = (id) => {
        const list = idx.pre.get(id) || [];
        const hard = list.filter((p) => p.kind === 'hard');
        const soft = list.filter((p) => p.kind === 'soft');
        return {
          hardBlocked: hard.filter((p) => !PASSED[p.node.status]),
          softBlocked: soft.filter((p) => !PASSED[p.node.status]),
          total: list.length,
        };
      };

      const subjectOf = (n) => n.subject || '未分组';

      const order = React.useMemo(() => {
        const pref = (graph && Array.isArray(graph.subjectOrder)) ? graph.subjectOrder : [];
        const seen = [];
        ((graph && graph.nodes) || []).forEach((n) => { if (subjectOf(n) && seen.indexOf(subjectOf(n)) < 0) seen.push(subjectOf(n)); });
        const known = pref.filter((s) => seen.indexOf(s) >= 0);
        return known.concat(seen.filter((s) => known.indexOf(s) < 0));
      }, [graph]);

      // 前置闭包：把「要学这一格，得先确认哪些」全展开，用于聚焦
      const closure = React.useMemo(() => {
        if (!focus || !selected) return null;
        const out = new Set();
        const walk = (id) => {
          if (out.has(id)) return;
          out.add(id);
          (idx.pre.get(id) || []).forEach((p) => walk(p.node.id));
        };
        walk(selected);
        return out;
      }, [focus, selected, idx]);

      const kw = q.trim().toLowerCase();
      const shown = ((graph && graph.nodes) || []).filter((n) => {
        if (subject !== 'all' && subjectOf(n) !== subject) return false;
        if (closure && !closure.has(n.id)) return false;
        if (kw && String(n.label || '').toLowerCase().indexOf(kw) < 0) return false;
        return true;
      });
      const shownIds = new Set(shown.map((n) => n.id));
      const selNode = graph && selected ? idx.byId.get(selected) : null;
      // 这一格的覆盖情况：units 以 08 依赖图的 node.id 为键
      const covOf = (id) => (cov && cov.ok && cov.units ? cov.units[id] || null : null);
      const selCov = selNode ? covOf(selNode.id) : null;
      // 聚焦时如果选中节点不在可见集合里（换了学科/搜索词），闭包就失效，退回全图
      const effectiveClosure = closure && shownIds.has(selected || '') ? closure : null;

      const canStart = ((graph && graph.nodes) || []).filter((n) => {
        if (['★', '✔'].indexOf(n.status) >= 0) return false;      // 已经过的不用再列
        const g = gate(n.id);
        return g.total > 0 && g.hardBlocked.length === 0;          // 前置都过关，只差它
      }).sort((a, b) => (b.urgency || 0) - (a.urgency || 0) || (b.leverage || 0) - (a.leverage || 0));
      // 「先动哪一格」＝只差自己没过的格子按优先度倒排；同分再比杠杆，
      // 这样列表第一行就是动它收益最大的那一格，不再按 md 目录顺序排。
      const nextUp = canStart.length ? canStart.slice(0, 6) : [];
      // 呼吸光晕只给「先动哪一格」那六格：全图 27 格同时闪就成了背景噪音，
      // 只让最该动的那几格呼吸，光才是信号。用 Set 查，节点渲染是热路径。
      const focusIds = new Set(nextUp.map((n) => n.id));

      // 行高 / 节点宽度以 JSON 里的 layout 为准（生成器与前端共用一套常量，
      // 早先前端写死 92 而生成器已改成 118，边端点和列底会一起错位）
      const ROW_H = (graph && graph.layout && graph.layout.rowH) || 118;
      const offX = shown.length ? Math.max(0, Math.min.apply(null, shown.map((n) => n.x)) - 28) : 0;
      const offY = shown.length ? Math.max(0, Math.min.apply(null, shown.map((n) => n.y)) - 46) : 0;
      const maxX = !shown.length ? 900 : Math.max.apply(null, shown.map((n) => n.x)) - offX + NODE_W + 60;
      const maxY = !shown.length ? 620 : Math.max.apply(null, shown.map((n) => n.y)) - offY + ROW_H + 60;

      const cols = order.map((s) => {
        const list = shown.filter((n) => subjectOf(n) === s);
        if (!list.length) return null;
        const ys = list.map((n) => n.y);
        return {
          subject: s,
          x: Math.min.apply(null, list.map((n) => n.x)) - offX,
          top: Math.min.apply(null, ys) - offY - 34,
          bottom: Math.max.apply(null, ys) - offY + ROW_H + 10,
          count: list.length,
          extra: (graph.extraSubjects || []).indexOf(s) >= 0,
        };
      }).filter(Boolean);

      const onNodeDown = (e, id) => {
        e.stopPropagation();
        setSelected(id);
        const node = idx.byId.get(id);
        if (!node) return;
        const rect = canvasRef.current.getBoundingClientRect();
        drag.current = {
          id,
          dx: (e.clientX - rect.left + canvasRef.current.scrollLeft) / zoom - node.x,
          dy: (e.clientY - rect.top + canvasRef.current.scrollTop) / zoom - node.y,
        };
      };
      const onMouseMove = (e) => {
        if (!drag.current) return;
        const c = canvasRef.current;
        const rect = c.getBoundingClientRect();
        const nx = Math.max(0, (e.clientX - rect.left + c.scrollLeft) / zoom - drag.current.dx);
        const ny = Math.max(0, (e.clientY - rect.top + c.scrollTop) / zoom - drag.current.dy);
        patchGraph((g) => {
          const n = g.nodes.find((x) => x.id === drag.current.id);
          if (n) { n.x = nx; n.y = ny; }
        });
      };
      const onMouseUp = () => { drag.current = null; };

      const patchNode = (id, fields) => patchGraph((g) => {
        const n = g.nodes.find((x) => x.id === id);
        if (n) Object.assign(n, fields);
      });
      const delEdge = (from, to) => patchGraph((g) => {
        g.edges = g.edges.filter((e) => !(e.from === from && e.to === to));
      });
      const delSelected = () => {
        if (!selected) return;
        if (!window.confirm(tt('confirmDel'))) return;
        patchGraph((g) => {
          g.nodes = g.nodes.filter((n) => n.id !== selected);
          g.edges = g.edges.filter((e) => e.from !== selected && e.to !== selected);
        });
        setSelected(null);
      };

      if (!graph) {
        return h('div', { className: 'dsg-wrap' + (live ? ' is-live' : ''), ref: wrapRef },
          h('div', { className: 'dsg-empty' }, status === tt('loadErr') ? tt('loadErr') : tt('loading')));
      }

      // 图例只留「生 生疏」这种短标签；括号里的解释挪进 title，面板上不再常驻一句解释。
      const legend = Object.keys(graph.statusLegend || {}).map((k) => {
        const raw = String(graph.statusLegend[k] || '');
        const brief = raw.replace(/[（(][^）)]*[）)]/g, '').trim();
        return h('span', { key: k, title: brief === raw ? undefined : raw },
          h('span', { className: 'dsg-dot', style: { background: STATUS_COLORS[k] || '#adb2b8' } }),
          ' ', k, ' ', brief);
      });

      // 同列相邻两格画一小段连接线（落在两格之间的空隙里，像流程图的箭头）；
      // 跨层的同列边不画 —— 长度超过一格的线必然穿过中间那张卡，是最脏的东西。
      // 位置本身已经把「谁在谁前面」表达了，跨层关系去右侧栏看前置/后续列表。
      const sameColGap = (a, b) => Math.abs((a.depth || 0) - (b.depth || 0));
      const edgePath = (a, b) => {
        if (subjectOf(a) === subjectOf(b)) {
          const x = a.x - offX + NODE_W / 2;
          const ya = (a.depth <= b.depth ? a : b).y - offY;
          const down = (a.depth <= b.depth ? b : a).y - offY;
          return `M${x},${ya + ROW_H - 16} L${x},${down - 3}`;
        }
        const x1 = a.x - offX + NODE_W, y1 = a.y - offY + 26;
        const x2 = b.x - offX, y2 = b.y - offY + 26;
        const mid = (x1 + x2) / 2;
        return `M${x1},${y1} C${mid},${y1} ${mid},${y2} ${x2},${y2}`;
      };

      const prereqList = selNode ? (idx.pre.get(selNode.id) || []) : [];
      const nextList = selNode ? (idx.nxt.get(selNode.id) || []) : [];
      const selGate = selNode ? gate(selNode.id) : null;

      const sideRow = (p, key) => h('div', { className: 'dsg-rel', key: key },
        h('button', {
          className: 'dsg-relname', type: 'button',
          onClick: () => { setSelected(p.node.id); },
          title: p.why || '',
        },
          h('span', { className: 'dsg-dot', style: { background: STATUS_COLORS[p.node.status] || '#adb2b8' } }),
          h('span', null, p.node.label)),
        h('span', { className: 'dsg-relkind ' + p.kind }, tt(p.kind === 'hard' ? 'kindHard' : 'kindSoft')),
        p.why ? h('div', { className: 'dsg-relwhy' }, p.why) : null);

      return h('div', { className: 'dsg-wrap' + (live ? ' is-live' : ''), ref: wrapRef, onMouseMove, onMouseUp, onMouseLeave: onMouseUp },
        h('div', { className: 'dsg-hero' },
          h('h2', null, tt('title')),
          h('div', { className: 'dsg-tabs', role: 'tablist', style: { marginLeft: 'auto' } },
            h('button', {
              className: 'dsg-tab', role: 'tab', type: 'button',
              'aria-selected': tab === 'graph' ? 'true' : 'false',
              onClick: () => setTab('graph'),
            }, tt('tabGraph')),
            h('button', {
              className: 'dsg-tab', role: 'tab', type: 'button',
              'aria-selected': tab === 'english' ? 'true' : 'false',
              onClick: () => setTab('english'),
            }, tt('tabEnglish')))),
        tab === 'english' ? h(EnglishPanel)
        : h(React.Fragment, null,
        h('div', { className: 'dsg-toolbar' },
          h('button', { className: 'dsg-btn primary', type: 'button', onClick: save }, tt('save')),
          h('button', { className: 'dsg-btn', type: 'button', onClick: load }, tt('reset')),
          h('input', {
            className: 'dsg-input dsg-search',
            placeholder: tt('searchPh'),
            value: q,
            onChange: (e) => setQ(e.target.value),
          }),
          h('button', {
            className: 'dsg-btn' + (showSteps ? ' on' : ''),
            type: 'button', title: tt('stepsHint'),
            onClick: () => setShowSteps((v) => !v),
          }, tt('steps')),
          h('div', { className: 'dsg-zoom' },
            h('button', { className: 'dsg-btn sq', type: 'button', title: tt('zoomOut'),
              onClick: () => setZoom((z) => Math.max(0.5, Math.round((z - 0.1) * 10) / 10)) }, '−'),
            h('button', { className: 'dsg-btn sq', type: 'button', title: tt('zoomReset'),
              onClick: () => setZoom(1) }, Math.round(zoom * 100) + '%'),
            h('button', { className: 'dsg-btn sq', type: 'button', title: tt('zoomIn'),
              onClick: () => setZoom((z) => Math.min(2, Math.round((z + 0.1) * 10) / 10)) }, '+')),
          selected && h('button', { className: 'dsg-btn danger', type: 'button', onClick: delSelected }, tt('delNode')),
          h('span', { className: 'dsg-status' },
            (dirty ? '● ' : '') + (status || tt('nodeCount', { n: graph.nodes.length, e: graph.edges.length })))),
        h('div', { className: 'dsg-subbar' },
          h('div', { className: 'dsg-filter', role: 'tablist' },
            h('button', {
              className: 'dsg-chip' + (subject === 'all' ? ' active' : ''),
              role: 'tab', type: 'button', 'aria-selected': subject === 'all' ? 'true' : 'false',
              onClick: () => setSubject('all'),
            }, tt('all')),
            order.map((s) => h('button', {
              className: 'dsg-chip' + (subject === s ? ' active' : ''),
              role: 'tab', type: 'button', key: s,
              'aria-selected': subject === s ? 'true' : 'false',
              onClick: () => setSubject(s),
            }, s, cols.find((c) => c.subject === s && c.extra) || (graph.extraSubjects || []).indexOf(s) >= 0
              ? h('span', { className: 'dsg-extra' }, tt('extraTag')) : null))),
          selected && h('button', {
            className: 'dsg-chip' + (focus ? ' active' : ''),
            role: 'tab', type: 'button', title: tt('focusHint'),
            'aria-selected': focus ? 'true' : 'false',
            onClick: () => setFocus((v) => !v),
          }, tt('focus') + (effectiveClosure ? ' ' + effectiveClosure.size : ''))),
        h('div', { className: 'dsg-body' },
          h('div', { className: 'dsg-canvas', ref: canvasRef, onMouseDown: () => setSelected(null), title: tt('softLegend') },
            h('div', {
              className: 'dsg-stage',
              style: { width: maxX * zoom, height: maxY * zoom },
            },
              h('div', {
                className: 'dsg-inner',
                style: { width: maxX, height: maxY, transform: 'scale(' + zoom + ')', transformOrigin: '0 0' },
              },
                h('svg', { className: 'dsg-svg', width: maxX, height: maxY },
                  cols.map((c) => h('g', { key: 'band-' + c.subject },
                    h('rect', {
                      x: c.x - 14, y: c.top, width: NODE_W + 28,
                      height: Math.max(0, c.bottom - c.top), rx: 12,
                      fill: SUBJECT_COLORS[c.subject] || 'currentColor', opacity: 0.045,
                    }),
                    h('text', { x: c.x - 4, y: c.top + 15, className: 'dsg-bandlabel' }, c.subject),
                    h('text', { x: c.x + NODE_W - 6, y: c.top + 15, className: 'dsg-bandcount', textAnchor: 'end' }, c.count))),
                  graph.edges.map((e, i) => {
                    const a = idx.byId.get(e.from), b = idx.byId.get(e.to);
                    if (!a || !b || !shownIds.has(e.from) || !shownIds.has(e.to)) return null;
                    const kind = e.kind || 'soft';
                    const warm = selNode && (e.from === selNode.id || e.to === selNode.id);
                    // 跨学科边（两端不在同一列）：横穿整张图的长弧最容易糊住别的卡片，
                    // 平时压到几乎看不见，只有点到两端之一时才亮起来。
                    const cross = subjectOf(a) !== subjectOf(b);
                    // 同列相邻两格的边不画：这一列从上到下本身就是拓扑序（生成器按 depth 排的），
                    // 位置已经把「谁在谁前面」说清楚了，再画一条只会沿列边连成一条脏竖线。
                    // 只有跳过一格的边（位置表达不了）才画，那才是图上真有信息量的部分。
                    const layerGap = cross ? 0 : Math.abs((a.depth || 0) - (b.depth || 0));
                    if (!cross && layerGap <= 1 && !warm) return null;
                    if (cross && !warm) {
                      return h('path', {
                        key: 'e' + i, d: edgePath(a, b), className: 'dsg-edge ' + kind + ' cross',
                        fill: 'none', stroke: SUBJECT_COLORS[a.subject] || '#c2c8d0',
                        strokeWidth: 1, strokeDasharray: kind === 'hard' ? '2 5' : '1 6',
                        opacity: 0.14,
                      });
                    }
                    return h('path', {
                      key: 'e' + i,
                      d: edgePath(a, b),
                      className: 'dsg-edge ' + kind + (warm ? ' warm' : '') + (cross ? ' cross' : '')
                        + (kind === 'hard' ? ' is-flow' : ''),
                      fill: 'none',
                      stroke: warm ? (SUBJECT_COLORS[a.subject] || '#8b93a1') : (SUBJECT_COLORS[a.subject] || '#c2c8d0'),
                      strokeWidth: kind === 'hard' ? (warm ? 2 : 1.3) : 1,
                      // 硬先修走虚线，软先修是静止的点线：一个在动、一个不动，
                      // 「这条绕不过去」不用读文字也能看出来。
                      strokeDasharray: kind === 'hard' ? '7 5' : '5 4',
                      // 同列内的边只是「上面那格喂下面那格」的提示，平时要退到背景里；
                      // 选中时它才是主角。跨学科边另有一条更淡的路线。
                      opacity: warm ? 0.9 : (subjectOf(a) === subjectOf(b)
                        ? (kind === 'hard' ? 0.3 : 0.2)
                        : (kind === 'hard' ? 0.4 : 0.26)),
                      markerEnd: (kind === 'hard' && !(subjectOf(a) === subjectOf(b))) ? 'url(#dsg-arrow)' : undefined,
                    });
                  }),
                  h('defs', null, h('marker', {
                    id: 'dsg-arrow', markerWidth: 8, markerHeight: 8,
                    refX: 7, refY: 3, orient: 'auto', markerUnits: 'strokeWidth',
                  }, h('path', { d: 'M0,0 L7,3 L0,6 z', fill: 'context-stroke' })))),
                shown.map((n) => {
                  const g = gate(n.id);
                  const pending = g.hardBlocked.length > 0;
                  const warn = (n.gateWarn || []).length > 0;
                  return h('div', {
                    key: n.id,
                    className: 'dsg-node'
                      + (selected === n.id ? ' sel' : '')
                      + (pending ? ' is-blocked' : '')
                      + (n.status === '—' ? ' is-todo' : '')
                      // 只给「前置都过了、就差自己」的格子呼吸：光晕是注意力，
                      // 每张卡都发光就等于都不发光。
                      + (focusIds.has(n.id) ? ' is-next' : ''),
                    style: { left: n.x - offX, top: n.y - offY },
                    onMouseDown: (e) => onNodeDown(e, n.id),
                    title: (n.mustConfirm ? tt('mustPrefix') + n.mustConfirm : (n.note || ''))
                      + ((n.gateWarn || []).length
                        ? '\n' + (n.gateWarn || []).map((w) =>
                          tt('gateWarnLine', { st: n.status, from: w.from, sst: w.status })).join('\n')
                        : ''),
                  },
                    h('span', { className: 'dsg-bar', style: { background: STATUS_COLORS[n.status] || '#adb2b8' } }),
                    // 状态和前面对不上（标过关但硬前置还没过）：右上角一颗小点，不占版面
                    warn && h('span', { className: 'dsg-warn-dot' }),
                    h('div', { className: 'dsg-nlabel' }, n.label),
                    h('div', { className: 'dsg-nmeta' },
                      h('span', { className: 'dsg-nstate', style: { color: STATUS_COLORS[n.status] || '#adb2b8' } },
                        n.status),
                      n.round && n.round !== '—' && h('span', { className: 'dsg-tag' }, 'R' + n.round),
                      n.stepCount > 1 && showSteps && h('span', { className: 'dsg-tag' }, n.stepCount + tt('stepsUnit')),
                      // 杠杆：只给真正卡东西的格子显示数字，一格也没卡的就不写 0
                      n.leverage >= 1 && h('span', {
                        className: 'dsg-tag is-lev',
                        'data-hot': n.leverage >= 6 ? '1' : '0',
                        title: tt('levHint'),
                      }, tt('levTag', { n: n.leverage })),
                      pending && h('span', { className: 'dsg-tag is-warn' }, tt('blocked', { n: g.hardBlocked.length })),
                      // 这一格挂了多少道题：题库里有题可练，讲的时候才有东西可拿
                      (covOf(n.id) && covOf(n.id).bankN > 0) && h('span', {
                        className: 'dsg-tag is-cov',
                        title: tt('covHint'),
                      }, tt('covTag', { n: covOf(n.id).bankN })),
                      n.inferred === false && h('span', { className: 'dsg-tag is-ok' }, tt('confirmed'))),
                    // 卡片只留最后一步（这个单元的落点），一行、固定高度。
                    // 全部步骤铺在卡片里会把高度撑过 rowH，相邻卡片直接叠在一起；
                    // 完整顺序在选中后的右侧栏里看。
                    showSteps && n.steps && n.steps.length > 1 && h('div', { className: 'dsg-steps' },
                      h('span', { className: 'dsg-step last' }, n.steps[n.steps.length - 1])));
                })))),
          h('div', { className: 'dsg-side' },
            selNode
              ? h(React.Fragment, null,
                h('div', { className: 'dsg-sidehead' },
                  h('h3', null, selNode.label),
                  h('span', { className: 'dsg-tag' }, subjectOf(selNode))),
                // 两个数字先摆出来：动它值不值，看「压着下游」和「优先度」
                h('div', { className: 'dsg-kpis' },
                  h('div', { className: 'dsg-kpi', title: tt('levHint') },
                    h('b', null, selNode.leverage || 0), h('span', null, tt('levSide'))),
                  h('div', { className: 'dsg-kpi', title: tt('urgHint') },
                    h('b', null, selNode.urgency || 0), h('span', null, tt('urgSide')))),
                // 这一格跟题库/错点/证据对不对得上号：三个数字摆出来，对不上就直说
                cov && !cov.ok
                  ? h('div', { className: 'dsg-callout' },
                      h('div', null, cov.error === 'unreachable' ? tt('covRouteHint') : tt('covMissing')),
                      cov.error === 'unreachable' ? null : h('em', null, tt('covMissingHint')))
                  : (selCov
                      ? h('div', { className: 'dsg-block cov' },
                          h('h4', { title: tt('covHint') }, tt('covTitle')),
                          h('div', { className: 'dsg-covrow' },
                            h('div', { className: 'dsg-kpi' },
                              h('b', null, selCov.bankN || 0), h('span', null, tt('covBank'))),
                            h('div', { className: 'dsg-kpi' },
                              h('b', null, selCov.e04 || 0), h('span', null, tt('covE04'))),
                            h('div', { className: 'dsg-kpi' },
                              h('b', null, selCov.evidence || 0), h('span', null, tt('covEvidence')))),
                          !selCov.bankN && h('div', { className: 'dsg-muted' }, tt('covNone')),
                          (selCov.steps || []).some((s) => s.bankN || s.e04 || s.evidence)
                            ? h('div', { className: 'dsg-covsteps' },
                                h('div', { className: 'dsg-muted' }, tt('covSteps')),
                                (selCov.steps || []).map((s, i) => h('div', { className: 'dsg-covstep', key: 'cs' + i },
                                  h('span', { className: 'dsg-covstepname' }, s.name),
                                  h('span', { className: 'dsg-covstepnum' },
                                    s.bankN ? tt('covStepBank', { n: s.bankN }) : '',
                                    s.e04 ? ' · ' + tt('covStepE04', { n: s.e04 }) : '',
                                    s.evidence ? ' · ' + tt('covStepEv', { n: s.evidence }) : ''))))
                            : null)
                      : null),
                // 状态和前置对不上时，就在这里点名，不自动改用户的判断
                (selNode.gateWarn || []).length
                  ? h('div', { className: 'dsg-callout bad' },
                      h('div', null, tt('gateWarnTitle')),
                      (selNode.gateWarn || []).map((w, i) => h('div', { className: 'dsg-warnrow', key: 'w' + i },
                        tt('gateWarnLine', { st: selNode.status, from: w.from, sst: w.status }))),
                      h('em', null, tt('gateWarnHint')))
                  : null,
                selGate && selGate.hardBlocked.length
                  ? h('div', { className: 'dsg-callout bad' },
                      tt('blockTitle'), '：', selGate.hardBlocked.map((p) => p.node.label).join('、'))
                  : (selGate && selGate.total
                      ? h('div', { className: 'dsg-callout ok' }, tt('clearTitle'))
                      : h('div', { className: 'dsg-callout' }, tt('noPrereq'))),
                h('div', { className: 'dsg-field' },
                  h('label', null, tt('status')),
                  h('select', {
                    className: 'dsg-select wide', value: selNode.status,
                    onChange: (e) => patchNode(selNode.id, { status: e.target.value }),
                  }, Object.keys(graph.statusLegend || {}).map((k) =>
                    h('option', { key: k, value: k }, k + ' ' + graph.statusLegend[k])))),
                h('div', { className: 'dsg-field' },
                  h('label', null, tt('round')),
                  h('select', {
                    className: 'dsg-select wide', value: selNode.round || '—',
                    title: tt('roundHint'),
                    onChange: (e) => patchNode(selNode.id, { round: e.target.value }),
                  }, Object.keys(graph.roundLegend || { '1': '', '2': '', '3': '', '—': '' }).map((k) =>
                    h('option', { key: k, value: k }, k + ' ' + ((graph.roundLegend || {})[k] || ''))))),
                h('div', { className: 'dsg-field' },
                  h('label', null, tt('note')),
                  h('textarea', {
                    className: 'dsg-textarea wide', value: selNode.note || '',
                    placeholder: tt('notePh'),
                    onChange: (e) => patchNode(selNode.id, { note: e.target.value }),
                  })),
                h('div', { className: 'dsg-field' },
                  h('label', null, tt('mustConfirm')),
                  h('textarea', {
                    className: 'dsg-textarea wide', value: selNode.mustConfirm || '',
                    onChange: (e) => patchNode(selNode.id, { mustConfirm: e.target.value }),
                  })),
                h('div', { className: 'dsg-block' },
                  h('h4', null, tt('prereq'), ' ', prereqList.length),
                  prereqList.length
                    ? prereqList.map((p, i) => sideRow(p, 'p' + i))
                    : h('div', { className: 'dsg-muted' }, tt('noPrereq'))),
                h('div', { className: 'dsg-block' },
                  h('h4', null, tt('next'), ' ', nextList.length),
                  nextList.length
                    ? nextList.map((p, i) => sideRow(p, 'n' + i))
                    : h('div', { className: 'dsg-muted' }, tt('noNext'))),
                selNode.steps && selNode.steps.length > 1 && h('div', { className: 'dsg-block' },
                  h('h4', null, tt('stepsTitle'), ' ', selNode.steps.length),
                  h('ol', { className: 'dsg-ol' },
                    selNode.steps.map((s, i) => h('li', {
                      key: i, className: i === selNode.steps.length - 1 ? 'last' : '',
                    }, s)))),
                h('button', {
                  className: 'dsg-btn', type: 'button',
                  onClick: () => patchNode(selNode.id, { inferred: !selNode.inferred }),
                }, selNode.inferred ? tt('toggleInferred') : tt('confirmed')))
              : h(React.Fragment, null,
                h('h3', null, tt('sideEmpty')),
                // 没选中格子时给一份「先动哪一格」：按优先度倒排，第一行就是动它收益最大的
                nextUp.length
                  ? h('div', { className: 'dsg-block' },
                      nextUp.map((n, i) => h('div', { className: 'dsg-rel', key: 'u' + i },
                        h('button', {
                          className: 'dsg-relname', type: 'button',
                          onClick: () => setSelected(n.id),
                        },
                          h('span', { className: 'dsg-dot', style: { background: STATUS_COLORS[n.status] || '#adb2b8' } }),
                          h('span', null, n.label)),
                        h('span', { className: 'dsg-tag is-lev', 'data-hot': n.urgency >= 10 ? '1' : '0' },
                          n.urgency),
                        h('span', { className: 'dsg-tag' }, tt('levTag', { n: n.leverage || 0 })))))
                  : null,
                h('div', { className: 'dsg-block' },
                  h('h4', { title: tt('startHint') }, tt('startTitle'), ' ', canStart.length),
                  canStart.slice(0, 8).map((n, i) => h('div', { className: 'dsg-rel', key: 'c' + i },
                    h('button', {
                      className: 'dsg-relname', type: 'button',
                      onClick: () => setSelected(n.id),
                    },
                      h('span', { className: 'dsg-dot', style: { background: STATUS_COLORS[n.status] || '#adb2b8' } }),
                      h('span', null, n.label)),
                    h('span', { className: 'dsg-relkind ' + ((graph.extraSubjects || []).indexOf(n.subject) >= 0 ? 'soft' : 'hard') },
                      n.subject)))),
                h('div', { className: 'dsg-legend' }, legend))))));
    }

    function SidebarIcon(props) {
      const t = props && props.label ? props.label() : tt('panel');
      return h('div', { title: t, 'aria-label': t, role: 'button', tabIndex: 0,
        style: { display: 'flex', alignItems: 'center', justifyContent: 'center', width: 20, height: 20 } },
        h('svg', { width: 20, height: 20, viewBox: '0 0 24 24', fill: 'none',
          stroke: 'currentColor', strokeWidth: 1.7, strokeLinecap: 'round', strokeLinejoin: 'round', 'aria-hidden': 'true' },
          h('circle', { cx: 5, cy: 6, r: 2 }), h('circle', { cx: 19, cy: 6, r: 2 }),
          h('circle', { cx: 12, cy: 18, r: 2 }),
          h('path', { d: 'M6.5 7.5L11 16.5M17.5 7.5L13 16.5M7 6h10' }),
        ),
      );
    }

    return {
      inject: ['slots', 'locale'],
      apply(ctx) {
        try {
          if (ctx.locale && typeof ctx.locale.register === 'function') {
            ctx.effect(() => ctx.locale.register(NS, { zh: MESSAGES.zh, en: MESSAGES.en }), 'study-graph-locale');
            i18n.t = ctx.locale.bind(NS);
          }
        } catch (error) { i18n.t = null; }
        ctx.effect(() => {
          const head = document.head || document.body;
          const tag = document.createElement('style');
          tag.dataset.plugin = '@dsh-study-kit/study-graph';
          tag.textContent = CSS;
          head.appendChild(tag);
          return () => { if (tag.parentNode) tag.parentNode.removeChild(tag); else tag.remove(); };
        }, 'study-graph-style');
        ctx.slots.inject('main', () => ctx.slots.register({ name: 'main', key: PANEL_ID, locale: NS }, GraphPanel));
        ctx.slots.inject('sidebar.panellist', () => ctx.slots.register({
          name: 'sidebar.panellist', id: PANEL_ID, order: 22, locale: NS, label: () => tt('panel'),
        }, SidebarIcon));
      },
    };
  },
});
