// 学习流引导页：装上插件后 DSH 设置里自动弹出来的初始化向导。
//
// 两个入口共用一个 Wizard：
//   · settings.onboarding —— 新装/空白会话时弹出来的引导页（和模型页的内测声明同一套机制）；
//     已经初始化过就立刻 complete()，什么都不画，不打扰老用户。
//   · settings.section（学习流）—— 以后想改档案、换错题本目录、加减科目时从设置里进来。
//
// 包里不带任何个人信息：省份、教材、年级、选科、段位、错题本目录都是这一页现填的。

window.__ModuleLoader__.load({
  id: '@dsh-study-kit/study-setup',
  factory(require) {
    const React = require('react');
    const h = React.createElement;
    const { useState, useEffect, useCallback, useRef } = React;

    const NS = 'dsh-study-setup';
    const API = '/api/dsh-study-setup';

    const LANG = (typeof navigator !== 'undefined' && /^zh/i.test(navigator.language || '')) ? 'zh' : 'en';
    const MESSAGES = {
      zh: {
        title: '把学习流配好',
        sectionTitle: '学习流档案',
        intro: '这几项决定 agent 怎么讲题、错题记到哪。全部留在本机，不上传。',
        step1: '你在哪、读什么',
        step2: '选科',
        step3: '错题本放哪',
        step4: '确认',
        省份: '省份',
        教材版本: '教材版本',
        年级: '年级',
        段位: '现在什么水平',
        段位Hint: '一句话就够，比如「函数基本会，立体几何还没学」',
        首选科目: '首选（3+1+2 的「1」）',
        再选科目: '再选两科（3+1+2 的「2」）',
        再选计数: (n) => `已选 ${n} / 2`,
        错题本科目: '错题本建哪几科',
        错题本科目Hint: '只到科目级。章节和模块你自己往里写，向导不替你拆。',
        有内容: '有题库和依赖图',
        没内容: '暂时没题库内容',
        数据根目录: '错题本目录（绝对路径）',
        用建议路径: '用默认位置',
        同意落盘: '我同意在这个目录里写错题、截图和证据（全部留在本机，不上传）',
        出卡: '出卡（需要装 dsh-genui）',
        persona补充: '还想让 agent 知道什么（可选）',
        personaHint: '会写进 persona.md，以后随时能改',
        上一步: '上一步',
        下一步: '下一步',
        开始使用: '开始使用',
        保存: '保存',
        以后再说: '以后再说',
        取消: '取消',
        完成: '完成',
        缺省份: '先填省份',
        缺教材: '先填教材版本',
        缺年级: '先填年级',
        缺段位: '用一句话说说现在什么水平',
        缺再选: '再选科目要正好两科',
        缺目录: '先填错题本目录',
        目录不绝对: '错题本目录得是绝对路径，比如 D:\\study-data 或 /home/you/study-data',
        缺同意: '得先同意落盘才会写文件',
        保存失败: '没写进去',
        加载失败: '读不到学习流配置',
        loading: '读取中…',
        已建: '新建',
        已存在: '已存在，没动',
        错题本: '错题本',
        画像: '画像骨架',
        无: '无',
        保存好了: '配好了',
        persona文件: 'persona.md',
        未覆盖科目: '这几科暂时没有题库和依赖图内容',
        汇总: (a) => `${a.省份} · ${a.教材版本} · ${a.年级} · ${a.首选科目} + ${a.再选科目.join('、')}`,
        汇总目录: (a) => `错题本：${a.数据根目录}`,
        汇总科目: (a) => `科目：${a.错题本科目.join('、')}`,
      },
      en: {
        title: 'Set up study flow',
        sectionTitle: 'Study profile',
        intro: 'These decide how the agent explains things and where mistakes are stored. Everything stays on this machine.',
        step1: 'Where you are',
        step2: 'Subjects',
        step3: 'Mistake book',
        step4: 'Confirm',
        省份: 'Province',
        教材版本: 'Textbook edition',
        年级: 'Grade',
        段位: 'Current level',
        段位Hint: 'One sentence is enough',
        首选科目: 'First choice (the "1" of 3+1+2)',
        再选科目: 'Pick two more (the "2" of 3+1+2)',
        再选计数: (n) => `${n} / 2 picked`,
        错题本科目: 'Subjects to create',
        错题本科目Hint: 'Subject level only. Chapters and modules are yours to write.',
        有内容: 'has question bank and graph',
        没内容: 'no question bank yet',
        数据根目录: 'Mistake book folder (absolute path)',
        用建议路径: 'Use default',
        同意落盘: 'I agree that mistakes, screenshots and evidence are written into this folder (local only)',
        出卡: 'Cards (needs dsh-genui)',
        persona补充: 'Anything else the agent should know (optional)',
        personaHint: 'Goes into persona.md; edit it any time',
        上一步: 'Back',
        下一步: 'Next',
        开始使用: 'Start',
        保存: 'Save',
        以后再说: 'Later',
        取消: 'Cancel',
        完成: 'Done',
        缺省份: 'Province is required',
        缺教材: 'Textbook edition is required',
        缺年级: 'Grade is required',
        缺段位: 'Say one sentence about the current level',
        缺再选: 'Pick exactly two more subjects',
        缺目录: 'Mistake book folder is required',
        目录不绝对: 'The folder must be an absolute path',
        缺同意: 'Consent is required before anything is written',
        保存失败: 'Nothing was written',
        加载失败: 'Cannot read the study config',
        loading: 'Loading…',
        已建: 'created',
        已存在: 'already there, untouched',
        错题本: 'Mistake books',
        画像: 'Profile skeleton',
        无: 'none',
        保存好了: 'All set',
        persona文件: 'persona.md',
        未覆盖科目: 'No question bank or graph for these subjects yet',
        汇总: (a) => `${a.省份} · ${a.教材版本} · ${a.年级} · ${a.首选科目} + ${a.再选科目.join('、')}`,
        汇总目录: (a) => `Folder: ${a.数据根目录}`,
        汇总科目: (a) => `Subjects: ${a.错题本科目.join('、')}`,
      },
    };
    const T = MESSAGES[LANG];
    const tt = (key, ...args) => {
      const v = T[key];
      return typeof v === 'function' ? v(...args) : (v === undefined ? key : v);
    };

    const EMPTY = {
      省份: '',
      教材版本: '',
      年级: '',
      首选科目: '',
      再选科目: [],
      段位: '',
      数据根目录: '',
      同意落盘: false,
      出卡: true,
      persona补充: '',
      错题本科目: [],
    };

    function fromConfig(config, options) {
      if (!config) {
        return { ...EMPTY, 首选科目: options.首选科目[0] || '', 错题本科目: [...(options.基础科目 || [])] };
      }
      return {
        省份: config['省份'] || '',
        教材版本: config['教材版本'] || '',
        年级: config['年级'] || '',
        首选科目: config['首选科目'] || '',
        再选科目: Array.isArray(config['再选科目']) ? [...config['再选科目']] : [],
        段位: config['段位'] || '',
        数据根目录: config['数据根目录'] || '',
        同意落盘: true,
        出卡: config['出卡'] !== false,
        persona补充: '',
        错题本科目: Array.isArray(config['错题本科目']) ? [...config['错题本科目']] : [],
      };
    }

    function isAbsolute(value) {
      return /^([A-Za-z]:[\\/]|\/|\\\\)/.test(String(value || '').trim());
    }

    const CSS = `
.ss-overlay{position:fixed;inset:0;z-index:2147483000;display:flex;align-items:flex-start;justify-content:center;
  padding:6vh 20px 24px;overflow:auto;background:rgba(15,23,42,.5)}
.ss-panel{width:min(580px,100%);border-radius:var(--dsw-radius-lg,14px);
  background:var(--dsw-alias-bg-layer-1,#fff);color:var(--dsw-alias-label-primary,#111827);
  border:.5px solid var(--dsw-alias-border-l1,rgba(15,23,42,.1));
  box-shadow:0 24px 64px rgba(15,23,42,.3);padding:22px 24px 20px}
.ss-inline{width:100%;color:var(--dsw-alias-label-primary,#111827)}
.ss-title{margin:0 0 4px;font-size:18px;line-height:1.4;font-weight:600}
.ss-intro{margin:0 0 14px;font-size:13px;line-height:1.6;color:var(--dsw-alias-label-secondary,#4b5563)}
.ss-steps{display:flex;gap:6px;margin:0 0 16px;flex-wrap:wrap}
.ss-step{font-size:12px;line-height:1;padding:5px 9px;border-radius:999px;
  color:var(--dsw-alias-label-tertiary,#9aa1ab);background:var(--dsw-alias-interactive-bg-hover,rgba(15,23,42,.04))}
.ss-step.is-on{color:var(--dsw-alias-state-business-primary,#4176e6);font-weight:600}
.ss-field{margin:0 0 14px}
.ss-label{display:block;margin:0 0 6px;font-size:13px;font-weight:600}
.ss-hint{margin:6px 0 0;font-size:12px;line-height:1.6;color:var(--dsw-alias-label-caption,#b0b6bf)}
.ss-input,.ss-textarea{width:100%;box-sizing:border-box;font:inherit;font-size:14px;line-height:1.5;
  padding:8px 10px;border-radius:var(--dsw-radius-md,8px);color:inherit;
  background:var(--dsw-alias-bg-layer-2,#f7f8fa);border:.5px solid var(--dsw-alias-border-l2,rgba(15,23,42,.16))}
.ss-textarea{min-height:70px;resize:vertical}
.ss-input:focus-visible,.ss-textarea:focus-visible{outline:2px solid var(--dsw-alias-state-business-primary,#4176e6);outline-offset:1px}
.ss-chips{display:flex;gap:8px;flex-wrap:wrap}
.ss-chip{font:inherit;font-size:13px;line-height:1;padding:8px 12px;border-radius:999px;cursor:pointer;
  color:var(--dsw-alias-label-secondary,#4b5563);background:var(--dsw-alias-interactive-bg-hover,rgba(15,23,42,.04));
  border:.5px solid transparent}
.ss-chip:hover{border-color:var(--dsw-alias-border-l2,rgba(15,23,42,.16))}
.ss-chip.is-on{color:var(--dsw-alias-state-business-primary,#4176e6);font-weight:600;
  border-color:color-mix(in srgb,var(--dsw-alias-state-business-primary,#4176e6) 40%,transparent)}
.ss-chip small{display:block;margin-top:4px;font-size:11px;font-weight:400;color:var(--dsw-alias-label-caption,#b0b6bf)}
.ss-check{display:flex;gap:8px;align-items:flex-start;margin:0 0 12px;font-size:13px;line-height:1.6;cursor:pointer}
.ss-check input{margin-top:3px}
.ss-row{display:flex;gap:8px;align-items:center}
.ss-row .ss-input{flex:1}
.ss-actions{display:flex;gap:8px;align-items:center;margin-top:18px;flex-wrap:wrap}
.ss-spacer{flex:1}
.ss-btn{font:inherit;font-size:13px;line-height:1;padding:9px 14px;border-radius:var(--dsw-radius-md,8px);cursor:pointer;
  color:var(--dsw-alias-label-secondary,#4b5563);background:var(--dsw-alias-interactive-bg-hover,rgba(15,23,42,.04));
  border:.5px solid var(--dsw-alias-border-l1,rgba(15,23,42,.1))}
.ss-btn:hover{background:color-mix(in srgb,var(--dsw-alias-label-primary,#111827) 8%,transparent)}
.ss-btn:focus-visible{outline:2px solid var(--dsw-alias-state-business-primary,#4176e6);outline-offset:1px}
.ss-btn.is-primary{color:#fff;background:var(--dsw-alias-state-business-primary,#4176e6);border-color:transparent;font-weight:600}
.ss-btn[disabled]{opacity:.55;cursor:default}
.ss-error{margin:12px 0 0;font-size:13px;line-height:1.6;color:#d64545}
.ss-summary{margin:0 0 8px;font-size:13px;line-height:1.7;color:var(--dsw-alias-label-secondary,#4b5563)}
.ss-list{margin:6px 0 0;padding-left:18px;font-size:13px;line-height:1.7}
.ss-muted{color:var(--dsw-alias-label-caption,#b0b6bf)}
`;

    function Field({ label, hint, children }) {
      return h('div', { className: 'ss-field' },
        h('label', { className: 'ss-label' }, label),
        children,
        hint ? h('p', { className: 'ss-hint' }, hint) : null,
      );
    }

    function Chip({ on, onClick, children }) {
      return h('button', {
        type: 'button',
        className: 'ss-chip' + (on ? ' is-on' : ''),
        'aria-pressed': on ? 'true' : 'false',
        onClick,
      }, children);
    }

    function Wizard({ variant, initial, options, suggestion, onDone, onCancel }) {
      const [form, setForm] = useState(initial);
      const [step, setStep] = useState(0);
      const [error, setError] = useState('');
      const [saving, setSaving] = useState(false);
      const [result, setResult] = useState(null);
      const set = useCallback((key, value) => {
        setForm((prev) => ({ ...prev, [key]: value }));
      }, []);

      // 选科变了就把新选的科目并进错题本清单；已经手动去掉的科目不替他加回来。
      const chosenKey = [form.首选科目, ...form.再选科目].filter(Boolean).join('|');
      useEffect(() => {
        const wanted = chosenKey ? chosenKey.split('|') : [];
        setForm((prev) => {
          const next = [...new Set([...prev.错题本科目, ...wanted])];
          return next.length === prev.错题本科目.length ? prev : { ...prev, 错题本科目: next };
        });
      }, [chosenKey]);

      const subjectChoices = [...new Set([
        ...(options.基础科目 || []),
        form.首选科目,
        ...form.再选科目,
        ...form.错题本科目,
      ].filter(Boolean))];
      const covered = new Set(options.有内容科目 || []);

      const toggleSecond = (subject) => {
        setForm((prev) => {
          const has = prev.再选科目.includes(subject);
          if (has) return { ...prev, 再选科目: prev.再选科目.filter((s) => s !== subject) };
          if (prev.再选科目.length >= 2) return prev;
          return { ...prev, 再选科目: [...prev.再选科目, subject] };
        });
      };

      const toggleBook = (subject) => {
        setForm((prev) => {
          const has = prev.错题本科目.includes(subject);
          return {
            ...prev,
            错题本科目: has
              ? prev.错题本科目.filter((s) => s !== subject)
              : [...prev.错题本科目, subject],
          };
        });
      };

      const check = (index) => {
        if (index === 0) {
          if (!form.省份.trim()) return tt('缺省份');
          if (!form.教材版本.trim()) return tt('缺教材');
          if (!form.年级.trim()) return tt('缺年级');
          if (!form.段位.trim()) return tt('缺段位');
        }
        if (index === 1 && form.再选科目.length !== 2) return tt('缺再选');
        if (index === 2) {
          if (!form.数据根目录.trim()) return tt('缺目录');
          if (!isAbsolute(form.数据根目录)) return tt('目录不绝对');
          if (!form.同意落盘) return tt('缺同意');
        }
        return '';
      };

      const next = () => {
        const bad = check(step);
        if (bad) {
          setError(bad);
          return;
        }
        setError('');
        setStep((s) => s + 1);
      };

      const save = async () => {
        const bad = check(2);
        if (bad) {
          setError(bad);
          return;
        }
        setError('');
        setSaving(true);
        try {
          const res = await fetch(`${API}/save`, {
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify(form),
          });
          const out = await res.json();
          if (!out || out.已初始化 !== true) {
            setError((out && out.错误) || tt('保存失败'));
            return;
          }
          setResult(out);
        } catch (err) {
          setError(String((err && err.message) || err));
        } finally {
          setSaving(false);
        }
      };

      const steps = [tt('step1'), tt('step2'), tt('step3'), tt('step4')];
      const body = result ? null : (() => {
        if (step === 0) {
          return h(React.Fragment, null,
            h(Field, { label: tt('省份') },
              h('input', {
                className: 'ss-input', value: form.省份,
                onChange: (e) => set('省份', e.target.value),
              })),
            h(Field, { label: tt('教材版本') },
              h('input', {
                className: 'ss-input', value: form.教材版本,
                onChange: (e) => set('教材版本', e.target.value),
              })),
            h(Field, { label: tt('年级') },
              h('input', {
                className: 'ss-input', value: form.年级,
                onChange: (e) => set('年级', e.target.value),
              })),
            h(Field, { label: tt('段位'), hint: tt('段位Hint') },
              h('input', {
                className: 'ss-input', value: form.段位,
                onChange: (e) => set('段位', e.target.value),
              })),
          );
        }
        if (step === 1) {
          return h(React.Fragment, null,
            h(Field, { label: tt('首选科目') },
              h('div', { className: 'ss-chips' },
                (options.首选科目 || []).map((subject) => h(Chip, {
                  key: subject,
                  on: form.首选科目 === subject,
                  onClick: () => set('首选科目', subject),
                }, subject)))),
            h(Field, { label: tt('再选科目'), hint: tt('再选计数', form.再选科目.length) },
              h('div', { className: 'ss-chips' },
                (options.再选科目 || []).map((subject) => h(Chip, {
                  key: subject,
                  on: form.再选科目.includes(subject),
                  onClick: () => toggleSecond(subject),
                }, subject)))),
            h(Field, { label: tt('错题本科目'), hint: tt('错题本科目Hint') },
              h('div', { className: 'ss-chips' },
                subjectChoices.map((subject) => h(Chip, {
                  key: subject,
                  on: form.错题本科目.includes(subject),
                  onClick: () => toggleBook(subject),
                }, subject,
                h('small', null, covered.has(subject) ? tt('有内容') : tt('没内容')))))),
          );
        }
        if (step === 2) {
          return h(React.Fragment, null,
            h(Field, { label: tt('数据根目录') },
              h('div', { className: 'ss-row' },
                h('input', {
                  className: 'ss-input', value: form.数据根目录,
                  onChange: (e) => set('数据根目录', e.target.value),
                }),
                h('button', {
                  type: 'button', className: 'ss-btn',
                  onClick: () => set('数据根目录', suggestion || ''),
                }, tt('用建议路径')))),
            h('label', { className: 'ss-check' },
              h('input', {
                type: 'checkbox', checked: form.同意落盘,
                onChange: (e) => set('同意落盘', e.target.checked),
              }),
              h('span', null, tt('同意落盘'))),
            h('label', { className: 'ss-check' },
              h('input', {
                type: 'checkbox', checked: form.出卡,
                onChange: (e) => set('出卡', e.target.checked),
              }),
              h('span', null, tt('出卡'))),
            h(Field, { label: tt('persona补充'), hint: tt('personaHint') },
              h('textarea', {
                className: 'ss-textarea', value: form.persona补充,
                onChange: (e) => set('persona补充', e.target.value),
              })),
          );
        }
        return h('div', null,
          h('p', { className: 'ss-summary' }, tt('汇总', form)),
          h('p', { className: 'ss-summary' }, tt('汇总目录', form)),
          h('p', { className: 'ss-summary' }, tt('汇总科目', form)),
          h('p', { className: 'ss-hint' }, tt('段位') + '：' + form.段位),
        );
      })();

      const resultView = result ? h('div', null,
        h('p', { className: 'ss-title' }, tt('保存好了')),
        h('p', { className: 'ss-summary' }, `${tt('错题本')}：${tt('已建')} ${(result.错题本 && result.错题本.已建 || []).join('、') || tt('无')}；${tt('已存在')} ${(result.错题本 && result.错题本.已存在 || []).join('、') || tt('无')}`),
        h('p', { className: 'ss-summary' }, `${tt('画像')}：${tt('已建')} ${(result.画像 && result.画像.已建 || []).join('、') || tt('无')}`),
        h('p', { className: 'ss-summary' }, `${tt('persona文件')}：${result.persona文件}`),
        Array.isArray(result.未覆盖科目) && result.未覆盖科目.length
          ? h('p', { className: 'ss-hint' }, `${tt('未覆盖科目')}：${result.未覆盖科目.join('、')}`)
          : null,
        result.提示 ? h('p', { className: 'ss-hint' }, result.提示) : null,
      ) : null;

      const actions = result
        ? h('div', { className: 'ss-actions' },
          h('span', { className: 'ss-spacer' }),
          h('button', { type: 'button', className: 'ss-btn is-primary', onClick: onDone }, tt('完成')))
        : h('div', { className: 'ss-actions' },
          step > 0
            ? h('button', { type: 'button', className: 'ss-btn', onClick: () => { setError(''); setStep((s) => s - 1); } }, tt('上一步'))
            : null,
          h('span', { className: 'ss-spacer' }),
          variant === 'modal'
            ? h('button', { type: 'button', className: 'ss-btn', onClick: onCancel }, tt('以后再说'))
            : h('button', { type: 'button', className: 'ss-btn', onClick: onCancel }, tt('取消')),
          step < 3
            ? h('button', { type: 'button', className: 'ss-btn is-primary', onClick: next }, tt('下一步'))
            : h('button', {
              type: 'button', className: 'ss-btn is-primary', disabled: saving, onClick: save,
            }, saving ? tt('loading') : (variant === 'modal' ? tt('开始使用') : tt('保存'))));

      const dialog = variant === 'modal'
        ? { role: 'dialog', 'aria-modal': 'true', 'aria-label': tt('title') }
        : {};
      return h('div', { className: variant === 'modal' ? 'ss-panel' : 'ss-inline', ...dialog },
        variant === 'modal'
          ? h('h2', { className: 'ss-title' }, tt('title'))
          : h('h3', { className: 'ss-title' }, tt('sectionTitle')),
        h('p', { className: 'ss-intro' }, tt('intro')),
        result ? null : h('div', { className: 'ss-steps' },
          steps.map((name, index) => h('span', {
            key: name,
            className: 'ss-step' + (index === step ? ' is-on' : ''),
          }, `${index + 1}. ${name}`))),
        body,
        resultView,
        error ? h('p', { className: 'ss-error', role: 'alert' }, error) : null,
        actions,
      );
    }

    function useStudyState() {
      const [state, setState] = useState(null);
      const [failed, setFailed] = useState('');
      useEffect(() => {
        let alive = true;
        fetch(`${API}/state`)
          .then((res) => res.json())
          .then((data) => { if (alive) setState(data); })
          .catch((err) => { if (alive) setFailed(String((err && err.message) || err)); });
        return () => { alive = false; };
      }, []);
      return { state, failed };
    }

    // 引导页：没初始化才画。已经初始化过就立刻 complete()，让设置外壳接着放下一步。
    function OnboardingStep(props) {
      const { complete, explicit } = props;
      const { state, failed } = useStudyState();
      const finished = useRef(false);
      const finish = useCallback(() => {
        if (finished.current) return;
        finished.current = true;
        complete();
      }, [complete]);

      const settled = Boolean(state && state.initialized && !explicit);
      useEffect(() => {
        if (settled) finish();
      }, [settled, finish]);

      if (failed) return h('div', { className: 'ss-inline' }, h('p', { className: 'ss-error' }, `${tt('加载失败')}：${failed}`));
      if (!state || settled) return null;

      return h('div', { className: 'ss-overlay' },
        h(Wizard, {
          variant: 'modal',
          initial: fromConfig(state.config, state.options),
          options: state.options,
          suggestion: state.建议根目录,
          onDone: finish,
          onCancel: finish,
        }));
    }

    // 设置里的常驻入口：以后改档案、加减科目都从这里来。
    function SettingsSection(props) {
      const { close } = props;
      const { state, failed } = useStudyState();
      if (failed) return h('div', { className: 'ss-inline' }, h('p', { className: 'ss-error' }, `${tt('加载失败')}：${failed}`));
      if (!state) return h('div', { className: 'ss-inline' }, h('p', { className: 'ss-hint' }, tt('loading')));
      return h(Wizard, {
        variant: 'inline',
        initial: fromConfig(state.config, state.options),
        options: state.options,
        suggestion: state.建议根目录,
        onDone: close,
        onCancel: close,
      });
    }

    return {
      inject: ['slots', 'locale'],
      apply(ctx) {
        ctx.effect(() => {
          const tag = document.createElement('style');
          tag.setAttribute('data-plugin', NS);
          tag.textContent = CSS;
          document.head.appendChild(tag);
          return () => { if (tag.parentNode) tag.parentNode.removeChild(tag); else tag.remove(); };
        }, 'study-setup-style');
        ctx.effect(() => ctx.locale.register(NS, {
          zh: { nav: '学习流' },
          en: { nav: 'Study flow' },
        }), 'study-setup-locale');
        ctx.slots.inject('settings.onboarding', function* () {
          yield ctx.slots.register({
            name: 'settings.onboarding', id: 'study-setup', order: 50, locale: NS,
          }, OnboardingStep);
        });
        ctx.slots.inject('settings.section', function* () {
          yield ctx.slots.register({
            name: 'settings.section', id: 'study', order: 60, label: '学习流', locale: NS,
          }, SettingsSection);
        });
      },
    };
  },
});
