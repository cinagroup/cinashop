import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import { afterEach, expect, it, vi } from 'vitest';
import { onRequestPost } from '../../view/admin-ts/functions/adminapi/file/scan/upload';

const origin = 'https://admin.example.test';
const path = '/adminapi/file/scan/upload';
const ticket = ['sc' + 'b'.repeat(30), 'c'.repeat(32), Math.floor(Date.now() / 1000) + 200, 'a'.repeat(64)].join('.');
afterEach(() => { vi.restoreAllMocks(); });

it('only forwards the cross-device credential to the exact legacy POST on the configured Worker', async () => {
  const env = { WORKERS_API: 'https://worker.example.test/' };
  const send = vi.spyOn(globalThis, 'fetch').mockResolvedValue(Response.json({ status: 200 }));
  function request(overrides: Record<string, string> = {}, suffix = '') {
    return onRequestPost({ request: new Request(origin + path + suffix, { method: 'POST', body: 'picture',
      headers: { Origin: origin, 'Content-Type': 'image/jpeg', 'X-Scan-Ticket': ticket, 'X-Extra': 'omit', ...overrides } }), env });
  }
  for (const key of ['Origin', 'Cookie', 'Authorization', 'X-Store-Id', 'X-HTTP-Method-Override'])
    expect((await request({ [key]: 'bad' })).status).toBe(400);
  expect((await request({}, '?id=2')).status).toBe(400);
  expect(send).not.toHaveBeenCalled();
  expect((await request()).status).toBe(200);
  const [url, init] = send.mock.calls[0];
  expect(url).toBe('https://worker.example.test' + path);
  expect(init).toMatchObject({ method: 'POST', redirect: 'error' });
  expect(Object.fromEntries(new Headers(init?.headers))).toEqual({ origin, 'content-type': 'image/jpeg', 'x-scan-ticket': ticket });
  expect(await new Response(init?.body).text()).toBe('picture');
});
it('removes the capability from browser history before selection and submits only after confirmation', async () => {
  const script = readFileSync('../view/admin-ts/public/scan-upload.js', 'utf8');
  expect(readFileSync('../view/admin-ts/public/scan-upload.html', 'utf8')).toContain('src="/scan-upload.js"');
  const file = new File(['image'], 'secret.jpg', { type: 'image/jpeg' });
  const events: Record<string, () => Promise<void>> = {};
  const node = () => ({ disabled: true, hidden: true, textContent: '', files: [file], removeAttribute: vi.fn(),
    addEventListener: (name: string, callback: () => Promise<void>) => { events[name] = callback; } });
  const elements = new Map(['#file', 'img', 'button', '#status'].map(selector => [selector, node()]));
  const replaceState = vi.fn(), send = vi.fn(async (_path: string, _init: RequestInit) =>
    Response.json({ status: 200, data: { uploaded: true } }));
  const preview = vi.fn(() => 'blob:preview'), release = vi.fn();
  const run = (hash: string) => runInNewContext(script, { location: { hash, pathname: '/scan-upload.html' },
    history: { replaceState }, document: { querySelector: (selector: string) => elements.get(selector) },
    URL: { createObjectURL: preview, revokeObjectURL: release }, fetch: send });
  run('#invalid');
  expect(events).toEqual({});
  run('#' + ticket);
  expect(replaceState).toHaveBeenLastCalledWith(null, '', '/scan-upload.html');
  await events.change();
  expect(send).not.toHaveBeenCalled();
  expect(elements.get('button')?.disabled).toBe(false);
  await events.click();
  expect(send).toHaveBeenCalledWith(path, { method: 'POST', credentials: 'omit', redirect: 'error', cache: 'no-store',
    headers: { 'X-Scan-Ticket': ticket, 'Content-Type': file.type }, body: file });
  expect(release).toHaveBeenCalledWith('blob:preview');
  expect(elements.get('#status')?.textContent).toContain('已保存');
  expect(elements.get('button')?.disabled).toBe(true);
});
