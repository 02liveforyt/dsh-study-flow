import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { apply } from '../index.js';

function harness(overrides = {}) {
  const sections = [];
  const tools = new Map();
  const routes = new Map();
  const ctx = {
    systemPrompt: {
      section: (def) => {
        sections.push(def);
        return () => {};
      },
      ...overrides.systemPrompt,
    },
    tools: {
      register: (def) => {
        tools.set(def.name, def);
        return () => {};
      },
    },
    logger: { warn: () => {} },
    effect: (fn) => {
      fn();
      return () => {};
    },
    // 真实 cordis 的 ctx.inject 会等服务出现后再跑回调；这里 webServer 立刻就在。
    inject: (deps, callback) => {
      callback({
        webServer: {
          register: (route) => {
            routes.set(route.path, route);
            return () => {};
          },
        },
        effect: (fn) => {
          fn();
          return () => {};
        },
      });
      return () => {};
    },
  };
  // 用 defineProperties 而不是展开：展开会把 getter 求值掉，测不出「读属性就抛错」。
  if (overrides.ctx) Object.defineProperties(ctx, Object.getOwnPropertyDescriptors(overrides.ctx));
  apply(ctx);
  return { sections, tools, routes, sectionText: () => sections[0].text() };
}

function genuiLayers(names) {
  return {
    layers: {
      global: { sections: { values: () => names.map((name) => ({ name })) } },
    },
  };
}

function sandbox(t) {
  const base = mkdtempSync(path.join(os.tmpdir(), 'dsh-study-setup-'));
  const home = path.join(base, 'home');
  const root = path.join(base, 'study-data');
  const previous = process.env.DSH_STUDY_HOME;
  process.env.DSH_STUDY_HOME = home;
  t.after(() => {
    if (previous === undefined) delete process.env.DSH_STUDY_HOME;
    else process.env.DSH_STUDY_HOME = previous;
    rmSync(base, { recursive: true, force: true });
  });
  return { home, root, configFile: path.join(home, 'config.json'), personaFile: path.join(root, 'persona.md') };
}

function answers(root, overrides = {}) {
  return {
    省份: '测试省',
    教材版本: '人教版',
    年级: '高二',
    首选科目: '物理',
    再选科目: ['化学', '生物'],
    段位: '函数基本会，立体几何还没学',
    数据根目录: root,
    同意落盘: true,
    ...overrides,
  };
}

function bookFile(root, subject) {
  return path.join(root, subject, '易错点', `${subject}易错点.md`);
}

// 路由 handler 吃的是 node 的 req/res，这里给一个够用的假壳。
function callRoute(route, { method = 'GET', body = '', remote = '127.0.0.1' } = {}) {
  return new Promise((resolve) => {
    const chunks = body ? [Buffer.from(body, 'utf8')] : [];
    const req = {
      method,
      socket: { remoteAddress: remote },
      on(event, handler) {
        if (event === 'data') for (const chunk of chunks) handler(chunk);
        if (event === 'end') setTimeout(handler, 0);
        return req;
      },
    };
    const res = {
      status: 0,
      headers: null,
      text: '',
      writeHead(status, headers) {
        this.status = status;
        this.headers = headers;
      },
      end(chunk) {
        this.text = chunk ? chunk.toString('utf8') : '';
        resolve({ status: this.status, headers: this.headers, json: this.text ? JSON.parse(this.text) : null });
      },
    };
    route.handler(req, res);
  });
}

test('注册了一个提示词章节、一个 study_setup 工具和两条 web 路由', () => {
  const { sections, tools, routes } = harness();
  assert.equal(sections.length, 1);
  assert.equal(sections[0].name, 'study:onboarding');
  assert.ok(tools.has('study_setup'));
  assert.ok(routes.has('/api/dsh-study-setup/state'));
  assert.ok(routes.has('/api/dsh-study-setup/save'));
});

test('没初始化时注入的是引导文案', (t) => {
  sandbox(t);
  const { sectionText } = harness();
  const text = sectionText();
  assert.match(text, /学习流还没初始化/);
  assert.match(text, /他没点头之前不要写任何文件/);
});

test('没同意落盘就什么都不写', async (t) => {
  const box = sandbox(t);
  const { tools } = harness();
  const result = await tools.get('study_setup').execute(answers(box.root, { 同意落盘: false }));
  assert.equal(result.已初始化, false);
  assert.equal(existsSync(box.configFile), false);
  assert.equal(existsSync(box.root), false);
});

test('选科数量不对就报错，不写文件', async (t) => {
  const box = sandbox(t);
  const { tools } = harness();
  const result = await tools.get('study_setup').execute(answers(box.root, { 再选科目: ['化学', '生物', '政治'] }));
  assert.equal(result.已初始化, false);
  assert.match(result.错误, /正好两科/);
  assert.equal(existsSync(box.configFile), false);
});

test('相对路径不写文件', async (t) => {
  const box = sandbox(t);
  const { tools } = harness();
  const result = await tools.get('study_setup').execute(answers(box.root, { 数据根目录: 'study-data' }));
  assert.equal(result.已初始化, false);
  assert.match(result.错误, /绝对路径/);
  assert.equal(existsSync(box.configFile), false);
});

test('正常初始化会写配置和 persona', async (t) => {
  const box = sandbox(t);
  const { tools } = harness();
  const result = await tools.get('study_setup').execute(answers(box.root, { persona补充: '别给我讲太多公式推导' }));
  assert.equal(result.已初始化, true);

  const config = JSON.parse(readFileSync(box.configFile, 'utf8'));
  assert.equal(config.省份, '测试省');
  assert.equal(config.教材版本, '人教版');
  assert.equal(config.首选科目, '物理');
  assert.deepEqual(config.再选科目, ['化学', '生物']);
  assert.equal(config.数据根目录, box.root);
  assert.equal(config.同意落盘, true);

  const persona = readFileSync(box.personaFile, 'utf8');
  assert.match(persona, /人教版/);
  assert.match(persona, /物理 \+ 化学、生物/);
  assert.match(persona, /别给我讲太多公式推导/);
});

test('初始化后提示词里带配置和 persona', async (t) => {
  const box = sandbox(t);
  const { tools, sectionText } = harness();
  await tools.get('study_setup').execute(answers(box.root));
  const text = sectionText();
  assert.match(text, /测试省/);
  assert.match(text, /人教版/);
  assert.match(text, /高二/);
  assert.match(text, /物理 \+ 化学、生物/);
  assert.match(text, /函数基本会/);
  assert.match(text, /教学约定/);
});

test('重跑向导不覆盖用户改过的 persona', async (t) => {
  const box = sandbox(t);
  const { tools } = harness();
  await tools.get('study_setup').execute(answers(box.root));
  writeFileSync(box.personaFile, `${readFileSync(box.personaFile, 'utf8')}\n- 我自己加的一条\n`, 'utf8');

  const result = await tools.get('study_setup').execute(answers(box.root, { 年级: '高三' }));
  assert.equal(result.已初始化, true);
  assert.equal(result.persona, '已存在，未覆盖');
  assert.match(readFileSync(box.personaFile, 'utf8'), /我自己加的一条/);
  assert.equal(JSON.parse(readFileSync(box.configFile, 'utf8')).年级, '高三');
});

test('persona 里的花括号不会原样进提示词', async (t) => {
  const box = sandbox(t);
  const { tools, sectionText } = harness();
  await tools.get('study_setup').execute(answers(box.root));
  writeFileSync(box.personaFile, '我讨厌 {{变量}} 这种写法\n', 'utf8');
  const text = sectionText();
  assert.equal(text.includes('{{'), false);
  assert.match(text, /我讨厌 \(变量\) 这种写法/);
});

test('选到没内容的科目会提示，配置照写', async (t) => {
  const box = sandbox(t);
  const { tools, sectionText } = harness();
  const result = await tools.get('study_setup').execute(answers(box.root, { 再选科目: ['政治', '地理'] }));
  assert.equal(result.已初始化, true);
  assert.deepEqual(result.未覆盖科目, ['政治', '地理']);
  assert.match(result.提示, /没有依赖图和题库内容/);
  assert.match(sectionText(), /别给这几科编题/);
});

test('首选历史也算没覆盖', async (t) => {
  const box = sandbox(t);
  const { tools } = harness();
  const result = await tools.get('study_setup').execute(answers(box.root, { 首选科目: '历史' }));
  assert.deepEqual(result.未覆盖科目, ['历史']);
});

test('出卡默认开，检测不到 genui 时说清楚', async (t) => {
  const box = sandbox(t);
  const { tools, sectionText } = harness();
  await tools.get('study_setup').execute(answers(box.root));
  assert.equal(JSON.parse(readFileSync(box.configFile, 'utf8')).出卡, true);
  assert.match(sectionText(), /出卡：开（没法检测 genui 装没装）/);
});

test('出卡关掉就不让模型输出 schemaJson', async (t) => {
  const box = sandbox(t);
  const { tools, sectionText } = harness();
  await tools.get('study_setup').execute(answers(box.root, { 出卡: false }));
  assert.equal(JSON.parse(readFileSync(box.configFile, 'utf8')).出卡, false);
  const text = sectionText();
  assert.match(text, /出卡：关/);
  assert.match(text, /不要输出/);
});

test('检测到 genui 章节就说已就绪', async (t) => {
  const box = sandbox(t);
  const { tools, sectionText } = harness({ systemPrompt: genuiLayers(['genui:cards']) });
  await tools.get('study_setup').execute(answers(box.root));
  assert.match(sectionText(), /出卡：开（已检测到 genui）/);
});

test('没检测到 genui 就明说卡片渲染不出来', async (t) => {
  const box = sandbox(t);
  const { tools, sectionText } = harness({ systemPrompt: genuiLayers(['harness:identity']) });
  await tools.get('study_setup').execute(answers(box.root));
  const text = sectionText();
  assert.match(text, /没检测到 dsh-genui/);
  assert.match(text, /卡片渲染不出来/);
});

test('出卡关掉时即使检测到 genui 也不出卡', async (t) => {
  const box = sandbox(t);
  const { tools, sectionText } = harness({ systemPrompt: genuiLayers(['genui:cards']) });
  await tools.get('study_setup').execute(answers(box.root, { 出卡: false }));
  assert.match(sectionText(), /出卡：关/);
});

test('读 ctx.scope 会抛错时照样检测得到 genui', async (t) => {
  const box = sandbox(t);
  const { tools, sectionText } = harness({
    systemPrompt: genuiLayers(['genui:cards']),
    ctx: {
      get scope() {
        throw new Error('cannot get property "scope" without inject');
      },
    },
  });
  await tools.get('study_setup').execute(answers(box.root));
  assert.match(sectionText(), /出卡：开（已检测到 genui）/);
});

test('genui 章节注册在作用域层也算装上了', async (t) => {
  const box = sandbox(t);
  const { tools, sectionText } = harness({
    systemPrompt: {
      layers: {
        global: { sections: { values: () => [] } },
        scoped: new Map([['agent', { sections: { values: () => [{ name: 'genui:cards' }] } }]]),
      },
    },
  });
  await tools.get('study_setup').execute(answers(box.root));
  assert.match(sectionText(), /出卡：开（已检测到 genui）/);
});

test('错题本只建到科目级：语数外加他选的三科', async (t) => {
  const box = sandbox(t);
  const { tools } = harness();
  const result = await tools.get('study_setup').execute(answers(box.root));
  assert.deepEqual(result.错题本.已建, ['语文', '数学', '英语', '物理', '化学', '生物']);

  for (const subject of ['语文', '数学', '英语', '物理', '化学', '生物']) {
    const text = readFileSync(bookFile(box.root, subject), 'utf8');
    assert.match(text, /^### A\. 易错点$/m);
    assert.match(text, /^### B\. 易忘知识$/m);
    // 科目目录里只有易错点这一层，没有章节/模块文件。
    assert.deepEqual(readdirSync(path.join(box.root, subject)), ['易错点']);
    assert.deepEqual(readdirSync(path.join(box.root, subject, '易错点')), [`${subject}易错点.md`]);
  }
  assert.deepEqual(JSON.parse(readFileSync(box.configFile, 'utf8')).错题本科目, ['语文', '数学', '英语', '物理', '化学', '生物']);
});

test('错题本科目可以只挑他要的几科', async (t) => {
  const box = sandbox(t);
  const { tools } = harness();
  const result = await tools.get('study_setup').execute(answers(box.root, { 错题本科目: ['数学', '物理'] }));
  assert.deepEqual(result.错题本.已建, ['数学', '物理']);
  assert.equal(existsSync(bookFile(box.root, '化学')), false);
  assert.equal(existsSync(path.join(box.root, '化学')), false);
});

test('重跑向导不覆盖已经写过的错题本', async (t) => {
  const box = sandbox(t);
  const { tools } = harness();
  await tools.get('study_setup').execute(answers(box.root, { 错题本科目: ['数学'] }));
  const file = bookFile(box.root, '数学');
  writeFileSync(file, `${readFileSync(file, 'utf8')}\n1. 我自己记的一条\n`, 'utf8');

  const result = await tools.get('study_setup').execute(answers(box.root, { 错题本科目: ['数学', '物理'] }));
  assert.deepEqual(result.错题本.已存在, ['数学']);
  assert.deepEqual(result.错题本.已建, ['物理']);
  assert.match(readFileSync(file, 'utf8'), /我自己记的一条/);
});

test('科目名不能带路径穿越', async (t) => {
  const box = sandbox(t);
  const { tools } = harness();
  for (const subject of ['../../evil', '..', 'a/b', 'a\\b', 'C:evil', '']) {
    const result = await tools.get('study_setup').execute(answers(box.root, { 错题本科目: [subject] }));
    assert.equal(result.已初始化, false, `应该拒绝：${subject}`);
    assert.equal(existsSync(box.configFile), false);
    assert.equal(existsSync(box.root), false);
  }
});

test('画像骨架按科目建空表和空证据文件', async (t) => {
  const box = sandbox(t);
  const { tools } = harness();
  await tools.get('study_setup').execute(answers(box.root, { 错题本科目: ['数学', '物理'] }));
  const index = readFileSync(path.join(box.root, '学习者画像', '04_高频出错点明细.md'), 'utf8');
  assert.match(index, /^## 数学$/m);
  assert.match(index, /^## 物理$/m);
  assert.equal(/^## 化学$/m.test(index), false);
  assert.match(index, /\| 错点 \| 码 \| 来源 \| 次数 \|/);
  const evidence = JSON.parse(readFileSync(path.join(box.root, '学习者画像', '09_掌握证据.json'), 'utf8'));
  assert.deepEqual(evidence, { version: 1, updated: '', evidence: {} });
});

test('初始化会建空的依赖图和概念索引骨架', async (t) => {
  const box = sandbox(t);
  const { tools } = harness();
  const result = await tools.get('study_setup').execute(answers(box.root));
  assert.deepEqual(result.画像.已建, ['04_高频出错点明细.md', '09_掌握证据.json', '08_依赖图.json', '10_概念索引.json']);

  const graph = JSON.parse(readFileSync(path.join(box.root, '学习者画像', '08_依赖图.json'), 'utf8'));
  assert.deepEqual(graph.nodes, []);
  assert.deepEqual(graph.edges, []);

  const index = JSON.parse(readFileSync(path.join(box.root, '学习者画像', '10_概念索引.json'), 'utf8'));
  assert.deepEqual(index.units, []);
  assert.deepEqual(index.steps, []);
  assert.deepEqual(index.evidence, []);
  assert.deepEqual(index.e04Rows, []);

  assert.match(result.提示, /空骨架/);
});

test('重跑向导不覆盖已经有的依赖图和概念索引', async (t) => {
  const box = sandbox(t);
  const { tools } = harness();
  await tools.get('study_setup').execute(answers(box.root));
  const graphFile = path.join(box.root, '学习者画像', '08_依赖图.json');
  const indexFile = path.join(box.root, '学习者画像', '10_概念索引.json');
  writeFileSync(graphFile, JSON.stringify({ version: 5, nodes: [{ id: 'n1' }], edges: [] }), 'utf8');
  writeFileSync(indexFile, JSON.stringify({ version: 1, units: [{ id: 'u1' }] }), 'utf8');

  const result = await tools.get('study_setup').execute(answers(box.root));
  assert.deepEqual(result.画像.已存在, ['04_高频出错点明细.md', '09_掌握证据.json', '08_依赖图.json', '10_概念索引.json']);
  assert.equal(JSON.parse(readFileSync(graphFile, 'utf8')).nodes.length, 1);
  assert.equal(JSON.parse(readFileSync(indexFile, 'utf8')).units.length, 1);
  assert.equal(/空骨架/.test(result.提示), false);
});

test('state 路由：没初始化时给选项和建议目录', async (t) => {
  sandbox(t);
  const { routes } = harness();
  const res = await callRoute(routes.get('/api/dsh-study-setup/state'));
  assert.equal(res.status, 200);
  assert.equal(res.json.initialized, false);
  assert.equal(res.json.config, null);
  assert.deepEqual(res.json.options.首选科目, ['物理', '历史']);
  assert.deepEqual(res.json.options.基础科目, ['语文', '数学', '英语']);
  assert.equal(path.isAbsolute(res.json.建议根目录), true);
});

test('state 路由：初始化后把配置原样交回去', async (t) => {
  const box = sandbox(t);
  const { tools, routes } = harness();
  await tools.get('study_setup').execute(answers(box.root));
  const res = await callRoute(routes.get('/api/dsh-study-setup/state'));
  assert.equal(res.json.initialized, true);
  assert.equal(res.json.config.省份, '测试省');
  assert.deepEqual(res.json.config.错题本科目, ['语文', '数学', '英语', '物理', '化学', '生物']);
});

test('save 路由：引导页填完直接落盘', async (t) => {
  const box = sandbox(t);
  const { routes } = harness();
  const res = await callRoute(routes.get('/api/dsh-study-setup/save'), {
    method: 'POST',
    body: JSON.stringify(answers(box.root, { 错题本科目: ['数学'] })),
  });
  assert.equal(res.status, 200);
  assert.equal(res.json.已初始化, true);
  assert.deepEqual(res.json.错题本.已建, ['数学']);
  assert.equal(existsSync(box.configFile), true);
  assert.equal(existsSync(bookFile(box.root, '数学')), true);
});

test('save 路由：校验不过回 400 并说明原因', async (t) => {
  const box = sandbox(t);
  const { routes } = harness();
  const res = await callRoute(routes.get('/api/dsh-study-setup/save'), {
    method: 'POST',
    body: JSON.stringify(answers(box.root, { 同意落盘: false })),
  });
  assert.equal(res.status, 400);
  assert.equal(res.json.已初始化, false);
  assert.match(res.json.错误, /同意落盘/);
  assert.equal(existsSync(box.root), false);
});

test('save 路由：只收 POST、只收本机、坏 JSON 不写文件', async (t) => {
  const box = sandbox(t);
  const { routes } = harness();
  const route = routes.get('/api/dsh-study-setup/save');

  const get = await callRoute(route, { method: 'GET' });
  assert.equal(get.status, 405);

  const remote = await callRoute(route, { method: 'POST', body: '{}', remote: '10.0.0.9' });
  assert.equal(remote.status, 403);

  const bad = await callRoute(route, { method: 'POST', body: 'not json' });
  assert.equal(bad.status, 400);
  assert.equal(existsSync(box.root), false);
});
