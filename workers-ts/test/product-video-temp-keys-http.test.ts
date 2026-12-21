import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import { build } from 'esbuild';
import { createHash } from 'node:crypto';
import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { createApp } from '@/app';
import type { Container } from '@/lib/di';
import { PRODUCT_VIDEO_UPLOAD_SQL } from '@/migrations/adminProductVideoUpload';
import { SUPPLIER_VIDEO_UPLOAD_SQL } from '@/migrations/supplierProductVideoUpload';
import { systemAdmin, systemRole, systemMenus } from '@/models/schema';
import { createToken, md5 } from '@/utils/jwt';
import { productVideoFixture, videoBytes, videoManifest, OwnedFixedLengthStream } from './helpers/adminProductVideoUpload';
import { productVideoFixture as supplierFixture } from './helpers/supplierProductVideoUpload';

const wiring = vi.hoisted(() => ({ container: undefined as Container | undefined }));
vi.mock('@/lib/di', async original => ({ ...await original<typeof import('@/lib/di')>(),
  createContainer: () => wiring.container,
  createAdminDatabaseSession: () => ({ container: wiring.container, close: async () => {} }),
}));

const app = createApp();
const { manifest, chunks } = videoManifest(videoBytes());
const digest = createHash('sha256').update(JSON.stringify([manifest.filename, manifest.total_size,
  manifest.chunk_size, manifest.sha256, manifest.pid])).digest('hex');
const keys = '/product/product/get_temp_keys';
const grantPath = (id: string) => keys + '?upload_id=' + id + '&manifest_sha256=' + digest;
const upload = (id: string) => '/file/video_uploads/' + id;

for (const supplier of [false, true]) describe((supplier ? 'Supplier' : 'Admin') + ' scoped product video keys', () => {
  let f: Awaited<ReturnType<typeof productVideoFixture | typeof supplierFixture>>;
  const base = supplier ? '/supplierapi' : '/adminapi', init = supplier ? 'PUT' : 'POST';
  const permission = (supplier ? 'supplier.' : '') + 'attachment.manage';
  beforeAll(async () => {
    vi.stubEnv('TEST_FINANCE_POSTGRES_URL', undefined);
    vi.stubGlobal('FixedLengthStream', OwnedFixedLengthStream);
    vi.spyOn(globalThis, 'fetch').mockRejectedValue(Error('No external services'));
    f = await (supplier ? supplierFixture : productVideoFixture)({ install: false });
    wiring.container = f.container;
    await f.exec(supplier ? SUPPLIER_VIDEO_UPLOAD_SQL : PRODUCT_VIDEO_UPLOAD_SQL);
  }, 30000);
  afterAll(async () => {
    try { expect(fetch).not.toHaveBeenCalled(); } finally {
      wiring.container = undefined;
      await f?.close();
      vi.restoreAllMocks(); vi.unstubAllGlobals(); vi.unstubAllEnvs();
    }
  });
  const call = async (path: string, method = 'GET', body?: BodyInit, token?: string, extra?: Record<string,string>) => {
    const jwt = token ?? f.tokens[1];
    const r = await app.request('https://owned-video.local' + base + path, { method, body, headers: {
      ...(jwt ? { Authorization: 'Bearer ' + jwt } : {}), 'Content-Type': 'application/json', ...extra,
    } }, f.env);
    if (path.startsWith(keys)) expect(r.headers.get('cache-control')).toContain('no-store');
    const raw = await r.text();
    if (method === 'HEAD') { expect(raw).toBe(''); return { status: r.status, data: null }; }
    expect(raw).not.toContain(f.env.APP_KEY);
    if (jwt) expect(raw).not.toContain(jwt);
    return JSON.parse(raw);
  };

  it('issues a private actor-bound key with no storage mutation and rejects ambiguous requests', async () => {
    expect((await call(keys, 'GET', undefined, '')).status).toBe(410000);
    expect((await call(keys, 'HEAD')).status).toBe(200);
    const { data, status } = await call(keys);
    expect(status).toBe(200);
    expect(data).toEqual({ upload_id: expect.stringMatching(/^[a-f0-9-]{36}$/), actor_id: 1,
      ...(supplier ? { supplier_id: 7 } : {}), max_bytes: 104857600, max_chunk_bytes: 5242880,
      expires_at: expect.any(Number), upload_token: expect.stringMatching(/^v1\.\d{10}\.-\.[a-f0-9]{64}$/) });
    expect(data.expires_at).toBeLessThanOrEqual(Math.floor(Date.now() / 1000) + 300);
    for (const suffix of ['?upload_id=1','?supplier_id=7','?manifest_sha256=-','?upload_id=%ff','?url=x',
      '?upload_id=' + data.upload_id + '&upload_id=' + data.upload_id])
      expect((await call(keys + suffix)).status).toBe(400);
    expect((await call(keys, 'GET', undefined, undefined, { 'X-Store-ID': '1' })).status).toBe(400);
    expect(await f.rows()).toHaveLength(0);
    expect(f.bucket.put).not.toHaveBeenCalled();
    expect(f.queue.send).not.toHaveBeenCalled();
  });

  it('checks key, UUID, session, manifest and expiry before accepting an initialization', async () => {
    const id = crypto.randomUUID();
    const { data } = await call(grantPath(id));
    const key = data.upload_token as string;
    expect(key).toContain('.' + digest + '.');
    const send = (ticket: string, who?: string, uuid = id, file = manifest) =>
      call(upload(uuid), init, JSON.stringify({ manifest: file, upload_token: ticket }), who);
    const other = await createToken(1, supplier ? 'supplier' : 'admin', md5('owned-video-password'),
      f.env.APP_KEY, 'cinashop', undefined, crypto.randomUUID());
    for (const invalid of ['', key.slice(0,-1) + (key.endsWith('1') ? '2' : '1'), key.replace(digest, '-')])
      expect((await send(invalid)).status).toBe(400);
    for (const bad of [{ manifest }, { ...manifest, upload_token: key }, { manifest, upload_token: key, actor_id: 1 }])
      expect((await call(upload(id), init, JSON.stringify(bad))).status).toBe(400);
    expect((await send(key, other.token)).status).toBe(400);
    expect((await send(key, f.tokens[2])).status).toBe(400);
    if (supplier) expect((await send(key, f.tokens[3])).status).toBe(400);
    expect((await send(key, undefined, crypto.randomUUID())).status).toBe(400);
    expect((await send(key, undefined, id, { ...manifest, pid: 0 })).status).toBe(400);
    const clock = vi.spyOn(Date, 'now').mockReturnValue(Date.now() + 301000);
    try { expect((await send(key)).status).toBe(400); } finally { clock.mockRestore(); }
    expect(await f.rows()).toHaveLength(0);
  });

  it('never grants upload by numeric product menus and checks revocation again at write time', async () => {
    const id = crypto.randomUUID(), { data } = await call(grantPath(id));
    await f.db.insert(systemMenus).values({ id: 685, apiUrl: keys.slice(1), methods: 'GET', access: 1,
      authType: 2, type: supplier ? 4 : 1 });
    await f.db.update(systemRole).set({ rules: '685' }).where(eq(systemRole.id, 1));
    try {
      expect((await call(keys)).status).toBe(400011);
      const response = await call(upload(id), init, JSON.stringify({ upload_token: data.upload_token, manifest }));
      expect(response.status).toBe(400011);
    } finally { await f.db.update(systemRole).set({ rules: permission }).where(eq(systemRole.id, 1)); }
    expect(await f.rows()).toHaveLength(0);
    if (!supplier) {
      await f.db.update(systemAdmin).set({ divisionId: 1 }).where(eq(systemAdmin.id, 1));
      try {
        expect((await call(keys)).status).toBe(400011);
        expect((await call(upload(id), init, JSON.stringify({ upload_token: data.upload_token, manifest }))).status).toBe(400011);
        expect(await f.rows()).toHaveLength(0);
      }
      finally { await f.db.update(systemAdmin).set({ divisionId: 0 }).where(eq(systemAdmin.id, 1)); }
    }
  });

  it('uses the actual video transaction and multipart service, preserving idempotent replay', async () => {
    const id = crypto.randomUUID(), { data } = await call(grantPath(id));
    const body = JSON.stringify({ manifest, upload_token: data.upload_token });
    const created = await call(upload(id), init, body);
    expect(created).toMatchObject({ status: 200, data: { upload_id: id, state: 'active', manifest } });
    expect(await call(upload(id), init, body)).toEqual(created);
    // A native resume can only replay the durable manifest for this UUID.
    expect(await call(upload(id), init, JSON.stringify(manifest))).toEqual(created);
    expect((await call(upload(id), init, JSON.stringify({ ...manifest, filename: 'different.mp4' }))).status).toBe(409);
    expect(await f.rows()).toHaveLength(1);
    for (const [index, bytes] of chunks.entries()) {
      const sent = await call(upload(id) + '/parts/' + (index + 1), 'PUT', new Uint8Array(bytes).buffer,
        undefined, { 'Content-Type': 'application/octet-stream' });
      expect(sent.status).toBe(200);
    }
    const completed = await call(upload(id) + '/complete', 'POST');
    expect(completed).toMatchObject({ status: 200, data: { state: 'committed', result: { size: manifest.total_size } } });
    expect((await call(upload(id), init, body)).data).toEqual(completed.data);
    const published = [...f.objects].filter(([key]) => key.endsWith('.mp4'));
    expect(published).toHaveLength(1);
    expect(published[0][0]).toContain(supplier ? 'attachments/supplier/7/' : 'attachments/admin/1/');
    expect(published[0][1].bytes).toEqual(videoBytes());
    expect(JSON.stringify(await f.rows())).not.toContain(data.upload_token);
    expect(JSON.stringify(f.queue.send.mock.calls)).not.toContain(data.upload_token);
  });

  it('accepts a server-generated UUID and pins the first manifest for a parameterless request', async () => {
    const { data } = await call(keys);
    const start = (file: typeof manifest) => call(upload(data.upload_id), init,
      JSON.stringify({ manifest: file, upload_token: data.upload_token }));
    const original = await start(manifest);
    expect(original).toMatchObject({ status: 200, data: { upload_id: data.upload_id, state: 'active', manifest } });
    expect((await start({ ...manifest, filename: 'different.mp4' })).status).toBe(409);
    expect(await start(manifest)).toEqual(original);
  });

  it('connects the actual browser API to the authenticated mount without persisting a temporary key', async () => {
    const root = resolve(import.meta.dirname, supplier ? '../../view/supplier-ts' : '../../view/admin-ts');
    vi.stubGlobal('window', new EventTarget());
    vi.stubGlobal('localStorage', { getItem: () => f.tokens[1] });
    const entry = supplier ? "export { http } from './src/api/http';" : "export { default as http } from './src/utils/request';";
    const compiled = await build({ absWorkingDir: root, platform: 'node', format: 'cjs', write: false, bundle: true,
      external: ['axios'], alias: { '@': resolve(root, 'src') }, define: { 'import.meta.env.DEV': 'false',
        'import.meta.env.VITE_API_BASE_URL': JSON.stringify(base) },
      stdin: { resolveDir: root, contents: entry + "export * from './src/api/productVideoUpload';" } });
    const module = { exports: {} };
    new Function('require', 'module', 'exports', compiled.outputFiles[0].text)(createRequire(resolve(root, 'package.json')), module, module.exports);
    type Wire = { method: string; data?: string; headers: { toJSON(): Record<string,string> } };
    const client = module.exports as {
      http: { getUri(wire: Wire): string; defaults: { adapter?: (wire: Wire) => Promise<unknown> } };
      apiVideoInitialize(task: object, input: typeof manifest): Promise<unknown>;
    };
    const calls: string[] = [];
    client.http.defaults.adapter = async wire => {
      const url = client.http.getUri(wire);
      calls.push(url);
      const response = await app.request('https://owned-video.local' + url, { method: wire.method.toUpperCase(),
        body: wire.data, headers: wire.headers.toJSON() }, f.env);
      return { status: response.status, config: wire, headers: {}, data: await response.json() };
    };
    const task = { upload_id: crypto.randomUUID(), actor_id: 1, ...(supplier ? { supplier_id: 7 } : {}) };
    const before = JSON.stringify(task);
    expect(await client.apiVideoInitialize(task, manifest)).toMatchObject({ ...task, state: 'active', manifest });
    expect(calls).toEqual([base + grantPath(task.upload_id), base + upload(task.upload_id)]);
    expect(JSON.stringify(task)).toBe(before);
  });
});
