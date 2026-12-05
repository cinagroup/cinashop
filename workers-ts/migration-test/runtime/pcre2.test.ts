import { SELF } from 'cloudflare:test';
import { expect, it } from 'vitest';

it('loads the checked static module and its sole entropy import in workerd', async () => {
  const response = await SELF.fetch('https://pcre2.invalid/');
  expect(response.status).toBe(200);
  expect(await response.json()).toEqual({ imports: [
    { module: 'wasi_snapshot_preview1', name: 'random_get', kind: 'function' },
  ], activeHandles: 0 });
});

it('executes lookbehind, UTF and empty replacement through a real worker request', async () => {
  const response = await SELF.fetch('https://pcre2.invalid/replace');
  expect(response.status).toBe(200);
  expect(await response.json()).toEqual({ value: 'foo!', activeHandles: 0 });
});

it('propagates native invalid UTF failure and releases the handle', async () => {
  const response = await SELF.fetch('https://pcre2.invalid/invalid-utf');
  expect(response.status).toBe(200);
  expect(await response.json()).toMatchObject({ stage: 'match', code: expect.any(Number) });
  expect(await (await SELF.fetch('https://pcre2.invalid/')).json()).toMatchObject({ activeHandles: 0 });
});

it('decodes and splits PHP rule bytes before native sequential replacement', async () => {
  const response = await SELF.fetch('https://pcre2.invalid/rule-bytes');
  expect(response.status).toBe(200);
  expect(await response.json()).toEqual({ value: '', ruleCount: 2, activeHandles: 0 });
});

it('keeps PHP URL concatenation, plain null and type2 blocking distinct', async () => {
  const response = await SELF.fetch('https://pcre2.invalid/filter-string');
  expect(response.status).toBe(200);
  expect(await response.json()).toEqual({
    url: {kind: 'bytes', value: 'https://example.test', warnings: ['warning']},
    plain: {kind: 'null', warnings: ['warning']},
    block: {kind: 'blocked', ruleIndex: 0}, activeHandles: 0,
  });
});
