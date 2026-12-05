import {describe,it,expect,vi} from 'vitest';
import {PgDialect} from 'drizzle-orm/pg-core';
vi.mock('@/services/admin/AdminAuthorityWriteService',()=>({assertAdminAuthoritySession:()=>{},acquireAdminAuthorityWriteBarrier:async()=>{},loadAdminAuthorityLiveActor:async(_tx:unknown,a:{id:number})=>({id:a.id})}));
vi.mock('@/migrations/adminAuthorityOperation',()=>({acquireAdminAuthorityMenuLock:async()=>{}}));
vi.mock('@/services/admin/AdminPermissionService',()=>({requiredAdminPermission:()=> 'attachment.view'}));
import {authorizeOwnedInheritedContent} from '../../src/services/work/EnterpriseWechatInheritedContentGateway';
import {createWelcomeMediaRuntime} from '../../src/services/work/EnterpriseWechatWelcomeMediaRuntime';
import {mediaCredentialFingerprint} from '../../src/services/work/EnterpriseWechatMediaCredential';
import {readWelcomeMediaContent} from '../../src/services/work/EnterpriseWechatMediaContent';
const holdId='33333333-3333-4333-8333-333333333333',requestId='44444444-4444-4444-8444-444444444444',markId='55555555-5555-4555-8555-555555555555',operationId='66666666-6666-4666-8666-666666666666';
const origin='https://shop.test';
async function fixture(branch:'member'|'default'='member'){
 const welcomeId=branch==='member'?12:13,revision=branch==='member'?2:1,index=branch==='member'?1:3;
 const secret='inherited-synthetic-secret',fp=await mediaCredentialFingerprint('corpA',3,secret);
 const item={index,kind:'image',sourceRef:'/api/assets/17',attachmentId:17,objectKey:'attachments/admin/1/2026/11/11111111-1111-4111-8111-111111111111.png',size:9,contentType:'image/png'};
 const base={version:1,holdId,corpId:'corpA',eventId:42,authorization:'HOLD',requiresTrustedTransactionVerification:true};
 let approvedHash:string|undefined,request:any,outcome:any,snapshot=(branch==='member'?'b':'e').repeat(64),ownerValid=true,overwrite=false,driftOnPrepare=false,txNumber=0;
 const calls:{sql:string;params:unknown[];tx:number}[]=[],events:string[]=[];
 const context={...base,kind:'observed',authorHash:'a'.repeat(64),credentialGeneration:fp,credentialFingerprint:fp,configuration:{corpIdRaw:'corpA',agentIdRaw:'3'}};
 const observation=()=>({...base,kind:'observed',authorHash:'a'.repeat(64),origin:'inherited',sourceSnapshotHash:snapshot,attachmentIndex:index,attachmentKind:'image',sourceRef:item.sourceRef,attachmentId:17,objectKey:item.objectKey,size:9,contentType:item.contentType});
 const unavailable=()=>({...base,kind:'unavailable',reason:'media_uncommissioned'});
 const execute=(tx:number)=>async(q:any)=>{const v=new PgDialect().sqlToQuery(q);calls.push({...v,tx});let evidence:any;
  if(v.sql.includes('set_config'))evidence='1000ms';
  else if(v.sql.includes('purpose_context'))return [{result:{version:1,kind:'registered',corpId:'corpA',authorization:'HOLD'}}];
  else if(v.sql.includes('welcome_content_pending_v219')){if(!ownerValid)throw Error('owner_revision_mismatch');evidence={version:1,kind:'pending',welcomeId,revision,corpId:'corpA',actorId:7,ownerDigest:'d'.repeat(64),items:[item],authorization:'HOLD'};events.push('pending:'+branch);}
  else if(v.sql.includes('welcome_content_capture_v219')){const bundle=JSON.parse(v.params[2] as string);approvedHash=bundle.items[0].assetHash;evidence={version:1,kind:'captured',welcomeId,revision,itemCount:1,authorization:'HOLD'};events.push('capture');}
  else if(v.sql.includes('media_credential_context'))evidence=context;
  else if(v.sql.includes('asset_observe_candidate'))evidence=observation();
  else if(v.sql.includes('asset_content_authorization_v219')){if(!approvedHash||!ownerValid)evidence={version:1,kind:'unavailable',holdId,reason:approvedHash?'content_mismatch':'content_missing',authorization:'HOLD'};else{const {objectKey,size,contentType,...o}=observation();void objectKey;void size;void contentType;evidence={...o,kind:'authorized',operationId,assetHash:approvedHash};}}
  else if(v.sql.includes('media_prepare_candidate')){if(request)evidence={kind:'hold',holdId,attachmentIndex:index};else{request={kind:'ready',requestId,holdId,eventId:42,corpId:'corpA',origin:'inherited',sourceSnapshotHash:snapshot,authorHash:'a'.repeat(64),attachmentIndex:index,attachmentKind:'image',sourceRef:item.sourceRef,assetId:'17',assetHash:v.params[2],credentialGeneration:fp};evidence=request;if(driftOnPrepare)snapshot='c'.repeat(64);}}
  else if(v.sql.includes('media_mark_candidate'))evidence={kind:'marked',requestId,markId};
  else if(v.sql.includes('media_finish_candidate')){outcome=JSON.parse(v.params[2] as string);evidence={kind:'recorded',holdId,attachmentIndex:index,requestId};}
  else if(v.sql.includes('media_content_proof_v219'))evidence=outcome?.kind==='ACK'&&request?.sourceSnapshotHash===snapshot&&ownerValid?{...base,kind:'observed',authorHash:'a'.repeat(64),origin:'inherited',sourceSnapshotHash:snapshot,credentialGeneration:fp,dbNow:1700000010,entries:[{index,kind:'image',sourceRef:item.sourceRef,mediaId:outcome.mediaId,expiresAt:outcome.createdAt+258900}],assets:[{index,assetHash:approvedHash}]}:unavailable();
  else throw Error('unexpected_combined_sql:'+v.sql);
  return [{evidence}];
 };
 const db={execute:execute(0),async transaction<T>(fn:(tx:any)=>Promise<T>){const tx=++txNumber;events.push('begin:'+tx);try{const result=await fn({execute:execute(tx)});events.push('commit:'+tx);return result;}catch(e){events.push('reject:'+tx);throw e;}}};
 const bucket={get:vi.fn(async(key:string)=>{events.push('r2');const bytes=new Uint8Array([137,80,78,71,13,10,26,10,overwrite?1:0]);return {key,size:9,version:overwrite?'changed':'v1',etag:'etag',customMetadata:{ownerType:'1',ownerId:'0'},httpMetadata:{contentType:'image/png'},body:new ReadableStream<Uint8Array>({start(c){c.enqueue(bytes);c.close();}})};})};
 const fetcher=vi.fn(async(url:URL|string)=>{const path=new URL(String(url)).pathname;events.push('fetch:'+path);return path==='/cgi-bin/gettoken'?Response.json({errcode:0,access_token:'synthetic-inherited-token',expires_in:7200}):Response.json({errcode:0,type:'image',media_id:'approved-inherited-media',created_at:1700000000});});
 const kv={get:vi.fn(async()=>null),put:vi.fn(async()=>{}),delete:vi.fn(async()=>{})},env={CONFIG_KV:kv,WECHAT_WORK_EXTERNAL_CONTACT_SECRET:secret,ASSETS_BUCKET:bucket};
 const runtime=createWelcomeMediaRuntime(db as never,env as never,{corpId:'corpA',assetOrigin:origin},fetcher as typeof fetch);
 const ctx={get:(k:'adminId'|'socketAuthVersion'|'socketTokenExp')=>({adminId:7,socketAuthVersion:'a'.repeat(32),socketTokenExp:9999999999}[k])};
 return {runtime,index,welcomeId,revision,calls,events,bucket,fetcher,approve:()=>authorizeOwnedInheritedContent(ctx,{db} as never,{corpId:'corpA'},{welcomeId,revision},bucket as never,origin),read:()=>readWelcomeMediaContent(db as never,holdId,{ASSETS_BUCKET:bucket as never,assetOrigin:origin}),invalidateOwner:()=>{ownerValid=false;},overwrite:()=>{overwrite=true;},driftAfterPrepare:()=>{driftOnPrepare=true;}};
}
describe('owned revision gateway → inherited upload/runtime → current-byte ACK reuse; all authority/SQL/R2/fetch synthetic',()=>{
 it.each(['member','default'] as const)('uses the explicit %s revision approval hash through actual gateway and provider code',async branch=>{const x=await fixture(branch);expect(await x.approve()).toMatchObject({kind:'captured'});expect(x.calls.find(q=>q.sql.includes('welcome_content_pending'))!.params.slice(0,2)).toEqual([x.welcomeId,x.revision]);expect(await x.runtime.run(holdId,x.index)).toEqual({kind:'recorded',authorization:'HOLD'});expect(await x.read()).toMatchObject({kind:'observed',origin:'inherited',entries:[{index:x.index,mediaId:'approved-inherited-media'}]});const mark=x.calls.find(q=>q.sql.includes('media_mark_candidate'))!;expect(x.events.indexOf('commit:'+mark.tx)).toBeLessThan(x.events.indexOf('fetch:/cgi-bin/media/upload'));expect(x.bucket.get).toHaveBeenCalledTimes(4);await x.runtime.close();});
 it('holds without explicit revision content approval, then uses the separately approved server bytes',async()=>{const x=await fixture();expect(await x.runtime.run(holdId,x.index)).toMatchObject({kind:'hold'});expect(x.bucket.get).not.toHaveBeenCalled();expect(x.fetcher).not.toHaveBeenCalled();await x.approve();expect(await x.runtime.run(holdId,x.index)).toMatchObject({kind:'recorded'});await x.runtime.close();});
 it('does not let prior approval substitute for a current owner revision/digest',async()=>{const x=await fixture();await x.approve();x.invalidateOwner();expect(await x.runtime.run(holdId,x.index)).toMatchObject({kind:'hold'});expect(x.calls.some(q=>q.sql.includes('media_prepare_candidate'))).toBe(false);expect(x.fetcher).not.toHaveBeenCalled();await x.runtime.close();});
 it('holds an ACK after the same inherited object key is overwritten without issuing a second POST',async()=>{const x=await fixture();await x.approve();await x.runtime.run(holdId,x.index);x.overwrite();expect(await x.read()).toMatchObject({kind:'unavailable'});expect(x.fetcher.mock.calls.filter(c=>new URL(String(c[0])).pathname==='/cgi-bin/media/upload')).toHaveLength(1);await x.runtime.close();});
 it('stops after selection/inventory snapshot changes following prepare and before mark/provider',async()=>{const x=await fixture();await x.approve();x.driftAfterPrepare();await expect(x.runtime.run(holdId,x.index)).rejects.toThrow();expect(x.calls.some(q=>q.sql.includes('media_prepare_candidate'))).toBe(true);expect(x.calls.some(q=>q.sql.includes('media_mark_candidate'))).toBe(false);expect(x.fetcher).not.toHaveBeenCalled();await expect(x.runtime.close()).rejects.toThrow();});
});
