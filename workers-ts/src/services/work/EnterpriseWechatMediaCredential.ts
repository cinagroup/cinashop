import {sql} from 'drizzle-orm';
import type {DbClient} from '@/lib/di';
import type {Env} from '@/env';
import {normalizeConfigScalar} from '@/utils/config';
import {EnterpriseWechatProviderClient} from './EnterpriseWechatProviderClient';
import {normalizeEnterpriseWechatTemporaryMedia,type EnterpriseWechatTemporaryMediaInput} from './EnterpriseWechatMediaProtocol';
import {materialCopy as copy,materialRow as row,materialScope as scope,materialCanonical as canonical,materialHash as hash,materialUuid as uuid,materialSha as sha} from './EnterpriseWechatWelcomeMaterialData';
type Base=Readonly<{version:1;holdId:string;corpId:string;eventId:number;authorization:'HOLD';requiresTrustedTransactionVerification:true}>;
export type MediaCredentialContext=Base&(Readonly<{kind:'unavailable';reason:'source_held'|'configuration_unavailable'}>|Readonly<{kind:'observed';authorHash:string;credentialGeneration:string;credentialFingerprint:string;configuration:Readonly<{corpIdRaw:string;agentIdRaw:string}>}>);
function invalid():never{throw Error('media_credential_unavailable');}
export async function readMediaCredentialContext(tx:Pick<DbClient,'execute'>,holdId:string):Promise<MediaCredentialContext>{
 if(!tx||typeof tx.execute!=='function'||typeof holdId!=='string'||!uuid.test(holdId))return invalid();
 const rows=await tx.execute<{evidence:unknown}>(sql`SELECT public.wcb_media_credential_context_candidate_v1(${holdId}::uuid) AS evidence`);
 if(!Array.isArray(rows)||rows.length!==1)return invalid();const d=Object.getOwnPropertyDescriptor(rows,'0');if(!d||!('value'in d)||!d.value||typeof d.value!=='object')return invalid();const e=Object.getOwnPropertyDescriptor(d.value,'evidence');if(!e||!e.enumerable||!('value'in e))return invalid();
 const v=copy(e.value),base=['version','kind','holdId','corpId','eventId','authorization','requiresTrustedTransactionVerification'];
 const r=row(v,v?.kind==='observed'?[...base,'authorHash','credentialGeneration','credentialFingerprint','configuration']:[...base,'reason']);scope(r,holdId);
 if(r.kind==='unavailable'){if(!['source_held','configuration_unavailable'].includes(r.reason))return invalid();}
 else {
  if(r.kind!=='observed'||typeof r.authorHash!=='string'||!sha.test(r.authorHash)||typeof r.credentialFingerprint!=='string'||!sha.test(r.credentialFingerprint)||r.credentialGeneration!==r.credentialFingerprint)return invalid();
  const c=row(r.configuration,['corpIdRaw','agentIdRaw']);if(typeof c.corpIdRaw!=='string'||c.corpIdRaw.length>5000||typeof c.agentIdRaw!=='string'||c.agentIdRaw.length>5000)return invalid();
 }
 return r as MediaCredentialContext;
}
type CredentialEnv=Pick<Env,'CONFIG_KV'|'WECHAT_WORK_EXTERNAL_CONTACT_SECRET'>;
type Observed=Extract<MediaCredentialContext,{kind:'observed'}>;
/** Describes the actual credential supplied to the actual provider. A digest
 * confers no identity, tenant ownership, release, media grant or send permit. */
export async function mediaCredentialFingerprint(corpId:string,agentId:number,credential:string):Promise<string>{
 if(!/^[A-Za-z0-9_-]{1,18}$/u.test(corpId)||!Number.isSafeInteger(agentId)||agentId<0||agentId>2147483647||typeof credential!=='string')return invalid();
 const s=credential.trim();if(!s||/[\s\u0000-\u001f\u007f]/u.test(s)||new TextEncoder().encode(s).length>512)return invalid();
 return hash(`external-contact\0${corpId}\0${agentId}\0${s}`);
}
function inputs(env:CredentialEnv):Readonly<{secret:string;kv:Env['CONFIG_KV']}>{
 const d=Object.getOwnPropertyDescriptor(env,'WECHAT_WORK_EXTERNAL_CONTACT_SECRET'),k=Object.getOwnPropertyDescriptor(env,'CONFIG_KV');
 if(!d||!('value'in d)||typeof d.value!=='string'||!k||!('value'in k)||!k.value||typeof k.value!=='object')return invalid();
 const secret=d.value.trim();if(!secret||/[\s\u0000-\u001f\u007f]/u.test(secret)||new TextEncoder().encode(secret).length>512)return invalid();
 for(const name of ['get','put','delete'])if(typeof Reflect.get(k.value,name,k.value)!=='function')return invalid();
 return Object.freeze({secret,kv:k.value});
}
/** One hold and one upload capability, backed by fixed UUID context reads and
 * captured actual Env values. Native context/roles/physical transactions and
 * authenticated gateway/all-writer commissioning remain unproven. Never uses
 * generic config KV to select corp/agent or accepts caller credentials. */
export async function openMediaCredentialAuthority(readContext:()=>Promise<MediaCredentialContext>,env:CredentialEnv,holdId:string,fetcher:typeof fetch=fetch){
 if(typeof readContext!=='function'||!uuid.test(holdId))return invalid();
 const first=copy(await readContext()),base=['version','kind','holdId','corpId','eventId','authorization','requiresTrustedTransactionVerification'];
 const initialContext=row(first,first?.kind==='observed'?[...base,'authorHash','credentialGeneration','credentialFingerprint','configuration']:[...base,'reason']);scope(initialContext,holdId);
 if(initialContext.kind==='unavailable'){if(!['source_held','configuration_unavailable'].includes(initialContext.reason))return invalid();return undefined;}
 const c=initialContext as Observed;
 if(c.kind!=='observed'||typeof c.authorHash!=='string'||!sha.test(c.authorHash)||typeof c.credentialFingerprint!=='string'||!sha.test(c.credentialFingerprint)||c.credentialGeneration!==c.credentialFingerprint)return invalid();
 const raw=row(c.configuration,['corpIdRaw','agentIdRaw']);if(typeof raw.corpIdRaw!=='string'||typeof raw.agentIdRaw!=='string'||raw.corpIdRaw.length>5000||raw.agentIdRaw.length>5000)return invalid();
 const corpId=normalizeConfigScalar(raw.corpIdRaw),agentRaw=normalizeConfigScalar(raw.agentIdRaw),agentId=Number(agentRaw);
 if(corpId!==c.corpId||!/^\d{1,10}$/u.test(agentRaw)||!Number.isSafeInteger(agentId)||agentId<0||agentId>2147483647)return undefined;
 const initial=inputs(env);if(await mediaCredentialFingerprint(corpId,agentId,initial.secret)!==c.credentialFingerprint)return undefined;
 let invalidated=false,issued=false,used=false;const pin=canonical(c);
 const current=()=>{try{const now=inputs(env);return now.secret===initial.secret&&now.kv===initial.kv;}catch{return false;}};
 const fail=():never=>{invalidated=true;return invalid();};
 if(!current())return fail();
 const fresh=async()=>{
  if(invalidated||!current())return fail();const value=copy(await readContext());
  if(invalidated||!current()||canonical(value)!==pin)return fail();
 };
 const kv=new Proxy(initial.kv,{get(target,key){if(!['get','put','delete'].includes(String(key)))return undefined;return async(...args:unknown[])=>{await fresh();const method=Reflect.get(target,key,target);if(typeof method!=='function')return fail();const result=await Reflect.apply(method,target,args);await fresh();return result;};}});
 return Object.freeze({corpId,credentialGeneration:c.credentialGeneration,authorization:'HOLD' as const,
  providerFor:async(expectedCorp:string,generation:string):Promise<Pick<EnterpriseWechatProviderClient,'uploadTemporaryMedia'>>=>{
   if(issued||invalidated||expectedCorp!==corpId||generation!==c.credentialGeneration)return fail();issued=true;await fresh();
   const transport=(async(...args:Parameters<typeof fetch>)=>{
    const [url,init]=args;if(!(url instanceof URL)||url.origin!=='https://qyapi.weixin.qq.com')return fail();
    if(url.pathname==='/cgi-bin/gettoken'&&init?.method==='GET'){
     if(url.searchParams.get('corpid')!==corpId||url.searchParams.get('corpsecret')!==initial.secret)return fail();
     await fresh();const response=await fetcher(...args);await fresh();return response;
    }
    if(url.pathname!=='/cgi-bin/media/upload'||init?.method!=='POST'||!(init.body instanceof Blob))return fail();
    await fresh();if(!current()||invalidated)return fail();
    // No await remains before transport. A later revocation cannot atomically
    // undo an in-flight request; preserve a complete ACK as historical outcome.
    return fetcher(...args);
   }) as typeof fetch;
   const client=new EnterpriseWechatProviderClient({CONFIG_KV:kv,WECHAT_WORK_EXTERNAL_CONTACT_SECRET:initial.secret},{corpId,agentId},transport);
   return Object.freeze({uploadTemporaryMedia:async(input:EnterpriseWechatTemporaryMediaInput)=>{
    if(used||invalidated)return fail();used=true;
    const material=normalizeEnterpriseWechatTemporaryMedia(input);await fresh();
    return client.uploadTemporaryMedia({type:material.type,filename:material.filename,contentType:material.contentType,bytes:new Uint8Array(material.bytes)});
   }});
  }
 });
}
