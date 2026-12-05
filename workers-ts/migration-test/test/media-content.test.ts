import {describe,it,expect,vi} from 'vitest';
import {PgDialect} from 'drizzle-orm/pg-core';
import {readWelcomeMediaContent} from '../../src/services/work/EnterpriseWechatMediaContent';
const holdId='33333333-3333-4333-8333-333333333333',operationId='66666666-6666-4666-8666-666666666666';
async function setup(options:{overwrite?:boolean;missing?:boolean;crossCorp?:boolean;finalDrift?:'credential'|'scope'|'time'|'hash';badAssets?:boolean;getters?:boolean;deleteObject?:boolean}={}){
 const bytes=new Uint8Array([137,80,78,71,13,10,26,10,0]);
 const hash=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)),x=>x.toString(16).padStart(2,'0')).join('');
 const base={version:1,holdId,corpId:'corpA',eventId:42,authorization:'HOLD',requiresTrustedTransactionVerification:true};
 const entries=[1,4].map(index=>({index,kind:'image',sourceRef:'/api/assets/'+(index+16),mediaId:'media-'+index,expiresAt:3000}));
 const first={...base,kind:'observed',authorHash:'a'.repeat(64),origin:'inline',sourceSnapshotHash:'a'.repeat(64),credentialGeneration:'credential-1',dbNow:1010,entries,assets:entries.map(e=>({index:e.index,assetHash:hash}))};
 const last=structuredClone(first);if(options.finalDrift==='credential')last.credentialGeneration='credential-2';if(options.finalDrift==='scope')last.corpId='corpB';if(options.finalDrift==='time')last.dbNow=3000;if(options.finalDrift==='hash')last.assets[0]!.assetHash='f'.repeat(64);
 if(options.badAssets)first.assets[0]!.index=4;
 const getter=vi.fn(()=>first.assets);if(options.getters)Object.defineProperty(first,'assets',{enumerable:true,get:getter});
 const obs=(index:number)=>({...base,kind:'observed',authorHash:'a'.repeat(64),origin:'inline',sourceSnapshotHash:'a'.repeat(64),attachmentIndex:index,attachmentKind:'image',sourceRef:'/api/assets/'+(index+16),attachmentId:index+16,objectKey:'attachments/admin/1/2026/11/11111111-1111-4111-8111-11111111111'+index+'.png',size:9,contentType:'image/png'});
 let proofs=0;const queries:{sql:string;params:unknown[]}[]=[];
 const tx={async execute(q:any){const query=new PgDialect().sqlToQuery(q);queries.push(query);
  if(query.sql.includes('media_content_proof_'))return [{evidence:proofs++===0?first:last}];
  const index=query.params[1] as number;
  if(query.sql.includes('asset_observe_candidate'))return [{evidence:obs(index)}];
  if(query.sql.includes('asset_content_authorization_')){if(options.missing)return [{evidence:{version:1,kind:'unavailable',holdId,authorization:'HOLD',reason:'content_missing'}}];const {objectKey,size,contentType,...a}=obs(index);void objectKey;void size;void contentType;return [{evidence:{...a,kind:'authorized',corpId:options.crossCorp?'corpB':'corpA',operationId,assetHash:hash}}];}
  throw Error('unexpected_content_sql');
 }};
 const bucket={get:vi.fn(async(key:string)=>{if(options.deleteObject)return null;const actual=new Uint8Array(bytes);if(options.overwrite)actual[8]=1;return {key,size:9,version:options.overwrite?'overwritten':'v1',etag:'etag',customMetadata:{ownerType:'1',ownerId:'0'},httpMetadata:{contentType:'image/png'},body:new ReadableStream<Uint8Array>({start(c){c.enqueue(actual);c.close();}})};})};
 return {tx,first,last,bucket,getter,queries,read:()=>readWelcomeMediaContent(tx as never,holdId,{ASSETS_BUCKET:bucket as never,assetOrigin:'https://shop.test'})};
}
describe('historical media read uses real observer and current R2 bytes; synthetic DB/R2 only',()=>{
 it('checks all original indices and returns only after final source and clock recapture',async()=>{const x=await setup(),v=await x.read();expect(v).toMatchObject({kind:'observed',entries:[{index:1},{index:4}]});expect(x.bucket.get).toHaveBeenCalledTimes(2);expect(x.queries[0]!.sql).toContain('media_content_proof_');expect(x.queries.at(-1)!.sql).toContain('media_content_proof_');expect(x.queries.every(q=>q.params[0]===holdId)).toBe(true);});
 it('holds same-key bytes changed without any DB metadata change',async()=>{const x=await setup({overwrite:true});expect(await x.read()).toMatchObject({kind:'unavailable'});expect(x.queries.filter(q=>q.sql.includes('media_content_proof_'))).toHaveLength(1);});
 it('does not read R2 when author-time content grant is missing',async()=>{const x=await setup({missing:true});expect(await x.read()).toMatchObject({kind:'unavailable'});expect(x.bucket.get).not.toHaveBeenCalled();});
 it('rejects a foreign content authorization before R2',async()=>{const x=await setup({crossCorp:true});await expect(x.read()).rejects.toThrow('asset_content_invalid');expect(x.bucket.get).not.toHaveBeenCalled();});
 it.each(['credential','scope','hash'] as const)('holds %s drift during R2 reads',async finalDrift=>{const x=await setup({finalDrift});expect(await x.read()).toMatchObject({kind:'unavailable'});expect(x.bucket.get).toHaveBeenCalledTimes(2);});
 it('rejects an ACK that expires during the R2 reads at the final DB sample',async()=>{const x=await setup({finalDrift:'time'});await expect(x.read()).rejects.toThrow('media_lifecycle_receipt_invalid');expect(x.bucket.get).toHaveBeenCalledTimes(2);});
 it('rejects non-identical proof index sets before R2',async()=>{const x=await setup({badAssets:true});await expect(x.read()).rejects.toThrow('media_content_invalid');expect(x.bucket.get).not.toHaveBeenCalled();});
 it('does not evaluate proof getters',async()=>{const x=await setup({getters:true});await expect(x.read()).rejects.toThrow();expect(x.getter).not.toHaveBeenCalled();expect(x.bucket.get).not.toHaveBeenCalled();});
 it('does not use an ACK whose backing object has been removed',async()=>{const x=await setup({deleteObject:true});await expect(x.read()).rejects.toThrow('asset_observation_invalid');});
});
