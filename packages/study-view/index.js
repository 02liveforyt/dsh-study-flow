// @dsh-study-kit/study-view —— 宿主侧最小实现。
//
// 这个插件的正事全在 client.js：往 conversation.view 这个 list 槽里注册一个 entry，
// 再用 entry 拿到的 props.openView 切视图。宿主侧只留一条 loopback 只读路由，
// 用来证明「插件已装载、包名与 view id 对得上」，没有别的职责。
//
// 路由约定照同项目其它本地插件：ctx.effect(() => ctx.webServer.register(...))，
// 只认 GET/HEAD，只回 loopback，返回 no-store。

export const name = 'dsh-study-view';
export const inject = ['webServer'];

const API = '/api/dsh-study-view';
const PING_PATH = `${API}/ping`;
const LOOPBACK = new Set(['127.0.0.1', '::1', '::ffff:127.0.0.1']);
const VIEW_ID = 'study-view';

function isLoopback(req) {
  const addr = (req.socket && req.socket.remoteAddress) || '';
  return LOOPBACK.has(addr);
}

function sendJson(res, status, body) {
  res.statusCode = status;
  res.setHeader('content-type', 'application/json; charset=utf-8');
  res.setHeader('cache-control', 'no-store');
  res.end(JSON.stringify(body));
}

export function apply(ctx) {
  const handler = (req, res) => {
    if (!isLoopback(req)) return sendJson(res, 403, { ok: false, error: 'loopback only' });
    if (req.method !== 'GET' && req.method !== 'HEAD') {
      return sendJson(res, 405, { ok: false, error: 'method not allowed' });
    }
    if (req.method === 'HEAD') {
      res.statusCode = 200;
      res.setHeader('content-type', 'application/json; charset=utf-8');
      res.setHeader('cache-control', 'no-store');
      res.end();
      return undefined;
    }
    return sendJson(res, 200, {
      ok: true,
      plugin: '@dsh-study-kit/study-view',
      slot: 'conversation.view',
      view: VIEW_ID,
      at: new Date().toISOString(),
    });
  };

  ctx.effect(
    () => ctx.webServer.register({ kind: 'exact', path: PING_PATH, handler }),
    'dsh-study-view: ping-route',
  );
}
