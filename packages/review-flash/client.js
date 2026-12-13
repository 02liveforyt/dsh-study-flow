window.__ModuleLoader__.load({
  id: '@dsh-study-kit/review-flash',
  factory(require) {
    const React = require('react');
    const h = React.createElement;
    const { useState, useEffect, useMemo, useRef } = React;

    const NS = 'dsh-review-flash';
    const API = '/api/dsh-review-flash';

    const LANG = (typeof navigator !== 'undefined' && /^zh/i.test(navigator.language || '')) ? 'zh' : 'en';
    const MESSAGES = {
      zh: {
        title: '趁它想，翻一张',
        prev: '上一条',
        next: '下一条',
        all: '全部',
        pick: '跳到某一条',
        search: '搜内容…',
        empty: '没读到易错点文件',
        noSubject: '这门课还没收易错点',
        noMatch: '没搜到',
        loading: '翻本子中…',
        counter: (i, n) => i + ' / ' + n,
      },
      en: {
        title: 'While it thinks',
        prev: 'Prev',
        next: 'Next',
        all: 'All',
        pick: 'Jump to an entry',
        search: 'Search…',
        empty: 'No mistake files found',
        noSubject: 'No notes for this subject yet',
        noMatch: 'Nothing matched',
        loading: 'Loading…',
        counter: (i, n) => i + ' / ' + n,
      },
    };
    const T = MESSAGES[LANG];
    const tt = (key, ...args) => {
      const v = T[key];
      return typeof v === 'function' ? v(...args) : (v === undefined ? key : v);
    };

    const SUBJECT_COLORS = {
      '数学': '#4176e6', '物理': '#8b5cf6', '化学': '#22c55e', '生物': '#e07a3c',
      '英语': '#d14b8f', '语文': '#0ea5a4',
    };

    // ── LaTeX 转可读文本 ─────────────────────────────────────────────
    // 易错点里 475 处 \mathrm、大量 ^{} _{} 和化学符号。闪卡不需要排版引擎，
    // 把这些命令折成 Unicode 就够读；折不了的保留原文不丢信息。
    const SYMBOLS = {
      Delta: 'Δ', delta: 'δ', theta: 'θ', alpha: 'α', beta: 'β', gamma: 'γ',
      pi: 'π', rho: 'ρ', eta: 'η', lambda: 'λ', mu: 'μ', nu: 'ν', omega: 'ω',
      Omega: 'Ω', Phi: 'Φ', phi: 'φ', sigma: 'σ', tau: 'τ', epsilon: 'ε',
      angle: '∠', triangle: '△', perp: '⊥', parallel: '∥',
      cdot: '·', times: '×', div: '÷', pm: '±', mp: '∓',
      to: '→', rightarrow: '→', leftarrow: '←', Rightarrow: '⇒', Leftarrow: '⇐',
      rightleftharpoons: '⇌', uparrow: '↑', downarrow: '↓', nearrow: '↗', searrow: '↘',
      le: '≤', leq: '≤', ge: '≥', geq: '≥', geqslant: '≥', leqslant: '≤',
      ne: '≠', neq: '≠', approx: '≈', sim: '∼', simeq: '≃', equiv: '≡', propto: '∝',
      cap: '∩', cup: '∪', in: '∈', notin: '∉', subseteq: '⊆', subset: '⊂',
      emptyset: '∅', varnothing: '∅', therefore: '∴', because: '∵',
      ll: '≪', gg: '≫', ldots: '…', cdots: '⋯', dots: '…', circ: '°', degree: '°',
      infty: '∞', prime: '′', '%': '%', '&': '&', '#': '#', _: '_',
      lg: 'lg', ln: 'ln', log: 'log', sin: 'sin', cos: 'cos', tan: 'tan',
      lim: 'lim', max: 'max', min: 'min', exp: 'exp',
      lvert: '|', rvert: '|', vert: '|', mid: '|', '|': '‖',
      langle: '⟨', rangle: '⟩', '{': '{', '}': '}',
    };
    const SUPER = {
      '0': '⁰', '1': '¹', '2': '²', '3': '³', '4': '⁴', '5': '⁵', '6': '⁶', '7': '⁷',
      '8': '⁸', '9': '⁹', '+': '⁺', '-': '⁻', '−': '⁻', '=': '⁼', '(': '⁽', ')': '⁾',
      n: 'ⁿ', i: 'ⁱ', x: 'ˣ', a: 'ᵃ', b: 'ᵇ', c: 'ᶜ', k: 'ᵏ', m: 'ᵐ', '°': '°',
    };
    const SUB = {
      '0': '₀', '1': '₁', '2': '₂', '3': '₃', '4': '₄', '5': '₅', '6': '₆', '7': '₇',
      '8': '₈', '9': '₉', '+': '₊', '-': '₋', '=': '₌', '(': '₍', ')': '₎',
      n: 'ₙ', i: 'ᵢ', x: 'ₓ', a: 'ₐ', e: 'ₑ', o: 'ₒ', s: 'ₛ', t: 'ₜ', k: 'ₖ', m: 'ₘ',
    };

    function readGroup(src, i) {
      // src[i] === '{'，返回 [组内容, 右括号之后的下标]
      let depth = 0;
      for (let k = i; k < src.length; k += 1) {
        if (src[k] === '{') depth += 1;
        else if (src[k] === '}') {
          depth -= 1;
          if (depth === 0) return [src.slice(i + 1, k), k + 1];
        }
      }
      return [src.slice(i + 1), src.length];
    }

    function mapScript(text, table, mark) {
      let out = '';
      for (const ch of text) {
        if (table[ch] !== undefined) out += table[ch];
        else if (ch === ' ') out += '';
        else out += mark + ch;
      }
      return out;
    }

    function texToText(input) {
      const src = String(input || '');
      let out = '';
      let i = 0;
      while (i < src.length) {
        const ch = src[i];
        if (ch === '\\') {
          const rest = src.slice(i + 1);
          const word = /^[a-zA-Z]+/.exec(rest);
          if (word) {
            const name = word[0];
            let j = i + 1 + name.length;
            if (name === 'frac' || name === 'dfrac' || name === 'tfrac' || name === 'cfrac') {
              if (src[j] === '{') {
                const [a, j1] = readGroup(src, j);
                if (src[j1] === '{') {
                  const [b, j2] = readGroup(src, j1);
                  out += '(' + texToText(a) + ')/(' + texToText(b) + ')';
                  i = j2;
                  continue;
                }
                out += texToText(a);
                i = j1;
                continue;
              }
              i = j;
              continue;
            }
            if (name === 'sqrt') {
              let k = j;
              let deg = '';
              if (src[k] === '[') {
                const close = src.indexOf(']', k);
                if (close > 0) { deg = src.slice(k + 1, close); k = close + 1; }
              }
              if (src[k] === '{') {
                const [a, j2] = readGroup(src, k);
                out += (deg ? mapScript(deg, SUPER, '^') : '') + '√(' + texToText(a) + ')';
                i = j2;
                continue;
              }
              out += '√';
              i = k;
              continue;
            }
            if (/^(mathrm|text|mathbf|mathit|mathbb|mathsf|operatorname|mbox)$/.test(name)) {
              if (src[j] === '{') {
                const [a, j1] = readGroup(src, j);
                out += texToText(a);
                i = j1;
                continue;
              }
              i = j;
              continue;
            }
            if (/^(big|Big|bigg|Bigg|left|right|displaystyle|textstyle)$/.test(name)) {
              i = j;
              continue;
            }
            if (name === 'quad' || name === 'qquad') { out += ' '; i = j; continue; }
            if (SYMBOLS[name] !== undefined) { out += SYMBOLS[name]; i = j; continue; }
            i = j;
            continue;
          }
          const sym = src[i + 1];
          if (sym === ',' || sym === ';' || sym === ':' || sym === '!' || sym === ' ') { out += sym === ' ' ? ' ' : ''; i += 2; continue; }
          if (sym === '\\') { out += ' '; i += 2; continue; }
          if (sym === '{' || sym === '}') { i += 2; continue; }
          if (sym !== undefined) { out += sym; i += 2; continue; }
          i += 1;
          continue;
        }
        if (ch === '^' || ch === '_') {
          const table = ch === '^' ? SUPER : SUB;
          const mark = ch === '^' ? '^' : '_';
          if (src[i + 1] === '{') {
            const [a, j1] = readGroup(src, i + 1);
            out += mapScript(texToText(a), table, mark);
            i = j1;
            continue;
          }
          const one = src[i + 1];
          if (one !== undefined) {
            out += table[one] !== undefined ? table[one] : mark + one;
            i += 2;
            continue;
          }
          i += 1;
          continue;
        }
        if (ch === '{' || ch === '}') { i += 1; continue; }
        if (ch === '$') { i += 1; continue; }
        out += ch;
        i += 1;
      }
      return out.replace(/\s{2,}/g, ' ').trim();
    }

    // ── 数据：一次拉全量，模块级缓存，多会话共享 ─────────────────────
    const store = { status: 'idle', items: [], error: '', listeners: new Set() };
    let inflight = null;

    function emit() { for (const fn of store.listeners) fn(); }

    function load() {
      if (inflight) return inflight;
      store.status = 'loading';
      emit();
      inflight = fetch(API + '/list', { headers: { accept: 'application/json' } })
        .then((r) => r.json())
        .then((data) => {
          store.items = Array.isArray(data && data.items) ? data.items : [];
          store.status = store.items.length ? 'ready' : 'empty';
          store.error = data && data.error ? String(data.error) : '';
        })
        .catch((error) => {
          store.status = 'error';
          store.error = String(error && error.message ? error.message : error);
        })
        .then(() => { inflight = null; emit(); });
      return inflight;
    }

    function useStore() {
      const [, force] = useState(0);
      useEffect(() => {
        const fn = () => force((n) => n + 1);
        store.listeners.add(fn);
        if (store.status === 'idle') load();
        return () => { store.listeners.delete(fn); };
      }, []);
      return store;
    }

    // ── 闪卡本体 ─────────────────────────────────────────────────────
    const SUBJECT_KEY = 'dsh-review-flash:subject';
    const SUBJECT_ORDER = ['化学', '生物', '物理', '数学', '英语', '语文'];

    function readSubject() {
      try { return localStorage.getItem(SUBJECT_KEY) || 'all'; } catch (err) { return 'all'; }
    }
    function writeSubject(v) {
      try { localStorage.setItem(SUBJECT_KEY, v); } catch (err) { /* 隐私模式忽略 */ }
    }

    function FlashCard(props) {
      const { useSession } = props;
      const running = useSession ? useSession((s) => !!(s && s.running)) : false;
      const data = useStore();
      const [subject, setSubject] = useState(readSubject);
      const [index, setIndex] = useState(-1);
      const [picking, setPicking] = useState(false);
      const [query, setQuery] = useState('');
      const wasRunning = useRef(false);
      const listRef = useRef(null);
      const inputRef = useRef(null);

      const subjects = useMemo(() => {
        const seen = new Set();
        for (const it of data.items) if (it.subject) seen.add(it.subject);
        return SUBJECT_ORDER.filter((s) => seen.has(s))
          .concat([...seen].filter((s) => SUBJECT_ORDER.indexOf(s) < 0).sort());
      }, [data.items]);

      const pool = useMemo(
        () => (subject === 'all' ? data.items : data.items.filter((it) => it.subject === subject)),
        [data.items, subject],
      );

      // 搜索只在打开选择器时算，避免每次思考都全量过滤 508 条。
      const hits = useMemo(() => {
        if (!picking) return [];
        const q = query.trim().toLowerCase();
        const base = pool.map((it, i) => ({ it, i }));
        if (!q) return base;
        return base.filter(({ it }) => {
          const hay = (it.subject + ' ' + (it.chapter || '') + ' ' + (it.section || '') + ' ' + (it.kind || '') + ' ' + (it.lines ? it.lines.join(' ') : it.text)).toLowerCase();
          return hay.indexOf(q) >= 0;
        });
      }, [picking, query, pool]);

      // 每次从「没在跑」变成「在跑」重新抽一张，同一次思考里不跳。
      useEffect(() => {
        if (running && !wasRunning.current && pool.length) {
          setIndex(Math.floor(Math.random() * pool.length));
        }
        if (!running) { setIndex(-1); setPicking(false); setQuery(''); }
        wasRunning.current = running;
      }, [running, pool.length]);

      // 打开选择器时聚焦搜索框，并把当前条滚进视野。
      useEffect(() => {
        if (!picking) return;
        if (inputRef.current && inputRef.current.focus) inputRef.current.focus();
        const node = listRef.current && listRef.current.querySelector ? listRef.current.querySelector('.is-current') : null;
        if (node && node.scrollIntoView) node.scrollIntoView({ block: 'center' });
      }, [picking]);

      // 换学科：立刻在新区间里抽一张，不用等下次思考。
      const pick = (next) => {
        setSubject(next);
        writeSubject(next);
        setQuery('');
        const list = next === 'all' ? data.items : data.items.filter((it) => it.subject === next);
        setIndex(list.length ? Math.floor(Math.random() * list.length) : -1);
      };

      if (!running) return null;
      if (data.status === 'loading' || data.status === 'idle') {
        return h('div', { className: 'rf-card is-loading' }, h('span', { className: 'rf-hint' }, tt('loading')));
      }
      if (!data.items.length) {
        return h('div', { className: 'rf-card is-loading' }, h('span', { className: 'rf-hint' }, tt('empty')));
      }

      const tags = subjects.length > 1
        ? h('div', { className: 'rf-tags' },
          h('button', {
            type: 'button',
            className: 'rf-tag' + (subject === 'all' ? ' is-on' : ''),
            onClick: () => pick('all'),
          }, tt('all')),
          subjects.map((s) => h('button', {
            key: s,
            type: 'button',
            className: 'rf-tag' + (subject === s ? ' is-on' : ''),
            style: { '--rf-tag': SUBJECT_COLORS[s] || '#6366f1' },
            onClick: () => pick(s),
          }, s)))
        : null;

      if (!pool.length) {
        return h('div', { className: 'rf-card', style: { '--rf-accent': SUBJECT_COLORS[subject] || '#6366f1' } },
          h('div', { className: 'rf-body' }, h('div', { className: 'rf-line is-first' }, tt('noSubject'))),
          tags ? h('div', { className: 'rf-foot' }, tags) : null);
      }

      const at = index < 0 ? 0 : index % pool.length;
      const item = pool[at];
      const color = SUBJECT_COLORS[item.subject] || '#6366f1';
      const step = (delta) => setIndex((cur) => {
        const base = cur < 0 ? 0 : cur;
        const next = (base + delta + pool.length) % pool.length;
        return next;
      });

      const picker = picking ? h('div', { className: 'rf-picker' },
        h('div', { className: 'rf-picker-head' },
          h('input', {
            ref: inputRef,
            type: 'text',
            className: 'rf-search',
            placeholder: tt('search'),
            value: query,
            onChange: (e) => setQuery(e.target.value),
            onKeyDown: (e) => {
              if (e.key === 'Escape') { setPicking(false); setQuery(''); }
            },
          }),
          h('span', { className: 'rf-picker-count' }, hits.length + ' / ' + pool.length)),
        h('div', { className: 'rf-picker-list', ref: listRef },
          hits.length
            ? hits.map(({ it, i }) => h('button', {
              key: 'p' + i,
              type: 'button',
              className: 'rf-picker-item' + (i === at ? ' is-current' : ''),
              onClick: () => { setIndex(i); setPicking(false); setQuery(''); },
            },
            h('span', { className: 'rf-picker-no' }, i + 1),
            h('span', { className: 'rf-picker-sub', style: { '--rf-tag': SUBJECT_COLORS[it.subject] || '#6366f1' } }, it.subject),
            h('span', { className: 'rf-picker-txt' }, texToText(it.text))))
            : h('div', { className: 'rf-picker-none' }, tt('noMatch'))))
        : null;

      return h('div', { className: 'rf-card', style: { '--rf-accent': color } },
        h('div', { className: 'rf-head' },
          h('span', { className: 'rf-badge' }, item.subject),
          h('span', { className: 'rf-path' }, [item.chapter, item.section].filter(Boolean).join(' / ')),
          h('span', { className: 'rf-kind' }, item.kind),
          h('button', {
            type: 'button',
            className: 'rf-counter' + (picking ? ' is-open' : ''),
            title: tt('pick'),
            onClick: () => { setPicking((v) => !v); setQuery(''); },
          }, tt('counter', at + 1, pool.length))),
        h('div', { className: 'rf-body' },
          (item.lines && item.lines.length ? item.lines : [item.text]).map((line, i) =>
            h('div', { key: 'l' + i, className: i === 0 ? 'rf-line is-first' : 'rf-line' }, texToText(line)))),
        h('div', { className: 'rf-foot' },
          tags,
          h('button', { type: 'button', className: 'rf-btn', onClick: () => step(-1) }, '← ' + tt('prev')),
          h('button', { type: 'button', className: 'rf-btn', onClick: () => step(1) }, tt('next') + ' →'),
          h('span', { className: 'rf-tip' }, tt('title'))),
        picker);
    }

    // ── 样式：与输入框同宽同圆角，视觉上就是它上面的一张卡 ───────────
    const CSS = `
.rf-card{box-sizing:border-box;
  width:calc(100% - var(--dsh-composer-side-clearance,0px) - var(--dsh-composer-side-clearance,0px) - var(--dsh-composer-dock-inset,0px) - var(--dsh-composer-dock-inset,0px));
  max-width:calc(var(--dsh-composer-card-max-width,760px) - var(--dsh-composer-dock-inset,0px) - var(--dsh-composer-dock-inset,0px));
  margin:0 auto 8px;padding:11px 15px 10px;
  background:var(--dsw-specific-menu,var(--dsw-alias-bg-layer-1,#fff));
  border:.5px solid var(--dsw-alias-border-l1,rgba(15,23,42,.1));
  border-radius:var(--dsw-radius-lg,14px);
  box-shadow:0 6px 18px rgba(15,23,42,.06);
  font-size:15.5px;line-height:1.72;color:var(--dsw-alias-label-primary,#111827);
  animation:rf-in .22s cubic-bezier(.2,.8,.2,1);}
@keyframes rf-in{from{opacity:0;transform:translateY(4px)}to{opacity:1;transform:none}}
.rf-card.is-loading{display:flex;align-items:center;justify-content:center;min-height:42px;color:var(--dsw-alias-label-tertiary,#9aa1ab)}
.rf-hint{font-size:13px}
.rf-head{display:flex;align-items:center;gap:8px;margin-bottom:8px;font-size:13px;color:var(--dsw-alias-label-tertiary,#9aa1ab)}
.rf-badge{flex:none;padding:2px 8px;border-radius:999px;font-weight:600;letter-spacing:.02em;font-size:12.5px;
  color:var(--rf-accent,#6366f1);background:color-mix(in srgb,var(--rf-accent,#6366f1) 12%,transparent);
  border:.5px solid color-mix(in srgb,var(--rf-accent,#6366f1) 30%,transparent)}
.rf-path{min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.rf-kind{flex:none;opacity:.8}
.rf-counter{margin-left:auto;flex:none;font:inherit;font-variant-numeric:tabular-nums;
  padding:2px 7px;border-radius:6px;cursor:pointer;color:inherit;background:transparent;
  border:.5px solid transparent;transition:background .12s ease,color .12s ease,border-color .12s ease}
.rf-counter:hover,.rf-counter.is-open{color:var(--rf-accent,#6366f1);
  background:color-mix(in srgb,var(--rf-accent,#6366f1) 9%,transparent);
  border-color:color-mix(in srgb,var(--rf-accent,#6366f1) 24%,transparent)}
.rf-picker{margin-top:9px;border-top:.5px solid var(--dsw-alias-border-l1,rgba(15,23,42,.1));padding-top:9px}
.rf-picker-head{display:flex;align-items:center;gap:8px;margin-bottom:6px}
.rf-search{flex:1 1 auto;min-width:0;font:inherit;font-size:13.5px;line-height:1.5;
  padding:5px 9px;border-radius:7px;color:var(--dsw-alias-label-primary,#111827);
  background:var(--dsw-alias-bg-layer-2,rgba(15,23,42,.03));
  border:.5px solid var(--dsw-alias-border-l1,rgba(15,23,42,.1));outline:none}
.rf-search:focus{border-color:color-mix(in srgb,var(--rf-accent,#6366f1) 45%,transparent)}
.rf-picker-count{flex:none;font-size:12.5px;font-variant-numeric:tabular-nums;color:var(--dsw-alias-label-caption,#b0b6bf)}
.rf-picker-list{max-height:calc(1.55em * 8);overflow-y:auto;overscroll-behavior:contain;
  scrollbar-width:thin;scrollbar-color:var(--dsw-alias-border-l2,rgba(15,23,42,.16)) transparent}
.rf-picker-list::-webkit-scrollbar{width:6px}
.rf-picker-list::-webkit-scrollbar-thumb{background:var(--dsw-alias-border-l2,rgba(15,23,42,.16));border-radius:3px}
.rf-picker-item{display:flex;align-items:baseline;gap:8px;width:100%;text-align:left;
  font:inherit;font-size:13.5px;line-height:1.55;padding:4px 8px;border-radius:6px;cursor:pointer;
  color:var(--dsw-alias-label-secondary,#4b5563);background:transparent;border:none;
  transition:background .1s ease,color .1s ease}
.rf-picker-item:hover{background:var(--dsw-alias-interactive-bg-hover,rgba(15,23,42,.05))}
.rf-picker-item.is-current{color:var(--rf-accent,#6366f1);font-weight:600;
  background:color-mix(in srgb,var(--rf-accent,#6366f1) 8%,transparent)}
.rf-picker-no{flex:none;width:3ch;text-align:right;font-variant-numeric:tabular-nums;opacity:.55}
.rf-picker-sub{flex:none;font-size:12px;opacity:.85;color:var(--rf-tag,#6366f1)}
.rf-picker-txt{flex:1 1 auto;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.rf-picker-none{padding:8px;font-size:13px;color:var(--dsw-alias-label-caption,#b0b6bf)}
.rf-body{white-space:pre-wrap;word-break:break-word;
  line-height:1.72;
  max-height:calc(1.72em * 12);
  overflow-y:auto;overscroll-behavior:contain;
  scrollbar-width:thin;scrollbar-color:var(--dsw-alias-border-l2,rgba(15,23,42,.16)) transparent}
.rf-body::-webkit-scrollbar{width:6px}
.rf-body::-webkit-scrollbar-thumb{background:var(--dsw-alias-border-l2,rgba(15,23,42,.16));border-radius:3px}
.rf-line{padding-left:12px;position:relative}
.rf-line+.rf-line{margin-top:5px}
.rf-line:before{content:'';position:absolute;left:2px;top:.68em;width:4px;height:4px;border-radius:50%;
  background:color-mix(in srgb,var(--rf-accent,#6366f1) 55%,transparent)}
.rf-line.is-first{padding-left:0}
.rf-line.is-first:before{display:none}
.rf-foot{display:flex;align-items:center;gap:8px;margin-top:9px;flex-wrap:wrap}
.rf-tags{display:flex;align-items:center;gap:4px;margin-right:auto;min-width:0}
.rf-tag{font:inherit;font-size:12.5px;line-height:1;padding:5px 9px;border-radius:7px;cursor:pointer;
  color:var(--dsw-alias-label-tertiary,#9aa1ab);background:transparent;
  border:.5px solid transparent;transition:background .12s ease,color .12s ease}
.rf-tag:hover{color:var(--rf-tag,var(--rf-accent,#6366f1));
  background:color-mix(in srgb,var(--rf-tag,var(--rf-accent,#6366f1)) 9%,transparent)}
.rf-tag.is-on{font-weight:600;
  color:var(--rf-tag,var(--rf-accent,#6366f1));
  background:color-mix(in srgb,var(--rf-tag,var(--rf-accent,#6366f1)) 14%,transparent);
  border-color:color-mix(in srgb,var(--rf-tag,var(--rf-accent,#6366f1)) 28%,transparent)}
.rf-btn{font:inherit;font-size:13px;line-height:1;padding:6px 11px;border-radius:7px;cursor:pointer;
  color:var(--dsw-alias-label-secondary,#4b5563);
  background:var(--dsw-alias-interactive-bg-hover,rgba(15,23,42,.04));
  border:.5px solid var(--dsw-alias-border-l1,rgba(15,23,42,.1));
  transition:background .12s ease,color .12s ease}
.rf-btn:hover{color:var(--rf-accent,#6366f1);
  background:color-mix(in srgb,var(--rf-accent,#6366f1) 10%,transparent)}
.rf-btn:focus-visible{outline:2px solid var(--rf-accent,#6366f1);outline-offset:1px}
.rf-tip{margin-left:auto;font-size:12.5px;color:var(--dsw-alias-label-caption,#b0b6bf)}
@media (prefers-reduced-motion:reduce){.rf-card{animation:none}}
`;

    return {
      inject: ['slots', 'locale'],
      apply(ctx) {
        ctx.effect(() => {
          const tag = document.createElement('style');
          tag.setAttribute('data-plugin', NS);
          tag.textContent = CSS;
          document.head.appendChild(tag);
          return () => { if (tag.parentNode) tag.parentNode.removeChild(tag); else tag.remove(); };
        }, 'review-flash-style');
        ctx.effect(() => ctx.locale.register(NS, {
          zh: { panel: '易错点闪卡' },
          en: { panel: 'Mistake flashcards' },
        }), 'review-flash-locale');
        ctx.slots.inject('conversation.input.dock', function* () {
          yield ctx.slots.register({
            name: 'conversation.input.dock', id: 'review-flash', order: 30, locale: NS,
          }, FlashCard);
        });
      },
    };
  },
});
