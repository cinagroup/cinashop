import { createHmac } from 'node:crypto';
import { and, asc, desc, eq, inArray, sql } from 'drizzle-orm';
import type { Context } from 'hono';
import type { AppHonoEnv } from '@/http/AppHonoEnv';
import type { DbClient } from '@/lib/di';
import { legacyWriteBody } from '@/middleware/private-exact-admin-write';
import { systemLog, systemConfig, expressCompany } from '@/models/schema';
import { adminAuthorityWriteError, loadAdminAuthorityReadActor, withAdminAuthorityWriteTx,
  type AdminAuthorityLiveActor } from '@/services/admin/AdminAuthorityWriteService';
import { recordLegacyMutation } from '@/services/admin/AdminLegacyMutationLog';
import { assertAdminLegacyProductReadDeadline } from '@/services/admin/AdminLegacyProductReadAuthority';
import { adminReadSnapshot } from '@/services/admin/AdminReadSnapshot';
import { setupType as type, checkOtherActivation } from '@/services/admin/OnePassActivationJournal';
import { requireInteractiveCatalogRequest } from '@/services/waybill/LegacyWaybillRead';
import { activateOnePassService } from '@/services/waybill/OnePassAccount';
import { ApiErrorCode, AuthException, HttpApiException, ServiceUnavailableException, ValidateException } from '@/utils/errors';
import { jsonOk } from '@/utils/json';
import { readBoundedUtf8Text } from '@/utils/request-body';
import { waybillActor } from './AdminWaybillCatalogController';

const grant = 'serve_express_open.manage';
const invalid = () => new ValidateException('请核对电子面单开通资料');
const conflict = () => new HttpApiException('发件配置或请求记录已变化，请核对后操作',409,409);
const pending = () => new HttpApiException('待核对面单开通状态，请勿重复提交',409,409);
const prefix = 'config_export_';
const fields = ['com','temp_id','siid','to_name','to_tel','to_address'] as const;
type Setup = Record<typeof fields[number], string>;
const keys = ['id',...fields].map(key=>prefix+key);
const readKeys = [...keys,prefix+'open'];

async function parse(req: Request) {
  const h = req.headers, id = h.get('idempotency-key');
  requireInteractiveCatalogRequest(req);
  if (!id || !/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/u.test(id) ||
    h.get('x-admin-confirmed') !== 'onepass-open-express' || /[?#]/u.test(req.url) ||
    (h.has('origin') && h.get('origin') !== new URL(req.url).origin) ||
    ['x-admin-id','x-user-id','x-division-id','x-method-override','x-original-method',
      'x-http-method-override','x-http-method','content-encoding'].some(key=>h.has(key))) throw invalid();
  let input: Record<string,unknown>;
  if (/^application\/x-www-form-urlencoded(?:\s*;\s*charset=utf-8)?$/iu.test(h.get('content-type') ?? '')) {
    const raw = await readBoundedUtf8Text(req,8192);
    try { decodeURIComponent(raw); } catch { throw invalid(); }
    const params = new URLSearchParams(raw);
    if (params.size !== fields.length || raw.split('&').length !== fields.length) throw invalid();
    input = Object.fromEntries(params);
  } else input = await legacyWriteBody(req,8192);
  if (Object.keys(input).length !== fields.length) throw invalid();
  const values = {} as Setup;
  for (const field of fields) {
    const text = input[field];
    if (typeof text !== 'string' || !text || text !== text.trim() || /^[\[{"\]]|[\p{Cc}\p{Cf}\p{Cs}<>]/u.test(text))
      throw invalid();
    values[field] = text;
  }
  if (!/^[A-Za-z0-9_-]{1,50}$/u.test(values.com) || !/^[A-Za-z0-9_.:-]{1,255}$/u.test(values.temp_id) ||
    !/^[A-Za-z0-9]{10,50}$/u.test(values.siid) || !/^1[3-9]\d{9}$/u.test(values.to_tel) ||
    [...values.to_name].length > 128 || [...values.to_address].length > 255) throw invalid();
  return { id, values };
}

async function source(db: DbClient, code: string) {
  const rows = await db.select({ id:systemConfig.id, key:systemConfig.menuName, value:systemConfig.value,
    tab:systemConfig.configTabId, revision:sql<string>`xmin::text` }).from(systemConfig)
    .where(and(eq(systemConfig.isStore,0),inArray(systemConfig.menuName,readKeys))).orderBy(asc(systemConfig.id)).limit(readKeys.length+1);
  const names = new Set(rows.map(row=>row.key));
  // Some installations have only config_export_id. Never insert missing
  // configuration definitions or treat a carrier code as its numeric ID.
  if (rows.length !== names.size || rows.some(row=>row.id<=0 || row.tab!==66) ||
    readKeys.some(key=>key!==prefix+'com' && !names.has(key))) throw conflict();
  const companies = await db.select({id:expressCompany.id,code:expressCompany.code,name:expressCompany.name,
    status:expressCompany.status,visible:expressCompany.isShow,revision:sql<string>`xmin::text`})
    .from(expressCompany).where(eq(expressCompany.code,code)).limit(2);
  const [company] = companies;
  if (companies.length !== 1 || company.id<=0 || company.status!==1 || company.visible!==1 || !company.name.trim()) throw conflict();
  return {company,rows};
}

export async function setup(c: Context<AppHonoEnv>) {
  const actor = waybillActor(c), container = c.get('container');
  const {id,values} = await parse(c.req.raw);
  const path = '/onepass/express/' + id;
  const authorize = (live: AdminAuthorityLiveActor) => {
    if (live.divisionId !== 0 || (live.level !== 0 && ![grant,'serve_open.manage','serve_dump.view',
      'serve_templates.view','express.manage','waybill.manage','config.manage'].every(key=>live.keys.has(key))))
      throw new AuthException('无权开通和配置平台电子面单',ApiErrorCode.ERR_AUTH);
  };
  const read = <T>(fn:(db: DbClient)=>Promise<T>) => adminReadSnapshot(container, async ({db})=>{
    authorize(await loadAdminAuthorityReadActor(db,actor,grant));
    const result = await fn(db);
    await assertAdminLegacyProductReadDeadline(db,actor);
    return result;
  }).catch(adminAuthorityWriteError);
  const binding = (c.env as typeof c.env & { CRMEB_ONEPASS_ACCOUNT?:string }).CRMEB_ONEPASS_ACCOUNT;
  function digest(input: unknown) {
    if (!c.env.APP_KEY || !binding) throw new ServiceUnavailableException('请先配置一号通平台账号');
    return createHmac('sha256',c.env.APP_KEY).update('cinashop.express.setup.v1\0')
      .update(JSON.stringify([binding,input])).digest('hex');
  }
  const initial = await read(async db=>{
    const payload = digest(values);
    const state = async (tx:DbClient) => {
      const rows = await tx.select().from(systemLog).where(and(eq(systemLog.type,type),eq(systemLog.path,path)))
        .orderBy(asc(systemLog.id)).limit(3);
      const [last] = await tx.select().from(systemLog).where(eq(systemLog.type,type)).orderBy(desc(systemLog.id)).limit(1);
      if (rows.length>2 || rows.some(row=>row.storeId || row.merchantId || row.adminId!==actor.id || row.method!=='POST') ||
        (rows.length && rows.at(-1)?.id !== last?.id) || (!rows.length && last && !last.action.startsWith('committed:'))) throw conflict();
      const current = await source(tx,values.com);
      const revision = digest(current);
      if (rows.length && !rows[0].action.startsWith('intent:'+payload+':')) throw conflict();
      if (rows.length===1 && rows[0].action!=='intent:'+payload+':'+revision) throw conflict();
      if (rows.length===2 && rows[1].action!=='committed:'+payload+':'+revision) throw conflict();
      return {current,revision,count:rows.length,last:last?.id??0};
    };
    return {state,payload,before:await state(db)};
  });
  const {before,state,payload} = initial;
  const writable = before.current.rows.filter(row=>row.key!==prefix+'open');
  const clearCache = async () => {
    const results = await Promise.allSettled(writable.map(row=>Promise.resolve().then(()=>c.env.CONFIG_KV.delete('cfg_'+row.key))));
    return results.every(result=>result.status==='fulfilled')?'cleared':'pending';
  };
  const success = (cache_status: string) => jsonOk(c,{request_id:id,committed:true,cache_status},'开通成功');
  if (before.count===2) return success(await clearCache());
  let revision = before.revision, cache = 'pending';

  const check = () => read(async db=>{
    if (digest(await source(db,values.com))!==revision) throw conflict();
    return null;
  });
  const journal = (account: string, active: boolean, afterRequest: boolean) =>
    withAdminAuthorityWriteTx(container,actor,grant,async (tx,live)=>{
      authorize(live);
      if (account!==binding) throw conflict();
      await tx.execute(sql`LOCK TABLE ONLY public.express_company IN SHARE MODE NOWAIT`);
      await tx.execute(sql`LOCK TABLE ONLY public.system_config, ONLY public.system_log IN SHARE ROW EXCLUSIVE MODE NOWAIT`);
      const previous = await state(tx);
      if (previous.revision!==before.revision || previous.count===2 || (afterRequest && previous.count!==1) ||
        (!afterRequest && previous.last!==before.last)) throw conflict();
      const save = (action:string) => recordLegacyMutation(tx,{adminId:actor.id,path,type,action,method:'POST',page:'平台电子面单开通与发件配置'});
      if (!active) await checkOtherActivation(tx,c.env.APP_KEY,account,'dump');
      if (!previous.count) await save('intent:'+payload+':'+before.revision);
      if (!active) {
        if (previous.count) throw pending();
        if ((await state(tx)).count!==1) throw conflict();
        await assertAdminLegacyProductReadDeadline(tx,actor);
        return true;
      }
      const target = new Map<string,string>(fields.map(key=>[prefix+key,JSON.stringify(values[key])]));
      target.set(prefix+'id',JSON.stringify(String(before.current.company.id)));
      for (const row of writable) {
        const value = target.get(row.key);
        if (!value) throw conflict();
        const changed = await tx.update(systemConfig).set({value}).where(and(eq(systemConfig.id,row.id),
          eq(systemConfig.isStore,0),eq(systemConfig.menuName,row.key))).returning({id:systemConfig.id});
        if (changed.length!==1 || changed[0].id!==row.id) throw conflict();
      }
      await tx.execute(sql`SET CONSTRAINTS ALL IMMEDIATE`);
      const after = await source(tx,values.com);
      if (JSON.stringify(after.company)!==JSON.stringify(before.current.company) ||
        after.rows.length!==before.current.rows.length || after.rows.some((row,i)=>{
          const old = before.current.rows[i];
          return row.id!==old.id || row.key!==old.key || (row.key===prefix+'open'
            ? row.value!==old.value || row.revision!==old.revision : row.value!==target.get(row.key));
        })) throw conflict();
      await save('committed:'+payload+':'+digest(after));
      if ((await state(tx)).count!==2) throw conflict();
      await assertAdminLegacyProductReadDeadline(tx,actor);
      return digest(after);
    }).then(async result=>{
      if (typeof result !== 'string') return true;
      revision = result;
      cache = await clearCache();
      return false;
    });
  await activateOnePassService(c.env,{com:values.com,template:values.temp_id},check,journal);
  return success(cache);
}
