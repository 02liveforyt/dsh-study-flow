window.__ModuleLoader__.load({
  id: '@dsh-study-kit/question-bank',
  factory(require) {
    const React = require('react');
    const h = React.createElement;
    const { useState, useEffect, useCallback, useMemo, useRef } = React;

    const PANEL_ID = 'dsh-question-bank';
    const NS = 'dsh-question-bank';
    const API = '/api/dsh-question-bank';

    // 详情栏宽度：可拖动，记在 localStorage 里，下次打开还是这个宽度
    const DW_KEY = 'dsh-question-bank.detailWidth';
    const DW_MIN = 240;
    const DW_DEFAULT = 400;
    const SPLIT_W = 12;
    const LIST_MIN = 240;

    function readDw() {
      try {
        const v = parseInt(window.localStorage.getItem(DW_KEY), 10);
        if (v >= DW_MIN && v <= 2000) return v;
      } catch (e) { /* 沙箱/隐私模式下没有 localStorage，用默认值 */ }
      return DW_DEFAULT;
    }

    function saveDw(w) {
      try { window.localStorage.setItem(DW_KEY, String(w)); } catch (e) { /* 存不了就算了 */ }
    }

    const MESSAGES = {
      zh: {
        panel: '题库',
        title: '题库',
        loading: '读取中…',
        loadErr: '读取失败',
        none: '没有匹配的题',
        total: '共 {n} 题',
        matched: '筛出 {n} / {total}',
        search: '搜题干、知识点、标签',
        clear: '清空筛选',
        facetSubject: '学科',
        facetGrade: '年级',
        facetBook: '分册',
        facetTopic: '知识点',
        facetType: '题型',
        facetDiff: '难度',
        topicPickSubject: '先选学科',
        topicEmpty: '暂无知识点',
        more: '展开全部 {n}',
        less: '收起',
        thumb: '原图',
        answer: '答案',
        answerShow: '显示答案',
        answerHide: '收起答案',
        answerMissing: '答案待补',
        source: '来源',
        empty: '选一道题',
        emptyHint: '',
        withImage: '{n} 题带原图',
        detailOf: '{id}',
        closeImg: '关闭',
        prevImg: '上一张',
        nextImg: '下一张',
        imgOf: '{i} / {n}',
        splitHint: '拖动调整左右宽度',
        zoomHint: '点开看大图',
        defaultBank: '下载默认题库',
        defaultBankBusy: '下载中…',
        defaultBankBusyHint: '题库比较大，要等几分钟，别关面板',
        defaultBankConfirm: '题库里已经有题库，覆盖掉？',
        defaultBankYes: '覆盖下载',
        defaultBankCancel: '取消',
        defaultBankDone: '已下载 {n} 个文件',
        defaultBankErr: '下载失败：{msg}',
      },
      en: {
        panel: 'Question bank',
        title: 'Question bank',
        loading: 'Loading…',
        loadErr: 'Load failed',
        none: 'No matches',
        total: '{n} questions',
        matched: '{n} of {total}',
        search: 'Search stem, topic, tags',
        clear: 'Clear filters',
        facetSubject: 'Subject',
        facetGrade: 'Grade',
        facetBook: 'Textbook',
        facetTopic: 'Topic',
        facetType: 'Type',
        facetDiff: 'Difficulty',
        topicPickSubject: 'Pick a subject',
        topicEmpty: 'No topics',
        more: 'Show all {n}',
        less: 'Collapse',
        thumb: 'Scan',
        answer: 'Answer',
        answerShow: 'Show answer',
        answerHide: 'Hide answer',
        answerMissing: 'Answer pending',
        source: 'Source',
        empty: 'Pick a question',
        emptyHint: '',
        withImage: '{n} with scans',
        detailOf: '{id}',
        closeImg: 'Close',
        prevImg: 'Previous',
        nextImg: 'Next',
        imgOf: '{i} / {n}',
        splitHint: 'Drag to resize',
        zoomHint: 'Open full size',
        defaultBank: 'Download default bank',
        defaultBankBusy: 'Downloading…',
        defaultBankBusyHint: 'Large download, this can take a few minutes',
        defaultBankConfirm: 'A bank already exists. Overwrite it?',
        defaultBankYes: 'Overwrite',
        defaultBankCancel: 'Cancel',
        defaultBankDone: 'Downloaded {n} files',
        defaultBankErr: 'Download failed: {msg}',
      },
    };
    const i18n = { t: null };
    function tt(key, vars) {
      // 不能用真值兜底：emptyHint 之类的文案是有意的空串，一 || 就会把 key 名当文案渲染出来
      const hit = i18n.t ? i18n.t(key) : null;
      let s = hit != null && hit !== '' ? hit
        : Object.prototype.hasOwnProperty.call(MESSAGES.zh, key) ? MESSAGES.zh[key]
        : key;
      if (vars) Object.keys(vars).forEach((k) => { s = s.replace('{' + k + '}', vars[k]); });
      return s;
    }

    // 分册名太长，左侧那列只放短名；完整名走 title
    function shortBook(book) {
      const s = String(book || '');
      if (s === '必修第一册') return '必修一';
      if (s === '必修第二册') return '必修二';
      if (s === '必修第三册') return '必修三';
      if (s === '选择性必修第一册') return '选必一';
      if (s === '选择性必修第二册') return '选必二';
      if (s === '选择性必修第三册') return '选必三';
      return s.replace('选择性必修', '选必');
    }

    const CSS = `
.qb-wrap{font-family:var(--dsw-font-family,system-ui,-apple-system,"Segoe UI",sans-serif);color:var(--dsw-alias-label-primary,#0f1115);height:100%;display:flex;flex-direction:column;gap:18px;padding:26px 30px 20px;box-sizing:border-box;min-height:0}
/* 顶部只有标题与计数：说明性副标题一律不放 */
.qb-hero{display:flex;align-items:baseline;gap:14px;flex-wrap:nowrap;min-width:0}
.qb-hero h2{margin:0;font-size:19px;font-weight:650;line-height:28px;letter-spacing:-.01em;color:var(--dsw-alias-label-primary,#0f1115);flex:none}
.qb-hero .qb-count{margin-left:auto;font-size:12px;line-height:20px;color:var(--dsw-alias-label-caption,#adb2b8);white-space:nowrap;font-variant-numeric:tabular-nums;flex:none}
/* 筛选区：要留 token 底色，dream skin 的液态玻璃就是靠这层半透明填充 + 背后的模糊读出来的。
   只给「内部没有 position:fixed 后代」的面板加 backdrop-filter，否则会把看图层之类的 fixed 元素关进盒子里。 */
.qb-facets{display:flex;flex-direction:column;gap:2px;padding:14px 14px 12px;border:1px solid var(--dsw-alias-border-l1,rgba(0,0,0,.04));border-radius:var(--dsw-radius-md,12px);background:var(--dsw-alias-bg-layer-2,#f9fafb);-webkit-backdrop-filter:blur(14px) saturate(140%);backdrop-filter:blur(14px) saturate(140%)}
.qb-frow{display:flex;gap:14px;align-items:flex-start;min-height:30px}
.qb-flabel{flex:0 0 44px;font-size:11px;line-height:30px;letter-spacing:.04em;color:var(--dsw-alias-label-caption,#adb2b8);white-space:nowrap}
.qb-flabel--book{flex:0 0 64px}
.qb-book{appearance:none;border:0;border-radius:var(--dsw-radius-sm,8px);height:26px;padding:0 8px;font:inherit;font-size:12px;line-height:26px;cursor:pointer;background:transparent;color:var(--dsw-alias-label-tertiary,#81858c);display:inline-flex;align-items:center;gap:5px;white-space:nowrap;transition:color .12s ease,background-color .12s ease}
.qb-book:hover{background:var(--dsw-alias-interactive-bg-hover,rgba(38,49,72,.06));color:var(--dsw-alias-label-primary,#0f1115)}
.qb-book.active{color:var(--dsw-alias-state-business-primary,#4176e6);font-weight:600;background:var(--dsw-alias-state-business-tertiary,#e4edfd)}
.qb-hint{color:var(--dsw-alias-label-caption,#adb2b8);font-size:12px;line-height:30px;align-items:center}
.qb-hinttext{margin-right:2px}
.qb-fchips{display:flex;flex-wrap:wrap;gap:2px 4px;flex:1;min-width:0}
.qb-chip{appearance:none;border:0;border-radius:var(--dsw-radius-sm,8px);height:26px;padding:0 9px;font:inherit;font-size:12px;line-height:26px;cursor:pointer;background:transparent;color:var(--dsw-alias-label-secondary,#5d6470);transition:background-color .12s ease,color .12s ease;display:inline-flex;align-items:center;gap:6px}
.qb-chip:hover{background:var(--dsw-alias-interactive-bg-hover,rgba(38,49,72,.06));color:var(--dsw-alias-label-primary,#0f1115)}
.qb-chip.active{background:var(--dsw-alias-state-business-tertiary,#e4edfd);color:var(--dsw-alias-state-business-primary,#4176e6);font-weight:600}
.qb-chip .qb-n{font-size:10px;color:var(--dsw-alias-label-caption,#adb2b8);font-variant-numeric:tabular-nums}
.qb-chip.active .qb-n{color:var(--dsw-alias-state-business-primary,#4176e6);opacity:1}
.qb-chip.qb-toggle{color:var(--dsw-alias-state-business-primary,#4176e6);font-size:11px;font-weight:500}
.qb-toolbar{display:flex;gap:10px;align-items:center;flex-wrap:wrap}
.qb-input{box-sizing:border-box;border:1px solid var(--dsw-alias-border-l2,rgba(0,0,0,.1));background:var(--dsw-alias-bg-base,#fff);color:var(--dsw-alias-label-primary,#0f1115);border-radius:var(--dsw-radius-sm,8px);padding:7px 11px;font:inherit;font-size:13px;line-height:18px;flex:1;min-width:180px}
.qb-input::placeholder{color:var(--dsw-alias-label-caption,#adb2b8)}
.qb-input:focus{outline:none;border-color:var(--dsw-alias-state-business-primary,#4176e6)}
.qb-btn{box-sizing:border-box;appearance:none;border:1px solid var(--dsw-alias-border-l2,rgba(0,0,0,.1));background:transparent;color:var(--dsw-alias-label-secondary,#5d6470);border-radius:var(--dsw-radius-sm,8px);height:30px;padding:0 12px;font:inherit;font-size:12px;line-height:20px;cursor:pointer;white-space:nowrap;transition:color .12s ease,background-color .12s ease}
.qb-btn:hover{background:var(--dsw-alias-interactive-bg-hover,rgba(38,49,72,.06));color:var(--dsw-alias-label-primary,#0f1115)}
.qb-btn:focus-visible{outline:2px solid var(--dsw-alias-state-business-primary,#4176e6);outline-offset:1px}
.qb-body{flex:1;min-height:0;display:flex;align-items:stretch;gap:0}
/* 左列不套边框：靠行间细线与留白分组，一屏多看几题 */
.qb-list{flex:1 1 auto;min-width:0;overflow:auto;display:flex;flex-direction:column;gap:8px;padding-right:6px}
.qb-split{flex:0 0 13px;position:relative;cursor:col-resize;touch-action:none;user-select:none}
.qb-split::before{content:"";position:absolute;top:0;bottom:0;left:6px;width:1px;background:var(--dsw-alias-border-l1,rgba(0,0,0,.04));transition:background-color .12s ease}
.qb-split:hover::before,.qb-split.dragging::before{background:var(--dsw-alias-state-business-primary,#4176e6);width:2px}
/* 每道题是一张薄玻璃卡：token 填充 + 细边 + 轻模糊。题干仍是主角，装饰只在边缘 */
.qb-row{display:flex;gap:14px;align-items:flex-start;border:1px solid var(--dsw-alias-border-l1,rgba(0,0,0,.04));border-radius:var(--dsw-radius-md,12px);background:var(--dsw-alias-bg-layer-1,#fff);padding:13px 14px;cursor:pointer;transition:border-color .12s ease,box-shadow .12s ease,background-color .12s ease;-webkit-backdrop-filter:blur(12px) saturate(135%);backdrop-filter:blur(12px) saturate(135%)}
.qb-row:hover{border-color:var(--dsw-alias-border-l2,rgba(0,0,0,.1));box-shadow:var(--dsw-elevation-soft,0 1px 2px rgba(0,0,0,.05))}
.qb-row.sel{border-color:var(--dsw-alias-state-business-primary,#4176e6);box-shadow:0 0 0 1px var(--dsw-alias-state-business-primary,#4176e6)}
.qb-thumb{flex:0 0 64px;width:64px;height:64px;border-radius:var(--dsw-radius-sm,8px);border:1px solid var(--dsw-alias-border-l1,rgba(0,0,0,.04));background:var(--dsw-alias-bg-layer-2,#f2f3f5);object-fit:cover;object-position:top center;display:block}
.qb-thumb.is-none{display:flex;align-items:center;justify-content:center;font-size:10px;color:var(--dsw-alias-label-caption,#adb2b8)}
.qb-rmain{flex:1;min-width:0}
/* 题干是卡片主角：字号最大、颜色最重，元数据全部压成小字灰调 */
.qb-stem{font-size:14px;font-weight:500;line-height:1.55;color:var(--dsw-alias-label-primary,#0f1115);word-break:break-word;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden}
.qb-rhead{display:flex;align-items:center;gap:8px;flex-wrap:wrap;margin-top:7px;font-size:11px;line-height:16px;color:var(--dsw-alias-label-caption,#adb2b8)}
.qb-id{font-size:11px;font-weight:600;color:var(--dsw-alias-label-tertiary,#81858c);font-variant-numeric:tabular-nums;letter-spacing:.02em}
.qb-sep{color:var(--dsw-alias-border-l3,rgba(0,0,0,.16));user-select:none}
.qb-meta{color:var(--dsw-alias-label-caption,#adb2b8);white-space:nowrap}
.qb-meta.kp{color:var(--dsw-alias-label-secondary,#5d6470);overflow:hidden;text-overflow:ellipsis;max-width:34ch;white-space:nowrap}
.qb-meta.dg{color:var(--dsw-alias-label-tertiary,#81858c);overflow:hidden;text-overflow:ellipsis;max-width:26ch;white-space:nowrap}
.qb-meta.warn{color:var(--dsw-alias-state-warn-label,#b45309)}
.qb-tag{border-radius:var(--dsw-radius-xs,4px);padding:0 6px;background:var(--dsw-alias-bg-layer-2,#f2f3f5);color:var(--dsw-alias-label-tertiary,#81858c);font-size:10px;line-height:16px;white-space:nowrap}
.qb-tag.kp{background:var(--dsw-alias-state-business-tertiary,#e4edfd);color:var(--dsw-alias-state-business-primary,#4176e6)}
.qb-tag.dg{background:var(--dsw-alias-bg-layer-2,#f2f3f5);color:var(--dsw-alias-label-secondary,#5d6470);border:1px dashed var(--dsw-alias-border-secondary,rgba(0,0,0,.14));max-width:26ch;overflow:hidden;text-overflow:ellipsis}
.qb-tag.warn{background:var(--dsw-alias-state-warn-tertiary,#fdf3e2);color:var(--dsw-alias-state-warn-label,#b45309)}
.qb-tag.ok{background:var(--dsw-alias-state-success-tertiary,#e6faed);color:var(--dsw-alias-state-success-primary,#15803d)}
.qb-detail{flex:0 0 auto;min-width:240px;max-width:80%;border:1px solid var(--dsw-alias-border-l1,rgba(0,0,0,.04));border-radius:var(--dsw-radius-md,12px);background:var(--dsw-alias-bg-layer-1,#fff);display:flex;flex-direction:column;min-height:0;overflow:hidden}
.qb-dhead{flex:0 0 auto;padding:16px 20px 12px;display:flex;align-items:center;gap:8px;flex-wrap:wrap}
.qb-dhead .qb-id{font-size:12px}
.qb-dbody{flex:1;min-height:0;overflow:auto;padding:4px 20px 20px;display:flex;flex-direction:column;gap:20px}
.qb-sec>h4{margin:0 0 8px;font-size:11px;font-weight:600;letter-spacing:.06em;text-transform:none;color:var(--dsw-alias-label-caption,#adb2b8)}
.qb-text{font-size:14px;line-height:1.85;color:var(--dsw-alias-label-primary,#0f1115);white-space:pre-wrap;word-break:break-word}
/* 答案块是详情的视觉重心：左侧粗竖线 + 更大字号 */
/* 答案块：左侧一条粗竖线定重心，底色用 token（半透明）而不是透明，玻璃才读得出来 */
.qb-ansbox{border:1px solid var(--dsw-alias-border-l1,rgba(0,0,0,.04));border-left:3px solid var(--dsw-alias-label-primary,#0f1115);border-radius:var(--dsw-radius-sm,8px);background:var(--dsw-alias-bg-layer-2,#f9fafb);padding:12px 14px}
.qb-ansbox .qb-text{font-size:15px;line-height:1.9;font-weight:500}
.qb-figure{margin:0;border:1px solid var(--dsw-alias-border-l1,rgba(0,0,0,.04));border-radius:var(--dsw-radius-sm,8px);overflow:hidden;background:var(--dsw-alias-bg-layer-2,#f9fafb);cursor:zoom-in}
.qb-figure img{display:block;width:100%;height:auto}
.qb-figure.is-zoom{cursor:zoom-out}
.qb-figure.is-zoom img{width:auto;max-width:none;max-height:none}
/* 看图：铺满整个页面，右上角一个小关闭键 */
.qb-lightbox{position:fixed;inset:0;z-index:9999;display:flex;align-items:center;justify-content:center;background:rgba(12,14,18,.92);overscroll-behavior:contain}
.qb-lightbox img{max-width:calc(100vw - 32px);max-height:calc(100vh - 32px);width:auto;height:auto;object-fit:contain;box-shadow:0 8px 40px rgba(0,0,0,.5)}
.qb-lbclose{position:fixed;top:10px;right:12px;width:28px;height:28px;padding:0;border:0;border-radius:50%;background:rgba(255,255,255,.14);color:#fff;font:inherit;font-size:16px;line-height:28px;text-align:center;cursor:pointer;display:flex;align-items:center;justify-content:center}
.qb-lbclose:hover{background:rgba(255,255,255,.28)}
.qb-lbclose:focus-visible{outline:2px solid #fff;outline-offset:2px}
.qb-lbnav{position:fixed;top:50%;transform:translateY(-50%);width:34px;height:44px;padding:0;border:0;border-radius:8px;background:rgba(255,255,255,.12);color:#fff;font:inherit;font-size:20px;line-height:44px;cursor:pointer;display:flex;align-items:center;justify-content:center}
.qb-lbnav:hover{background:rgba(255,255,255,.24)}
.qb-lbnav.prev{left:10px}
.qb-lbnav.next{right:10px}
.qb-lbcount{position:fixed;bottom:12px;left:50%;transform:translateX(-50%);color:rgba(255,255,255,.72);font-size:12px;font-variant-numeric:tabular-nums;letter-spacing:.04em}
.qb-scrollx{overflow:auto;max-height:70vh}
.qb-kv{display:grid;grid-template-columns:64px 1fr;gap:4px 8px;font-size:12px;line-height:1.7}
.qb-kv dt{color:var(--dsw-alias-label-caption,#adb2b8)}
.qb-kv dd{margin:0;color:var(--dsw-alias-label-secondary,#5d6470);word-break:break-word}
.qb-empty{display:flex;flex-direction:column;align-items:center;justify-content:center;gap:6px;height:100%;color:var(--dsw-alias-label-caption,#adb2b8);font-size:13px;text-align:center;padding:20px}
.qb-empty small{font-size:11px;line-height:1.6;color:var(--dsw-alias-label-caption,#adb2b8)}
.qb-more{font-size:12px;color:var(--dsw-alias-label-caption,#adb2b8);text-align:center;padding:8px 0}
.qb-dl{display:flex;align-items:center;gap:8px;flex:none}
.qb-dl-msg{font-size:12px;line-height:20px;color:var(--dsw-alias-label-caption,#adb2b8)}
.qb-dl-msg.is-err{color:var(--dsw-alias-state-warn-label,#b45309);word-break:break-word}
body[data-ds-dark-theme] .qb-thumb,body[data-ds-dark-theme] .qb-figure{background:var(--dsw-alias-bg-layer-2,#1b1d21)}
`;

    function request(url) {
      return fetch(url).then((r) => r.json());
    }

    function imageUrl(rel) {
      return API + '/image?path=' + encodeURIComponent(rel);
    }

    // 学科是根选择，其余是它下面的子选择：学科单选，分册只在知识点树里出现一次
    const FACETS = [
      { key: '年级', field: '年级', label: 'facetGrade' },
      { key: '题型', field: '题型', label: 'facetType' },
      { key: '难度', field: '难度', label: 'facetDiff' },
    ];

    // 知识点区 = 学科（根选择，单选）→ 该学科的分册 → 分册下的知识点。
    // 学科一变，下面的册与知识点整块换掉：不同学科册数、节点数都不一样。
    function TopicTree(props) {
      const { tree, pickedSubject, pickedTopics, pickedBooks, onPickSubject, onToggle, onToggleBook } = props;
      const [openBook, setOpenBook] = useState({});
      // 学科行必须读全库学科 facet，不能读知识点树：stats 已按学科收缩，树里只剩当前学科，
      // 用树当学科列表会导致选定化学后再也点不到数学
      const subjects = Array.isArray(props.subjectList) && props.subjectList.length
        ? props.subjectList
        : Object.keys(tree || {});
      const counts = props.subjectCounts || {};

      const head = h('div', { className: 'qb-frow', key: '__subject' },
        h('div', { className: 'qb-flabel' }, tt('facetSubject')),
        h('div', { className: 'qb-fchips' },
          subjects.length === 0 ? h('span', { className: 'qb-hinttext' }, tt('loading')) : null,
          subjects.map((s) => h('button', {
            key: s,
            className: 'qb-chip' + (pickedSubject === s ? ' active' : ''),
            'aria-pressed': pickedSubject === s ? 'true' : 'false',
            onClick: () => onPickSubject(s),
          }, s, counts[s] ? h('span', { className: 'qb-n' }, counts[s]) : null))));

      if (!pickedSubject) {
        return [head, h('div', { className: 'qb-frow', key: '__hint' },
          h('div', { className: 'qb-flabel' }, tt('facetTopic')),
          h('div', { className: 'qb-fchips qb-hint' }, tt('topicPickSubject')))];
      }

      const books = tree[pickedSubject] || [];
      if (books.length === 0) {
        return [head, h('div', { className: 'qb-frow', key: '__empty' },
          h('div', { className: 'qb-flabel' }, tt('facetTopic')),
          h('div', { className: 'qb-fchips qb-hint' }, tt('topicEmpty')))];
      }

      const rows = [];
      for (const entry of books) {
        const key = pickedSubject + '/' + entry.book;
        const opened = openBook[key] === true;
        const LIMIT = 6;
        const shown = opened ? entry.topics : entry.topics.slice(0, LIMIT);
        const rest = entry.topics.length - shown.length;
        const bookPicked = pickedBooks.includes(entry.book);
        rows.push(h('div', { className: 'qb-frow', key },
          h('div', { className: 'qb-flabel qb-flabel--book' },
            h('button', {
              className: 'qb-book' + (bookPicked ? ' active' : ''),
              title: entry.book,
              onClick: () => onToggleBook(entry.book),
            }, shortBook(entry.book),
              h('span', { className: 'qb-n' }, entry.count))),
          h('div', { className: 'qb-fchips' },
            shown.map((v) => h('button', {
              key: v.value,
              className: 'qb-chip' + (pickedTopics.includes(v.value) ? ' active' : ''),
              'aria-pressed': pickedTopics.includes(v.value) ? 'true' : 'false',
              title: v.value,
              onClick: () => onToggle('知识点', v.value),
            }, v.value.split('-').slice(-1)[0], h('span', { className: 'qb-n' }, v.count))),
            rest > 0 ? h('button', {
              className: 'qb-chip qb-toggle',
              onClick: () => setOpenBook((prev) => ({ ...prev, [key]: true })),
            }, tt('more', { n: rest })) : null,
            opened && entry.topics.length > LIMIT ? h('button', {
              className: 'qb-chip qb-toggle',
              onClick: () => setOpenBook((prev) => ({ ...prev, [key]: false })),
            }, tt('less')) : null)));
      }
      return [head].concat(rows);
    }

    function FacetRow(props) {
      const { label, values, picked, onToggle, expandable } = props;
      const [open, setOpen] = useState(false);
      const LIMIT = 8;
      const shown = open || !expandable || values.length <= LIMIT ? values : values.slice(0, LIMIT);
      const hidden = values.length - shown.length;
      return h('div', { className: 'qb-frow' },
        h('div', { className: 'qb-flabel' }, label),
        h('div', { className: 'qb-fchips' },
          shown.map((v) => h('button', {
            key: v.value,
            className: 'qb-chip' + (picked.includes(v.value) ? ' active' : ''),
            'aria-pressed': picked.includes(v.value) ? 'true' : 'false',
            onClick: () => onToggle(v.value),
          }, v.value, h('span', { className: 'qb-n' }, v.count))),
          hidden > 0 ? h('button', {
            className: 'qb-chip qb-toggle', onClick: () => setOpen(true),
          }, tt('more', { n: hidden })) : null,
          open && expandable && values.length > LIMIT ? h('button', {
            className: 'qb-chip qb-toggle', onClick: () => setOpen(false),
          }, tt('less')) : null,
        ),
      );
    }

    function Detail(props) {
      const { id, width } = props;
      const [item, setItem] = useState(null);
      const [err, setErr] = useState(false);
      const [showAnswer, setShowAnswer] = useState(false);
      // 看图：-1 = 没在看，>=0 是全屏看第几张
      const [view, setView] = useState(-1);

      useEffect(() => {
        setShowAnswer(false);
        setView(-1);
        if (!id) { setItem(null); return undefined; }
        let alive = true;
        setItem(null);
        setErr(false);
        request(API + '/item?id=' + encodeURIComponent(id))
          .then((d) => { if (alive) { if (d && d.ok) setItem(d.item); else setErr(true); } })
          .catch(() => { if (alive) setErr(true); });
        return () => { alive = false; };
      }, [id]);

      const imgs = item && Array.isArray(item['图片']) ? item['图片'] : [];
      const open = view >= 0 && view < imgs.length;

      // 全屏看图时接管键盘：Esc 关，左右翻页
      useEffect(() => {
        if (!open) return undefined;
        const n = imgs.length;
        const onKey = (e) => {
          if (e.key === 'Escape') { e.preventDefault(); setView(-1); return; }
          if (e.key === 'ArrowLeft') { e.preventDefault(); setView((v) => (v - 1 + n) % n); }
          if (e.key === 'ArrowRight') { e.preventDefault(); setView((v) => (v + 1) % n); }
        };
        window.addEventListener('keydown', onKey);
        return () => window.removeEventListener('keydown', onKey);
      }, [open, imgs.length]);

      const stop = (fn) => (e) => { if (e && e.stopPropagation) e.stopPropagation(); fn(e); };

      const lightbox = open ? h('div', {
        className: 'qb-lightbox',
        role: 'dialog',
        'aria-modal': 'true',
        'aria-label': tt('thumb'),
        onClick: () => setView(-1),
      },
      h('img', {
        className: 'qb-lbimg',
        src: imageUrl(imgs[view]),
        alt: tt('thumb'),
        onClick: (e) => { if (e && e.stopPropagation) e.stopPropagation(); },
      }),
      imgs.length > 1 ? h('button', {
        className: 'qb-lbnav prev', title: tt('prevImg'), 'aria-label': tt('prevImg'),
        onClick: stop(() => setView((view - 1 + imgs.length) % imgs.length)),
      }, '\u2039') : null,
      imgs.length > 1 ? h('button', {
        className: 'qb-lbnav next', title: tt('nextImg'), 'aria-label': tt('nextImg'),
        onClick: stop(() => setView((view + 1) % imgs.length)),
      }, '\u203a') : null,
      h('button', {
        className: 'qb-lbclose', title: tt('closeImg'), 'aria-label': tt('closeImg'),
        onClick: stop(() => setView(-1)),
      }, '\u2715'),
      imgs.length > 1 ? h('div', { className: 'qb-lbcount' }, tt('imgOf', { i: view + 1, n: imgs.length })) : null,
      ) : null;

      const box = { width: width + 'px', flexBasis: width + 'px' };

      if (!id) {
        const hint = tt('emptyHint');
        return h('div', { className: 'qb-detail', style: box },
          h('div', { className: 'qb-empty' },
            h('div', null, tt('empty')),
            hint ? h('small', null, hint) : null));
      }
      if (err) return h('div', { className: 'qb-detail', style: box }, h('div', { className: 'qb-empty' }, tt('loadErr')));
      if (!item) return h('div', { className: 'qb-detail', style: box }, h('div', { className: 'qb-empty' }, tt('loading')));

      const hasAnswer = String(item['标准答案'] || '').trim().length > 0;
      const src = item['来源'] || {};
      const tags = Array.isArray(item['标签']) ? item['标签'] : [];

      return h('div', { className: 'qb-detail', style: box },
        h('div', { className: 'qb-dhead' },
          h('span', { className: 'qb-id' }, item.id),
          h('span', { className: 'qb-tag' }, item['学科']),
          h('span', { className: 'qb-tag' }, item['年级']),
          h('span', { className: 'qb-tag kp' }, item['知识点']),
          // 依赖图坐标：题库自己的知识点名和图上的单元/步骤是两套叫法，
          // 这里把折算结果直接摆出来，讲题时一眼能对上号。
          (Array.isArray(item['依赖图']) && item['依赖图'].length
            ? h('span', { className: 'qb-tag dg', title: item['依赖图'].join('\n') }, '\u2192 ' + item['依赖图'][0])
            : null),
          h('span', { className: 'qb-tag' }, item['题型']),
          h('span', { className: 'qb-tag' + (item['难度'] === '压轴' || item['难度'] === '竞赛' ? ' warn' : '') }, item['难度']),
          h('span', { className: 'qb-tag' + (hasAnswer ? ' ok' : ' warn') },
            hasAnswer ? item['答案状态'] || tt('answer') : tt('answerMissing')),
        ),
        h('div', { className: 'qb-dbody' },
          h('div', { className: 'qb-sec' },
            h('h4', null, '题干'),
            h('div', { className: 'qb-text' }, item['题干'] || '')),
          imgs.length ? h('div', { className: 'qb-sec' },
            h('h4', null, tt('thumb') + (imgs.length > 1 ? ' \u00d7' + imgs.length : '')),
            h('div', { className: 'qb-scrollx' },
              imgs.map((p, i) => h('figure', {
                key: p + i,
                className: 'qb-figure',
                title: tt('zoomHint'),
                onClick: () => setView(i),
              }, h('img', { src: imageUrl(p), alt: tt('thumb'), loading: 'lazy' }))))) : null,
          h('div', { className: 'qb-sec' },
            h('div', { className: 'qb-toolbar' },
              h('button', { className: 'qb-btn', onClick: () => setShowAnswer(!showAnswer) },
                showAnswer ? tt('answerHide') : tt('answerShow'))),
            showAnswer ? h('div', { className: 'qb-ansbox', style: { marginTop: 8 } },
              h('div', { className: 'qb-text' },
                hasAnswer ? item['标准答案'] : tt('answerMissing'))) : null),
          h('div', { className: 'qb-sec' },
            h('h4', null, '属性'),
            h('dl', { className: 'qb-kv' },
              h('dt', null, tt('source')),
              h('dd', null, [src['公众号'], src['标题']].filter(Boolean).join(' · ') || '—'),
              tags.length ? h('dt', null, '标签') : null,
              tags.length ? h('dd', null, tags.join('、')) : null)),
        ),
        lightbox,
      );
    }

    function QuestionBankPanel() {
      const [stats, setStats] = useState(null);
      const [err, setErr] = useState(false);
      const [picked, setPicked] = useState({ 学科: [], 年级: [], 分册: [], 知识点: [], 题型: [], 难度: [] });
      const [q, setQ] = useState('');
      const [list, setList] = useState(null);
      const [selected, setSelected] = useState(null);
      // 下载默认题库：busy / confirm / done / error 四种状态，消息单独一行不挤标题栏
      const [dl, setDl] = useState(null);
      const [tick, setTick] = useState(0);

      // 左右分栏宽度（detail = 右侧详情宽度），拖分隔条改它
      const [dw, setDw] = useState(readDw);
      const [dragging, setDragging] = useState(false);
      const bodyRef = useRef(null);
      // 拖动过程中的临时值放 ref：pointermove 里改 state 太密，收尾时再落地
      const dragRef = useRef({ active: false, startX: 0, startW: 0 });

      // 学科是根选择：单选，换了学科就把下面的册/知识点/年级等清空重来
      const subject = (picked['学科'] || [])[0] || '';

      // stats 跟着学科走：不同学科分册数、知识点数、难度分布都不一样，不能共用一份
      useEffect(() => {
        let alive = true;
        request(API + '/stats' + (subject ? '?学科=' + encodeURIComponent(subject) : ''))
          .then((d) => { if (alive) { if (d && d.ok) { setStats(d); setErr(false); } else setErr(true); } })
          .catch(() => { if (alive) setErr(true); });
        return () => { alive = false; };
      }, [subject, tick]);

      const pickSubject = useCallback((value) => {
        setPicked((prev) => {
          const cur = (prev['学科'] || [])[0] || '';
          if (cur === value) return { ...prev, 学科: [] };
          return { 学科: [value], 年级: [], 分册: [], 知识点: [], 题型: [], 难度: [] };
        });
      }, []);

      // 不用 URLSearchParams：手写拼串，避免沙箱/旧环境缺该全局
      const qs = useMemo(() => {
        const parts = [];
        Object.keys(picked).forEach((k) => {
          picked[k].forEach((v) => parts.push(encodeURIComponent(k) + '=' + encodeURIComponent(v)));
        });
        if (q.trim()) parts.push('q=' + encodeURIComponent(q.trim()));
        parts.push('limit=200');
        return parts.join('&');
      }, [picked, q]);

      useEffect(() => {
        let alive = true;
        setList(null);
        request(API + '/list?' + qs)
          .then((d) => { if (alive) setList(d && d.ok ? d : { items: [], matched: 0, total: 0 }); })
          .catch(() => { if (alive) setList({ items: [], matched: 0, total: 0 }); });
        return () => { alive = false; };
      }, [qs, tick]);

      const toggle = useCallback((field, value) => {
        setPicked((prev) => {
          const cur = prev[field] || [];
          const next = cur.includes(value) ? cur.filter((x) => x !== value) : cur.concat(value);
          return { ...prev, [field]: next };
        });
      }, []);

      const anyPicked = Object.keys(picked).some((k) => picked[k].length > 0) || q.trim().length > 0;

      const clear = useCallback(() => {
        setPicked({ 学科: [], 年级: [], 分册: [], 知识点: [], 题型: [], 难度: [] });
        setQ('');
      }, []);

      // 已有题库时服务端回 409，这里不弹窗（webview 里 confirm 可能被吞），改成按钮二次确认
      const downloadDefault = useCallback(async (overwrite) => {
        setDl({ phase: 'busy', msg: tt('defaultBankBusy') + ' · ' + tt('defaultBankBusyHint') });
        try {
          const res = await fetch(API + '/default-bank', {
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify({ 覆盖: overwrite === true }),
          });
          const data = await res.json().catch(() => ({}));
          if (res.status === 409) {
            setDl({ phase: 'confirm', msg: data.error || tt('defaultBankConfirm') });
            return;
          }
          if (!res.ok || !data || data.ok !== true) {
            setDl({ phase: 'error', msg: tt('defaultBankErr', { msg: (data && data.error) || ('HTTP ' + res.status) }) });
            return;
          }
          setDl({ phase: 'done', msg: tt('defaultBankDone', { n: data['文件数'] }) });
          setTick((n) => n + 1);
        } catch (error) {
          setDl({ phase: 'error', msg: tt('defaultBankErr', { msg: String((error && error.message) || error) }) });
        }
      }, []);

      // 详情宽度上下限：右边不能挤掉左边的列表，也不能超出面板
      const clampDw = useCallback((next) => {
        const el = bodyRef.current;
        const total = el && el.clientWidth ? el.clientWidth : 0;
        const max = total > 0 ? Math.max(DW_MIN, total - LIST_MIN - SPLIT_W) : 2000;
        return Math.max(DW_MIN, Math.min(Math.round(next), max));
      }, []);

      const onSplitDown = useCallback((e) => {
        if (e.button !== undefined && e.button !== 0) return;
        e.preventDefault();
        dragRef.current = { active: true, startX: e.clientX, startW: dw };
        setDragging(true);
        if (e.currentTarget && e.currentTarget.setPointerCapture && e.pointerId !== undefined) {
          try { e.currentTarget.setPointerCapture(e.pointerId); } catch (err) { /* 老浏览器没有，靠 window 监听 */ }
        }
      }, [dw]);

      // 拖动期间在 window 上听，鼠标甩出分隔条也不会断
      useEffect(() => {
        if (!dragging) return undefined;
        const move = (e) => {
          const d = dragRef.current;
          if (!d.active) return;
          setDw(clampDw(d.startW - (e.clientX - d.startX)));
        };
        const up = () => {
          dragRef.current.active = false;
          setDragging(false);
        };
        window.addEventListener('pointermove', move);
        window.addEventListener('pointerup', up);
        window.addEventListener('pointercancel', up);
        return () => {
          window.removeEventListener('pointermove', move);
          window.removeEventListener('pointerup', up);
          window.removeEventListener('pointercancel', up);
        };
      }, [dragging, clampDw]);

      // 松手才写盘，别在拖动过程中刷 localStorage
      useEffect(() => {
        if (!dragging) saveDw(dw);
      }, [dragging, dw]);

      const facetValues = (key) => {
        if (!stats) return [];
        const arr = stats[key];
        return Array.isArray(arr) ? arr : [];
      };

      // 学科按钮要显示题数，把 [{value,count}] 摊成 {value: count}
      const countsBy = (arr) => {
        const m = {};
        for (const it of arr) m[it.value] = it.count;
        return m;
      };

      const items = (list && list.items) || [];

      const rowOf = (it) => h('div', {
        key: it.id,
        className: 'qb-row' + (selected === it.id ? ' sel' : ''),
        role: 'button',
        tabIndex: 0,
        onClick: () => setSelected(it.id),
        onKeyDown: (e) => {
          if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); setSelected(it.id); }
        },
      },
      it['图片']
        ? h('img', { className: 'qb-thumb', src: imageUrl(it['图片']), alt: '', loading: 'lazy' })
        : h('div', { className: 'qb-thumb is-none' }, '无图'),
      h('div', { className: 'qb-rmain' },
        // 题干是主角，先读它；元数据压成一行小字跟在后面
        h('div', { className: 'qb-stem' }, it['题干摘要']),
        h('div', { className: 'qb-rhead' },
          h('span', { className: 'qb-id' }, it.id),
          h('span', { className: 'qb-sep' }, '\u00b7'),
          h('span', { className: 'qb-meta' }, it['学科']),
          h('span', { className: 'qb-sep' }, '\u00b7'),
          h('span', { className: 'qb-meta' }, it['年级']),
          h('span', { className: 'qb-sep' }, '\u00b7'),
          h('span', { className: 'qb-meta' }, it['题型']),
          h('span', { className: 'qb-sep' }, '\u00b7'),
          h('span', { className: 'qb-meta' + (it['难度'] === '压轴' || it['难度'] === '竞赛' ? ' warn' : '') }, it['难度']),
          it['答案状态'] === '待补'
            ? [h('span', { className: 'qb-sep', key: 's' }, '\u00b7'),
               h('span', { className: 'qb-meta warn', key: 'w' }, tt('answerMissing'))]
            : null,
          h('span', { className: 'qb-sep' }, '\u00b7'),
          h('span', { className: 'qb-meta kp' }, it['知识点']),
          (Array.isArray(it['依赖图']) && it['依赖图'].length
            ? [h('span', { className: 'qb-sep', key: 'dgs' }, '\u00b7'),
               h('span', { className: 'qb-meta dg', key: 'dg', title: it['依赖图'].join('\n') }, '\u2192 ' + it['依赖图'][0])]
            : null)),
        it['标签'] && it['标签'].length
          ? h('div', { className: 'qb-rhead', style: { marginTop: 5, marginBottom: 0 } },
              it['标签'].slice(0, 6).map((t, i) => h('span', { className: 'qb-tag', key: t + i }, t)))
          : null));

      const renderList = () => {
        if (err) return h('div', { className: 'qb-empty' }, tt('loadErr'));
        if (!list) return h('div', { className: 'qb-empty' }, tt('loading'));
        if (items.length === 0) return h('div', { className: 'qb-empty' }, tt('none'));
        return items.map(rowOf);
      };

      return h('div', { className: 'qb-wrap' },
        h('div', { className: 'qb-hero' },
          h('h2', null, tt('title')),
          h('span', { className: 'qb-count' },
            stats ? tt('matched', { n: list ? list.matched : '…', total: stats.total }) : ''),
          h('div', { className: 'qb-dl' },
            dl && dl.phase === 'confirm'
              ? [
                h('button', { key: 'yes', className: 'qb-btn', onClick: () => downloadDefault(true) }, tt('defaultBankYes')),
                h('button', { key: 'no', className: 'qb-btn', onClick: () => setDl(null) }, tt('defaultBankCancel')),
              ]
              : h('button', {
                className: 'qb-btn',
                disabled: Boolean(dl && dl.phase === 'busy'),
                onClick: () => downloadDefault(false),
              }, dl && dl.phase === 'busy' ? tt('defaultBankBusy') : tt('defaultBank')))),

        dl && dl.msg
          ? h('div', { className: 'qb-dl-msg' + (dl.phase === 'error' ? ' is-err' : ''), role: 'status' }, dl.msg)
          : null,

        h('div', { className: 'qb-facets' },
          h(TopicTree, {
            key: '知识点',
            tree: (stats && stats['知识点树']) || {},
            subjectList: facetValues('学科').map((v) => v.value),
            subjectCounts: countsBy(facetValues('学科')),
            pickedSubject: subject,
            pickedTopics: picked['知识点'] || [],
            pickedBooks: picked['分册'] || [],
            onPickSubject: pickSubject,
            onToggle: toggle,
            onToggleBook: (v) => toggle('分册', v),
          }),
          FACETS.map((f) => h(FacetRow, {
            key: f.key,
            label: tt(f.label),
            values: facetValues(f.key),
            picked: picked[f.key] || [],
            expandable: true,
            onToggle: (v) => toggle(f.key, v),
          }))),

        h('div', { className: 'qb-toolbar' },
          h('input', {
            className: 'qb-input',
            value: q,
            placeholder: tt('search'),
            onChange: (e) => setQ(e.target.value),
          }),
          anyPicked ? h('button', { className: 'qb-btn', onClick: clear }, tt('clear')) : null),

        h('div', { className: 'qb-body', ref: bodyRef },
          h('div', { className: 'qb-list' }, renderList()),
          h('div', {
            className: 'qb-split' + (dragging ? ' dragging' : ''),
            role: 'separator',
            'aria-orientation': 'vertical',
            'aria-label': tt('splitHint'),
            title: tt('splitHint'),
            onPointerDown: onSplitDown,
            onDoubleClick: () => setDw(clampDw(DW_DEFAULT)),
          }),
          h(Detail, { id: selected, width: clampDw(dw) }),
        ),
      );
    }

    function SidebarIcon(props) {
      const t = props && props.label ? props.label() : tt('panel');
      return h('div', {
        title: t, 'aria-label': t, role: 'button', tabIndex: 0,
        style: { display: 'flex', alignItems: 'center', justifyContent: 'center', width: 20, height: 20 },
      }, h('svg', {
        width: 20, height: 20, viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor',
        strokeWidth: 1.7, strokeLinecap: 'round', strokeLinejoin: 'round', 'aria-hidden': 'true',
      },
      h('rect', { x: 4, y: 3, width: 12, height: 15, rx: 1.6 }),
      h('path', { d: 'M7 7h6M7 10.5h6M7 14h3.5' }),
      h('circle', { cx: 17.5, cy: 16.5, r: 3.2 }),
      h('path', { d: 'M19.9 18.9L22 21' })));
    }

    return {
      inject: ['slots', 'locale'],
      apply(ctx) {
        try {
          if (ctx.locale && typeof ctx.locale.register === 'function') {
            ctx.effect(() => ctx.locale.register(NS, { zh: MESSAGES.zh, en: MESSAGES.en }), 'question-bank-locale');
            i18n.t = ctx.locale.bind(NS);
          }
        } catch (error) { i18n.t = null; }
        ctx.effect(() => {
          const head = document.head || document.body;
          const tag = document.createElement('style');
          tag.dataset.plugin = '@dsh-study-kit/question-bank';
          tag.textContent = CSS;
          head.appendChild(tag);
          return () => { if (tag.parentNode) tag.parentNode.removeChild(tag); else tag.remove(); };
        }, 'question-bank-style');
        ctx.slots.inject('main', () => ctx.slots.register({ name: 'main', key: PANEL_ID, locale: NS }, QuestionBankPanel));
        ctx.slots.inject('sidebar.panellist', () => ctx.slots.register({
          name: 'sidebar.panellist', id: PANEL_ID, order: 23, locale: NS, label: () => tt('panel'),
        }, SidebarIcon));
      },
    };
  },
});
