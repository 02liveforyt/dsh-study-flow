window.__ModuleLoader__.load({
  id: '@dsh-study-kit/study-view',
  factory(require) {
    const React = require('react');
    const h = React.createElement;
    const { useEffect, useState } = React;

    const NS = '@dsh-study-kit/study-view';
    // 槽位由 conversation.session entry 声明（list + scope:session），插件只能 register。
    const SLOT = 'conversation.view';
    const VIEW_ID = 'study-view';
    const FOCUS_DEMO = 'focus-demo';

    // ------------------------------------------------------------ i18n
    // 与 locale/{zh,en}.json 的扁平键逐字一致，测试会比对两边防漂移。
    const MESSAGES = {
      zh: {
        view: '学习视图',
        current: '当前视图',
        focus: '本次定位',
        none: '（无）',
        toChat: '回聊天',
        toSelf: '切回本视图',
        pending: '收到一次带 focus 的切换请求',
        hint: '标签点按走 selectView；带 focus 的跳转走 openView(view, focus)，消费后由 completeViewRequest 清空。',
      },
      en: {
        view: 'Study view',
        current: 'Current view',
        focus: 'Focus',
        none: '(none)',
        toChat: 'Back to chat',
        toSelf: 'Switch here with focus',
        pending: 'A focus request for this view was consumed',
        hint: 'A tab press goes through selectView; openView(view, focus) carries a focus and is cleared by completeViewRequest once consumed.',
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

    function tLocal(key) {
      const table = MESSAGES[lang()] || MESSAGES.zh;
      const out = table[key];
      return out == null ? key : out;
    }

    // ------------------------------------------------------------ viewRequest
    // ownerProps 里的 viewRequest 形如 { view, focus } | null。只有 view 指向本视图
    // 才算「这一格要消费的请求」；离开聊天时 setView 不带 focus，所以 null 是常态。
    function isOurs(viewRequest) {
      return !!viewRequest && viewRequest.view === VIEW_ID;
    }

    function readFocus(viewRequest) {
      if (!isOurs(viewRequest)) return '';
      return typeof viewRequest.focus === 'string' ? viewRequest.focus : '';
    }

    // 消费请求：清 store 里的 viewRequest，并把 focus 交回给调用方。
    // 之所以先读再清，是因为清空会触发一次重渲染，viewRequest 立刻变 null。
    function consumeViewRequest(viewRequest, completeViewRequest) {
      if (!isOurs(viewRequest)) return '';
      const focus = readFocus(viewRequest);
      if (typeof completeViewRequest === 'function') completeViewRequest();
      return focus;
    }

    // ------------------------------------------------------------ component
    // 纯函数组件：只用 ownerProps（useConversation / openView / viewRequest /
    // completeViewRequest / t），不碰任何宿主内部对象。
    function StudyView(props) {
      const p = props || {};
      const t = typeof p.t === 'function' ? p.t : tLocal;
      const readStore = typeof p.useConversation === 'function' ? p.useConversation : null;
      const view = readStore ? readStore((s) => (s ? s.view : null)) : null;

      // focus 要落一格本地 state：completeViewRequest() 之后 props 立刻变 null，
      // 只用 props 算的话「显示 focus」这一帧看不到。
      const [seenFocus, setSeenFocus] = useState('');
      const pendingFocus = readFocus(p.viewRequest);

      useEffect(() => {
        const focus = consumeViewRequest(p.viewRequest, p.completeViewRequest);
        if (focus) setSeenFocus(focus);
        // p.viewRequest / p.completeViewRequest 的身份由 store 决定，变化即重新消费。
      }, [p.viewRequest, p.completeViewRequest]);

      const focus = pendingFocus || seenFocus;

      const openView = typeof p.openView === 'function' ? p.openView : null;
      const go = (nextView, focusToken) => {
        if (!openView) return;
        if (focusToken === undefined) openView(nextView);
        else openView(nextView, focusToken);
      };

      return h(
        'section',
        { className: 'dsv-root', 'data-plugin': NS, 'data-field': 'root' },
        h(
          'header',
          { className: 'dsv-head' },
          h('h2', { className: 'dsv-title' }, t('view')),
          h('code', { className: 'dsv-id' }, VIEW_ID),
        ),
        h(
          'dl',
          { className: 'dsv-facts' },
          h('dt', null, t('current')),
          h('dd', null, h('code', { 'data-field': 'view' }, view || t('none'))),
          h('dt', null, t('focus')),
          h('dd', null, h('code', { 'data-field': 'focus' }, focus || t('none'))),
        ),
        pendingFocus
          ? h('p', { className: 'dsv-pending', 'data-field': 'pending' }, t('pending'))
          : null,
        h(
          'div',
          { className: 'dsv-actions' },
          h(
            'button',
            {
              type: 'button',
              className: 'dsv-btn',
              'data-action': 'chat',
              onClick: () => go('chat'),
            },
            t('toChat'),
          ),
          h(
            'button',
            {
              type: 'button',
              className: 'dsv-btn dsv-btn-primary',
              'data-action': 'self',
              onClick: () => go(VIEW_ID, FOCUS_DEMO),
            },
            t('toSelf'),
          ),
        ),
        h('p', { className: 'dsv-hint' }, t('hint')),
      );
    }

    // ------------------------------------------------------------ css
    // 颜色/背景/边框 token 全部取自 dsh-client-ui-theme 的 design-platform.css，
    // 暗色由 body[data-ds-dark-theme] 换值，这里不写死任何色值。
    // 字号与圆角在该 token 表里没有定义（--dsw-font-xs-13 是复合 font 值，
    // 塞进 font-size 会被丢弃），所以这两项按 token 的数值写死像素。
    // 每条规则都挂在 .dsv-root[data-plugin] 下，样式不会漏到别的视图。
    const P = '.dsv-root[data-plugin]';
    const CSS = [
      `${P}{display:flex;flex-direction:column;gap:14px;box-sizing:border-box;`,
      'width:100%;max-width:720px;margin:0 auto;padding:18px 16px;',
      'font-family:inherit;color:var(--dsw-alias-label-primary);}',
      `${P} .dsv-head{display:flex;align-items:baseline;gap:10px;}`,
      `${P} .dsv-title{margin:0;font-size:15px;line-height:22px;font-weight:600;`,
      'color:var(--dsw-alias-label-primary);}',
      `${P} .dsv-id{font-size:12px;line-height:18px;color:var(--dsw-alias-label-tertiary);`,
      'border:1px solid var(--dsw-alias-border-l2);border-radius:6px;padding:1px 6px;',
      'background:var(--dsw-alias-bg-layer-2);}',
      `${P} .dsv-facts{display:grid;grid-template-columns:max-content 1fr;gap:6px 14px;`,
      'margin:0;padding:12px 14px;border:1px solid var(--dsw-alias-border-l1);',
      'border-radius:10px;background:var(--dsw-alias-bg-layer-1);}',
      `${P} .dsv-facts dt{margin:0;font-size:13px;line-height:20px;`,
      'color:var(--dsw-alias-label-tertiary);}',
      `${P} .dsv-facts dd{margin:0;font-size:13px;line-height:20px;`,
      'color:var(--dsw-alias-label-primary);min-width:0;overflow-wrap:anywhere;}',
      `${P} .dsv-pending{margin:0;padding:8px 12px;font-size:12px;line-height:18px;`,
      'color:var(--dsw-alias-label-secondary);border-radius:6px;',
      'background:var(--dsw-alias-bg-layer-2);}',
      `${P} .dsv-actions{display:flex;flex-wrap:wrap;gap:8px;}`,
      `${P} .dsv-btn{padding:6px 14px;font-size:13px;line-height:20px;font-family:inherit;`,
      'cursor:pointer;color:var(--dsw-alias-label-primary);',
      'background:var(--dsw-alias-bg-layer-2);border:1px solid var(--dsw-alias-border-l2);',
      'border-radius:8px;}',
      `${P} .dsv-btn:hover{background:var(--dsw-alias-interactive-bg-hover);}`,
      `${P} .dsv-btn-primary{color:var(--dsw-alias-label-primary-foreground);`,
      'background:var(--dsw-alias-button-primary-fill);border-color:transparent;}',
      `${P} .dsv-btn-primary:hover{background:var(--dsw-alias-button-primary-hover);}`,
      `${P} .dsv-hint{margin:0;font-size:12px;line-height:1.6;`,
      'color:var(--dsw-alias-label-tertiary);}',
    ].join('');

    // ------------------------------------------------------------ apply
    return {
      // 手写 bundle 必须显式声明要用的服务；不写这行，ctx.slots / ctx.locale
      // 都会抛 cannot get property "... " without inject，entry 还会卡在 loading。
      inject: ['slots', 'locale'],
      apply(ctx) {
        try {
          ctx.effect(
            () => ctx.locale.register(NS, { zh: MESSAGES.zh, en: MESSAGES.en }),
            'study-view-locale',
          );
        } catch { /* 拿不到 locale 就用本地表 */ }

        ctx.effect(() => {
          const head = document.head || document.body;
          const tag = document.createElement('style');
          tag.dataset.plugin = NS;
          tag.textContent = CSS;
          head.appendChild(tag);
          return () => {
            if (tag.parentNode) tag.parentNode.removeChild(tag);
            else tag.remove();
          };
        }, 'study-view-style');

        // 只 register，不声明槽位。字段只用契约里合法的四个：id / order / label / locale。
        ctx.slots.inject(SLOT, () => ctx.slots.register({
          name: SLOT,
          id: VIEW_ID,
          order: 100,
          locale: NS,
          label: () => tLocal('view'),
        }, StudyView));

        return undefined;
      },
    };
  },
});
