import assert from 'node:assert/strict';
import http from 'node:http';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { Readable } from 'node:stream';
import { createGunzip, gzipSync } from 'node:zlib';
import { apply, extractTarGz } from '../index.js';

const ZERO = Buffer.alloc(512);
const ROUTE = '/api/dsh-question-bank/default-bank';

function pad(size) {
  const rest = (512 - (size % 512)) % 512;
  return rest ? Buffer.alloc(rest) : Buffer.alloc(0);
}

function header({ name, size = 0, type = '0', prefix = '', linkname = '' }) {
  const buf = Buffer.alloc(512);
  buf.write(name, 0, 100, 'utf8');
  buf.write('0000644\0', 100, 8, 'latin1');
  buf.write('0000000\0', 108, 8, 'latin1');
  buf.write('0000000\0', 116, 8, 'latin1');
  buf.write(`${size.toString(8).padStart(11, '0')}\0`, 124, 12, 'latin1');
  buf.write('00000000000\0', 136, 12, 'latin1');
  buf.write('        ', 148, 8, 'latin1');
  buf.write(type, 156, 1, 'latin1');
  if (linkname) buf.write(linkname, 157, 100, 'utf8');
  buf.write('ustar\0' + '00', 257, 8, 'latin1');
  if (prefix) buf.write(prefix, 345, 100, 'utf8');
  let sum = 0;
  for (const byte of buf) sum += byte;
  buf.write(`${sum.toString(8).padStart(6, '0')}\0 `, 148, 8, 'latin1');
  return buf;
}

function fileEntry(name, content, { prefix = '' } = {}) {
  const data = Buffer.from(content, 'utf8');
  return [header({ name, size: data.length, prefix }), data, pad(data.length)];
}

function dirEntry(name) {
  return [header({ name, type: '5' })];
}

function symlinkEntry(name, linkname) {
  return [header({ name, type: '2', linkname })];
}

function paxRecord(key, value) {
  const body = ` ${key}=${value}\n`;
  let len = Buffer.byteLength(body) + 1;
  for (;;) {
    const total = String(len).length + Buffer.byteLength(body);
    if (total === len) break;
    len = total;
  }
  return `${len}${body}`;
}

function paxEntry(paxPath) {
  const data = Buffer.from(paxRecord('path', paxPath), 'utf8');
  return [header({ name: 'PaxHeader', size: data.length, type: 'x' }), data, pad(data.length)];
}

function longNameEntry(longName) {
  const data = Buffer.from(`${longName}\0`, 'utf8');
  return [header({ name: '././@LongLink', size: data.length, type: 'L' }), data, pad(data.length)];
}

function archive(entries) {
  return gzipSync(Buffer.concat([...entries.flat(), ZERO, ZERO]));
}

async function extract(gz, dest) {
  return extractTarGz(Readable.from([gz]).pipe(createGunzip()), dest);
}

function harness() {
  const routes = new Map();
  apply({
    tools: { register: () => () => {} },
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
    logger: { error: () => {} },
  });
  return routes;
}

function callRoute(route, { method = 'GET', body = '', remote = '127.0.0.1' } = {}) {
  return new Promise((resolve, reject) => {
    const chunks = body ? [Buffer.from(body, 'utf8')] : [];
    const req = {
      method,
      url: route.path,
      socket: { remoteAddress: remote },
      on(event, handler) {
        if (event === 'data') for (const chunk of chunks) handler(chunk);
        if (event === 'end') setTimeout(handler, 0);
        return req;
      },
    };
    const res = {
      status: 0,
      text: '',
      writeHead(status) {
        this.status = status;
      },
      end(chunk) {
        this.text = chunk ? chunk.toString('utf8') : '';
        resolve({ status: this.status, json: this.text ? JSON.parse(this.text) : null });
      },
    };
    Promise.resolve(route.handler(req, res)).catch(reject);
  });
}

function sandbox(t) {
  const base = mkdtempSync(path.join(os.tmpdir(), 'dsh-qbank-'));
  const bank = path.join(base, '题库');
  const prevUrl = process.env.DSH_DEFAULT_BANK_URL;
  const prevDir = process.env.QUESTION_BANK_DIR;
  process.env.QUESTION_BANK_DIR = bank;
  // 置空而不是 delete：常量现在带着发布页地址，delete 会让测试真去连 GitHub。
  process.env.DSH_DEFAULT_BANK_URL = ' ';
  t.after(() => {
    if (prevUrl === undefined) delete process.env.DSH_DEFAULT_BANK_URL;
    else process.env.DSH_DEFAULT_BANK_URL = prevUrl;
    if (prevDir === undefined) delete process.env.QUESTION_BANK_DIR;
    else process.env.QUESTION_BANK_DIR = prevDir;
    rmSync(base, { recursive: true, force: true });
  });
  return { base, bank };
}

function serve(gz) {
  return new Promise((resolve) => {
    const server = http.createServer((req, res) => {
      res.writeHead(200, { 'content-type': 'application/gzip', 'content-length': gz.length });
      res.end(gz);
    });
    server.listen(0, '127.0.0.1', () => {
      const { port } = server.address();
      resolve({
        url: `http://127.0.0.1:${port}/bank.tar.gz`,
        close: () => new Promise((done) => server.close(done)),
      });
    });
  });
}

test('解出文件、目录、ustar 前缀和中文路径', async (t) => {
  const box = sandbox(t);
  const gz = archive([
    dirEntry('图片'),
    fileEntry('题库.json', '{"version":2}'),
    fileEntry('1.jpg', 'fake-jpeg', { prefix: '图片/Q0001' }),
  ]);
  const out = await extract(gz, box.bank);
  assert.equal(out.files, 2);
  assert.equal(out.skipped, 0);
  assert.equal(readFileSync(path.join(box.bank, '题库.json'), 'utf8'), '{"version":2}');
  assert.equal(readFileSync(path.join(box.bank, '图片', 'Q0001', '1.jpg'), 'utf8'), 'fake-jpeg');
});

test('pax 头和 GNU 长文件名里的中文路径都能认', async (t) => {
  const box = sandbox(t);
  const gz = archive([
    [...paxEntry('图片/压轴题/第 1 张.png'), ...fileEntry('图片/压轴题/第 1 张.png', 'pax-body')],
    [...longNameEntry('图片/易错题/一张名字特别长的图.png'), ...fileEntry('x', 'gnu-body')],
  ]);
  const out = await extract(gz, box.bank);
  assert.equal(out.files, 2);
  assert.equal(readFileSync(path.join(box.bank, '图片', '压轴题', '第 1 张.png'), 'utf8'), 'pax-body');
  assert.equal(readFileSync(path.join(box.bank, '图片', '易错题', '一张名字特别长的图.png'), 'utf8'), 'gnu-body');
});

test('包里多套一层题库/ 会被剥掉', async (t) => {
  const box = sandbox(t);
  const gz = archive([fileEntry('题库/题库.json', '{}'), fileEntry('题库/图片/1.jpg', 'x')]);
  const out = await extract(gz, box.bank);
  assert.equal(out.files, 2);
  assert.equal(readFileSync(path.join(box.bank, '题库.json'), 'utf8'), '{}');
  assert.equal(readFileSync(path.join(box.bank, '图片', '1.jpg'), 'utf8'), 'x');
});

test('绝对路径、盘符、.. 和软链接一律不落地', async (t) => {
  const box = sandbox(t);
  const gz = archive([
    fileEntry('../evil.txt', 'nope'),
    fileEntry('/etc/passwd', 'nope'),
    fileEntry('C:/evil.txt', 'nope'),
    symlinkEntry('link', 'C:/Windows'),
    fileEntry('题库.json', '{}'),
  ]);
  const out = await extract(gz, box.bank);
  assert.equal(out.files, 1);
  assert.equal(out.skipped, 4);
  assert.equal(readFileSync(path.join(box.bank, '题库.json'), 'utf8'), '{}');
  assert.deepEqual(readdirSync(box.bank), ['题库.json']);
  assert.equal(existsSync(path.join(box.base, 'evil.txt')), false);
});

test('没配置默认题库地址就说清楚怎么配', async (t) => {
  sandbox(t);
  const routes = harness();
  const res = await callRoute(routes.get(ROUTE), { method: 'POST', body: '{}' });
  assert.equal(res.status, 400);
  assert.match(res.json.error, /DSH_DEFAULT_BANK_URL/);
});

test('只收本机 POST，地址只收 http/https', async (t) => {
  sandbox(t);
  const routes = harness();
  const route = routes.get(ROUTE);

  const remote = await callRoute(route, { method: 'POST', body: '{}', remote: '10.0.0.9' });
  assert.equal(remote.status, 403);

  process.env.DSH_DEFAULT_BANK_URL = 'http://127.0.0.1:1/bank.tar.gz';
  const get = await callRoute(route, { method: 'GET' });
  assert.equal(get.status, 405);

  process.env.DSH_DEFAULT_BANK_URL = 'file:///C:/bank.tar.gz';
  const bad = await callRoute(route, { method: 'POST', body: '{}' });
  assert.equal(bad.status, 400);
  assert.match(bad.json.error, /只支持 http/);
});

test('已有题库时不确认就拒绝，确认后才覆盖', async (t) => {
  const box = sandbox(t);
  const routes = harness();
  const gz = archive([fileEntry('题库.json', '{"version":2,"questions":[{"id":"Q1"}]}')]);
  const server = await serve(gz);
  t.after(() => server.close());
  process.env.DSH_DEFAULT_BANK_URL = server.url;

  mkdirSync(box.bank, { recursive: true });
  writeFileSync(path.join(box.bank, '题库.json'), '{"旧":true}', 'utf8');
  const blocked = await callRoute(routes.get(ROUTE), { method: 'POST', body: '{}' });
  assert.equal(blocked.status, 409);
  assert.equal(blocked.json.需要覆盖, true);
  assert.equal(readFileSync(path.join(box.bank, '题库.json'), 'utf8'), '{"旧":true}');

  const ok = await callRoute(routes.get(ROUTE), { method: 'POST', body: '{"覆盖":true}' });
  assert.equal(ok.status, 200);
  assert.equal(JSON.parse(readFileSync(path.join(box.bank, '题库.json'), 'utf8')).questions.length, 1);
});

test('下载默认题库：解到题库根目录', async (t) => {
  const box = sandbox(t);
  const routes = harness();
  const gz = archive([
    fileEntry('题库.json', '{"version":2,"questions":[{"id":"Q1"}]}'),
    dirEntry('图片'),
    fileEntry('1.jpg', 'fake-jpeg', { prefix: '图片/Q0001' }),
  ]);
  const server = await serve(gz);
  t.after(() => server.close());
  process.env.DSH_DEFAULT_BANK_URL = server.url;

  const res = await callRoute(routes.get(ROUTE), { method: 'POST', body: '{}' });
  assert.equal(res.status, 200);
  assert.equal(res.json.ok, true);
  assert.equal(res.json.文件数, 2);
  assert.equal(readFileSync(path.join(box.bank, '图片', 'Q0001', '1.jpg'), 'utf8'), 'fake-jpeg');
});

test('包里没有 题库.json 就算失败', async (t) => {
  const box = sandbox(t);
  const routes = harness();
  const gz = archive([fileEntry('图片/1.jpg', 'x')]);
  const server = await serve(gz);
  t.after(() => server.close());
  process.env.DSH_DEFAULT_BANK_URL = server.url;

  const res = await callRoute(routes.get(ROUTE), { method: 'POST', body: '{}' });
  assert.equal(res.status, 500);
  assert.match(res.json.error, /没有 题库\.json/);
});
