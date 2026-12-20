import { build } from 'esbuild';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import { expect, it, vi } from 'vitest';

type Ref<T> = { value: T };
interface Screen {
  owner: Ref<string>; amount: Ref<string>; error: Ref<string>; submitted: Ref<boolean>;
  preview(): Promise<void>; confirm(): Promise<void>;
}

async function mount(supplier: boolean) {
  const root = resolve(import.meta.dirname, '../../view/admin-ts');
  const local = createRequire(resolve(root, 'package.json'));
  const { parse, compileScript } = local('@vue/compiler-sfc');
  const vue = local('vue');
  const entry = resolve(root, 'src/components/AdminOfflineCollection.vue');
  const script = compileScript(parse(readFileSync(entry, 'utf8'), { filename: entry }).descriptor, { id: 'offline' });
  const bundle = await build({ stdin: { contents: script.content, loader: 'ts', resolveDir: resolve(root, 'src/components') },
    platform: 'node', format: 'cjs', write: false, bundle: true, alias: { '@/api/orderOffline': resolve(root, 'src/api/orderOffline.ts') },
    external: ['vue', '@/utils/request', '@/utils/adminSessionScope', 'element-plus'] });
  const controller = new AbortController(), emit = vi.fn(), post = vi.fn();
  const dependencies: Record<string, unknown> = {
    vue, 'element-plus': { ElMessage: { success: vi.fn() } }, '@/utils/request': { post, getData: (v: unknown) => v },
    '@/utils/adminSessionScope': { createAdminSessionScope: () => ({
      signal: controller.signal, isCurrent: () => !controller.signal.aborted, dispose: () => controller.abort(),
    }) },
  };
  const mod = { exports: {} as { default: { setup(props: unknown, context: unknown): Screen } } };
  new Function('module', 'require', bundle.outputFiles[0].text)(mod, (name: string) => {
    if (!Object.hasOwn(dependencies, name)) throw Error('Unexpected dependency ' + name);
    return dependencies[name];
  });
  let screen!: Screen;
  const renderer = vue.createRenderer({ createComment: () => ({}), insert() {}, remove() {}, parentNode: () => null, nextSibling: () => null });
  const order = { id: 61, orderId: 'ORDER61', payPrice: supplier ? '10.00' : '0.00' };
  const app = renderer.createApp({ setup() {
    screen = mod.exports.default.setup({ order, self: !supplier, supplier }, { emit, expose: vi.fn() });
    return () => null;
  } });
  app.mount({});
  const preview = { id: 61, order_no: 'ORDER61', supplier_id: supplier ? 7 : 0, amount: order.payPrice,
    revision: 'a'.repeat(64), request_id: crypto.randomUUID(), expires_at: Math.floor(Date.now() / 1000) + 300 };
  return { screen, post, emit, app, controller, preview };
}

it.each([true, false])('requires exact cash, checks the owner and reuses the same request after a lost receipt, supplier=%s', async supplier => {
  const { screen, post, emit, app, preview } = await mount(supplier);
  if (supplier) {
    await screen.preview();
    expect(post).not.toHaveBeenCalled();
    screen.owner.value = '7';
  }
  const path = (supplier ? '/supplier' : '') + '/order/pay_offline/61';
  post.mockResolvedValueOnce({ ...preview, supplier_id: 8 }).mockResolvedValueOnce(preview);
  await screen.preview();
  expect(screen.error.value).toContain('无法预览');
  await screen.preview();
  expect(post.mock.calls[1].slice(0, 2)).toEqual([path, { action: 'preview', supplier_id: preview.supplier_id }]);
  screen.amount.value = '1.00';
  await screen.confirm();
  expect(post).toHaveBeenCalledTimes(2);
  screen.amount.value = preview.amount;
  const receipt = { ...preview, paid: 1, pay_time: 100, replayed: true };
  post.mockRejectedValueOnce(Error('lost')).mockResolvedValueOnce({ ...receipt, request_id: crypto.randomUUID() }).mockResolvedValueOnce(receipt);
  await screen.confirm();
  expect(screen.submitted.value).toBe(true);
  await screen.confirm();
  expect(emit).not.toHaveBeenCalled();
  await screen.confirm();
  const { id: _, ...fields } = preview;
  expect(post.mock.calls[2]).toEqual([path, { ...fields, action: 'confirm', cash_received: supplier },
    { headers: { 'X-Admin-Confirmed': 'order-offline', 'Idempotency-Key': preview.request_id }, signal: expect.any(AbortSignal) }]);
  expect(post.mock.calls[4]).toEqual(post.mock.calls[2]);
  expect(emit).toHaveBeenCalledExactlyOnceWith('paid');
  app.unmount();
});

it('does not send a confirmation under a replacement session', async () => {
  const { screen, post, controller, app, preview } = await mount(false);
  post.mockResolvedValueOnce(preview);
  await screen.preview();
  screen.amount.value = preview.amount;
  controller.abort();
  await screen.confirm();
  expect(post).toHaveBeenCalledTimes(1);
  app.unmount();
});
