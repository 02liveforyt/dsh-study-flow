window.__ModuleLoader__.load({
  id: '@dsh-study-kit/study-capsule',
  factory(require) {
    const React = require('react');
    const h = React.createElement;

    const NS = 'dsh-study-capsule';
    const PLUGIN = '@dsh-study-kit/study-capsule';
    const API = '/api/dsh-study-capsule';

    const MESSAGES = {
      zh: {
        engineering: '工程',
        study: '学习',
        toStudy: '归入学习胶囊',
        toEngineering: '归入工程胶囊',
        hideWorkspace: '在当前胶囊隐藏此工作区',
        showWorkspace: '在当前胶囊显示此工作区',
        hiddenPrefix: '已隐藏：',
      },
      en: {
        engineering: 'Engineering',
        study: 'Study',
        toStudy: 'Move to Study capsule',
        toEngineering: 'Move to Engineering capsule',
        hideWorkspace: 'Hide workspace in this capsule',
        showWorkspace: 'Show workspace in this capsule',
        hiddenPrefix: 'Hidden: ',
      },
    };
    let i18n = { t: null };
    function tt(key, vars) {
      if (typeof i18n.t === 'function') return i18n.t(key, vars);
      return MESSAGES.zh[key] || key;
    }

    const CSS = `
.dsh-study-capsule {
  position: relative;
  display: inline-grid;
  grid-auto-flow: column;
  grid-auto-columns: 1fr;
  gap: 2px;
  width: calc(100% - 20px);
  box-sizing: border-box;
  margin: 2px 10px 8px 10px;
  padding: 4px;
  border-radius: var(--dsw-radius-md, 12px);
  background: var(--dsw-alias-bg-layer-2, #f2f3f5);
}
.dsh-capsule-indicator {
  position: absolute;
  top: 4px;
  left: 4px;
  height: calc(100% - 8px);
  width: calc((100% - 8px - 2px) / 2);
  border-radius: 13px;
  background: var(--dsw-alias-state-business-tertiary, #e4edfd);
  box-shadow: inset 0 0 0 1px rgba(65, 118, 230, 0.16);
  transform: translateX(calc(var(--capsule-index, 0) * (100% + 2px)));
  transition: transform .16s ease;
  pointer-events: none;
}
.dsh-study-capsule .dsh-capsule-btn {
  position: relative;
  z-index: 1;
  box-sizing: border-box;
  appearance: none;
  border: 0;
  border-radius: var(--dsw-radius-md, 12px);
  height: 26px;
  padding: 0 8px;
  background: transparent;
  color: var(--dsw-alias-label-secondary, #5d6470);
  font: inherit;
  font-size: 13px;
  font-weight: 500;
  line-height: 20px;
  white-space: nowrap;
  text-align: center;
  cursor: pointer;
  transition: color .12s ease;
}
.dsh-study-capsule .dsh-capsule-btn:hover { color: var(--dsw-alias-label-primary, #0f1115); }
.dsh-study-capsule .dsh-capsule-btn.is-active { color: var(--dsw-alias-state-business-primary, #4176e6); font-weight: 600; }
.dsh-study-capsule .dsh-capsule-btn:focus-visible {
  outline: var(--dsw-focus-ring-width, 2px) solid var(--dsw-alias-state-business-primary, #4176e6);
  outline-offset: -2px;
}
@media (prefers-reduced-motion: reduce) {
  .dsh-capsule-indicator, .dsh-study-capsule .dsh-capsule-btn { transition: none; }
}
.dsh-capsule-menu-row {
  display: block;
  width: 100%;
  box-sizing: border-box;
  appearance: none;
  border: 0;
  background: transparent;
  color: var(--dsw-alias-label-primary, #0f1115);
  font: inherit;
  font-size: 13px;
  text-align: left;
  padding: 7px 12px;
  cursor: pointer;
}
.dsh-capsule-menu-row:hover {
  background: var(--dsw-alias-interactive-bg-hover, rgba(38, 49, 72, 0.06));
}
.dsh-capsule-hidden-badge {
  margin-left: 6px;
  padding: 0 6px;
  border-radius: var(--dsw-radius-xs, 4px);
  font-size: 11px;
  font-weight: 500;
  color: var(--dsw-alias-label-tertiary, #81858c);
  background: var(--dsw-alias-bg-layer-2, #f2f3f5);
  white-space: nowrap;
}
.dsh-study-capsule-wrap { margin: 0; }
.dsh-capsule-hidden {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 4px;
  margin: 0 10px 6px 10px;
}
.dsh-capsule-hidden-label {
  font-size: 11px;
  color: var(--dsw-alias-label-caption, #adb2b8);
}
.dsh-capsule-hidden-chip {
  appearance: none;
  border: 1px solid var(--dsw-alias-border-l3, rgba(0, 0, 0, 0.12));
  border-radius: var(--dsw-radius-xs, 4px);
  padding: 1px 7px;
  font: inherit;
  font-size: 11px;
  line-height: 1.5;
  cursor: pointer;
  color: var(--dsw-alias-label-secondary, #5d6470);
  background: transparent;
  transition: background-color .12s ease, color .12s ease;
}
.dsh-capsule-hidden-chip:hover {
  color: var(--dsw-alias-label-primary, #0f1115);
  background: var(--dsw-alias-interactive-bg-hover, rgba(38, 49, 72, 0.06));
}
`;

    // ---- host services the capsule reaches for --------------------------
    // The preset seat lives in the agent-preset client plugin, so the capsule
    // reads the same remote surface instead of re-implementing a preset write.
    let pluginCtx = null;
    // cordis registers each remote namespace twice over: as its own service
    // (`remote.agentPresets`, provided by RemoteNamespaceService) and as a
    // proxy-reachable property of the `remote` service. Try both, because which
    // one resolves depends on whether the namespace fiber is already mounted.
    function agentPresetsService() {
      if (!pluginCtx) return null;
      const usable = (candidate) =>
        candidate && typeof candidate.select === 'function' ? candidate : null;
      try {
        const direct = typeof pluginCtx.get === 'function' ? pluginCtx.get('remote.agentPresets') : null;
        if (usable(direct)) return usable(direct);
      } catch {
        /* namespace service not registered yet */
      }
      try {
        const proxied = pluginCtx.remote && pluginCtx.remote.agentPresets;
        if (usable(proxied)) return usable(proxied);
      } catch {
        /* remote service absent */
      }
      try {
        const value = typeof pluginCtx.get === 'function' ? pluginCtx.get('remote') : null;
        const nested = value && value.agentPresets;
        if (usable(nested)) return usable(nested);
      } catch {
        /* remote service absent */
      }
      return null;
    }

    // ---- tiny shared store, mirrored to the host route -------------------
    let state = { active: 'engineering', groups: {}, hiddenWorkspaces: {} };
    const listeners = new Set();
    const getState = () => state;
    function subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    }
    function setState(next) {
      state = next;
      for (const listener of listeners) listener();
    }
    function useStore() {
      if (typeof React.useSyncExternalStore === 'function') {
        return React.useSyncExternalStore(subscribe, getState, getState);
      }
      const [value, setValue] = React.useState(getState());
      React.useEffect(() => subscribe(setValue), []);
      return value;
    }
    async function request(path, payload) {
      const options = payload
        ? {
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify(payload),
          }
        : { headers: { accept: 'application/json' }, cache: 'no-store' };
      const res = await fetch(API + path, options);
      let data = null;
      try {
        data = await res.json();
      } catch (error) {
        data = null;
      }
      if (!res.ok) throw new Error((data && data.error) || 'HTTP ' + res.status);
      return data;
    }
    function adopt(data) {
      if (!data) return;
      setState({
        active: data.active === 'study' ? 'study' : 'engineering',
        groups: data.groups && typeof data.groups === 'object' ? data.groups : {},
        hiddenWorkspaces: data.hiddenWorkspaces && typeof data.hiddenWorkspaces === 'object' ? data.hiddenWorkspaces : {},
      });
    }
    const loadState = () => request('/state').then(adopt);
    // Apply the change locally first so the switch feels instant; the host
    // write runs in the background and the server state is adopted on return.
    // Roll back only if nothing else changed state in the meantime.
    function optimistic(patch, send) {
      const previous = state;
      const next = { ...previous, ...patch };
      setState(next);
      return send()
        .then((data) => {
          if (data) adopt(data);
        })
        .catch((error) => {
          if (state === next) setState(previous);
          throw error;
        });
    }
    const setActive = (active) =>
      optimistic({ active }, () => request('/set-active', { active }));
    const setGroup = (sessionId, group) =>
      optimistic(
        { groups: { ...(state.groups || {}), [sessionId]: group } },
        () => request('/set-group', { sessionId, group }),
      );

    // Hide/restore a workspace for the CURRENT capsule only. The folder is
    // never deleted from DSH; this is a per-capsule visibility flag.
    function setWorkspaceHidden(workspaceId, hidden) {
      const active = state.active;
      const perCapsule = { ...((state.hiddenWorkspaces || {})[active] || {}) };
      if (hidden) perCapsule[workspaceId] = true;
      else delete perCapsule[workspaceId];
      return optimistic(
        { hiddenWorkspaces: { ...(state.hiddenWorkspaces || {}), [active]: perCapsule } },
        () => request('/set-hidden-workspace', { active, workspaceId, hidden }),
      );
    }

    // A session's capsule: explicit override wins, otherwise infer from its
    // agent preset (mode=study -> study; everything else -> engineering).
    function groupOf(sessionId, byId, groups) {
      if (groups && Object.prototype.hasOwnProperty.call(groups, sessionId)) {
        return groups[sessionId] === 'study' ? 'study' : 'engineering';
      }
      const row = byId && byId[sessionId];
      const preset = row && row.projectionValues && row.projectionValues.agentPreset;
      return preset === 'study' ? 'study' : 'engineering';
    }

    // 新建会话该落进哪个胶囊：看它要进的那个工作区里已有会话的归属，而不是
    // 看当前激活的是哪个胶囊。否则在工程胶囊里点学习工作区的新建，也会被塞
    // 上 study preset。工作区还没有任何会话时才退回当前激活的胶囊。
    function groupOfWorkspace(workspaceId, view) {
      if (!workspaceId) return view && view.active === 'study' ? 'study' : 'engineering';
      const items = (view && view.workspaces) || [];
      for (const item of items) {
        if (!item || item.workspaceId !== workspaceId || !Array.isArray(item.sessionIds)) continue;
        for (const sessionId of item.sessionIds) {
          if (groupOf(sessionId, view.byId, view.groups) === 'study') return 'study';
        }
        return 'engineering';
      }
      return view && view.active === 'study' ? 'study' : 'engineering';
    }

    function workspaceOfSession(sessionId, view) {
      const items = (view && view.workspaces) || [];
      for (const item of items) {
        if (!item || !item.workspaceId || !Array.isArray(item.sessionIds)) continue;
        if (item.sessionIds.indexOf(sessionId) >= 0) return item.workspaceId;
      }
      return null;
    }

    // CapsuleAnchor 每次渲染都会刷新它，预设补丁与事后补写都从这里读同一份快照。
    let liveView = { byId: null, workspaces: [], groups: {}, hiddenWorkspaces: {}, active: 'engineering' };

    function hiddenSetFor(hiddenWorkspaces, active) {
      const result = new Set();
      const perCapsule = hiddenWorkspaces && hiddenWorkspaces[active];
      if (perCapsule && typeof perCapsule === 'object') {
        for (const [workspaceId, hidden] of Object.entries(perCapsule)) {
          if (hidden === true) result.add(workspaceId);
        }
      }
      return result;
    }

    // ---- root list seat: inert component that portals the capsule DOM -----
    function CapsuleAnchor({ useSessions, useWorkspaces }) {
      const store = useStore();
      const byId = useSessions ? useSessions((s) => s.byId) : null;
      const workspaceItems = useWorkspaces ? useWorkspaces((s) => s.items) : null;
      const groups = store.groups || {};
      const hiddenWorkspaces = store.hiddenWorkspaces || {};
      const active = store.active;
      const viewRef = React.useRef({
        byId: null,
        workspaces: [],
        groups: {},
        hiddenWorkspaces: {},
        active: 'engineering',
      });
      viewRef.current = { byId, workspaces: workspaceItems || [], groups, hiddenWorkspaces, active };
      liveView = viewRef.current;
      const runRef = React.useRef(null);
      // Sessions that already existed when this plugin mounted, plus every id we
      // have already looked at. Only a *newly appearing* blank Session is ours
      // to stamp, so reloading never rewrites Sessions the user left alone.
      const seenRef = React.useRef(null);
      // Wall clock of the first frame. The sidebar's `byId` grows by lazy loads
      // long after mount, and those arrivals are older Sessions, not new ones;
      // comparing `updatedAt` against this instant is what tells them apart.
      const mountedAtRef = React.useRef(0);
      // Ids that were observed blank at least once. A Session is blank only
      // between creation and its first prompt, and `byId` keeps the row object
      // by reference, so a Session started on the study side records itself
      // here before the user's first keystroke can clear the flag.
      const wasBlankRef = React.useRef(new Set());

      React.useEffect(() => {
        loadState().catch(() => {});
      }, []);

      // DSH creates a new Session without a preset when the caller passes no
      // options (`uiWorkspace.startSession` drops it), so a Session started from
      // the study capsule landed in engineering. Two writes fix it: stamp the
      // study preset onto the freshly created blank Session (so the preset chip
      // and the log agree), and record an explicit capsule assignment (so the
      // row moves to the study side immediately, without waiting for the
      // projection push that the preset write triggers).
      React.useEffect(() => {
        if (!byId) return;
        const ids = Object.keys(byId);
        const wasBlank = wasBlankRef.current;
        // Record blankness for every row we can see, on every pass, before any
        // early return: it is the only signal that separates "a Session the
        // user just started" from "a Session that was already here".
        for (const id of ids) {
          if (!wasBlank.has(id) && byId[id] && byId[id].blank === true) wasBlank.add(id);
        }
        if (seenRef.current === null) {
          seenRef.current = new Set(ids);
          mountedAtRef.current = Date.now();
          return;
        }
        const seen = seenRef.current;
        const fresh = [];
        for (const id of ids) {
          if (!seen.has(id)) {
            seen.add(id);
            fresh.push(id);
          }
        }
        if (!fresh.length || active !== 'study') return;
        const service = agentPresetsService();
        // A late-arriving id from `byId` is usually an older Session being
        // lazily loaded, not one the user just started. `updatedAt` for those
        // predates the first frame, and only a Session that was observed blank
        // during this mount was genuinely started here — together they keep
        // opening a Workspace, or resuming an old Session, from moving that
        // Session's history onto the study side.
        const mountedAt = mountedAtRef.current;
        for (const id of fresh) {
          const row = byId[id];
          if (!row) continue;
          // Subagent sessions never show in the sidebar; leave them alone.
          if (row.origin === 'subagent') continue;
          if (!wasBlank.has(id)) continue;
          const touchedAt = typeof row.updatedAt === 'number' ? row.updatedAt : 0;
          if (touchedAt < mountedAt) continue;
          const preset = row.projectionValues && row.projectionValues.agentPreset;
          // The preset write only works while the Session is still blank (the
          // host refuses to change it after the first turn), so it is gated.
          if (row.blank === true && preset !== 'study') {
            if (service && typeof service.select === 'function') service.select(id, 'study').catch(() => {});
          }
          // The capsule assignment is not gated on `blank`: it must survive the
          // case where the user sends the first message before this effect
          // runs, and it is what `groupOf` reads first, so the row lands on the
          // study side even if the projection never catches up.
          if (groups[id] !== 'study') setGroup(id, 'study').catch(() => {});
        }
      }, [byId, active]);

      React.useEffect(() => {
        let raf = 0;
        const root = document.body || document.documentElement;
        let capsule = null;
        let pendingWorkspaceId = null;

        // Map sessionId -> workspaceId from the workspace snapshot so we can
        // hide a workspace's sessions together with its folder row.
        function sessionWorkspaceMap() {
          const map = new Map();
          for (const item of viewRef.current.workspaces) {
            if (!item || !item.workspaceId || !Array.isArray(item.sessionIds)) continue;
            for (const sessionId of item.sessionIds) map.set(sessionId, item.workspaceId);
          }
          return map;
        }

        function makeButton(group, label) {
          const button = document.createElement('button');
          button.type = 'button';
          button.className = 'dsh-capsule-btn';
          button.setAttribute('data-group', group);
          button.textContent = label;
          button.addEventListener('click', () => {
            setActive(group).catch(() => {});
          });
          return button;
        }

        function workspaceTitle(workspaceId) {
          for (const item of viewRef.current.workspaces) {
            if (item && item.workspaceId === workspaceId) {
              return item.title || item.path || workspaceId;
            }
          }
          return workspaceId;
        }

        // Restore chips: hidden rows are display:none, so the only way back is
        // an explicit control next to the capsule.
        function updateHiddenList() {
          if (!capsule) return;
          const list = capsule.querySelector('.dsh-capsule-hidden');
          if (!list) return;
          const hidden = hiddenSetFor(viewRef.current.hiddenWorkspaces, viewRef.current.active);
          list.replaceChildren();
          if (!hidden.size) {
            list.style.display = 'none';
            return;
          }
          list.style.display = '';
          const label = document.createElement('span');
          label.className = 'dsh-capsule-hidden-label';
          label.textContent = tt('hiddenPrefix');
          list.appendChild(label);
          for (const workspaceId of hidden) {
            const chip = document.createElement('button');
            chip.type = 'button';
            chip.className = 'dsh-capsule-hidden-chip';
            chip.setAttribute('data-restore-workspace', workspaceId);
            chip.textContent = workspaceTitle(workspaceId);
            chip.title = tt('showWorkspace');
            chip.addEventListener('click', () => {
              setWorkspaceHidden(workspaceId, false).catch(() => {});
            });
            list.appendChild(chip);
          }
        }

        function updateButtons() {
          if (!capsule) return;
          const active = viewRef.current.active;
          capsule.querySelectorAll('.dsh-capsule-btn').forEach((button) => {
            const on = button.getAttribute('data-group') === active;
            button.classList.toggle('is-active', on);
            button.setAttribute('aria-pressed', on ? 'true' : 'false');
            button.setAttribute('aria-selected', on ? 'true' : 'false');
          });
          const bar = capsule.querySelector('.dsh-study-capsule');
          if (bar) bar.style.setProperty('--capsule-index', active === 'study' ? '1' : '0');
          updateHiddenList();
        }

        function ensureCapsule() {
          const headers = root.querySelectorAll('[class*="sectionHeader"]');
          let header = null;
          for (const candidate of headers) {
            if (/工作区|会话|Workspaces|Sessions/i.test(candidate.textContent || '')) {
              header = candidate;
              break;
            }
          }
          if (!header && headers.length) header = headers[0];
          if (!header) return;
          if (!capsule || !capsule.isConnected) {
            capsule = document.createElement('div');
            capsule.className = 'dsh-study-capsule-wrap';
            capsule.dataset.plugin = PLUGIN;
            const bar = document.createElement('div');
            bar.className = 'dsh-study-capsule';
            bar.setAttribute('role', 'tablist');
            const indicator = document.createElement('span');
            indicator.className = 'dsh-capsule-indicator';
            indicator.setAttribute('aria-hidden', 'true');
            bar.appendChild(indicator);
            const engButton = makeButton('engineering', tt('engineering'));
            engButton.setAttribute('role', 'tab');
            const studyButton = makeButton('study', tt('study'));
            studyButton.setAttribute('role', 'tab');
            bar.appendChild(engButton);
            bar.appendChild(studyButton);
            const list = document.createElement('div');
            list.className = 'dsh-capsule-hidden';
            list.style.display = 'none';
            capsule.appendChild(bar);
            capsule.appendChild(list);
            header.parentNode.insertBefore(capsule, header.nextSibling);
          }
          updateButtons();
        }

        // The workspace ellipsis menu is hardcoded (rename/delete) with no
        // slot. Track which workspace's ellipsis was clicked, then inject a
        // hide/restore item into the freshly portaled [role=menu].
        function onCaptureClick(event) {
          const target = event.target instanceof Element ? event.target : null;
          if (!target) {
            pendingWorkspaceId = null;
            return;
          }
          const row = target.closest('[data-row-key^="workspace:"]');
          const button = target.closest('button');
          if (row && button && button !== target.closest('[role="menuitem"]')) {
            pendingWorkspaceId = (row.getAttribute('data-row-key') || '').slice('workspace:'.length) || null;
          } else {
            pendingWorkspaceId = null;
          }
        }

        function decorateMenus() {
          if (!pendingWorkspaceId) return;
          const workspaceId = pendingWorkspaceId;
          const menus = root.querySelectorAll('[role="menu"]');
          for (const menu of menus) {
            // The workspace menu is the only portaled menu whose items are
            // exactly the two hardcoded rename/delete rows. Session menus
            // come from slots and have a different item shape; skip those.
            const items = menu.querySelectorAll('button[role="menuitem"]');
            if (items.length !== 2) continue;
            if (menu.dataset.capsuleDecorated === workspaceId) continue;
            const hidden = hiddenSetFor(viewRef.current.hiddenWorkspaces, viewRef.current.active).has(workspaceId);
            const item = document.createElement('button');
            item.type = 'button';
            item.setAttribute('role', 'menuitem');
            item.className = items[0] ? items[0].className : '';
            item.setAttribute('data-capsule-workspace', workspaceId);
            item.textContent = hidden ? tt('showWorkspace') : tt('hideWorkspace');
            item.addEventListener('click', (event) => {
              event.stopPropagation();
              setWorkspaceHidden(workspaceId, !hidden).catch(() => {});
            });
            const deleteItem = items[items.length - 1];
            if (deleteItem && deleteItem.parentNode) deleteItem.parentNode.insertBefore(item, deleteItem);
            else menu.appendChild(item);
            menu.dataset.capsuleDecorated = workspaceId;
            // Consume once so a session menu opened later is not decorated.
            pendingWorkspaceId = null;
            return;
          }
        }

        function applyFilter() {
          const view = viewRef.current;
          const hidden = hiddenSetFor(view.hiddenWorkspaces, view.active);
          const sessionToWorkspace = sessionWorkspaceMap();
          const workspaceRows = root.querySelectorAll('[data-row-key^="workspace:"]');
          workspaceRows.forEach((row) => {
            const id = (row.getAttribute('data-row-key') || '').slice('workspace:'.length);
            if (row.style.display !== (hidden.has(id) ? 'none' : '')) {
              row.style.display = hidden.has(id) ? 'none' : '';
            }
          });
          const rows = root.querySelectorAll('[data-row-key^="session:"]');
          rows.forEach((row) => {
            const id = (row.getAttribute('data-row-key') || '').slice('session:'.length);
            const workspaceId = sessionToWorkspace.get(id);
            const hiddenByWorkspace = workspaceId && hidden.has(workspaceId);
            const want = !hiddenByWorkspace && groupOf(id, view.byId, view.groups) === view.active ? '' : 'none';
            if (row.style.display !== want) row.style.display = want;
          });
          decorateMenus();
        }

        function run() {
          if (raf) cancelAnimationFrame(raf);
          raf = requestAnimationFrame(() => {
            raf = 0;
            ensureCapsule();
            applyFilter();
          });
        }
        runRef.current = run;

        root.addEventListener('click', onCaptureClick, true);
        const observer = new MutationObserver(run);
        observer.observe(root, { childList: true, subtree: true });
        run();
        return () => {
          observer.disconnect();
          root.removeEventListener('click', onCaptureClick, true);
          if (raf) cancelAnimationFrame(raf);
          runRef.current = null;
          if (capsule && capsule.parentNode) capsule.parentNode.removeChild(capsule);
        };
      }, []);

      React.useEffect(() => {
        if (runRef.current) runRef.current();
      }, [active, groups, hiddenWorkspaces, byId, workspaceItems]);

      return null;
    }

    // ---- per-session menu row: manual capsule assignment -----------------
    function CapsuleMenuRow({ sessionId, useSessions }) {
      const store = useStore();
      const preset = useSessions
        ? useSessions((s) => {
            const row = s.byId[sessionId];
            return row && row.projectionValues ? row.projectionValues.agentPreset : undefined;
          })
        : undefined;
      const synthetic = { [sessionId]: { projectionValues: { agentPreset: preset } } };
      const group = groupOf(sessionId, synthetic, store.groups || {});
      const next = group === 'study' ? 'engineering' : 'study';
      const label = next === 'study' ? tt('toStudy') : tt('toEngineering');
      return h(
        'button',
        {
          type: 'button',
          className: 'dsh-capsule-menu-row',
          title: label,
          onClick: () => {
            setGroup(sessionId, next).catch(() => {});
          },
        },
        label,
      );
    }

    return {
      // uiWorkspace 是桌面版客户端才有的服务，npm CLI（rc.6）的 web 端没有它。
      // 声明进 inject 会让整个插件在 rc.6 上永远 pending（界面报 Failed to load
      // plugins），所以这里不声明，改为在 effect 里拿到就装、晚到就等它出现。
      inject: ['slots', 'locale'],
      apply(ctx) {
        // The preset write goes through the agent-preset remote surface; the
        // context is only read lazily inside the effect below, so no extra
        // inject is declared here.
        pluginCtx = ctx;

        // The sidebar's New Session button calls `uiWorkspace.startSession`
        // with a workspaceId only, so the Host creates the Session under the
        // default preset and the row lands in the engineering capsule. The
        // post-hoc effect below cannot always repair that (the preset write is
        // refused once the Session has a turn), so patch the creation call
        // itself: while the study capsule is active, every Session started
        // from the sidebar carries the study preset from the first frame.
        ctx.effect(() => {
          let restore = null;
          const install = () => {
            if (restore) return true;
            let workspace = null;
            try {
              workspace = typeof ctx.get === 'function' ? ctx.get('uiWorkspace') : null;
            } catch {
              workspace = null;
            }
            const original = workspace && workspace.startSession;
            if (typeof original !== 'function') return false;
            const patched = function startSession(workspaceId, options) {
              const preset = options && options.agentPreset;
              if (typeof preset === 'string' && preset) return original.call(this, workspaceId, options);
              // 目标工作区已经在学习胶囊里才补 preset；工程工作区的新建照旧走默认。
              if (groupOfWorkspace(workspaceId, liveView) !== 'study') {
                return original.call(this, workspaceId, options);
              }
              const next = { ...(options || {}), agentPreset: 'study' };
              // Keep the workspaceId the caller passed (it may be undefined, in
              // which case the service falls back to the current Workspace).
              return original.call(this, workspaceId, next);
            };
            workspace.startSession = patched;
            restore = () => {
              if (workspace.startSession === patched) workspace.startSession = original;
            };
            return true;
          };
          if (install()) return () => restore();
          // 服务还没注册：桌面版上它可能晚于本插件出现，等一会儿；rc.6 上它不存在，
          // 等满就放弃，不影响胶囊的其它部分。
          const timer = setInterval(() => {
            if (install()) clearInterval(timer);
          }, 250);
          const deadline = setTimeout(() => clearInterval(timer), 10000);
          return () => {
            clearInterval(timer);
            clearTimeout(deadline);
            if (restore) restore();
          };
        }, 'study-capsule-start-session');
        try {
          if (ctx.locale && typeof ctx.locale.register === 'function') {
            ctx.effect(
              () => ctx.locale.register(NS, { zh: MESSAGES.zh, en: MESSAGES.en }),
              'study-capsule-locale',
            );
            i18n.t = ctx.locale.bind(NS);
          }
        } catch (error) {
          i18n.t = null;
        }

        ctx.effect(() => {
          const head = document.head || document.body;
          const tag = document.createElement('style');
          tag.dataset.plugin = PLUGIN;
          tag.textContent = CSS;
          head.appendChild(tag);
          return () => {
            if (tag.parentNode) tag.parentNode.removeChild(tag);
            else tag.remove();
          };
        }, 'study-capsule-style');

        ctx.slots.inject('sidebar.footer.action', () =>
          ctx.slots.register(
            { name: 'sidebar.footer.action', id: 'dsh-study-capsule-anchor', order: 5, locale: NS },
            CapsuleAnchor,
          ),
        );

        ctx.slots.inject('sidebar.workspaces.session.menu.item', () =>
          ctx.slots.register(
            { name: 'sidebar.workspaces.session.menu.item', id: 'dsh-study-capsule-group', order: 500, locale: NS },
            CapsuleMenuRow,
          ),
        );
      },
    };
  },
});
