import { createHmac } from 'node:crypto';
import { and, eq, sql } from 'drizzle-orm';
import type { Env } from '@/env';
import type { Container, DbClient } from '@/lib/di';
import { systemLog } from '@/models/schema';
import { ApiErrorCode, ApiException, AuthException, HttpApiException, ServiceUnavailableException, ValidateException } from '@/utils/errors';
import { adminReadSnapshot } from './AdminReadSnapshot';
import { loadAdminAuthorityLiveActor, loadAdminAuthorityReadActor, withAdminAuthorityWriteTx,
  type AdminAuthorityActor, type AdminAuthorityLiveActor } from './AdminAuthorityWriteService';
import { recordLegacyMutation } from './AdminLegacyMutationLog';
import { assertAdminLegacyProductReadDeadline } from './AdminLegacyProductReadAuthority';

const grant='upload_origin.manage', type='upload_origin', page='更换旧上传资源域名';
const unavailable=()=>new ServiceUnavailableException('上传资源域名维护未就绪或执行失败');
const conflict=()=>new HttpApiException('附件范围或维护请求已变化，请重新核对',409,409);
type Policy=Env & { ADMIN_UPLOAD_ORIGIN_FROM?:string; ADMIN_UPLOAD_ORIGIN_TO?:string };
type Input={url:string;requestId:string;revision?:string;session:string};
type Row={id:number;main:string;small:string;version:string;metadata:string};
const limit=5000;

function authorize(live:AdminAuthorityLiveActor) {
  if (live.divisionId!==0 || (live.level!==0 &&
    ![grant,'attachment.manage','system.manage'].every(key=>live.keys.has(key))))
    throw new AuthException('无权更换平台上传资源域名',ApiErrorCode.ERR_AUTH);
}

// Both origins are fixed by maintenance configuration. No client-controlled
// redirect target and no outbound request, even for the preview.
function origin(value:unknown,old=false):value is string {
  if (typeof value!=='string' || value.length>160 || !/^https?:\/\/(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/u.test(value))
    return false;
  let parsed:URL;
  try { parsed=new URL(value); } catch { return false; }
  return parsed.origin===value && (old || parsed.protocol==='https:')
    && !/(?:^|\.)(?:localhost|local|internal|invalid|home|lan)$/u.test(parsed.hostname);
}

function replace(value:string,from:string,to:string) {
  if (!value.startsWith(from+'/')) return value;
  const path=value.slice(from.length);
  // No query credentials, traversal, ambiguous encodings, or private paths.
  if (!/^\/(?:public\/)?uploads\/(?:[\p{L}\p{N}_-][\p{L}\p{N}_.-]*\/)*[\p{L}\p{N}_-][\p{L}\p{N}_.-]*\.(?:jpe?g|png|gif|webp|bmp|avif|mp4|mov|webm)$/iu.test(path)
    || [...(to+path)].length>200) throw conflict();
  return to+path;
}

async function inventory(tx:DbClient,from:string,to:string) {
  const [shape]=await tx.execute(sql`select relkind='r' and relpersistence='p' and not relrowsecurity
    and not relforcerowsecurity and not relispartition and not relhassubclass and not relhasrules
    and not exists(select from pg_trigger where tgrelid=c.oid and not tgisinternal)
    as ready from pg_class c where oid='public.system_attachment'::regclass`);
  if (shape?.ready!==true) throw unavailable();
  // Include the destination in the preview so that a new upload, edit or
  // replacement between review and commit also invalidates the operation.
  const rows=await tx.execute(sql`select a.att_id as id,a.att_dir as main,a.satt_dir as small,a.xmin::text as version,
    encode(sha256(convert_to((to_jsonb(a)-'att_dir'-'satt_dir')::text,'UTF8')),'hex') as metadata
    from only public.system_attachment a
    where a.type=1 and a.relation_id=0 and a.module_type=1 and a.image_type=1 and a.file_type in (1,2) and a.scan_token=''
      and (starts_with(a.att_dir,${from+'/'} ) or starts_with(a.satt_dir,${from+'/'})
        or starts_with(a.att_dir,${to+'/'}) or starts_with(a.satt_dir,${to+'/'}))
    order by a.att_id limit ${limit+1}`) as unknown as Row[];
  if (rows.length>limit) throw new ServiceUnavailableException('域名关联附件超过单次核对上限');
  if (rows.some((r,i)=>!Number.isSafeInteger(r.id) || r.id<=0 || (i>0 && rows[i-1].id>=r.id))) throw conflict();
  return rows;
}

function plan(rows:Row[],from:string,to:string) {
  const expected=rows.map(row=>({...row,main:replace(row.main,from,to),small:replace(row.small,from,to)}));
  const changes=expected.filter((r,i)=>r.main!==rows[i].main || r.small!==rows[i].small);
  return {changes,expected};
}

export async function changeUploadOrigin(container:Container,actor:AdminAuthorityActor,env:Policy,input:Input) {
  const {requestId,revision,url}=input;
  const from=env.ADMIN_UPLOAD_ORIGIN_FROM, to=env.ADMIN_UPLOAD_ORIGIN_TO;
  if (!origin(url)) throw new ValidateException('请输入规范的 HTTPS 上传域名');
  function config(live:AdminAuthorityLiveActor) {
    authorize(live);
    if (!env.APP_KEY || !origin(from,true) || !origin(to) || from===to) throw unavailable();
    if (url!==to) throw new ValidateException('该域名不在本次维护范围');
    return {from,to};
  }
  const sign=(data:unknown)=>createHmac('sha256',env.APP_KEY)
    .update(JSON.stringify(['upload-origin-v1',actor.id,actor.authVersion,actor.expiresAt,input.session,requestId,from,to,data])).digest('hex');
  try {
    if (!revision) return await adminReadSnapshot(container,async({db})=>{
      const scope=config(await loadAdminAuthorityReadActor(db,actor,grant));
      const rows=await inventory(db,scope.from,scope.to);
      const {changes}=plan(rows,scope.from,scope.to);
      await assertAdminLegacyProductReadDeadline(db,actor);
      return {preview:true,request_id:requestId,...scope,count:changes.length,revision:sign(['before',rows])};
    });
    return await withAdminAuthorityWriteTx(container,actor,grant,async(tx,live)=>{
      const scope=config(live), path='/system/replace_site_url/'+requestId;
      await tx.execute(sql`lock table only public.system_attachment in share row exclusive mode nowait`);
      const rows=await inventory(tx,scope.from,scope.to);
      const readLog=()=>tx.select().from(systemLog).where(and(eq(systemLog.type,type),eq(systemLog.path,path))).limit(2);
      const logs=await readLog(), replayed=logs.length!==0;
      const payload=sign(['request',revision]);
      let count:number;
      if (replayed) {
        const match=/^v1:([a-f0-9]{64}):([1-9]\d{0,3}):([a-f0-9]{64})$/u.exec(logs[0].action);
        if (!match || match[1]!==payload || Number(match[2])>limit || match[3]!==sign(['after',Number(match[2]),rows])) throw conflict();
        count=Number(match[2]);
      } else {
        if (sign(['before',rows])!==revision) throw conflict();
        const {expected,changes}=plan(rows,scope.from,scope.to);
        count=changes.length;
        if (!count) throw conflict();
        const patch=changes.map(({id,main,small})=>({id,main,small}));
        const written=await tx.execute(sql`update only public.system_attachment a
          set att_dir=p.main,satt_dir=p.small
          from jsonb_to_recordset(${JSON.stringify(patch)}::jsonb) as p(id integer,main text,small text)
          where a.att_id=p.id and a.type=1 and a.module_type=1 and a.relation_id=0 and a.file_type in (1,2)
            and a.image_type=1 and a.scan_token='' returning a.att_id as id`);
        if (written.length!==count) throw conflict();
        const after=await inventory(tx,scope.from,scope.to);
        if (after.length!==expected.length || after.some((row,i)=>row.id!==expected[i].id ||
          row.main!==expected[i].main || row.small!==expected[i].small || row.metadata!==expected[i].metadata)) throw conflict();
        await recordLegacyMutation(tx,{adminId:actor.id,path,page,type,method:'POST',
          action:['v1',payload,count,sign(['after',count,after])].join(':')});
      }
      const check=await readLog(), after=await inventory(tx,scope.from,scope.to);
      if (check.length!==1 || check[0].adminId!==actor.id || check[0].storeId || check[0].merchantId
        || check[0].page!==page || check[0].method!=='POST'
        || check[0].action!==['v1',payload,count,sign(['after',count,after])].join(':')) throw conflict();
      config(await loadAdminAuthorityLiveActor(tx,actor,grant));
      await assertAdminLegacyProductReadDeadline(tx,actor);
      return {preview:false,request_id:requestId,count,replayed};
    });
  } catch (error) {
    if (error instanceof ApiException) throw error;
    throw unavailable();
  }
}
