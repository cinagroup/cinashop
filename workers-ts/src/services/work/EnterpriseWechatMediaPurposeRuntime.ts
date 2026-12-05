import {sql} from 'drizzle-orm';
import {withTx,type Container} from '@/lib/di';
import {assertWorkPurposeDatabaseTarget,captureWorkPurposeDatabaseTarget,createWorkPurposeDatabaseSession,type WorkPurposeDatabaseBindings} from './EnterpriseWechatPurposeDatabase';
import {createWelcomeMediaRuntime,type MediaEnv} from './EnterpriseWechatWelcomeMediaRuntime';
import {materialCopy as copy,materialRow as row,materialUuid as uuid} from './EnterpriseWechatWelcomeMaterialData';
/** Dedicated owned purpose admission, then fixed UUID/index operations. No
 * Main DB is passed to media SQL; actual backend/role/COMMIT and deployment
 * ownership still require native commissioning. Never install a scheduler. */
export async function withMediaPurposeRuntime<T>(container:Container,env:WorkPurposeDatabaseBindings&MediaEnv,assetOrigin:string,action:(runtime:Readonly<{run(input:unknown):Promise<Readonly<{kind:'hold'|'recorded';authorization:'HOLD'}>>}>)=>Promise<T>,fetcher:typeof fetch=fetch):Promise<T>{
 let session:ReturnType<typeof createWorkPurposeDatabaseSession>|undefined,runtime:ReturnType<typeof createWelcomeMediaRuntime>|undefined,open=true;
 try {
  session=await withTx(container,async tx=>{const target=await captureWorkPurposeDatabaseTarget(tx),owned=createWorkPurposeDatabaseSession(env,'channel_callback');session=owned;await assertWorkPurposeDatabaseTarget(owned.db,target);return owned;});
  const values=await session.db.execute<{result:unknown}>(sql`SELECT public.wcb_channel_purpose_context_candidate_v1() AS result`);
  if(!Array.isArray(values)||values.length!==1)throw Error('media_purpose_scope');const d=Object.getOwnPropertyDescriptor(values,'0');if(!d||!('value'in d))throw Error('media_purpose_scope');
  const c=row(row(copy(d.value),['result']).result,['version','kind','corpId','authorization']);if(c.version!==1||c.kind!=='registered'||c.authorization!=='HOLD'||typeof c.corpId!=='string'||!/^[A-Za-z0-9_-]{1,18}$/u.test(c.corpId))throw Error('media_purpose_scope');
  runtime=createWelcomeMediaRuntime(session.db,env,{corpId:c.corpId,assetOrigin},fetcher);const worker=runtime;
  return await action(Object.freeze({run(input:unknown){
   if(!open)return Promise.reject(Error('media_purpose_closed'));let v:Record<string,any>;
   try{v=row(copy(input),['holdId','index']);if(typeof v.holdId!=='string'||!uuid.test(v.holdId)||!Number.isSafeInteger(v.index)||v.index<0||v.index>8)throw Error('media_purpose_input');}catch{return Promise.reject(Error('media_purpose_input'));}
   return worker.run(v.holdId,v.index);
  }}));
 } finally {
  open=false;let cleanupFailed=false;if(runtime)try{await runtime.close();}catch{cleanupFailed=true;}
  if(session)try{await session.close();}catch{cleanupFailed=true;}
  if(cleanupFailed)throw Error('media_purpose_cleanup_or_operation_failed');
 }
}
