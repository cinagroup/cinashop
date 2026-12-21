import { build } from 'esbuild';
import { afterEach, beforeAll, expect, it, vi } from 'vitest';

const site = 'https://admin.example', worker = 'https://api.example';
const actions = '/work/contact_action', welcome = '/work/welcome';
type Handler = (context: { request: Request; env: { WORKERS_API: string } }) => Promise<Response>;
let onRequest: Handler;

beforeAll(async () => {
  const bundle = await build({ entryPoints: ['../view/admin-ts/functions/adminapi/[[path]].ts'],
    bundle: true, write: false, platform: 'node', format: 'cjs' });
  const module = { exports: {} as { onRequest: Handler } };
  new Function('module', bundle.outputFiles[0].text)(module);
  onRequest = module.exports.onRequest;
});
afterEach(() => { vi.restoreAllMocks(); });

function route(path: string, method = 'GET', headers: Record<string, string> = {}) {
  return onRequest({ request: new Request(site + '/adminapi' + path, { method,
    headers: { Origin: site, Referer: site + '/wechat?secret=1', 'Authori-zation': 'Bearer example', ...headers },
  }), env: { WORKERS_API: worker + '/' } });
}

it('keeps the enterprise dashboard and scoped reads on the exact authenticated Worker routes', async () => {
  const send = vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response(null, { status: 204 }));
  for (const path of [
    '/work/summary', '/work/member', '/work/client', '/work/group_chat', '/work/channel_code',
    '/work/channel/cate', '/work/group_template', '/work/moment', '/work/moment/8',
    actions + '/scoped-list?page=1&limit=20', actions + '/reservation', actions + '/9/decision-context',
    welcome + '/list?page=1&limit=15&userid%5B%5D=member1', welcome + '/context', welcome + '/reservation', welcome + '/7',
  ]) {
    const key = path.startsWith(welcome) ? 'If-Welcome-Context' : 'If-Contact-Action-Context';
    for (const method of ['GET', 'HEAD']) {
      send.mockClear();
      await route(path, method, { [key]: '"scope"' });
      expect(send).toHaveBeenCalledTimes(1);
      const [url, options] = send.mock.calls[0];
      expect(url).toBe(worker + '/adminapi' + path);
      expect(options).toMatchObject({ method, redirect: 'manual' });
      const headers = new Headers(options?.headers);
      expect(headers.get('Origin')).toBe(worker);
      expect(headers.get('Referer')).toBe(worker + '/');
      expect(headers.get('Authori-zation')).toBe('Bearer example');
      expect(headers.get(key)).toBe('"scope"');
    }
  }
});

it('rejects cross-origin scoped reads before forwarding', async () => {
  const send = vi.spyOn(globalThis, 'fetch').mockRejectedValue(Error('Unexpected network request'));
  expect((await route(actions + '/reservation', 'GET', { Origin: 'https://other.example' })).status).toBe(403);
  expect((await route(welcome + '/context', 'GET', { 'Sec-Fetch-Site': 'cross-site' })).status).toBe(403);
  expect(send).not.toHaveBeenCalled();
});

it('does not extend the legacy allowlist to global lists, malformed paths or writes', async () => {
  const send = vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response(null, { status: 404 }));
  for (const [path, method] of [
    [actions, 'GET'], [welcome, 'GET'], [actions + '/09/decision-context', 'GET'], [welcome + '/list/extra', 'GET'],
    [actions + '/reservation', 'POST'], [actions + '/9/decision', 'POST'], [welcome + '/7', 'DELETE'],
  ]) {
    await route(path, method);
    expect(send).toHaveBeenLastCalledWith(worker + '/api/admin' + path, expect.objectContaining({ method }));
  }
});
