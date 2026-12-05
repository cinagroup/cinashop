import {afterAll, beforeAll, beforeEach, describe, expect, it} from 'vitest';
import {createDbFromConnectionString,createContainerFromDb,withTx,type Container} from '../src/lib/di';
import {EnterpriseWechatCatalogService} from '../src/services/work/EnterpriseWechatCatalogService';
import {assertLockedWelcomeConfiguration,observeWelcomeAssembly} from '../src/services/work/WelcomeTrustedAssembly';

let container:Container;
beforeAll(async()=>{
 if (process.env.GITHUB_ACTIONS !== 'true' || process.env.RUNNER_ENVIRONMENT !== 'github-hosted')
  throw Error('Disposable hosted PostgreSQL fixture required');
 const db=createDbFromConnectionString(
  'postgresql://welcome_fixture:welcome_fixture@127.0.0.1:5432/cinashop_welcome_hosted', 4,
  {searchPath:'public,pg_temp',applicationName:'welcome_config_fixture'},
 );
 const [identity]=await db.$client`SELECT current_database() AS db, current_user AS role,
  current_setting('server_version_num')::integer / 10000 AS major`;
 if (identity?.db !== 'cinashop_welcome_hosted' || identity.role !== 'welcome_fixture' || identity.major !== 16) {
  await db.$client.end({timeout:5});
  throw Error('Unexpected Welcome fixture database');
 }
 container=createContainerFromDb(db);
});
beforeEach(async()=>{
 const client=container.db.$client;
 await client`DELETE FROM public.system_config
  WHERE menu_name IN ('wechat_work_corpid','param_filter_data','param_filter_type')`;
 await client`INSERT INTO public.system_config (menu_name,value)
  VALUES ('wechat_work_corpid','"corpA"'),('param_filter_data','"QQ=="')`;
});
afterAll(async()=>{if(container)await container.db.$client.end({timeout:5});});

describe('Welcome configuration on PostgreSQL 16',()=>{
 it('keeps existing values and absent keys stable until the gateway transaction completes',async()=>{
  const client=container.db.$client, scope=await observeWelcomeAssembly(container);
  await withTx(container,async tx=>{
   await assertLockedWelcomeConfiguration(tx,scope);
   const writers=[
    () => client.begin(async writer=>{
     await writer`SET LOCAL lock_timeout='250ms'`;
     await writer`UPDATE public.system_config SET value='"other"' WHERE menu_name='param_filter_data'`;
    }),
    () => client.begin(async writer=>{
     await writer`SET LOCAL lock_timeout='250ms'`;
     await writer`INSERT INTO public.system_config (menu_name,value) VALUES ('param_filter_type','3')`;
    }),
   ];
   for (const write of writers) await expect(write()).rejects.toMatchObject({code:'55P03'});
  });
  await client`INSERT INTO public.system_config (menu_name,value) VALUES ('param_filter_type','3')`;
  await expect(withTx(container,tx=>assertLockedWelcomeConfiguration(tx,scope))).rejects.toThrow('welcome_config_observation_invalid');
 });
 it('refuses an already-active config writer and observes a rolled-back update as unchanged',async()=>{
  const scope=await observeWelcomeAssembly(container);
  const rollback=Error('roll back fixture update');
  await expect(container.db.$client.begin(async writer=>{
   await writer`UPDATE public.system_config SET value='new' WHERE menu_name='param_filter_data'`;
   // Drizzle wraps the server exception; its cause keeps the SQLSTATE.
   await expect(withTx(container,tx=>assertLockedWelcomeConfiguration(tx,scope)))
    .rejects.toMatchObject({cause:{code:'55P03'}});
   throw rollback;
  })).rejects.toBe(rollback);
  await withTx(container,tx=>assertLockedWelcomeConfiguration(tx,scope));
 });
 it('rejects a different raw corp even when the normalized corp still matches',async()=>{
  const scope=await observeWelcomeAssembly(container);
  await container.db.$client`UPDATE public.system_config SET value='corpA' WHERE menu_name='wechat_work_corpid'`;
  expect((await observeWelcomeAssembly(container)).corpId).toBe(scope.corpId);
  await expect(withTx(container,tx=>assertLockedWelcomeConfiguration(tx,scope))).rejects.toThrow('welcome_config_observation_invalid');
 });
 it.each([0,1])('rejects a duplicate with is_store=%i even when the DAO picks the observed row',async store=>{
  const scope=await observeWelcomeAssembly(container);
  await container.db.$client`INSERT INTO public.system_config (is_store,menu_name,value,sort)
   VALUES (${store},'param_filter_data','"different"',-1)`;
  expect((await observeWelcomeAssembly(container)).scopeKey).toBe(scope.scopeKey);
  await expect(withTx(container,tx=>assertLockedWelcomeConfiguration(tx,scope))).rejects.toThrow('welcome_config_observation_invalid');
 });
});


describe('Imported Work history on PostgreSQL 16', () => {
 it('uses creation time before ID for Welcome records with the same priority', async () => {
  const db = container.db.$client;
  await db`INSERT INTO public.work_welcome (id,sort,create_time,delete_time) VALUES
   (10,3,240,NULL),(20,3,120,NULL),(30,2,300,NULL),(40,8,100,90),(50,3,120,NULL)`;
  const catalog = new EnterpriseWechatCatalogService(container);
  const first = await catalog.welcomes({ page: '1', limit: '2' });
  const second = await catalog.welcomes({ page: '2', limit: '2' });
  expect(first.count).toBe(4);
  expect(first.list.map(row => row.id)).toEqual([10, 50]);
  expect(second.list.map(row => row.id)).toEqual([20, 30]);
 });

 it('counts sent and unsent result rows by the remote Moment ID without multiplying page rows', async () => {
  const db = container.db.$client;
  await db`INSERT INTO public.work_moment (name,moment_id,create_time) VALUES
   ('launch pending','test-pending',200),('launch sent','test-sent',100),('other','test-other',300)`;
  await db`INSERT INTO public.work_moment_send_result (moment_id,user_id,status) VALUES
   ('test-sent','one',0),('test-sent','one',1),('test-sent','one',1),
   ('test-sent','two',2),('test-sent','three',-1),('test-other','four',1)`;
  const catalog = new EnterpriseWechatCatalogService(container);
  const page = (index: number) => catalog.moments({ name: 'launch', page: String(index), limit: '1' });
  expect(await page(1)).toMatchObject({ count: 2, list: [
   { name: 'launch pending', user_count: 0, unuser_count: 0 },
  ] });
  expect(await page(2)).toMatchObject({ count: 2, list: [
   { name: 'launch sent', user_count: 4, unuser_count: 1 },
  ] });
  expect(await page(3)).toMatchObject({ count: 2, list: [] });
 });
});

describe('Imported Moment detail on PostgreSQL 16', () => {
 it('counts only status 1 external recipient arrays with duplicates and refuses corrupt sent payloads', async () => {
  const db = container.db.$client;
  await db`INSERT INTO public.work_moment (id,name,moment_id,create_time,update_time) VALUES
   (501,'fixture detail','detail-501',100,120),(502,'unissued','',100,120),
   (503,'zero-id','0',100,120),(504,'corrupt','detail-corrupt',100,120)`;
  await db`INSERT INTO public.work_moment_send_result (moment_id,user_id,status,external_userid) VALUES
   ('detail-501','private-one',0,'bad json'),('detail-501','private-one',1,'["recipient-a","recipient-a"]'),
   ('detail-501','private-one',1,'["recipient-a","recipient-b"]'),('detail-501','private-two',2,'bad json'),
   ('detail-501','private-three',-1,'["ignored"]'),('detail-501','private-four',1,NULL),
   ('detail-501','private-five',1,''),('detail-501','private-six',1,'0'),
   ('','private-orphan',1,'["ignored"]'),('0','private-orphan',1,'["ignored"]'),
   ('detail-corrupt','private-seven',1,'bad json'),('test-other','outside',1,'["ignored"]')`;
  const catalog = new EnterpriseWechatCatalogService(container);
  const result = await catalog.momentDetail('501');
  expect(result).toEqual({id:501,name:'fixture detail',create_time:100,update_time:120,
   info:{userCount:8,sendUserCount:5,unSendUserCount:1,externalUserCount:4},
   catalog_authority:'postgresql_imported_history',
   remote_write_authority:'not_migrated_requires_idempotent_outbox',pii_display:'masked'});
  const zero = {userCount:0,sendUserCount:0,unSendUserCount:0,externalUserCount:0};
  expect((await catalog.momentDetail('502')).info).toEqual(zero);
  expect((await catalog.momentDetail('503')).info).toEqual(zero);
  await expect(catalog.momentDetail('504')).rejects.toThrow('朋友圈历史统计数据不可用');
  await db`UPDATE public.work_moment_send_result SET external_userid='{"nonarray":"recipient"}'
   WHERE moment_id='detail-corrupt'`;
  await expect(catalog.momentDetail('504')).rejects.toThrow('朋友圈历史统计数据不可用');
  await expect(catalog.momentDetail('999999')).rejects.toThrow('没有查询到此朋友圈信息');
 });
});

describe('Imported channel-code catalog on PostgreSQL 16', () => {
 it('filters the selected category, unless name or type searches across all categories', async () => {
  const db = container.db.$client;
  await db`INSERT INTO public.work_channel_code (id,type,name,cate_id,status,create_time,delete_time) VALUES
    (10,0,'campaign direct',4,1,600,NULL),
    (20,0,'campaign direct other',5,1,500,NULL),
    (30,1,'campaign cycle',4,0,400,NULL),
    (40,1,'cycle other',5,1,400,NULL),
    (50,0,'campaign deleted',4,1,700,800),
    (60,1,'uncategorized',0,1,300,NULL)`;
  const catalog = new EnterpriseWechatCatalogService(container);
  const list = async (query: Record<string,string>, ids: number[], count: number) => {
   const result = await catalog.channels(query);
   expect(result.list.map(row => row.id)).toEqual(ids);
   expect(result.count).toBe(count);
   expect(result).toMatchObject({
    catalog_authority:'postgresql_imported_history',
    remote_write_authority:'not_migrated_requires_idempotent_outbox',
    pii_display:'masked',
   });
  };
  await list({cate_id:'4',name:'',type:''}, [10,30], 2);
  await list({cate_id:'4',status:'0'}, [30], 1);
  await list({cate_id:'0'}, [60], 1);
  await list({cate_id:'4',name:'campaign'}, [10,20,30], 3);
  await list({cate_id:'4',type:'0'}, [10,20], 2);
  await list({cate_id:'4',name:'campaign',type:'1'}, [30], 1);
  await list({cate_id:'4',keyword:'cycle',status:'1'}, [40], 1);
  await list({cate_id:'4',type:'1',page:'1',limit:'1'}, [40], 3);
  await list({cate_id:'4',type:'1',page:'2',limit:'1'}, [30], 3);
  await list({cate_id:'4',type:'1',page:'3',limit:'1'}, [60], 3);
  await list({cate_id:'4',type:'1',page:'4',limit:'1'}, [], 3);
  await list({cate_id:'invalid',type:'0'}, [10,20], 2);
  await expect(catalog.channels({cate_id:'invalid'})).rejects.toThrow('渠道码分类格式错误');
  await expect(catalog.channels({type:'invalid'})).rejects.toThrow('渠道码类型格式错误');
 });
});

describe('Imported channel-code categories on PostgreSQL 16', () => {
 it('preserves legacy platform scope, hidden rows, priority and deterministic tie order', async () => {
  const db = container.db.$client;
  const catalog = new EnterpriseWechatCatalogService(container);
  await expect(catalog.channelCategories()).resolves.toEqual([]);
  await db`INSERT INTO public.category (id, "group", type, owner_id, relation_id, name, sort, is_show, other) VALUES
   (701,4,0,0,0,'older',1,1,'not returned'),
   (702,4,0,0,0,'hidden',8,0,'not returned'),
   (703,4,0,0,0,'newer',1,1,'not returned'),
   (704,3,0,0,0,'other group',99,1,'not returned'),
   (705,4,1,0,0,'other type',99,1,'not returned'),
   (706,4,0,1,0,'other owner',99,1,'not returned'),
   (707,4,0,0,1,'other relation',99,1,'not returned')`;
  await expect(catalog.channelCategories()).resolves.toEqual([
   { id: 702, name: 'hidden', sort: 8 },
   { id: 703, name: 'newer', sort: 1 },
   { id: 701, name: 'older', sort: 1 },
  ]);
 });
});

describe('Imported group-send template filters on PostgreSQL 16', () => {
 it('applies independent type, customer scope, name and pagination predicates including numeric zero', async () => {
  const db = container.db.$client;
  await db`INSERT INTO public.work_group_template (id,type,name,client_type,create_time) VALUES
   (701,0,'summer A',0,200),(702,0,'summer B',0,250),(703,0,'summer C',1,300),
   (704,1,'summer D',0,400),(705,1,'summer E',1,500),(706,0,'other',0,600)`;
  const catalog = new EnterpriseWechatCatalogService(container);
  const list = async (query: Record<string,string>, ids: number[], count: number) => {
   const result = await catalog.templates(query);
   expect(result.list.map(row => row.id)).toEqual(ids);
   expect(result.count).toBe(count);
   expect(result).toMatchObject({
    catalog_authority:'postgresql_imported_history',
    remote_write_authority:'not_migrated_requires_idempotent_outbox',
    pii_display:'masked',
   });
  };
  await list({type:'0',client_type:'0',name:'summer'}, [702,701], 2);
  await list({type:'1',client_type:'1'}, [705], 1);
  await list({type:'all',client_type:'1',name:'summer'}, [705,703], 2);
  await list({type:'all',client_type:'0',name:'summer',limit:'2',page:'1'}, [704,702], 3);
  await list({type:'all',client_type:'0',name:'summer',limit:'2',page:'2'}, [701], 3);
  await list({type:'all',client_type:'0',name:'summer',limit:'2',page:'3'}, [], 3);
  await list({type:'0',name:'summer',client_type:''}, [703,702,701], 3);
  await expect(catalog.templates({client_type:'bad'})).rejects.toThrow('客户范围格式错误');
 });
});

describe('Imported group-send legacy target and update-time filter on PostgreSQL 16', () => {
 it('uses the Shanghai inclusive custom end, explicit all targets, strict upper bound and actual update time', async () => {
  const db = container.db.$client;
  const start = Date.parse('2026-12-01T12:34:00+08:00') / 1000;
  const end = Date.parse('2026-12-03T00:00:00+08:00') / 1000;
  await db`INSERT INTO public.work_group_template (id,type,name,client_type,create_time,update_time) VALUES
   (801,0,'date fixture A',0,100,${start}),
   (802,0,'date fixture B',0,900,${start+1}),
   (803,1,'date fixture C',0,800,${end}),
   (804,0,'date fixture D',0,700,${end+1}),
   (805,0,'date fixture E',0,600,${start-1}),
   (806,0,'date fixture F',0,${start+2},${end+100})`;
  const catalog = new EnterpriseWechatCatalogService(container), name = 'date fixture';
  const time = '2026/12/01 12:34-2026/12/02 00:00';
  const list = async (query: Record<string,string>, ids: number[], count: number) => {
   const result = await catalog.templates(query);
   expect(result.list.map(row => row.id)).toEqual(ids);
   expect(result.count).toBe(count);
   return result;
  };
  const direct = await list({name,time}, [802,801], 2);
  expect(direct.list.map(row => row.update_time)).toEqual([start+1,start]);
  await list({name,time,type:''}, [802,801], 2);
  await list({name,time,type:'1'}, [803], 1);
  await list({name,time,type:'all'}, [802,803,801], 3);
  await list({name,time,type:'all',page:'2',limit:'2'}, [801], 3);
  await list({name,time:'-2026/12/02 00:00',type:'all'}, [802,805,801], 3);
  const numeric = await catalog.templates({name,type:'all'}, [String(start),String(end-1)]);
  expect(numeric.list.map(row => row.id)).toEqual([802,801]); expect(numeric.count).toBe(2);
  await list({name,time:'',type:'all'}, [806,802,803,804,805,801], 6);
 });
});
