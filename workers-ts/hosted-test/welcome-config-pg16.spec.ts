import {afterAll, beforeAll, beforeEach, describe, expect, it} from 'vitest';
import {createDbFromConnectionString,createContainerFromDb,withTx,type Container} from '../src/lib/di';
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
