window.__ModuleLoader__.load({
  id: '@dsh-study-kit/screenshot',
  factory(require) {
    const React = require('react');
    const h = React.createElement;

    const NS = 'dsh-screenshot';
    const PLUGIN = '@dsh-study-kit/screenshot';
    const API = '/api/dsh-screenshot';
    const MIN_BOX = 6;

    const MESSAGES = {
      zh: {
        button: '截图',
        buttonHint: '截取屏幕，框选并标注后插入输入框',
        capturing: '正在截图…',
        done: '已插入截图',
        failed: '截图失败',
        locked: '屏幕已锁定，先解锁再截图',
        noSession: '当前没有可用的对话',
        pickTitle: '框选要用的部分',
        pickHint: '拖拽画出选区，或用画笔在上面标注',
        toolRect: '框选',
        toolBrush: '画笔',
        brushColor: '颜色',
        undo: '撤销一笔',
        reset: '重选',
        whole: '整屏',
        confirm: '插入',
        cancel: '取消',
        empty: '还没画选区，点「整屏」直接插入或先拖一个框',
      },
      en: {
        button: 'Screenshot',
        buttonHint: 'Capture, select an area, annotate, then insert',
        capturing: 'Capturing…',
        done: 'Screenshot inserted',
        failed: 'Screenshot failed',
        locked: 'Screen is locked — unlock first',
        noSession: 'No conversation is available',
        pickTitle: 'Select the part you need',
        pickHint: 'Drag a selection, or draw on it with the brush',
        toolRect: 'Select',
        toolBrush: 'Brush',
        brushColor: 'Color',
        undo: 'Undo stroke',
        reset: 'Redo',
        whole: 'Whole screen',
        confirm: 'Insert',
        cancel: 'Cancel',
        empty: 'No selection yet — use “Whole screen” or drag a box',
      },
    };

    let i18n = { t: null };
    function tt(key) {
      if (typeof i18n.t === 'function') return i18n.t(key);
      return MESSAGES.zh[key] || key;
    }

    const COLORS = ['#e11d48', '#2563eb', '#16a34a', '#f59e0b'];

    const CSS = `
.dsh-shot-btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 28px;
  height: 28px;
  padding: 0;
  border: 1px solid transparent;
  border-radius: 8px;
  background: transparent;
  color: var(--dsw-alias-label-secondary, #646a73);
  cursor: pointer;
  flex: 0 0 auto;
}
.dsh-shot-btn:hover:not(:disabled) {
  background: var(--dsw-alias-bg-layer-2, rgba(127,127,127,0.1));
  color: var(--dsw-alias-label-primary, #1f2329);
}
.dsh-shot-btn:disabled { opacity: 0.5; cursor: default; }
.dsh-shot-btn svg { width: 18px; height: 18px; }
.dsh-shot-btn.busy svg { animation: dsh-shot-pulse 1s ease-in-out infinite; }
@keyframes dsh-shot-pulse {
  0%, 100% { opacity: 1; }
  50% { opacity: 0.35; }
}

.dsh-shot-mask {
  position: fixed;
  inset: 0;
  z-index: 2147483000;
  background: rgba(15, 17, 21, 0.72);
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 10px;
  padding: 18px;
  box-sizing: border-box;
  font-family: var(--dsw-font-family, system-ui, -apple-system, "Segoe UI", sans-serif);
}
.dsh-shot-bar {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 8px 10px;
  border-radius: 12px;
  background: #ffffff;
  box-shadow: 0 6px 24px rgba(15, 23, 42, 0.28);
  color: #1f2329;
  font-size: 12px;
  flex-wrap: wrap;
  max-width: 100%;
}
.dsh-shot-bar .dsh-shot-title { font-weight: 600; font-size: 13px; color: #1d4ed8; }
.dsh-shot-bar .dsh-shot-hint { color: #8a9099; font-size: 11px; }
.dsh-shot-sep { width: 1px; height: 18px; background: #e5e7eb; }
.dsh-shot-tool {
  appearance: none;
  border: 1px solid #d7dbe2;
  background: #fff;
  color: #3b4250;
  border-radius: 8px;
  height: 26px;
  padding: 0 9px;
  font: inherit;
  font-size: 12px;
  cursor: pointer;
}
.dsh-shot-tool:hover { background: #f3f6fb; }
.dsh-shot-tool.on { background: #dbeafe; border-color: #93b4f0; color: #1e40af; font-weight: 600; }
.dsh-shot-swatch {
  appearance: none;
  width: 20px;
  height: 20px;
  border-radius: 50%;
  border: 2px solid #fff;
  box-shadow: 0 0 0 1px #d7dbe2;
  cursor: pointer;
  padding: 0;
}
.dsh-shot-swatch.on { box-shadow: 0 0 0 2px #1d4ed8; }
.dsh-shot-go {
  appearance: none;
  border: 0;
  border-radius: 8px;
  height: 26px;
  padding: 0 12px;
  font: inherit;
  font-size: 12px;
  font-weight: 600;
  cursor: pointer;
  background: #2563eb;
  color: #fff;
}
.dsh-shot-go:disabled { opacity: 0.45; cursor: default; }
.dsh-shot-plain {
  appearance: none;
  border: 0;
  background: transparent;
  color: #5d6470;
  border-radius: 8px;
  height: 26px;
  padding: 0 8px;
  font: inherit;
  font-size: 12px;
  cursor: pointer;
}
.dsh-shot-plain:hover { background: #f3f6fb; color: #1f2329; }
.dsh-shot-stage {
  position: relative;
  line-height: 0;
  box-shadow: 0 12px 40px rgba(0, 0, 0, 0.45);
  border-radius: 6px;
  overflow: hidden;
  background: #0b0e14;
}
.dsh-shot-stage img { display: block; user-select: none; -webkit-user-drag: none; }
.dsh-shot-stage canvas {
  position: absolute;
  inset: 0;
  cursor: crosshair;
  touch-action: none;
}
`;

    function request(path, options) {
      return fetch(API + path, options).then(async (res) => {
        let data = null;
        try {
          data = await res.json();
        } catch {
          data = null;
        }
        if (!res.ok) {
          const message = data && data.error ? data.error : 'HTTP ' + res.status;
          throw new Error(message);
        }
        return data;
      });
    }

    function icon() {
      return h(
        'svg',
        {
          viewBox: '0 0 24 24',
          fill: 'none',
          stroke: 'currentColor',
          strokeWidth: 1.7,
          strokeLinecap: 'round',
          strokeLinejoin: 'round',
          'aria-hidden': 'true',
        },
        h('path', {
          key: 'corners',
          d: 'M4 8V6a2 2 0 0 1 2-2h2M16 4h2a2 2 0 0 1 2 2v2M20 16v2a2 2 0 0 1-2 2h-2M8 20H6a2 2 0 0 1-2-2v-2',
        }),
        h('rect', { key: 'frame', x: 8, y: 8, width: 8, height: 8, rx: 1.5 }),
      );
    }

    function loadImage(src) {
      return new Promise((resolve, reject) => {
        const img = new Image();
        img.onload = () => resolve(img);
        img.onerror = () => reject(new Error('image decode failed'));
        img.src = src;
      });
    }

    function canvasToFile(canvas, name) {
      return new Promise((resolve) => {
        canvas.toBlob((blob) => {
          if (!blob) {
            resolve(null);
            return;
          }
          resolve(new File([blob], name || 'screenshot.png', { type: 'image/png' }));
        }, 'image/png');
      });
    }

    function ScreenshotButton(props) {
      const sessionId = props && props.sessionId ? props.sessionId : null;
      const takeShot = props && typeof props.takeShot === 'function' ? props.takeShot : null;
      const insertFiles = props && typeof props.insertFiles === 'function' ? props.insertFiles : null;
      const notify = props && typeof props.notify === 'function' ? props.notify : null;

      const [busy, setBusy] = React.useState(false);
      const [shot, setShot] = React.useState(null);
      const [tool, setTool] = React.useState('rect');
      const [color, setColor] = React.useState(COLORS[0]);
      const [rect, setRect] = React.useState(null);
      const [strokes, setStrokes] = React.useState([]);
      const [view, setView] = React.useState({ w: 0, h: 0, scale: 1 });
      const [inserting, setInserting] = React.useState(false);

      const drag = React.useRef(null);
      const canvasRef = React.useRef(null);
      const shotRef = React.useRef(null);
      shotRef.current = shot;

      // 舞台尺寸：把截图按视口缩放，留出工具栏与边距
      React.useEffect(() => {
        if (!shot) return undefined;
        const measure = () => {
          const maxW = Math.max(240, window.innerWidth - 80);
          const maxH = Math.max(160, window.innerHeight - 150);
          const scale = Math.min(maxW / shot.width, maxH / shot.height, 1);
          setView({
            w: Math.max(1, Math.round(shot.width * scale)),
            h: Math.max(1, Math.round(shot.height * scale)),
            scale,
          });
        };
        measure();
        window.addEventListener('resize', measure);
        return () => window.removeEventListener('resize', measure);
      }, [shot]);

      // 重绘：选区虚线框 + 所有笔画
      React.useEffect(() => {
        const canvas = canvasRef.current;
        if (!canvas || !shot || view.w <= 0) return;
        const dpr = window.devicePixelRatio || 1;
        canvas.width = Math.round(view.w * dpr);
        canvas.height = Math.round(view.h * dpr);
        const g = canvas.getContext('2d');
        if (!g) return;
        g.setTransform(dpr, 0, 0, dpr, 0, 0);
        g.clearRect(0, 0, view.w, view.h);
        const s = view.scale;

        if (rect) {
          g.save();
          g.fillStyle = 'rgba(15, 23, 42, 0.42)';
          g.beginPath();
          g.rect(0, 0, view.w, view.h);
          g.rect(rect.x * s, rect.y * s, rect.w * s, rect.h * s);
          g.fill('evenodd');
          g.restore();
          g.save();
          g.strokeStyle = '#2563eb';
          g.lineWidth = 1.5;
          g.setLineDash([5, 4]);
          g.strokeRect(rect.x * s + 0.5, rect.y * s + 0.5, rect.w * s - 1, rect.h * s - 1);
          g.restore();
        }

        for (const stroke of strokes) {
          if (!stroke.points || stroke.points.length === 0) continue;
          g.save();
          g.strokeStyle = stroke.color;
          g.lineWidth = Math.max(1, stroke.size * s);
          g.lineCap = 'round';
          g.lineJoin = 'round';
          g.beginPath();
          const [first, ...rest] = stroke.points;
          g.moveTo(first[0] * s, first[1] * s);
          if (rest.length === 0) {
            g.lineTo(first[0] * s + 0.01, first[1] * s + 0.01);
          } else {
            for (const pt of rest) g.lineTo(pt[0] * s, pt[1] * s);
          }
          g.stroke();
          g.restore();
        }
      }, [rect, strokes, view, shot]);

      const close = React.useCallback(() => {
        setShot(null);
        setRect(null);
        setStrokes([]);
        drag.current = null;
        setInserting(false);
      }, []);

      React.useEffect(() => {
        if (!shot) return undefined;
        const onKey = (event) => {
          if (event.key === 'Escape') {
            event.preventDefault();
            close();
          }
        };
        window.addEventListener('keydown', onKey);
        return () => window.removeEventListener('keydown', onKey);
      }, [shot, close]);

      const toImage = React.useCallback(
        (event) => {
          const canvas = canvasRef.current;
          if (!canvas) return null;
          const box = canvas.getBoundingClientRect();
          const x = (event.clientX - box.left) / view.scale;
          const y = (event.clientY - box.top) / view.scale;
          if (!Number.isFinite(x) || !Number.isFinite(y)) return null;
          return [Math.min(Math.max(x, 0), shot.width), Math.min(Math.max(y, 0), shot.height)];
        },
        [view.scale, shot],
      );

      const onPointerDown = React.useCallback(
        (event) => {
          if (!shot || event.button !== 0) return;
          const pt = toImage(event);
          if (!pt) return;
          if (event.currentTarget.setPointerCapture) {
            try {
              event.currentTarget.setPointerCapture(event.pointerId);
            } catch {
              /* capture is best-effort */
            }
          }
          if (tool === 'rect') {
            drag.current = { kind: 'rect', start: pt };
            setRect({ x: pt[0], y: pt[1], w: 0, h: 0 });
          } else {
            const size = Math.max(2, Math.round(4 / view.scale));
            drag.current = { kind: 'brush', stroke: { color, size, points: [pt] } };
            setStrokes((prev) => [...prev, drag.current.stroke]);
          }
        },
        [shot, tool, color, toImage, view.scale],
      );

      const onPointerMove = React.useCallback(
        (event) => {
          const state = drag.current;
          if (!state) return;
          const pt = toImage(event);
          if (!pt) return;
          if (state.kind === 'rect') {
            const x = Math.min(state.start[0], pt[0]);
            const y = Math.min(state.start[1], pt[1]);
            setRect({ x, y, w: Math.abs(pt[0] - state.start[0]), h: Math.abs(pt[1] - state.start[1]) });
          } else {
            const last = state.stroke.points[state.stroke.points.length - 1];
            if (last && Math.abs(last[0] - pt[0]) < 0.8 && Math.abs(last[1] - pt[1]) < 0.8) return;
            state.stroke.points.push(pt);
            setStrokes((prev) => prev.slice());
          }
        },
        [toImage],
      );

      const onPointerUp = React.useCallback(() => {
        const state = drag.current;
        drag.current = null;
        if (!state || state.kind !== 'rect') return;
        setRect((prev) => {
          if (!prev) return null;
          if (prev.w < MIN_BOX || prev.h < MIN_BOX) return null;
          return prev;
        });
      }, []);

      const startCapture = React.useCallback(
        (event) => {
          if (event && typeof event.preventDefault === 'function') event.preventDefault();
          if (busy || shot) return;
          if (takeShot === null) {
            if (notify) notify('error', tt('noSession'));
            return;
          }
          setBusy(true);
          Promise.resolve()
            .then(() => takeShot())
            .then((result) => {
              if (result && result.ok && result.shot) {
                setRect(null);
                setStrokes([]);
                setTool('rect');
                setShot(result.shot);
              } else if (result && result.stage === 'desktop') {
                if (notify) notify('error', tt('locked'));
              } else {
                if (notify) notify('error', tt('failed') + '：' + ((result && result.error) || ''));
              }
            })
            .catch((error) => {
              if (notify) notify('error', tt('failed') + '：' + (error && error.message ? error.message : error));
            })
            .then(() => setBusy(false));
        },
        [busy, shot, takeShot, notify],
      );

      const compose = React.useCallback(
        async (useWhole) => {
          const current = shotRef.current;
          if (!current) return null;
          const box =
            !useWhole && rect && rect.w >= MIN_BOX && rect.h >= MIN_BOX
              ? rect
              : { x: 0, y: 0, w: current.width, h: current.height };
          const img = await loadImage(current.src);
          const canvas = document.createElement('canvas');
          canvas.width = Math.max(1, Math.round(box.w));
          canvas.height = Math.max(1, Math.round(box.h));
          const g = canvas.getContext('2d');
          if (!g) return null;
          g.drawImage(
            img,
            Math.round(box.x),
            Math.round(box.y),
            canvas.width,
            canvas.height,
            0,
            0,
            canvas.width,
            canvas.height,
          );
          g.lineCap = 'round';
          g.lineJoin = 'round';
          for (const stroke of strokes) {
            if (!stroke.points || stroke.points.length === 0) continue;
            g.strokeStyle = stroke.color;
            g.lineWidth = Math.max(1, stroke.size);
            g.beginPath();
            const [first, ...rest] = stroke.points;
            g.moveTo(first[0] - box.x, first[1] - box.y);
            if (rest.length === 0) {
              g.lineTo(first[0] - box.x + 0.01, first[1] - box.y + 0.01);
            } else {
              for (const pt of rest) g.lineTo(pt[0] - box.x, pt[1] - box.y);
            }
            g.stroke();
          }
          return canvasToFile(canvas, current.name);
        },
        [rect, strokes],
      );

      const confirm = React.useCallback(
        (event) => {
          if (event && typeof event.preventDefault === 'function') event.preventDefault();
          if (inserting) return;
          if (!rect || rect.w < MIN_BOX || rect.h < MIN_BOX) {
            if (notify) notify('info', tt('empty'));
            return;
          }
          if (insertFiles === null) {
            if (notify) notify('error', tt('noSession'));
            return;
          }
          setInserting(true);
          Promise.resolve()
            .then(() => compose(false))
            .then((file) => {
              if (!file) throw new Error('compose failed');
              return insertFiles([file]);
            })
            .then((result) => {
              if (result && result.ok) {
                if (notify) notify('info', tt('done'));
                close();
              } else if (notify) {
                notify('error', tt('failed') + '：' + ((result && result.error) || ''));
              }
            })
            .catch((error) => {
              if (notify) notify('error', tt('failed') + '：' + (error && error.message ? error.message : error));
            })
            .then(() => setInserting(false));
        },
        [inserting, rect, insertFiles, notify, compose, close],
      );

      const whole = React.useCallback(
        (event) => {
          if (event && typeof event.preventDefault === 'function') event.preventDefault();
          if (inserting || insertFiles === null) return;
          setInserting(true);
          Promise.resolve()
            .then(() => compose(true))
            .then((file) => {
              if (!file) throw new Error('compose failed');
              return insertFiles([file]);
            })
            .then((result) => {
              if (result && result.ok) {
                if (notify) notify('info', tt('done'));
                close();
              } else if (notify) {
                notify('error', tt('failed') + '：' + ((result && result.error) || ''));
              }
            })
            .catch((error) => {
              if (notify) notify('error', tt('failed') + '：' + (error && error.message ? error.message : error));
            })
            .then(() => setInserting(false));
        },
        [inserting, insertFiles, notify, compose, close],
      );

      const button = h(
        'button',
        {
          type: 'button',
          className: busy ? 'dsh-shot-btn busy' : 'dsh-shot-btn',
          title: busy ? tt('capturing') : tt('buttonHint'),
          'aria-label': tt('button'),
          disabled: busy,
          onClick: startCapture,
          'data-session': sessionId || '',
        },
        icon(),
      );

      if (!shot) return button;

      const hasBox = !!(rect && rect.w >= MIN_BOX && rect.h >= MIN_BOX);

      const bar = h(
        'div',
        { className: 'dsh-shot-bar' },
        h('span', { className: 'dsh-shot-title' }, tt('pickTitle')),
        h('span', { className: 'dsh-shot-hint' }, tt('pickHint')),
        h('span', { className: 'dsh-shot-sep' }),
        h(
          'button',
          {
            type: 'button',
            className: 'dsh-shot-tool' + (tool === 'rect' ? ' on' : ''),
            onClick: () => setTool('rect'),
          },
          tt('toolRect'),
        ),
        h(
          'button',
          {
            type: 'button',
            className: 'dsh-shot-tool' + (tool === 'brush' ? ' on' : ''),
            onClick: () => setTool('brush'),
          },
          tt('toolBrush'),
        ),
        h(
          'span',
          { className: 'dsh-shot-colors', style: { display: 'inline-flex', gap: '5px', alignItems: 'center' } },
          COLORS.map((c) =>
            h('button', {
              key: c,
              type: 'button',
              className: 'dsh-shot-swatch' + (color === c ? ' on' : ''),
              style: { background: c },
              'aria-label': tt('brushColor') + ' ' + c,
              onClick: () => {
                setColor(c);
                setTool('brush');
              },
            }),
          ),
        ),
        h('span', { className: 'dsh-shot-sep' }),
        h(
          'button',
          {
            type: 'button',
            className: 'dsh-shot-plain',
            disabled: strokes.length === 0,
            onClick: () => setStrokes((prev) => prev.slice(0, -1)),
          },
          tt('undo'),
        ),
        h(
          'button',
          {
            type: 'button',
            className: 'dsh-shot-plain',
            onClick: () => {
              setRect(null);
              setStrokes([]);
            },
          },
          tt('reset'),
        ),
        h('span', { className: 'dsh-shot-sep' }),
        h(
          'button',
          { type: 'button', className: 'dsh-shot-plain', disabled: inserting, onClick: whole },
          tt('whole'),
        ),
        h(
          'button',
          { type: 'button', className: 'dsh-shot-go', disabled: inserting || !hasBox, onClick: confirm },
          tt('confirm'),
        ),
        h('button', { type: 'button', className: 'dsh-shot-plain', disabled: inserting, onClick: close }, tt('cancel')),
      );

      const stage = h(
        'div',
        { className: 'dsh-shot-stage', style: { width: view.w || undefined, height: view.h || undefined } },
        h('img', {
          src: shot.src,
          width: view.w || shot.width,
          height: view.h || shot.height,
          alt: '',
          draggable: false,
        }),
        h('canvas', {
          ref: canvasRef,
          style: { width: view.w + 'px', height: view.h + 'px' },
          onPointerDown,
          onPointerMove,
          onPointerUp,
          onPointerCancel: onPointerUp,
        }),
      );

      const mask = h(
        'div',
        { className: 'dsh-shot-mask', role: 'dialog', 'aria-label': tt('pickTitle') },
        bar,
        stage,
      );

      return h(React.Fragment, null, button, mask);
    }

    async function captureScreen() {
      const shot = await request('/capture', { method: 'POST' });
      if (!shot || shot.ok !== true) return shot || { ok: false, error: 'empty response' };
      const url = API + '/image?path=' + encodeURIComponent(shot.path);
      const response = await fetch(url);
      if (!response.ok) return { ok: false, error: 'HTTP ' + response.status };
      const blob = await response.blob();
      const src = await new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result || ''));
        reader.onerror = () => reject(new Error('read screenshot failed'));
        reader.readAsDataURL(blob);
      });
      return {
        ok: true,
        shot: {
          path: shot.path,
          name: shot.name || 'screenshot.png',
          width: Number(shot.width) || 0,
          height: Number(shot.height) || 0,
          src,
        },
      };
    }

    function insertFilesIntoComposer(conversation, sessionId, files) {
      if (!conversation || typeof conversation.createDrafts !== 'function') {
        return { ok: false, error: 'conversation service unavailable' };
      }
      if (!Array.isArray(files) || files.length === 0) return { ok: false, error: 'no files' };
      const drafts = conversation.createDrafts(sessionId, files);
      if (!Array.isArray(drafts) || drafts.length === 0) {
        return { ok: false, error: 'createDrafts returned nothing' };
      }
      const ids = drafts.map((draft) => draft.id);
      const hub = conversation.input;
      const shell = hub && typeof hub.shell === 'function' ? hub.shell(sessionId) : null;
      if (!shell || typeof shell.addAttachments !== 'function' || shell.addAttachments(ids) !== true) {
        if (typeof conversation.releaseDraftAttachments === 'function') {
          conversation.releaseDraftAttachments(drafts);
        }
        return { ok: false, error: 'composer rejected the attachment' };
      }
      return { ok: true };
    }

    const entry = {
      // 只声明 boot 时就一定存在的服务。`conversation` 由
      // @deepseek-ai/dsh-client-ui-conversation 在自己 apply 里 new，它自己还要等
      // 10 个服务（slots/layout/sessions/workspaces/locale/connection/remote/
      // settingsScope/conversationEvents/conversationViews）——整条链是全 profile
      // 最深的一环（depth 7）。而前端 boot 是并行 create、不按 inject 拓扑排序，
      // 只要有一个 entry 落到 pending，web boot 的 assertEntriesActive 就整页抛错
      // （2026-11-24 inline-visual 那次崩溃同理）。
      //
      // 本插件其实从来没直接摸过 ctx.conversation：所有用法都走
      // ctx.sessions.scope(sessionId).get('conversation')（拿不到时退 ctx.get），
      // 外层还有 try/catch 与 typeof createDrafts 两重防御。所以 entry 级声明
      // 它只有风险没有收益，删掉后 apply 立刻能做，conversation 晚到也不影响。
      inject: ['slots', 'locale', 'sessions'],
      apply(ctx) {
        try {
          ctx.effect(
            () => ctx.locale.register(NS, { zh: MESSAGES.zh, en: MESSAGES.en }),
            'screenshot-locale',
          );
          i18n.t = ctx.locale.bind(NS);
        } catch (error) {
          i18n.t = null;
        }

        ctx.effect(() => {
          const tag = document.createElement('style');
          tag.dataset.plugin = PLUGIN;
          tag.textContent = CSS;
          (document.head || document.body).appendChild(tag);
          return () => tag.remove();
        }, 'screenshot-style');

        ctx.slots.inject('conversation.input.left', () =>
          ctx.slots.register(
            {
              name: 'conversation.input.left',
              id: 'screenshot',
              order: 10,
              locale: NS,
              inject: (sessionId) => {
                let actx;
                let conversation;
                try {
                  if (ctx.sessions && typeof ctx.sessions.scope === 'function') {
                    actx = ctx.sessions.scope(sessionId);
                  }
                } catch {
                  actx = undefined;
                }
                try {
                  if (actx && typeof actx.get === 'function') conversation = actx.get('conversation');
                  else if (typeof ctx.get === 'function') conversation = ctx.get('conversation');
                } catch {
                  conversation = undefined;
                }
                if (!conversation) {
                  return {
                    takeShot: () => Promise.resolve({ ok: false, error: tt('noSession') }),
                    insertFiles: () => Promise.resolve({ ok: false, error: tt('noSession') }),
                    notify: () => {},
                  };
                }
                return {
                  takeShot: () => captureScreen(),
                  insertFiles: (files) =>
                    Promise.resolve().then(() => insertFilesIntoComposer(conversation, sessionId, files)),
                  notify: (level, text) => {
                    try {
                      if (actx) conversation.input.for(actx).notify(level, text);
                    } catch {
                      /* notify is best-effort */
                    }
                  },
                };
              },
            },
            ScreenshotButton,
          ),
        );
      },
    };

    return entry;
  },
});
