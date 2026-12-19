import { build } from 'esbuild';
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { eq } from 'drizzle-orm';
import { afterAll, afterEach, beforeAll, beforeEach, expect, it, vi } from 'vitest';
import { shippingTemplatesFree, shippingTemplatesRegion, shippingTemplatesNoDelivery, cityArea, systemAdmin, systemLog, systemMenus, systemRole, systemStore, systemSupplier, user, userAddress } from '@/models/schema';
import { requiredAdminPermission } from '@/services/admin/AdminPermissionService';
import { adminLegacyHttp } from './helpers/adminLegacyHttp';

const { session } = vi.hoisted(() => ({ session: vi.fn() }));
vi.mock('@/lib/di', async original => ({ ...await original<typeof import('@/lib/di')>(), createAdminDatabaseSession: session }));
const root = '/adminapi/setting/city/', save = root + 'save', edit = root + '12/edit', add = root + 'add/12';
const grant = 'city_definition.manage', full = 'config.manage,' + grant, other = full + ',user.view';
const removal = 'city_removal.manage', writer = full + ',' + removal;
const missing = [full + ',447', removal, 'config.manage,' + removal, grant + ',' + removal, writer + ',order.view'];
const denied = [full + ',order.manage', 'config.manage', grant, 'config.view,' + grant, 'config.manage,444,445,446'];
let f: Awaited<ReturnType<typeof adminLegacyHttp>>;
beforeAll(async () => {
  vi.spyOn(globalThis, 'fetch').mockRejectedValue(Error('No network'));
  f = await adminLegacyHttp([cityArea, systemLog, userAddress, user, systemStore, systemSupplier,
    shippingTemplatesRegion, shippingTemplatesFree, shippingTemplatesNoDelivery], [full,other,...denied,writer,...missing]);
  session.mockReturnValue(f.session);
  await f.db.update(systemAdmin).set({ divisionId: 2 }).where(eq(systemAdmin.id,8102));
  await f.db.insert(systemMenus).values({ id:447, type:1, authType:2, access:1, methods:'DELETE',
    apiUrl:'setting/city/del/<city_id>', uniqueAuth:removal });
  await f.db.insert(systemMenus).values([add,save,edit].map((url,i) => ({
    id: 444+i, type: 1, authType: 2, access: 1, methods: i === 1 ? 'POST' : 'GET', apiUrl: url.slice(10), uniqueAuth: grant,
  })));
}, 30000);
afterAll(async () => { await f?.close(); vi.restoreAllMocks(); });
beforeEach(async () => {
  await f.exec('TRUNCATE city_area, shipping_templates_free, shipping_templates_region, shipping_templates_no_delivery, system_log, "user", user_address, system_store, system_supplier RESTART IDENTITY');
  await f.db.update(systemRole).set({ rules: full }).where(eq(systemRole.id,8100));
  await f.db.insert(cityArea).values([
    { id: 11, level: 1, name: '北京市', type: 'province', code: '11', snum: 1 },
    { id: 12, level: 2, name: '市辖区', type: 'city', code: '110100000000', path: '/11/', parentId: 11, snum: 1 },
    { id: 13, level: 3, name: '东城区', type: 'area', code: '110101000000', path: '/11/12/', parentId: 12, snum: 1 },
    { id: 14, level: 4, name: '东华门街道', type: 'street', code: '110101001000', path: '/11/12/13/', parentId: 13 },
  ]);
});
afterEach(() => {
  expect(fetch).not.toHaveBeenCalled();
  expect(f.session.close).toHaveBeenCalledTimes(session.mock.calls.length);
});
async function snapshot() {
  return { tree: await f.db.select().from(cityArea).orderBy(cityArea.id), logs: await f.db.select().from(systemLog),
    roles: await f.db.select().from(systemRole).orderBy(systemRole.id) };
}
async function call(url: string, input?: unknown, role: string | null = full, headers: Record<string,string> = {}) {
  const response = await f.request(url, role, input === undefined ? 'GET' : 'POST',
    typeof input === 'string' ? input : JSON.stringify(input), headers);
  expect(response.headers.get('cache-control')).toBe('private, no-store');
  const result = await response.json<{ status: number; data: { id: number; rules: { field: string; value: unknown }[] } }>();
  if (result.status !== 200) expect(result.data).toBeNull();
  expect(JSON.stringify(result)).not.toMatch(/city_area|UPDATE |SELECT |system_log/);
  return result;
}
async function open(url = add, role = full) {
  const result = await call(url,undefined,role);
  expect(result).toMatchObject({ status: 200, data: { action: 'setting/city/save', method: 'POST', status: true } });
  expect(result.data.rules.map(item => item.field)).toEqual(['name','code','id','parent_id','revision','request_id']);
  return Object.fromEntries(result.data.rules.map(item => [item.field,item.value]));
}
async function create() { return { ...await open(), name: '西城区', code: '110102000000' }; }

it('keeps exact read/write grants separate from numeric menus, configuration and division administrators', async () => {
  const before = await snapshot(), input = await create();
  for (const path of [edit, add, root+'add/0',root+'add/:parent_id',root+':id/edit']) {
    for (const method of ['GET','HEAD']) expect(requiredAdminPermission(method,path)).toBe(grant);
    expect(requiredAdminPermission('POST',path)).toBeNull();
  }
  expect(requiredAdminPermission('POST',save)).toBe(grant);
  expect(requiredAdminPermission('GET',save)).toBeNull();
  for (const role of [...denied, null, 'customer']) {
    for (const path of [add,edit,save])
      expect((await call(path,path === save ? input : undefined,role)).status).not.toBe(200);
  }
  for (const path of ['add/00','add/%31','add/2147483648','0/edit','12/edit?uid=1','add/0?name=1'])
    expect((await call(root+path)).status).toBe(400);
  expect((await call(add,undefined,full,{'x-tenant-id':'1'})).status).toBe(400);
  expect((await call(save,input,other)).status).toBe(409);
  expect((await call(save,input,full,{'x-store-id':'0'})).status).toBe(400);
  expect(await snapshot()).toEqual(before);
});

it('creates roots and children, updates counts and the picker, edits in place and replays exactly once', async () => {
  const province = { ...await open(root+'add/0'), code: '12', name: '天津市' };
  expect(await call(save,province)).toMatchObject({status:200,data:{id:1,replayed:false}});
  const input = await create(), response = await call(save,input);
  expect(response).toMatchObject({status:200,data:{id:2,replayed:false}});
  expect(await call(save,input)).toMatchObject({status:200,data:{id:2,replayed:true}});
  const state = await snapshot(), created = state.tree[1];
  expect(created).toMatchObject({id:2, path:'/11/12/',parentId:12,name:input.name,code:input.code,type:'area',level:3,snum:0});
  expect(created.createTime).toBeGreaterThan(0);
  expect(state.tree.find(n=>n.id===12)?.snum).toBe(2);
  expect(await call(root+'list/12')).toMatchObject({status:200,data:[{id:2,label:input.name},{id:13,label:'东城区'}]});
  const changed = { ...await open(root+'2/edit'), name:'新西城区',code:'110103000000' };
  expect(await call(save,changed)).toMatchObject({status:200,data:{id:2,replayed:false}});
  expect(await call(save,changed)).toMatchObject({status:200,data:{id:2,replayed:true}});
  expect((await call(save,input)).status).toBe(409);
  const after = await snapshot();
  expect(after.tree).toEqual(state.tree.map(row => row.id === 2 ? {...created,name:changed.name,code:changed.code} : row));
  expect(after.logs).toHaveLength(3);
  expect(JSON.stringify(after.logs)).not.toMatch(/西城区|110102000000|revision/);
});

it('rejects duplicate, stale, forged, moved, malformed and inconsistent nodes without partial writes', async () => {
  const input = await create(), before = await snapshot();
  for (const change of [{name:' 东城'}, {name:'<非法>'},{name:'甲,乙'}, {code:110102000000}, {code:'1102'}, {code:'120102000000'},
    {parent_id:11},{id:13},{request_id:crypto.randomUUID()},{revision:'0'.repeat(64)},{name:'东城区'},{code:'110101000000'},
    {path:'/'},{snum:10},{level:2},{type:'city'},{create_time:1}])
    expect([400,409]).toContain((await call(save,{...input,...change})).status);
  expect((await call(save,JSON.stringify(input).replace('{','{"code":"11",'))).status).toBe(400);
  expect((await call(save,{...await open(edit),code:'110200000000'})).status).toBe(409);
  expect((await call(root+'add/14')).status).toBe(409);
  expect((await call(root+'987/edit')).status).toBe(404);
  expect(await snapshot()).toEqual(before);
  await f.db.update(cityArea).set({name:'东区'}).where(eq(cityArea.id,13));
  expect((await call(save,input)).status).toBe(409);
  await f.db.update(cityArea).set({snum:2}).where(eq(cityArea.id,12));
  expect((await call(add)).status).toBe(409);
  await f.db.update(cityArea).set({snum:1,path:'/11/9/'}).where(eq(cityArea.id,12));
  expect((await call(edit)).status).toBe(409);
});

it.each(['user_address(city_id) VALUES(13)',"user_address(city) VALUES('市辖区')",'"user"(city) VALUES(12)',
  'system_supplier(city) VALUES(12)',"system_store(address) VALUES('北京市,市辖区,东城区')"])('refuses rename with a reference from %s',async target=>{
  const input = {...await open(edit),name:'城区'};
  await f.exec('INSERT INTO '+target);
  const before = await snapshot();
  expect((await call(save,input)).status).toBe(409);
  expect(await snapshot()).toEqual(before);
});

it.each(["UPDATE city_area SET snum=7 WHERE id=12", "UPDATE city_area SET name='错误' WHERE id=1",
  "UPDATE system_role SET rules='config.manage' WHERE id=8100","RAISE EXCEPTION 'audit unavailable'"])('rolls back when audit changes %s',async sql=>{
  const before = await snapshot(), input = await create();
  await f.exec(`CREATE FUNCTION disrupt() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN ${sql}; RETURN NEW; END $$;
    CREATE TRIGGER disrupt AFTER INSERT ON system_log FOR EACH ROW EXECUTE FUNCTION disrupt()`);
  try {
    expect((await call(save,input)).status).not.toBe(200);
    expect(await snapshot()).toEqual(before);
  } finally { await f.exec('DROP TRIGGER disrupt ON system_log; DROP FUNCTION disrupt()'); }
});

it('requires writer privileges beyond the existing lock-only profile',async()=>{
  await f.exec(`CREATE ROLE city_writer NOINHERIT;
    GRANT SELECT ON system_admin,system_role,system_menus,system_log,city_area TO city_writer;
    GRANT UPDATE ON system_admin,system_role TO city_writer;
    GRANT INSERT ON system_log TO city_writer;
    GRANT USAGE ON ALL SEQUENCES IN SCHEMA public TO city_writer;
    GRANT UPDATE(id) ON city_area TO city_writer`);
  const input = await create();
  async function submit() {
    await f.exec('SET ROLE city_writer');
    try { return await call(save,input); }
    finally { await f.exec('RESET ROLE'); }
  }
  const before = await snapshot();
  expect((await submit()).status).toBe(503);
  expect(await snapshot()).toEqual(before);
  await f.exec('GRANT INSERT,UPDATE(snum,name,code) ON city_area TO city_writer');
  expect((await submit()).status).toBe(200);
});

it('binds the four levels and child-count semantics to the checked-in installer', () => {
  const proof = JSON.parse(readFileSync('audit/product-unit-author-source-binding-20261026.json','utf8'));
  const sql: string = proof.PHP_sources.find((source: { file: string }) => source.file === 'public/install/crmeb.sql').raw_utf8;
  expect(createHash('sha256').update(sql).digest('hex')).toBe('0096d86464b81935106311e4bb4092b647ab3acaf2bab0febe5695f8f66c593a');
  const lines = sql.split(/\r?\n/);
  expect(lines.slice(11689,11703).join('\n')).toMatch(/snum.*子级个数/);
  const compact = lines.slice(11709,11713).map(line => line.replace(/\s/g,''));
  for (const [index, fields] of ["1,'/',0,'province','北京市',1,'11',1", "2,'/1/',1,'city','市辖区',2,'110100000000',16",
    "3,'/1/2/',2,'area','东城区',3,'110101000000',17", "4,'/1/2/3/',3,'street','东华门街道',4,'110101001000',0"].entries())
    expect(compact[index]).toContain('('+fields+',');
});

it('submits the real Admin client draft through Hono, retries and validates the receipt', async () => {
  const bundle = await build({ entryPoints: ['../view/admin-ts/src/api/cityDefinition.ts'], bundle:true,
    external:['@/utils/request'], write:false, platform:'node', format:'cjs' });
  const module = { exports: {} as {
    addCity(id:number):Promise<{draft:Record<string,unknown>}>;
    editCity(id:number):Promise<{draft:Record<string,unknown>}>;
    saveCity(input:Record<string,unknown>):Promise<{id:number;replayed:boolean}>;
  } };
  let corrupt = false;
  const transport = { get: (url:string) => call('/adminapi'+url),
    post: (url:string, body:unknown) => call('/adminapi'+url,body) };
  new Function('module','require',bundle.outputFiles[0].text)(module, (specifier:string) => {
    expect(specifier).toBe('@/utils/request');
    // esbuild wraps this CommonJS transport as the default import.
    return { ...transport, getData: async (pending:ReturnType<typeof call>) => {
      const result = await pending;
      expect(result.status).toBe(200);
      return corrupt ? {...result.data,request_id:'invalid'} : result.data;
    } };
  });
  const client = module.exports;
  const input = { ...(await client.addCity(12)).draft, name:'西城区',code:'110102000000',snum:100 };
  expect(await client.saveCity(input)).toMatchObject({id:1,replayed:false});
  expect(await client.saveCity(input)).toMatchObject({id:1,replayed:true});
  const { draft } = await client.editCity(1);
  expect(draft).toMatchObject({name:'西城区',code:'110102000000',id:1,parent_id:12});
  const changed = {...draft,name:'西城区新名'};
  expect(await client.saveCity(changed)).toMatchObject({id:1,replayed:false});
  corrupt = true;
  await expect(client.saveCity(changed)).rejects.toThrow('回执');
  await expect(client.editCity(0)).rejects.toThrow('地区表单');
  expect((await snapshot()).logs).toHaveLength(2);
});

type Receipt = { id: number; request_id: string; undo: string };
async function addLeaf() {
  const input = { ...await open(add,writer), name:'西城区', code:'110102000000' };
  const saved = await call(save,input,writer);
  expect(saved).toMatchObject({status:200,data:{id:1,undo:expect.stringMatching(/^"[a-f0-9]{64}"$/)}});
  expect(await call(save,input,writer)).toMatchObject({data:{...saved.data,replayed:true}});
  return saved.data as unknown as Receipt;
}
async function remove(saved: Receipt, role: string | null = writer, path = root+'del/'+saved.id,
  extra:Record<string,string>={},body?:string) {
  const res = await f.request(path,role,'DELETE',body,{'If-Match':saved.undo,'Idempotency-Key':saved.request_id,...extra});
  expect(res.headers.get('cache-control')).toBe('private, no-store');
  const result = await res.json<{ status:number; data:unknown }>();
  if (result.status !== 200) expect(result.data).toBeNull();
  expect(JSON.stringify(result)).not.toMatch(/city_area|system_log|shipping_templates|SELECT |DELETE |西城区/);
  return result;
}

it('requires an explicit additional grant and an exact create receipt bound to the same actor and city',async()=>{
  const saved = await addLeaf(), path = root+'del/1', before = await snapshot();
  for (const id of ['1',':city_id','2147483647']) expect(requiredAdminPermission('DELETE',root+'del/'+id)).toBe(removal);
  for (const verb of ['GET','HEAD','PUT','POST']) expect(requiredAdminPermission(verb,path)).toBeNull();
  for (const role of [null,'customer',full,...missing.slice(0,-1)]) expect((await remove(saved,role)).status).not.toBe(200);
  expect((await remove(saved,missing.at(-1))).status).toBe(409);
  for (const id of ['0','01','%31','2147483648','1?force=1']) expect((await remove(saved,writer,root+'del/'+id)).status).toBe(400);
  const invalidHeaders:Record<string,string>[] = [{'If-Match':'*'},{'Idempotency-Key':'bad'},{'x-store-id':'1'},{'x-method-override':'POST'}];
  for (const headers of invalidHeaders) expect((await remove(saved,writer,path,headers)).status).toBe(400);
  expect((await remove(saved,writer,path,{},'{}')).status).toBe(400);
  for (const wrong of [{id:14},{id:12},{undo:'"'+ 'a'.repeat(64)+'"'},{request_id:crypto.randomUUID()}])
    expect((await remove({...saved,...wrong})).status).toBe(409);
  expect(await snapshot()).toEqual(before);
});

it.each(['INSERT INTO user_address(city_id) VALUES (1)',"INSERT INTO user_address(district) VALUES ('西城区')",
  'INSERT INTO "user"(area) VALUES (1)','INSERT INTO system_store(area) VALUES(1)','INSERT INTO system_supplier(area) VALUES(1)',
  'INSERT INTO shipping_templates_free(city_id) VALUES(1)','INSERT INTO shipping_templates_region(region_id) VALUES(1)',
  "INSERT INTO shipping_templates_no_delivery(value) VALUES('[11,12,1]')","UPDATE city_area SET name='新区' WHERE id=1",
  "INSERT INTO city_area(parent_id,path) VALUES(1,'/11/12/1/')","UPDATE city_area SET path='/11/12/1/' WHERE id=14",
  'UPDATE city_area SET snum=0 WHERE id=12'])('keeps the leaf after a change or reference from %s',async sql=>{
  const saved = await addLeaf();
  await f.exec(sql);
  const before = await snapshot();
  expect((await remove(saved)).status).toBe(409);
  expect(await snapshot()).toEqual(before);
});

it.each(["UPDATE city_area SET snum=8 WHERE id=12","UPDATE system_role SET rules='config.manage' WHERE id=8107",
  "INSERT INTO shipping_templates_free(city_id) VALUES(1)","RAISE EXCEPTION 'audit failed'"])('rolls back deletion on %s',async sql=>{
  const saved = await addLeaf(), before = await snapshot();
  await f.exec(`CREATE FUNCTION interrupt_city() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN ${sql}; RETURN NEW; END $$;
    CREATE TRIGGER interrupt_city AFTER INSERT ON system_log FOR EACH ROW EXECUTE FUNCTION interrupt_city()`);
  try {
    expect((await remove(saved)).status).not.toBe(200);
    expect(await snapshot()).toEqual(before);
    expect(await f.db.select().from(shippingTemplatesFree)).toHaveLength(0);
  } finally { await f.exec('DROP TRIGGER interrupt_city ON system_log; DROP FUNCTION interrupt_city()'); }
});

it('undoes only the new leaf via the Admin client and replays without decrementing the parent twice', async()=>{
  const before = await snapshot(), saved = await addLeaf();
  const bundle = await build({entryPoints:['../view/admin-ts/src/api/cityRemoval.ts'],bundle:true,
    external:['@/utils/request'],write:false,platform:'node',format:'cjs'});
  const module = { exports:{} as {removeCreatedCity(input:Receipt,id:number):Promise<unknown>} };
  let corrupt = false;
  const transport = {delete:(url:string,opts:{headers:Record<string,string>})=>remove({
    id:1,undo:opts.headers['If-Match'],request_id:opts.headers['Idempotency-Key'],
  },writer,'/adminapi'+url),getData:async(pending:ReturnType<typeof remove>)=>{
    const result = await pending;
    expect(result.status).toBe(200);
    return corrupt ? {removed:false} : result.data;
  }};
  new Function('module','require',bundle.outputFiles[0].text)(module,()=>transport);
  const undo = module.exports.removeCreatedCity;
  await expect(undo(saved,14)).rejects.toThrow('核对');
  expect(await undo(saved,1)).toEqual({id:1,request_id:saved.request_id,removed:true,replayed:false});
  expect(await undo(saved,1)).toMatchObject({replayed:true});
  corrupt = true;
  await expect(undo(saved,1)).rejects.toThrow('回执');
  const after = await snapshot();
  expect(after.tree).toEqual(before.tree);
  expect(after.logs).toHaveLength(2);
  expect(JSON.stringify(after.logs)).not.toContain(saved.undo);
  await f.exec("INSERT INTO city_area(id,name) VALUES(1,'重新导入')");
  expect((await remove(saved)).status).toBe(409);
});

it('does not issue undo tags for roots or edits, and rejects a formerly valid tag after an edit',async()=>{
  const saved = await addLeaf();
  const rootSave = await call(save,{...await open(root+'add/0',writer),name:'河北省',code:'13'},writer);
  const changed = await call(save,{...await open(root+'1/edit',writer),name:'西城新区'},writer);
  for (const result of [rootSave,changed]) {
    expect(result.status).toBe(200);
    expect(result.data).not.toHaveProperty('undo');
  }
  const before = await snapshot();
  expect((await remove(saved)).status).toBe(409);
  expect(await snapshot()).toEqual(before);
});

it('requires separate database rights even with a current grant and valid creation receipt',async()=>{
  const saved = await addLeaf(), before = await snapshot();
  await f.exec(`CREATE ROLE city_no_removal NOINHERIT;
    GRANT SELECT ON system_admin,system_role,system_menus,system_log,city_area TO city_no_removal;
    GRANT UPDATE ON system_admin,system_role TO city_no_removal;
    GRANT UPDATE(id,name,code,snum),INSERT ON city_area TO city_no_removal;
    SET ROLE city_no_removal`);
  try { expect((await remove(saved)).status).toBe(503); }
  finally { await f.exec('RESET ROLE'); }
  expect(await snapshot()).toEqual(before);
});
