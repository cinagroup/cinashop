import { afterAll, afterEach, beforeAll, expect, it, vi } from 'vitest';
import type { Env } from '@/env';
import { systemMenus, systemStorage } from '@/models/schema';
import { storageBinding } from '@/controllers/api/v1/AdminLegacyStorageController';
import { adminLegacyHttp } from './helpers/adminLegacyHttp';

const { session } = vi.hoisted(() => ({ session: vi.fn() }));
vi.mock('@/lib/di', async original => ({
  ...await original<typeof import('@/lib/di')>(), createAdminDatabaseSession: session,
}));
const path = '/adminapi/setting/config/storage', config = path + '/config';
const view = 'attachment.view', manage = 'attachment.manage', other = 'config.manage', numeric = '158731,158732';
let f: Awaited<ReturnType<typeof adminLegacyHttp>>;
beforeAll(async () => {
  vi.spyOn(globalThis, 'fetch').mockRejectedValue(new Error('No network'));
  f = await adminLegacyHttp([systemStorage], [view, manage, other, numeric]);
  session.mockReturnValue(f.session);
  await f.db.insert(systemMenus).values([
    { id: 158731, apiUrl: path, methods: 'GET', authType: 2 },
    { id: 158732, apiUrl: config, methods: 'GET', authType: 2 },
  ]);
  await f.db.insert(systemStorage).values([
    { id: 1, name: '旧存储', type: 2 },
    { id: 2, name: '不可见', isDelete: 1 },
    { id: 3, name: '同名条目', type: 8, accessKey: 'SYNTHETIC-NOT-FOR-OUTPUT', status: 1, isSsl: 1 },
  ]);
}, 30000);
afterEach(() => {
  expect(f.session.close).toHaveBeenCalledTimes(session.mock.calls.length);
  expect(fetch).not.toHaveBeenCalled();
});
afterAll(async () => { await f?.close(); vi.restoreAllMocks(); });

async function read(url: string, role: string | null = view) {
  const response = await f.request(url, role);
  expect(response.headers.get('Cache-Control')).toContain('no-store');
  const raw = await response.text();
  expect(raw).not.toMatch(/SYNTHETIC|accessKey|"access_key"|不可见/u);
  return JSON.parse(raw);
}
it('separates live binding presence from historical keys, without contacting storage', async () => {
  const get = vi.fn(), put = vi.fn();
  expect(storageBinding({ ASSETS_BUCKET: { get, put } as unknown as Env['ASSETS_BUCKET'] }).configured).toBe(true);
  expect(get).not.toHaveBeenCalled(); expect(put).not.toHaveBeenCalled();
  const active = { type: 8, name: 'Cloudflare R2', binding: 'ASSETS_BUCKET', configured: false, private: true };
  expect(await read(config)).toMatchObject({ status: 200, data: active });
  const before = await f.db.select().from(systemStorage);
  const first = await read(path + '?limit=1');
  expect(first).toMatchObject({ status: 200, data: { count: 2, active,
    list: [{ id: 3, status: 1, is_ssl: 1, access_key_configured: true, runtime_authority: false }] } });
  expect(await read(path + '?limit=1&page=2', manage)).toMatchObject({ status: 200,
    data: { list: [{ id: 1, access_key_configured: false, runtime_authority: false }] } });
  expect(await read(path + '?page=3&limit=1')).toMatchObject({ status: 200, data: { count: 2, list: [] } });
  expect(await f.db.select().from(systemStorage)).toEqual(before);
});
it('limits literal routes to the attachment permission and denies numeric API-menu elevation', async () => {
  for (const route of [path, config]) {
    for (const role of [other, numeric]) expect(await read(route, role)).toMatchObject({ status: 400011, data: null });
    for (const role of [null, 'customer']) expect((await read(route, role)).status).not.toBe(200);
    const head = await f.request(route, view, 'HEAD');
    expect(head.status).toBe(200); expect(await head.text()).toBe('');
    expect(head.headers.get('Cache-Control')).toContain('no-store');
    if (route===path) {
      expect(await (await f.request(route, manage, 'POST')).json()).toMatchObject({ status: 501 });
    } else {
      for (const role of [manage,view,numeric,other]) {
        const denied=await f.request(config,role,'POST');
        expect(denied.headers.get('Cache-Control')).toContain('no-store');
        expect(await denied.json()).toMatchObject({status:400011,data:null});
      }
    }
  }
});
it('rejects unsupported filters, body metadata, duplicate fields and deep scans', async () => {
  for (const suffix of ['?limit=101', '?limit=0', '?page=01', '?limit=100&page=102', '?page=1&%70age=2',
    '?status=1', '?type=2', '?page=%EF', '/config?type=1']) {
    expect(await read(path + suffix), suffix).toMatchObject({ status: 400, data: null });
  }
  const result = await f.request(path, view, 'GET', undefined, { 'content-length': '1' });
  expect(await result.json()).toMatchObject({ status: 400, data: null });
});
it('returns a private generic failure when inventory is unreadable and still resolves the binding independently', async () => {
  await f.exec('ALTER TABLE system_storage RENAME TO unavailable_fixture');
  try {
    const failure = await read(path);
    expect(failure).toMatchObject({ status: 500, data: null });
    expect(JSON.stringify(failure)).not.toMatch(/system_storage|SELECT|unavailable_fixture/iu);
    expect(await read(config)).toMatchObject({ status: 200, data: { configured: false } });
  } finally { await f.exec('ALTER TABLE unavailable_fixture RENAME TO system_storage'); }
});

it('uses the same live R2 binding and redacted snapshot for both storage entry points',async()=>{
  const modern='/adminapi/config/storage';
  const get=vi.fn(),put=vi.fn();
  const before=await f.db.select().from(systemStorage);
  try {
    for(const [bucket,configured] of [[undefined,false],[{get},false],[{put},false],[{get,put},true]] as const){
      Object.assign(f.env,{ASSETS_BUCKET:bucket});
      const active={type:8,name:'Cloudflare R2',binding:'ASSETS_BUCKET',private:true,configured};
      for(const route of [modern,path]){
        expect(await read(route+'/config')).toMatchObject({status:200,data:active});
        expect(await read(route+'?limit=1')).toMatchObject({status:200,data:{active,count:2,list:[
          {id:3,access_key_configured:true,runtime_authority:false}]}});
      }
      expect((await read(modern+'?page=2&limit=1',manage)).data)
        .toStrictEqual((await read(path+'?page=2&limit=1',manage)).data);
    }
    for(const suffix of ['','/config']){
      expect((await read(modern+suffix,other)).status).toBe(400011);
      expect((await read(modern+suffix,null)).status).not.toBe(200);
    }
    expect(get).not.toHaveBeenCalled();
    expect(put).not.toHaveBeenCalled();
    expect(await f.db.select().from(systemStorage)).toEqual(before);
  } finally {Reflect.deleteProperty(f.env,'ASSETS_BUCKET');}
});
