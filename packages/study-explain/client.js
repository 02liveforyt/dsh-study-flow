window.__ModuleLoader__.load({
  id: '@dsh-study-kit/study-explain',
  factory(require) {
    const React = require('react');
    const h = React.createElement;
    const { useState, useEffect, useRef, useCallback } = React;

    const NS = '@dsh-study-kit/study-explain';
    const API = '/api/dsh-study-explain';
    // tab 的 type id。宿主要求 tab 的 kind 与注册 body/title 用的 key 是同一个字符串。
    const KIND = 'study-explain';

    // 钉住与手动选中放模块级：切走再切回来还在。只存内存，重启即丢。
    let PINNED = false;
    let SELECTED = null;
    const HIST_MAX = 12;

    // 讲题卡里的「提问」按钮在沙箱 iframe 里，自己发不出消息，只能 postMessage 上来。
    // 这里把消息转成一条普通用户消息发进当前会话。runtime.send 由 apply 填。
    const runtime = { send: null };
    const ASK_TYPE = 'dsh-study-explain/ask';

    // 追加讲解后要让 iframe 重新载入并从卡住那一步接着放。
    // 卡片文件在磁盘上被改了，src 不变浏览器不会重载，所以带一个变化的查询串。
    const openSignal = { seq: 0, id: '', from: 0 };
    const openListeners = new Set();
    function fireOpen(id, from) {
      openSignal.seq += 1;
      openSignal.id = id;
      openSignal.from = from;
      openListeners.forEach((fn) => { try { fn(); } catch { /* 单个订阅者出错不影响别人 */ } });
    }

    function makeSender(ctx) {
      return async (sessionId, text) => {
        const scope = ctx.sessions && typeof ctx.sessions.scope === 'function'
          ? ctx.sessions.scope(sessionId)
          : undefined;
        if (scope === undefined) throw new Error('this session is not open in the browser');
        const candidates = [
          typeof scope.get === 'function' ? scope.get('conversation') : undefined,
          typeof ctx.get === 'function' ? ctx.get('conversation') : undefined,
        ];
        const conversation = candidates.find(
          (candidate) => candidate !== null && typeof candidate === 'object'
            && typeof candidate.send === 'function',
        );
        if (conversation === undefined) throw new Error('the conversation service is unavailable');
        await conversation.send(text);
      };
    }

    // 把卡里发上来的 {step,total,say,question,card} 拼成一句话。
    // 没在播放时 step=0、say 是空串，那种情况下不硬套模板，用一句更短的开头。
    // 末尾带上卡 id：agent 要用 explain_append 往同一张卡上接，光看题干认不出是哪张。
    function askText(value) {
      const q = String((value && value.question) || '').trim();
      if (q === '') return '';
      const i = Number(value && value.step) || 0;
      const n = Number(value && value.total) || 0;
      const say = String((value && value.say) || '').trim();
      const card = String((value && value.card) || '').trim();
      const head = i > 0 && n > 0 && say !== ''
        ? t('askPrefix').replace('{i}', String(i)).replace('{n}', String(n)).replace('{say}', say)
        : t('askBare');
      const tail = card !== '' ? t('askCard').replace('{card}', card) : '';
      return `${head}${q}${tail}`;
    }

    // ------------------------------------------------------------ 学习胶囊分组
    // 讲题只对「学习胶囊」里 group 是 study 的会话启用。
    // 分组真源是 study-capsule 的 /state（它自己也是按 sessionId 存的），
    // 这里只读不写：拿不到就当成不是学习会话，宁可不显示也别在工程会话里冒出来。

    const CAPSULE_API = '/api/dsh-study-capsule/state';
    const groupCache = { at: 0, groups: null };

    function fetchGroups() {
      const now = Date.now();
      if (groupCache.groups !== null && now - groupCache.at < 4000) {
        return Promise.resolve(groupCache.groups);
      }
      return fetch(CAPSULE_API, { credentials: 'same-origin', cache: 'no-store' })
        .then((res) => res.json())
        .then((body) => {
          const groups = body && body.groups && typeof body.groups === 'object' ? body.groups : {};
          groupCache.at = Date.now();
          groupCache.groups = groups;
          return groups;
        });
    }

    // true = 学习会话；false = 不是；null = 还在问。
    // 没给 sessionId（SSR、或宿主没注入）时按「显示」处理，不然渲染验证会全空。
    function useStudyGroup(sessionId) {
      const [study, setStudy] = useState(null);
      useEffect(() => {
        let alive = true;
        if (sessionId === undefined || sessionId === '') {
          setStudy(true);
          return () => { alive = false; };
        }
        setStudy(null);
        fetchGroups()
          .then((groups) => { if (alive) setStudy(groups[sessionId] === 'study'); })
          .catch(() => { if (alive) setStudy(false); });
        return () => { alive = false; };
      }, [sessionId]);
      return study;
    }

    // 宿主当前开着的会话 id：右栏自己的 view 源就是它，拿不到就返回空串。
    function currentSessionId(ctx) {
      try {
        const ui = typeof ctx.get === 'function' ? ctx.get('uiSession') : null;
        const current = ui && ui.adapter && ui.adapter.current;
        if (current && typeof current.getSnapshot === 'function') {
          const snap = current.getSnapshot();
          const id = snap && (snap.key || snap.sessionId || snap.id);
          if (typeof id === 'string' && id !== '') return id;
        }
      } catch { /* 拿不到就当未知，不拦 */ }
      return '';
    }

    // ------------------------------------------------------------ i18n

    const MESSAGES = {
      zh: {
        tab: '讲题',
        empty: '还没有讲题卡',
        emptyHint: '跟 agent 说「讲讲这道」，生成后会自动出现在这里。',
        loading: '读取中…',
        failed: '取不到讲题卡',
        refresh: '刷新',
        histTitle: '最近',
        newBadge: '新',
        pin: '钉住',
        pinned: '已钉',
        pinTip: '钉住：出了新卡也不换主区域',
        unpinTip: '取消钉住',
        steps: '步',
        askPrefix: '讲题卡第 {i}/{n} 步「{say}」我没听懂，请在这张卡上从这一步重讲：',
        askBare: '讲题卡上这段我没听懂，请在这张卡上重讲：',
        askSent: '已发出去，右边会接着讲',
        askFailed: '没发出去',
        askCard: '（卡 id：{card}）',
        notStudy: '这个会话不在学习胶囊里',
        notStudyHint: '讲题只在学习胶囊下的会话里开。把会话拖进学习那一侧再用。',
      },
      en: {
        tab: 'Explain',
        empty: 'No explain card yet',
        emptyHint: 'Ask the agent to explain a question; the card lands here once built.',
        loading: 'Loading…',
        failed: 'Could not read the explain card',
        refresh: 'Refresh',
        histTitle: 'Recent',
        newBadge: 'new',
        pin: 'Pin',
        pinned: 'Pinned',
        pinTip: 'Pin: keep this card when a newer one arrives',
        unpinTip: 'Unpin',
        steps: 'steps',
        askPrefix: 'Explain card step {i}/{n} "{say}" — re-teach this on the same card: ',
        askBare: 'Re-teach this part on the same explain card: ',
        askSent: 'Sent — the card will continue',
        askFailed: 'Could not send',
        askCard: ' (card id: {card})',
        notStudy: 'This session is not in the study capsule',
        notStudyHint: 'Explain only opens under the study capsule. Move the session to the study side first.',
      },
    };

    function lang() {
      try {
        const raw = (document.documentElement && document.documentElement.lang) || '';
        if (raw.toLowerCase().startsWith('en')) return 'en';
        const nav = (navigator.language || '').toLowerCase();
        return nav.startsWith('en') ? 'en' : 'zh';
      } catch {
        return 'zh';
      }
    }

    function t(key) {
      const table = MESSAGES[lang()] || MESSAGES.zh;
      return table[key] || key;
    }

    // ------------------------------------------------------------ fetch

    function useLatest() {
      const [state, setState] = useState({ status: 'loading', latest: null, error: '' });
      const seqRef = useRef(0);

      const load = useCallback(() => {
        const mine = ++seqRef.current;
        setState((prev) => (prev.status === 'ready' ? prev : { status: 'loading', latest: null, error: '' }));
        return fetch(`${API}/latest`, { credentials: 'same-origin', cache: 'no-store' })
          .then((res) => res.json())
          .then((body) => {
            if (mine !== seqRef.current) return;
            if (!body || body.ok !== true) {
              setState({ status: 'failed', latest: null, error: (body && body.error) || 'bad-body' });
              return;
            }
            setState({ status: 'ready', latest: body.latest || null, error: '' });
          })
          .catch((error) => {
            if (mine !== seqRef.current) return;
            setState({ status: 'failed', latest: null, error: String(error && error.message) });
          });
      }, []);

      useEffect(() => {
        load();
        // 构建是另一侧触发的（agent 调 build 路由），2 秒问一次足够快。
        let timer = 0;
        const tick = () => { if (!document.hidden) load(); };
        timer = window.setInterval(tick, 2000);
        const onVisible = () => { if (!document.hidden) load(); };
        document.addEventListener('visibilitychange', onVisible);
        return () => {
          window.clearInterval(timer);
          document.removeEventListener('visibilitychange', onVisible);
          seqRef.current += 1;
        };
      }, [load]);

      return { ...state, reload: load };
    }

    function useHistory(latestId) {
      const [rows, setRows] = useState([]);
      const seqRef = useRef(0);

      const load = useCallback(() => {
        const mine = ++seqRef.current;
        return fetch(`${API}/history`, { credentials: 'same-origin', cache: 'no-store' })
          .then((res) => res.json())
          .then((body) => {
            if (mine !== seqRef.current) return;
            if (body && body.ok === true && Array.isArray(body.history)) setRows(body.history);
          })
          .catch(() => { /* 历史条拿不到不影响主区域 */ });
      }, []);

      useEffect(() => { load(); }, [load, latestId]);

      return { rows, reload: load };
    }

    // ------------------------------------------------------------ CSS

    const CSS = `
.se-wrap{display:flex;flex-direction:column;height:100%;min-height:0;background:var(--dsw-alias-bg-base,#fbfaf7)}
.se-bar{flex:none;display:flex;align-items:center;gap:8px;height:34px;padding:0 10px;
  border-bottom:1px solid var(--dsw-alias-border-subtle,rgba(0,0,0,.07));
  font-size:12px;color:var(--dsw-alias-label-secondary,#5b5f66)}
.se-name{flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;
  color:var(--dsw-alias-label-primary,#272623);font-weight:600}
.se-stamp{flex:none;color:var(--dsw-alias-label-tertiary,#8a8578);font-variant-numeric:tabular-nums}
.se-note{flex:none;max-width:120px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;
  font-size:11px;color:var(--dsw-alias-label-tertiary,#8a8578)}
.se-btn{flex:none;display:inline-flex;align-items:center;height:22px;padding:0 9px;
  border:0;border-radius:999px;background:transparent;color:inherit;font:inherit;font-size:11px;
  line-height:1;cursor:pointer;transition:background .14s ease,color .14s ease}
.se-btn:hover{background:var(--dsw-alias-interactive-bg-hover,rgba(29,108,193,.10));
  color:var(--dsw-alias-label-primary,#272623)}
.se-btn:active{background:var(--dsw-alias-interactive-bg-active,rgba(29,108,193,.16))}
.se-btn:focus-visible{outline:2px solid var(--dsw-alias-border-focus,#1d6cc1);outline-offset:1px}
.se-btn.is-on{background:var(--dsw-alias-interactive-bg-active,rgba(29,108,193,.16));
  color:var(--dsw-alias-label-accent,#1d6cc1)}
.se-btn:disabled{color:var(--dsw-alias-label-tertiary,#8a8578);cursor:default;background:transparent}
.se-body{position:relative;flex:1;min-height:0;background:var(--dsw-alias-bg-sunken,#f4f1ea)}
.se-body iframe{position:absolute;inset:0;width:100%;height:100%;border:0;background:transparent}
.se-empty{display:flex;flex-direction:column;align-items:center;justify-content:center;gap:6px;
  height:100%;padding:24px;text-align:center;color:var(--dsw-alias-label-tertiary,#8a8578);
  font-size:12px;line-height:1.6}
.se-empty b{color:var(--dsw-alias-label-secondary,#5b5f66);font-size:13px;font-weight:600}
.se-hist{flex:none;display:flex;align-items:center;gap:6px;padding:6px 8px;overflow-x:auto;
  border-top:1px solid var(--dsw-alias-border-subtle,rgba(0,0,0,.07));
  background:var(--dsw-alias-bg-base,#fbfaf7)}
.se-hist::-webkit-scrollbar{height:5px}
.se-hist::-webkit-scrollbar-thumb{background:rgba(0,0,0,.14);border-radius:3px}
.se-hist-label{flex:none;font-size:10px;color:var(--dsw-alias-label-tertiary,#8a8578);
  letter-spacing:.4px}
.se-chip{flex:none;display:inline-flex;align-items:center;gap:4px;max-width:150px;height:22px;
  padding:0 8px;border:0;border-radius:999px;background:var(--dsw-alias-bg-sunken,#f0ece3);
  color:var(--dsw-alias-label-secondary,#5b5f66);font:inherit;font-size:11px;line-height:1;
  cursor:pointer;transition:background .14s ease,color .14s ease}
.se-chip:hover{background:var(--dsw-alias-interactive-bg-hover,rgba(29,108,193,.12));
  color:var(--dsw-alias-label-primary,#272623)}
.se-chip.is-on{background:var(--dsw-alias-interactive-bg-active,rgba(29,108,193,.18));
  color:var(--dsw-alias-label-accent,#1d6cc1);font-weight:600}
.se-chip-t{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.se-chip-n{flex:none;font-size:9px;padding:0 3px;border-radius:3px;
  background:var(--dsw-alias-bg-danger,#d7263d);color:#fff;line-height:1.5}
.se-title{display:contents}
`;

    // ------------------------------------------------------------ 组件

    function Empty(props) {
      return h('div', { className: 'se-empty' },
        h('b', null, props.title),
        props.hint ? h('span', null, props.hint) : null);
    }

    function ExplainTab(props) {
      const sessionId = props && props.sessionId;
      const study = useStudyGroup(sessionId);
      const { status, latest, error, reload } = useLatest();
      const [pinned, setPinnedState] = useState(PINNED);
      const [selected, setSelectedState] = useState(SELECTED);
      const [askNote, setAskNote] = useState('');
      // 追加讲解后要重载 iframe 并从卡住那一步接着放。src 里带变化的查询串才会重载。
      // 初值取自模块级 openSignal：事件可能早于组件挂载（右栏刚被展开时）。
      const [jump, setJump] = useState({ id: openSignal.id, from: openSignal.from, seq: openSignal.seq });
      const { rows, reload: reloadHistory } = useHistory(latest && latest.id);

      // 宿主那边追加完会 fireOpen，这里收到就切到那张卡、从第 from 步起播。
      useEffect(() => {
        const onOpen = () => {
          const id = openSignal.id;
          if (id) {
            SELECTED = id;
            setSelectedState(id);
            if (PINNED) { PINNED = false; setPinnedState(false); }
          }
          setJump({ id, from: openSignal.from || 0, seq: openSignal.seq });
        };
        openListeners.add(onOpen);
        return () => { openListeners.delete(onOpen); };
      }, []);

      // 卡里的「提问」按 postMessage 上来，这里转成一条用户消息发进会话。
      // 只认自家 type，别的消息一概不理。
      useEffect(() => {
        const onMessage = (event) => {
          const data = event && event.data;
          if (!data || data.type !== ASK_TYPE) return;
          const text = askText(data.value);
          if (text === '') return;
          if (sessionId === undefined || sessionId === '') {
            setAskNote(t('askFailed'));
            return;
          }
          Promise.resolve()
            .then(() => runtime.send(sessionId, text))
            .then(() => setAskNote(t('askSent')))
            .catch(() => setAskNote(t('askFailed')));
        };
        if (typeof window.addEventListener !== 'function') return undefined;
        window.addEventListener('message', onMessage);
        return () => {
          if (typeof window.removeEventListener === 'function') {
            window.removeEventListener('message', onMessage);
          }
        };
      }, [sessionId]);

      // 主区域看哪张：手动选中的优先；没选就跟随最新；钉住时锁在已显示的那张。
      const shown = (() => {
        if (selected) {
          const hit = rows.find((r) => r.id === selected);
          if (hit) return hit;
          if (latest && latest.id === selected) return latest;
        }
        if (pinned && latest) return latest;
        return latest;
      })();

      const pick = (card) => {
        SELECTED = card.id;
        setSelectedState(card.id);
        if (PINNED) { PINNED = false; setPinnedState(false); }
      };

      const togglePin = () => {
        const next = !pinned;
        PINNED = next;
        setPinnedState(next);
        if (next) { SELECTED = null; setSelectedState(null); }
      };

      const refreshAll = () => { reload(); reloadHistory(); };

      const items = [];
      if (latest) items.push(latest);
      for (const row of rows) {
        if (!items.some((x) => x.id === row.id)) items.push(row);
      }
      const strip = items.slice(0, HIST_MAX);

      let body;
      if (study === false) {
        // 不在学习胶囊里：整块换成一个说明，不留任何入口。
        body = h(Empty, { title: t('notStudy'), hint: t('notStudyHint') });
      } else if (!shown) {
        if (status === 'loading') body = h(Empty, { title: t('loading') });
        else if (status === 'failed') body = h(Empty, { title: t('failed'), hint: error || undefined });
        else body = h(Empty, { title: t('empty'), hint: t('emptyHint') });
      } else {
        // 追加过讲解就从第 from 步起播；查询串带 seq，保证同一个 id 也会重新载入。
        const from = jump.id === shown.id && jump.from > 0 ? jump.from : 0;
        const src = from > 0
          ? `${shown.url}?t=${jump.seq}#from=${from}`
          : shown.url;
        body = h('div', { className: 'se-body' },
          h('iframe', {
            key: `${shown.id}:${from > 0 ? jump.seq : 0}`,
            src,
            title: shown.title || t('tab'),
            sandbox: 'allow-scripts allow-same-origin allow-popups allow-modals',
          }));
      }

      const stripView = strip.length === 0 ? null : h('div', { className: 'se-hist' },
        h('span', { className: 'se-hist-label' }, t('histTitle')),
        strip.map((card) => {
          const fresh = pinned && latest && shown && card.id === latest.id && latest.id !== shown.id;
          const on = shown && card.id === shown.id;
          return h('button', {
            key: card.id,
            type: 'button',
            className: 'se-chip' + (on ? ' is-on' : ''),
            title: `${card.title || card.id}  ${(card.mtime || '').slice(11, 16)}`,
            onClick: () => pick(card),
          },
          fresh ? h('span', { className: 'se-chip-n' }, t('newBadge')) : null,
          h('span', { className: 'se-chip-t' }, card.title || card.id.slice(0, 8)));
        }));

      return h('div', { className: 'se-wrap' },
        h('div', { className: 'se-bar' },
          h('span', { className: 'se-name' }, (shown && shown.title) || t('tab')),
          shown && shown.mtime
            ? h('span', { className: 'se-stamp' }, shown.mtime.slice(11, 16))
            : null,
          h('button', {
            className: 'se-btn' + (pinned ? ' is-on' : ''),
            type: 'button',
            title: pinned ? t('unpinTip') : t('pinTip'),
            disabled: !shown,
            onClick: togglePin,
          }, pinned ? t('pinned') : t('pin')),
          h('button', {
            className: 'se-btn',
            type: 'button',
            onClick: refreshAll,
          }, t('refresh')),
          askNote ? h('span', { className: 'se-note' }, askNote) : null),
        body,
        stripView);
    }

    function ExplainTitle() {
      return h('span', { className: 'se-title' }, h('span', null, t('tab')));
    }

    // ------------------------------------------------------------ apply

    return {
      // 手写 bundle 必须自己声明要用的服务，否则 ctx.slots / ctx.locale 会抛
      // 「cannot get property "X" without inject」，entry 停在 loading。
      inject: ['slots', 'locale', 'sessions'],
      apply(ctx) {
        // 卡里「提问」的消息要靠它转发进会话。
        try { runtime.send = makeSender(ctx); } catch { runtime.send = null; }

        try {
          ctx.effect(() => ctx.locale.register(NS, { zh: MESSAGES.zh, en: MESSAGES.en }), 'study-explain-locale');
        } catch { /* locale 服务缺席不影响渲染，MESSAGES 自带兜底 */ }

        ctx.effect(() => {
          const head = document.head || document.body;
          const tag = document.createElement('style');
          tag.dataset.plugin = '@dsh-study-kit/study-explain';
          tag.textContent = CSS;
          head.appendChild(tag);
          return () => {
            if (tag.parentNode) tag.parentNode.removeChild(tag);
            else tag.remove();
          };
        }, 'study-explain-style');

        try {
          ctx.slots.inject('sidebar.right.pane.tab', () => ctx.slots.register({
            name: 'sidebar.right.pane.tab',
            key: KIND,
            inject: (sessionId) => ({ sessionId }),
          }, ExplainTab));
          ctx.slots.inject('sidebar.right.pane.tab.title', () => ctx.slots.register({
            name: 'sidebar.right.pane.tab.title',
            key: KIND,
            inject: (sessionId) => ({ sessionId }),
          }, ExplainTitle));
        } catch { /* slot 不可用时右栏空着，不影响其它功能 */ }

        // tab type 必须先注册，否则 openTab 找不到 kind。服务由
        // dsh-client-ui-sidebar-right 提供；用有界轮询而不是 ctx.inject，
        // 理由与 study-visual 相同：apply 里 await 会让 fiber 停在 loading。
        {
          let tries = 0;
          let disposeType = null;
          const stop = () => { clearInterval(timer); };
          const timer = setInterval(() => {
            if (disposeType !== null) { stop(); return; }
            let tabs = null;
            try {
              tabs = typeof ctx.get === 'function' ? ctx.get('sidebarRightTabs') : null;
            } catch { tabs = null; }
            if (tabs !== null && tabs !== undefined && typeof tabs.register === 'function') {
              try {
                disposeType = tabs.register({
                  id: KIND,
                  kind: KIND,
                  keepMounted: true,
                  priority: 'extension',
                  title: () => t('tab'),
                  guide: [{ id: KIND, order: 91, title: () => t('tab') }],
                });
              } catch { disposeType = null; }
              stop();
              return;
            }
            if (++tries >= 80) stop();
          }, 250);
          if (timer && typeof timer.unref === 'function') timer.unref();
          ctx.effect(() => () => {
            stop();
            if (disposeType !== null) { try { disposeType(); } catch { /* 已移除 */ } }
          }, 'study-explain-tab-type');
        }

        // 讲题是「用户要求才开」的模式：构建成功时宿主会写一个 open 请求，
        // 这里看到新请求才去把右栏 tab 打开，然后告诉宿主已经消费掉。
        // 平时不打开、不抢注意力。
        {
          let lastOpened = '';
          let stopped = false;

          // 真去开右栏。和 study-visual 的头部按钮同一套：先展开右栏，再开 tab。
          const openNow = (open, key) => {
            try {
              if (ctx.layout && typeof ctx.layout.openRightbar === 'function') {
                ctx.layout.openRightbar(true, false);
              }
            } catch { /* layout 不可用时只开 tab */ }
            let controller = null;
            try {
              controller = typeof ctx.get === 'function' ? ctx.get('sidebarRight') : null;
            } catch { controller = null; }
            if (!controller || typeof controller.openTab !== 'function') return undefined;
            try {
              controller.openTab(KIND, { params: {} });
            } catch {
              // 侧栏还没挂载（require() 会抛）就留着重试，别把请求吃掉。
              return undefined;
            }
            lastOpened = key;
            // 卡已打开，把「从第几步接着放」告诉卡所在的组件。
            fireOpen(open.id, Number(open.from) || 0);
            return fetch(`${API}/state`, {
              method: 'POST',
              credentials: 'same-origin',
              headers: { 'content-type': 'application/json' },
              body: JSON.stringify({ consumed: true }),
            });
          };

          const tick = () => {
            if (stopped || document.hidden) return;
            fetch(`${API}/state`, { credentials: 'same-origin', cache: 'no-store' })
              .then((res) => res.json())
              .then((body) => {
                const open = body && body.ok === true && body.state && body.state.open;
                if (!open || !open.id) return undefined;
                // 追加讲解时 id 不变、只有 from 变，所以去重键要带上 from。
                const key = `${open.id}:${Number(open.from) || 0}`;
                if (key === lastOpened) return undefined;
                // 只对学习胶囊里的会话开右栏。判不出当前会话时宁可不弹，
                // 免得在工程会话里凭空多出一个讲题面板。
                const sid = currentSessionId(ctx);
                if (sid === '') return undefined;
                return fetchGroups().then((groups) => {
                  if (groups[sid] !== 'study') {
                    // 不是学习会话：把请求标记成已处理，别一直攒着。
                    lastOpened = key;
                    return undefined;
                  }
                  return openNow(open, key);
                });
              })
              .catch(() => { /* 宿主没起来就算了，下一轮再试 */ });
          };
          // 用全局 setInterval 而不是 window.setInterval：SSR 测试环境里只有裸的全局函数。
          const timer = setInterval(tick, 2000);
          const onVisible = () => tick();
          // SSR 的假 document 没有 addEventListener，缺了就不挂可见性回调，轮询照跑。
          if (typeof document.addEventListener === 'function') {
            document.addEventListener('visibilitychange', onVisible);
          }
          ctx.effect(() => () => {
            stopped = true;
            clearInterval(timer);
            if (typeof document.removeEventListener === 'function') {
              document.removeEventListener('visibilitychange', onVisible);
            }
          }, 'study-explain-open-request');
        }

        // 显式返回 undefined：返回 thenable（ctx 本身也是）会让 fiber 永远停在 loading。
        return undefined;
      },
    };
  },
});
