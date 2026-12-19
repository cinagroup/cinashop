// Private preparation. No proof or pass is asserted by this file's existence.
import {beforeDailyAudit,dailyAuditFile} from './helpers/workDailyAuditPredecessor';
import {createHash} from 'node:crypto';
import {lstatSync,readFileSync as readNativeFileSync,realpathSync} from 'node:fs';
import {readCheckpointAcceptedAuthorView as readFileSync} from './helpers/migrationMergeSourceBinding';
import {checkpointMergePredecessorExecFileSync as execFileSync} from './helpers/migrationMergeSourceBinding';
import {resolve} from 'node:path';
import {isDeepStrictEqual} from 'node:util';
import {describe,expect,it} from 'vitest';
import {buildAdminFrontendApiAuditReport} from './helpers/migrationMergeCheckpointReport';
import {wechatAppAuthorSourceBinding as bound,reverseWechatAppAuthorSource,
 reverseWechatAppAuthorPredecessorPublication,readWechatAppAuthorPredecessor,prepareWechatAppAuthorCurrentSource,
 buildWechatAppAuthorPredecessorApiAuditReport,wechatAppAuthorPredecessorExecFileSync,
 pcBaseAuthorSourceBinding,readPcBaseAuthorPredecessor} from './helpers/wechatAppAuthorSourceBinding';
import {adminStoreLocalFrozenEvidence,isAdminStoreLocalFrozenEvidence,readAdminStoreLocalFrozenEvidence} from './helpers/adminStoreLocalFrozenEvidence';
import {decodeMembershipAuditBytes} from './helpers/membershipAuditReaderSourceBinding';
import {appWholeAdditionPredecessorProof,isAppWholeAdditionSuccessor,reverseAppWholeAdditionSource} from './helpers/appWholeAdditionPredecessor';
import {appChangedSourcePredecessorProof,isAppChangedHistoricalSource,verifyAppChangedSourceImage,projectAppChangedSourceCurrent} from './helpers/appChangedSourcePredecessor';
import {reverseAdminStoreCheckpointSource} from './helpers/adminStoreCheckpointSourceBinding';
import {appPcPublicationPredecessorProof,isAppPcPublicationHistoricalSource,verifyAppPcPublicationImage,projectAppPcPublicationAcceptedSource} from './helpers/appPcPublicationPredecessor';
import {appObservedUnchangedPredecessorProof,isAppObservedUnchangedHistoricalSource,projectAppObservedUnchangedDigest} from './helpers/appObservedUnchangedPredecessor';
import {projectAdminDecorativeOrderNoticeHistoricalInput} from './helpers/adminDecorativeOrderNoticeHistoricalInput';

const root=resolve(import.meta.dirname,'../..');
const sha=(raw:string|Uint8Array)=>createHash('sha256').update(raw).digest('hex');
const read=(file:string)=>readFileSync(resolve(root,file),'utf8');
const strip=(raw:string)=>raw.replace(/^import[\s\S]*?;\n/gmu,'');
type Origin={file:string;sha256:string;raw_utf8:string};
type Member={path:string;bytes:number;sha256:string};
type Identity=['backend'|'frontend'|'native'|'source',string,string];
type RuntimeGate={name:string;cwd:string;argv:string[];kind:string|null;exit_code:number;
 log:{file:string;sha256:string};execution:{file:string;sha256:string};
 inputs:{file:string;sha256:string;count:number};cases?:{file:string;sha256:string;count:number};host_closure?:{file:string;sha256:string}};
const proof=bound as typeof bound&{
 normalized_helper_sha256:string;
 predecessor_case_identities:Origin;
 runtime_execution_contract:Origin;
 runtime_evidence:RuntimeGate[];
 source_publication_maintenance:{application:{own_files:Array<{file:string;sha256:string;source:string}>};
  types:{exit_code:number;inputs:{file:string;sha256:string;count:number};log:{file:string;sha256:string}};
  phase_contract:{type_gate_proof_present:boolean;type_gate_helper_pin:string;publication_new_json:string}};
};
/** Preserve the original checkpoint reader except for exact, sealed local
 * historical log evidence. An existing logical file must verify in place;
 * absence is the only condition under which its canonical origin is read. */
function readFrozenAppEvidence(file:string,digest:string):Buffer{
 const logical=resolve(root,file);
 if(!isAdminStoreLocalFrozenEvidence(file))return readFileSync(logical);
 let stat:ReturnType<typeof lstatSync>;
 try{stat=lstatSync(logical);}catch(error){
  if((error as {code?:string}).code!=='ENOENT')throw error;
  return readAdminStoreLocalFrozenEvidence(file,digest);
 }
 if(!stat.isFile()||stat.isSymbolicLink()||realpathSync(logical)!==logical)throw Error('Wechat App logical frozen-evidence member is not a regular file');
 const member=adminStoreLocalFrozenEvidence.members.find(row=>row.file===file)!;
 const bytes=readNativeFileSync(logical);
 if(digest!==member.sha256||bytes.byteLength!==member.bytes||sha(bytes)!==digest)throw Error('Wechat App logical frozen-evidence member bytes differ');
 return bytes;
}
const orderDetailHistoricalRunner='view/uniapp-ts/scripts/order-detail-lifecycle.test.cjs';
/** Only this newly changed native path must establish the exact D292 image
 * before the sealed older App native-stage comparisons. The checkpoint view
 * restores the same physical successor independently. */
function readAppChangedNativeStage(file:string):Uint8Array{
 const raw=readNativeFileSync(resolve(root,file));
 if(file===dailyAuditFile)return Buffer.from(beforeDailyAudit(file,decodeMembershipAuditBytes(raw)),'utf8');
 if(file!==orderDetailHistoricalRunner)return raw;
 const physical=new TextDecoder('utf-8',{fatal:true,ignoreBOM:true}).decode(raw);
 return Buffer.from(projectAdminDecorativeOrderNoticeHistoricalInput(file,physical),'utf8');
}
function readAppCurrentChangedSource(file:string):string{
 const current=read(file);
 if(!isAppChangedHistoricalSource(file))return current;
 verifyAppChangedSourceImage(file,'native',readAppChangedNativeStage(file));
 verifyAppChangedSourceImage(file,'checkpoint',current);
 return prepareWechatAppAuthorCurrentSource(file,current);
}
const readOrigin=(origin:{file:string;sha256:string})=>{
 const raw=readFileSync(origin.file,'utf8');expect(sha(raw),origin.file).toBe(origin.sha256);return raw;
};

describe('fixed PHP native WeChat App author and consumer source preservation',()=>{
 for(const row of proof.sources){
  it('binds complete current and true accepted PC source '+row.file,()=>{
   const raw=readAppCurrentChangedSource(row.file),before=reverseWechatAppAuthorSource(row.file,raw);
   expect(sha(raw)).toBe(row.after_sha256);expect(sha(before)).toBe(row.before_sha256);
   expect(row.edits).toHaveLength(1);expect(row.edits[0]!.after_source).toBe(raw);
   expect(row.edits[0]!.before_source).toBe(before);
   expect(readWechatAppAuthorPredecessor(resolve(root,row.file),'utf8')).toBe(before);
  });
  it('rejects current drift and a forged whole predecessor '+row.file,()=>{
   const raw=readAppCurrentChangedSource(row.file);
   // The newly admitted five rows must first prove an actual valid old image.
   // The other unresolved old cases retain their original result, with no claim
   // that their existing rejection checks now exercise a valid current source.
   if(isAppChangedHistoricalSource(row.file)){
    expect(sha(raw)).toBe(row.after_sha256);
    expect(sha(reverseWechatAppAuthorSource(row.file,raw))).toBe(row.before_sha256);
   }
   for(const changed of [raw.slice(1),raw+'\n',raw+raw])expect(()=>reverseWechatAppAuthorSource(row.file,changed)).toThrow();
   const forged={...proof,sources:proof.sources.map(value=>value===row?{...value,before_sha256:'0'.repeat(64)}:value)};
   expect(()=>reverseWechatAppAuthorSource(row.file,raw,forged)).toThrow();
  });
  if(proof.predecessor_readports.includes(row.file))it('preserves every old assertion and negative fixture '+row.file,()=>{
   expect(strip(row.edits[0]!.after_source)).toBe(strip(row.edits[0]!.before_source));
   expect(row.edits[0]!.after_source).not.toBe(row.edits[0]!.before_source);
  });
 }
 it('pins only the five safe scoped changed-source historical images and rejects forged metadata or wrong stage bytes',()=>{
  expect(appChangedSourcePredecessorProof.sources).toHaveLength(5);
  expect(appChangedSourcePredecessorProof.sources.map(row=>row.inverseEditCount)).toEqual([2,13,0,0,4]);
  for(const row of appChangedSourcePredecessorProof.sources){
   const file=row.file,member=proof.sources.find(item=>item.file===file)!;
   const original=readAppCurrentChangedSource(file),checkpoint=read(file),physical=readAppChangedNativeStage(file);
   verifyAppChangedSourceImage(file,'native',physical);verifyAppChangedSourceImage(file,'checkpoint',checkpoint);
   if(file===orderDetailHistoricalRunner){
    const actual=readNativeFileSync(resolve(root,file),'utf8');
    expect(actual).not.toBe(checkpoint);
    expect(projectAdminDecorativeOrderNoticeHistoricalInput(file,actual)).toBe(checkpoint);
    expect(()=>projectAdminDecorativeOrderNoticeHistoricalInput(file,actual+'\n')).toThrow('Admin decorative and order notice complete current source differs');
    expect(()=>projectAdminDecorativeOrderNoticeHistoricalInput(file,checkpoint)).toThrow('Admin decorative and order notice complete current source differs');
   }
   expect(row.nativeEqualsCheckpoint).toBe(Buffer.from(checkpoint).equals(physical));
   const effective=row.checkpointExtraHistoricalStoreLayer?reverseAdminStoreCheckpointSource(file,checkpoint):checkpoint;
   verifyAppChangedSourceImage(file,'beforeApp',effective);verifyAppChangedSourceImage(file,'appCurrent',original);
   expect(projectAppChangedSourceCurrent(file,effective,proof)).toBe(original);
   expect([sha(original),Buffer.byteLength(original)]).toEqual([member.after_sha256,row.appCurrent.bytes]);
   const before=reverseWechatAppAuthorSource(file,original);
   verifyAppChangedSourceImage(file,'appPredecessor',before);
   expect(readWechatAppAuthorPredecessor(resolve(root,file),'utf8')).toBe(before);
   expect(Buffer.from(readWechatAppAuthorPredecessor(resolve(root,file))).equals(Buffer.from(before))).toBe(true);
   expect(()=>readWechatAppAuthorPredecessor(resolve(root,file),'ascii')).toThrow();
   const mutation=effective[0]==='a'?'b':'a';
   const invalid=[before,effective.slice(1),effective+'\n',effective+effective,mutation+effective.slice(1),effective.replaceAll('\n','\r\n')];
   if(row.inverseEditCount>0)invalid.push(original);
   for(const changed of invalid){
    expect(sha(changed)).not.toBe(sha(effective));
    expect(()=>projectAppChangedSourceCurrent(file,changed,proof)).toThrow('App changed-source complete effective current source differs');
   }
   // Zero-edit existing Store stages legitimately equal the original after
   // image; their raw checkpoint is not admitted as the already-staged input.
   if(row.checkpointExtraHistoricalStoreLayer){
    expect(sha(checkpoint)).not.toBe(sha(effective));
    expect(()=>projectAppChangedSourceCurrent(file,checkpoint,proof)).toThrow('App changed-source complete effective current source differs');
   }
   expect(isAppChangedHistoricalSource(file+'.other')).toBe(false);
   expect(()=>projectAppChangedSourceCurrent(file+'.other',effective,proof)).toThrow('App changed-source file not in exact scope');
   for(const kind of ['base','scope','current','target','stage','duplicate','position','restored','removed']as const){
    const forged=structuredClone(appChangedSourcePredecessorProof),selected=forged.sources.find(item=>item.file===file)!;
    if(kind==='base')forged.baseCommit='0'.repeat(40);
    if(kind==='scope')selected.file+='.other';
    if(kind==='current')selected.beforeApp.sha256='0'.repeat(64);
    if(kind==='target')selected.appCurrent.gitBlobSha1='0'.repeat(40);
    if(kind==='stage')selected.checkpointExtraHistoricalStoreLayer=!selected.checkpointExtraHistoricalStoreLayer;
    if(kind==='duplicate')forged.sources.push(structuredClone(selected));
    if(kind==='position'||kind==='restored'||kind==='removed'){
     if(!selected.metadataOnly.length)continue;
     if(kind==='position')selected.metadataOnly[0]!.start++;
     if(kind==='restored')selected.metadataOnly[0]!.targetSha256='0'.repeat(64);
     if(kind==='removed')selected.metadataOnly[0]!.removeSha256='0'.repeat(64);
    }
    expect(()=>projectAppChangedSourceCurrent(file,effective,proof,forged)).toThrow('App changed-source exact metadata inventory differs');
   }
   const oldEdit=member.edits[0]!;
   const badTarget={sources:[{...member,edits:[{...oldEdit,after_source:oldEdit.after_source+' '}]}]};
   const badBefore={sources:[{...member,edits:[{...oldEdit,before_source:oldEdit.before_source+' '}]}]};
   expect(()=>projectAppChangedSourceCurrent(file,effective,badTarget)).toThrow('App changed-source original whole proof image differs');
   expect(()=>projectAppChangedSourceCurrent(file,effective,badBefore)).toThrow('App changed-source original whole proof image differs');
   expect(()=>projectAppChangedSourceCurrent(file,effective,{sources:[]})).toThrow('App changed-source original whole proof member differs');
   expect(()=>projectAppChangedSourceCurrent(file,effective,{sources:[member,member]})).toThrow('App changed-source original whole proof member differs');
  }
 });
 for(const row of proof.full_additions)it('binds the whole addition '+row.file,()=>{
  const actual=readFileSync(resolve(root,row.file));
  if(isAppWholeAdditionSuccessor(row.file))expect(Buffer.from(actual).equals(readNativeFileSync(resolve(root,row.file))),row.file).toBe(true);
  const raw=isAppWholeAdditionSuccessor(row.file)?reverseAppWholeAdditionSource(row.file,actual):actual;
  expect(raw.byteLength).toBe(row.bytes);expect(sha(raw)).toBe(row.sha256);
  expect(proof.sources.some(value=>value.file===row.file)).toBe(false);
 });
 it('pins only the six exact historical whole-addition source inverses and rejects forged or stale input',()=>{
  expect(appWholeAdditionPredecessorProof.sources).toHaveLength(6);
  expect(appWholeAdditionPredecessorProof.sources.map(row=>row.inverseEdits.length)).toEqual([8,3,1,3,5,18]);
  for(const row of appWholeAdditionPredecessorProof.sources){
   const file=row.file,original=proof.full_additions.find(item=>item.file===file)!;
   const actual=readFileSync(resolve(root,file)),physical=readNativeFileSync(resolve(root,file));
   expect(Buffer.from(actual).equals(physical),file).toBe(true);
   expect([actual.byteLength,sha(actual)],file).toEqual([row.current.bytes,row.current.sha256]);
   expect([original.bytes,original.sha256],file).toEqual([row.predecessor.bytes,row.predecessor.sha256]);
   expect(proof.controlled_source_manifest.find(item=>item.path===file)).toEqual({path:file,bytes:original.bytes,sha256:original.sha256});
   expect(proof.sources.some(item=>item.file===file)).toBe(false);
   const previous=reverseAppWholeAdditionSource(file,actual);
   expect([previous.byteLength,sha(previous)],file).toEqual([original.bytes,original.sha256]);
   const mutated=Buffer.from(actual);mutated[0]=mutated[0]!^1;
   const invalid=[previous,actual.subarray(1),Buffer.concat([actual,Buffer.from(' ')]),mutated,Buffer.from(decodeMembershipAuditBytes(actual).replaceAll('\n','\r\n'))];
   for(const changed of invalid){
    expect(sha(changed),file).not.toBe(sha(actual));
    expect(()=>reverseAppWholeAdditionSource(file,changed)).toThrow('App whole-addition complete current source differs');
   }
   expect(isAppWholeAdditionSuccessor(file+'.other')).toBe(false);
   expect(()=>reverseAppWholeAdditionSource(file+'.other',actual)).toThrow('App whole-addition source not in exact scope');
   for(const kind of ['baseline','current','predecessor','origin','position','removed','restored','duplicate','scope'] as const){
    const forged=structuredClone(appWholeAdditionPredecessorProof),selected=forged.sources.find(item=>item.file===file)!;
    if(kind==='baseline')forged.baselineCommit='0'.repeat(40);
    if(kind==='current')selected.current.sha256='0'.repeat(64);
    if(kind==='predecessor')selected.predecessor.gitBlobSha1='0'.repeat(40);
    if(kind==='origin')selected.currentOrigin='0'.repeat(40);
    if(kind==='position')selected.inverseEdits[0]!.start++;
    if(kind==='removed')selected.inverseEdits[0]!.removeSha256='0'.repeat(64);
    if(kind==='restored')selected.inverseEdits[0]!.restoreUtf8+=' ';
    if(kind==='duplicate')selected.inverseEdits.push(structuredClone(selected.inverseEdits[0]!));
    if(kind==='scope')forged.sources.push(structuredClone(selected));
    expect(()=>reverseAppWholeAdditionSource(file,actual,forged)).toThrow('App whole-addition exact proof inventory differs');
   }
  }
 });
 for(const row of proof.PHP_sources)it('retains the fixed complete PHP source '+row.file,()=>{
  expect(proof.PHP_ref).toBe('8ed2a5b139f9170dd11b0dff91803f2fd59e40a5');
  expect(sha(row.raw_utf8)).toBe(row.sha256);expect(Buffer.byteLength(row.raw_utf8)).toBe(row.bytes);
  expect(row.git_blob).toMatch(/^[a-f0-9]{40}$/u);
 });
 const frozen=Object.entries(proof.frozen_predecessor_evidence),observed=Object.entries(proof.observed_unchanged);
 for(let index=0;index<frozen.length;index+=64)it('keeps immutable predecessor evidence chunk '+index,()=>{
  for(const [file,digest]of frozen.slice(index,index+64))expect(sha(readFrozenAppEvidence(file,digest)),file).toBe(digest);
 });
 it('binds all 1754 original frozen entries and only the same 150 exact canonical local log origins',()=>{
  expect(frozen).toHaveLength(1754);
  expect(adminStoreLocalFrozenEvidence.members).toHaveLength(150);
  const intersection=frozen.filter(([file])=>isAdminStoreLocalFrozenEvidence(file));
  expect(intersection).toHaveLength(150);
  for(const member of adminStoreLocalFrozenEvidence.members){
   expect(proof.frozen_predecessor_evidence[member.file],member.file).toBe(member.sha256);
   const actual=readFrozenAppEvidence(member.file,member.sha256);
   expect([actual.byteLength,sha(actual)],member.file).toEqual([member.bytes,member.sha256]);
  }
  const member=adminStoreLocalFrozenEvidence.members[0]!;
  const actual=readFrozenAppEvidence(member.file,member.sha256);
  expect([actual.byteLength,sha(actual)]).toEqual([member.bytes,member.sha256]);
  expect(()=>readFrozenAppEvidence(member.file,'0'.repeat(64))).toThrow(/digest differs|bytes differ/u);
  for(const unrelated of ['../'+member.file,member.file+'.other']){
   expect(isAdminStoreLocalFrozenEvidence(unrelated)).toBe(false);
   expect(()=>readAdminStoreLocalFrozenEvidence(unrelated,member.sha256)).toThrow('member absent or digest differs');
  }
  const forgedRoot=structuredClone(adminStoreLocalFrozenEvidence);forgedRoot.canonicalRoot='/tmp';
  const forgedRow=structuredClone(adminStoreLocalFrozenEvidence);forgedRow.members[0]!.bytes++;
  for(const forged of [forgedRoot,forgedRow])expect(()=>readAdminStoreLocalFrozenEvidence(member.file,member.sha256,forged)).toThrow('Admin Store frozen-evidence inventory differs');
 });
 it('retains the exact old whole-addition App harness through the sealed checkpoint read',()=>{
  const file='workers-ts/test/admin-wechat-app-author-source-binding.test.ts';
  const row=proof.full_additions.find(item=>item.file===file)!;
  const original=readFileSync(resolve(root,file));
  const physical=readNativeFileSync(resolve(root,file));
  expect([row.bytes,row.sha256]).toEqual([21024,'441f0a2049b9643f600b485cfe1accbdf4111caa6d7a57391b7406e5c1972142']);
  expect([original.byteLength,sha(original)]).toEqual([row.bytes,row.sha256]);
  expect(sha(physical)).not.toBe(sha(original));
  expect(proof.controlled_source_manifest.find(item=>item.path===file)).toEqual({path:file,bytes:row.bytes,sha256:row.sha256});
 });
 for(let index=0;index<observed.length;index+=32)it('keeps untouched source chunk '+index,()=>{
  for(const [file,digest]of observed.slice(index,index+32)){
   const checkpoint=readFileSync(resolve(root,file));
   if(isAppObservedUnchangedHistoricalSource(file,index)){
    const nativeFile=resolve(root,file),stat=lstatSync(nativeFile);
    if(!stat.isFile()||stat.isSymbolicLink()||realpathSync(nativeFile)!==nativeFile)
     throw Error('App observed unchanged native file is not a regular canonical path');
    expect(projectAppObservedUnchangedDigest(file,index,readNativeFileSync(nativeFile),checkpoint,proof),file).toBe(digest);
   }else expect(sha(checkpoint),file).toBe(digest);
  }
 });
 it('pins the sole observed unchanged chunk zero image with nonvacuous metadata and inventory rejection',()=>{
  const row=appObservedUnchangedPredecessorProof,file=row.file,nativeFile=resolve(root,file),stat=lstatSync(nativeFile);
  expect(stat.isFile()&&!stat.isSymbolicLink()&&realpathSync(nativeFile)===nativeFile).toBe(true);
  const native=readNativeFileSync(nativeFile),checkpoint=readFileSync(nativeFile);
  expect([row.file,row.chunkStart,row.chunkSize,row.observedCount]).toEqual(['.gitattributes',0,32,5992]);
  expect([native.byteLength,sha(native),checkpoint.byteLength,sha(checkpoint)])
   .toEqual([row.native.bytes,row.native.sha256,row.checkpoint.bytes,row.checkpoint.sha256]);
  expect(native.byteLength===checkpoint.byteLength&&native.every((byte,index)=>byte===checkpoint[index])).toBe(true);
  const prefix=checkpoint.subarray(0,row.predecessor.bytes),tail=checkpoint.subarray(row.predecessor.bytes);
  expect([prefix.byteLength,sha(prefix),tail.byteLength,sha(tail)])
   .toEqual([row.predecessor.bytes,row.predecessor.sha256,row.tail.bytes,row.tail.sha256]);
  expect(projectAppObservedUnchangedDigest(file,0,native,checkpoint,proof)).toBe(proof.observed_unchanged[file]);
  expect(proof.observed_unchanged[file]).toBe(row.predecessor.sha256);
  expect(observed.slice(0,32)).toHaveLength(32);
  for(const [other,digest]of observed.slice(1,32)){
   expect(isAppObservedUnchangedHistoricalSource(other,0)).toBe(false);
   expect(sha(readFileSync(resolve(root,other))),other).toBe(digest);
  }
  const corrupt=Buffer.from(checkpoint);corrupt[0]=corrupt[0]===97?98:97;
  const crlf=new TextEncoder().encode(new TextDecoder('utf-8',{fatal:true,ignoreBOM:true}).decode(checkpoint).replaceAll('\n','\r\n'));
  for(const altered of [Buffer.alloc(0),prefix,checkpoint.subarray(1),Buffer.concat([checkpoint,Buffer.from([10])]),
    Buffer.concat([checkpoint,checkpoint]),corrupt,crlf]){
   expect(sha(altered)).not.toBe(sha(checkpoint));
   expect(()=>projectAppObservedUnchangedDigest(file,0,altered,checkpoint,proof)).toThrow('App observed unchanged complete native image differs');
   expect(()=>projectAppObservedUnchangedDigest(file,0,native,altered,proof)).toThrow('App observed unchanged complete checkpoint image differs');
  }
  for(const [wrongFile,chunk]of [[file+'.other',0],[file,32],['../'+file,0]]as const){
   expect(isAppObservedUnchangedHistoricalSource(wrongFile,chunk)).toBe(false);
   expect(()=>projectAppObservedUnchangedDigest(wrongFile,chunk,native,checkpoint,proof)).toThrow('App observed unchanged file not in exact chunk scope');
  }
  for(const kind of ['base','file','native','checkpoint','prefix','tail','origin','chunk','inventory','original']as const){
   const forged=structuredClone(row);
   if(kind==='base')forged.baseCommit='0'.repeat(40);
   if(kind==='file')forged.file+='.other';
   if(kind==='native')forged.native.sha256='0'.repeat(64);
   if(kind==='checkpoint')forged.checkpoint.gitBlobSha1='0'.repeat(40);
   if(kind==='prefix')forged.predecessor.bytes++;
   if(kind==='tail')forged.tail.sha256='0'.repeat(64);
   if(kind==='origin')forged.predecessorGitOrigins[1]='0'.repeat(40);
   if(kind==='chunk')forged.chunkStart=32;
   if(kind==='inventory')forged.observedEntriesSha256='0'.repeat(64);
   if(kind==='original')forged.originalAppProofSha256='0'.repeat(64);
   expect(()=>projectAppObservedUnchangedDigest(file,0,native,checkpoint,proof,forged)).toThrow('App observed unchanged exact metadata inventory differs');
  }
  const omitted={...proof.observed_unchanged};delete omitted[file];
  const other=observed[1]![0];
  for(const fabricated of [omitted,{...proof.observed_unchanged,[file]:'0'.repeat(64)},
   {...proof.observed_unchanged,[other]:'0'.repeat(64)},{...proof.observed_unchanged,['extra.test']:'0'.repeat(64)},
   Object.fromEntries([observed[1]!,observed[0]!,...observed.slice(2)])]){
   expect(()=>projectAppObservedUnchangedDigest(file,0,native,checkpoint,{observed_unchanged:fabricated}))
    .toThrow('App observed unchanged original proof inventory differs');
  }
 });
 it('partitions the actual source inventory against accepted PC10037',()=>{
  expect(proof.baseline).toEqual({file_count:10037,sha256:'7d13b61f5d1f9f7ba10b2aa223fdd1fdd5961d4a31f7812b336dc5b4606f57ec'});
  expect(sha(proof.baseline_manifest.raw_utf8)).toBe(proof.baseline.sha256);
  const before=JSON.parse(proof.baseline_manifest.raw_utf8)as Member[],byName=new Map(before.map(row=>[row.path,row]));
  expect(byName.size).toBe(10037);expect(frozen).toHaveLength(1754);
  expect(proof.frozen_predecessor_evidence).toEqual({...pcBaseAuthorSourceBinding.frozen_predecessor_evidence,
   'workers-ts/audit/pc-base-author-source-binding-20261028.json':'001ede33c9f63ac0f20f8f4f5a466dff45dc0bd195f02233ee45c6bc40c403d5',
   'workers-ts/test/helpers/pcBaseAuthorSourceBinding.ts':'68a87f58013fab4e61db932e620f9f05d93392bf01ebe3bbff2a4a610b1e43b2',
   'workers-ts/docs/php-ts-admin-pc-base-author-20261028.md':'cbe3e19acdcd33d611f8e473912774b5a8827f42c9909171a88fe6350d640840'});
  // Fix the proposed publication paths when the publisher is materialized;
  // arbitrary exclusion lists must never hide an App business/source change.
  expect(proof.publication_outputs_excluded).toEqual(['MIGRATION_AUDIT.md','MIGRATION_CHECKLIST.md',
   'workers-ts/audit/wechat-app-author-source-binding-20261028.json',
   'workers-ts/test/helpers/wechatAppAuthorSourceBinding.ts',
   'workers-ts/docs/php-ts-admin-wechat-app-author-20261028.md']);
  expect([...proof.generated_outputs_excluded_prefixes].sort()).toEqual(['view/admin-ts/dist/','view/uniapp-ts/dist/','view/pc-ts/dist/','view/kefu-ts/dist/'].sort());
  expect(proof.predecessor_readports).toHaveLength(40);expect(new Set(proof.predecessor_readports).size).toBe(40);
  const inventory=execFileSync('git',['ls-files','-co','--exclude-standard','-z'],{cwd:root,encoding:'utf8'}).split('\0');
  const names=[...new Set([...inventory,...before.map(row=>row.path)])].filter(file=>file&&!proof.publication_outputs_excluded.includes(file)
   &&!proof.generated_outputs_excluded_prefixes.some(prefix=>file.startsWith(prefix))).sort();
  expect(proof.controlled_source_manifest.map(row=>row.path)).toEqual(names);
  const changed:string[]=[],added:string[]=[];
  for(const row of proof.controlled_source_manifest){const raw=readFileSync(resolve(root,row.path));expect(raw.byteLength,row.path).toBe(row.bytes);
   expect(sha(raw),row.path).toBe(row.sha256);if(!byName.has(row.path))added.push(row.path);else if(byName.get(row.path)!.sha256!==row.sha256)changed.push(row.path);}
  expect(proof.sources.map(row=>row.file)).toEqual(changed);expect(proof.full_additions.map(row=>row.file)).toEqual(added);
 });
 it('keeps one own literal pin and the true pre-publication type gate',()=>{
  const helper='workers-ts/test/helpers/wechatAppAuthorSourceBinding.ts',raw=read(helper),phases=proof.source_publication_maintenance;
  const normalize=(value:string)=>value.replace(/const WECHAT_APP_AUTHOR_PROOF_SHA='[^']+';/u,"const WECHAT_APP_AUTHOR_PROOF_SHA='<PIN>';");
  expect(raw.match(/const WECHAT_APP_AUTHOR_PROOF_SHA='/gu)).toHaveLength(1);
  expect(sha(normalize(raw))).toBe(proof.normalized_helper_sha256);
  expect(raw).toContain("const WECHAT_APP_AUTHOR_PROOF_SHA='"+sha(read('workers-ts/audit/wechat-app-author-source-binding-20261028.json'))+"';");
  const prior=phases.application.own_files.find(row=>row.file===helper)!;expect(sha(prior.source)).toBe(prior.sha256);
  expect(prior.source).toContain("const WECHAT_APP_AUTHOR_PROOF_SHA='PENDING_WECHAT_APP_AUTHOR_PROOF';");
  expect(normalize(prior.source)).toBe(normalize(raw));expect(phases.types.exit_code).toBe(0);readOrigin(phases.types.log);
  const manifest=JSON.parse(readOrigin(phases.types.inputs))as Member[];
  expect(manifest).toHaveLength(phases.types.inputs.count);expect(manifest.find(row=>row.path===helper)!.sha256).toBe(prior.sha256);
  expect(manifest.some(row=>row.path==='workers-ts/audit/wechat-app-author-source-binding-20261028.json')).toBe(false);
  expect(phases.phase_contract).toEqual({type_gate_proof_present:false,type_gate_helper_pin:'PENDING_WECHAT_APP_AUTHOR_PROOF',publication_new_json:'workers-ts/audit/wechat-app-author-source-binding-20261028.json'});
 });
 it('retains the accepted PC publication images and their true physical manifest origins',()=>{
  const origins=proof.predecessor_publication_origins;
  expect(Object.keys(origins).sort()).toEqual(['app_before_manifest','pc_accepted_manifest','pc_before_manifest','pc_receipt','pc_validation_manifest']);
  for(const origin of Object.values(origins))expect(readOrigin(origin)).toBe(origin.raw_utf8);
  expect(origins.pc_receipt!.sha256).toBe('2041e5352401888aea6bd2b6b728cd62db2f095d3bcc0f35207e8943f1f622f9');
  expect(origins.pc_receipt!.raw_utf8).toBe(proof.predecessor_receipt.raw_utf8);
  const receipt=JSON.parse(origins.pc_receipt!.raw_utf8)as{input_manifest_sha256:string;current_source_manifest_sha256:string;predecessor:{input_manifest_sha256:string}};
  expect(origins.pc_accepted_manifest!.sha256).toBe(receipt.input_manifest_sha256);
  expect(origins.pc_validation_manifest!.sha256).toBe(receipt.current_source_manifest_sha256);
  expect(origins.pc_before_manifest!.sha256).toBe(receipt.predecessor.input_manifest_sha256);
  expect(origins.app_before_manifest!.raw_utf8).toBe(origins.pc_accepted_manifest!.raw_utf8);
  expect(origins.app_before_manifest!.sha256).toBe(proof.baseline.sha256);
  const vm=new Map((JSON.parse(origins.pc_validation_manifest!.raw_utf8)as Member[]).map(row=>[row.path,row]));
  const am=new Map((JSON.parse(origins.pc_accepted_manifest!.raw_utf8)as Member[]).map(row=>[row.path,row]));
  expect(proof.predecessor_publication.map(row=>row.file)).toEqual(['MIGRATION_AUDIT.md','MIGRATION_CHECKLIST.md']);
  for(const row of proof.predecessor_publication){
   expect(sha(row.validation_source)).toBe(row.validation_sha256);expect(sha(row.accepted_source)).toBe(row.accepted_sha256);
   expect(readFileSync(row.validation_origin,'utf8')).toBe(row.validation_source);
   expect(readFileSync(row.accepted_origin,'utf8')).toBe(row.accepted_source);
   expect(vm.get(row.file)!.sha256).toBe(row.validation_sha256);expect(am.get(row.file)!.sha256).toBe(row.accepted_sha256);
   expect(row.accepted_source.startsWith(row.validation_source)).toBe(true);
   expect(reverseWechatAppAuthorPredecessorPublication(row.file,row.accepted_source)).toBe(row.validation_source);
   expect(readWechatAppAuthorPredecessor(resolve(root,row.file),'utf8')).toBe(row.validation_source);
   for(const changed of [row.accepted_source+'\n',row.validation_source,row.accepted_source.slice(1)])expect(()=>reverseWechatAppAuthorPredecessorPublication(row.file,changed)).toThrow();
  }
 });
 it('pins the exact two checkpoint publication prefixes and common tail with nonvacuous rejection checks',()=>{
  expect(appPcPublicationPredecessorProof.sources.map(row=>row.file)).toEqual(['MIGRATION_AUDIT.md','MIGRATION_CHECKLIST.md']);
  expect([appPcPublicationPredecessorProof.commonTail.bytes,appPcPublicationPredecessorProof.commonTail.sha256]).toEqual([675,'15430f133acf01a81ba49a33a6782bad5cba279af28df83e594c5d9bd0ab8fd5']);
  for(const row of appPcPublicationPredecessorProof.sources){
   const file=row.file,member=proof.predecessor_publication.find(item=>item.file===file)!;
   const checkpoint=read(file),actual=readNativeFileSync(resolve(root,file)),bytes=Buffer.from(checkpoint);
   verifyAppPcPublicationImage(file,'native',actual);verifyAppPcPublicationImage(file,'checkpoint',checkpoint);
   const tail=bytes.subarray(row.accepted.bytes);
   expect([tail.byteLength,sha(tail)],file).toEqual([appPcPublicationPredecessorProof.commonTail.bytes,appPcPublicationPredecessorProof.commonTail.sha256]);
   const accepted=projectAppPcPublicationAcceptedSource(file,checkpoint,proof);
   verifyAppPcPublicationImage(file,'accepted',accepted);
   expect(sha(accepted),file).toBe(member.accepted_sha256);
   expect(Buffer.from(accepted).equals(bytes.subarray(0,row.accepted.bytes)),file).toBe(true);
   // The real legacy publication reader still performs its own exact old
   // accepted-to-validation inverse, no stored current document shortcut.
   const validation=reverseWechatAppAuthorPredecessorPublication(file,accepted);
   verifyAppPcPublicationImage(file,'validation',validation);
   expect(sha(validation),file).toBe(member.validation_sha256);
   expect(sha(readWechatAppAuthorPredecessor(resolve(root,file),'utf8')),file).toBe(member.validation_sha256);
   expect(sha(readWechatAppAuthorPredecessor(resolve(root,file))),file).toBe(member.validation_sha256);
   // The earlier exact October checkpoint gate rejects the non-UTF8 read
   // before it can enter this publication stage.
   expect(()=>readWechatAppAuthorPredecessor(resolve(root,file),'ascii')).toThrow('Merged source differs: '+file);
   const first=checkpoint[0]==='a'?'b':'a';
   for(const altered of [accepted,validation,'',checkpoint.slice(1),checkpoint+'\n',checkpoint+checkpoint,first+checkpoint.slice(1),checkpoint.replaceAll('\n','\r\n')]){
    expect(sha(altered),file).not.toBe(sha(checkpoint));
    expect(()=>projectAppPcPublicationAcceptedSource(file,altered,proof)).toThrow('App PC publication complete checkpoint document differs');
   }
   expect(isAppPcPublicationHistoricalSource(file+'.other')).toBe(false);
   expect(()=>projectAppPcPublicationAcceptedSource(file+'.other',checkpoint,proof)).toThrow('App PC publication file not in exact scope');
   for(const kind of ['base','checkpoint','scope','duplicate','tail-hash','tail-size','accepted','prior']as const){
    const forged=structuredClone(appPcPublicationPredecessorProof),target=forged.sources.find(item=>item.file===file)!;
    if(kind==='base')forged.baseCommit='0'.repeat(40);
    if(kind==='checkpoint')target.checkpoint.sha256='0'.repeat(64);
    if(kind==='scope')target.file+='.other';
    if(kind==='duplicate')forged.sources.push(structuredClone(target));
    if(kind==='tail-hash')forged.commonTail.sha256='0'.repeat(64);
    if(kind==='tail-size')forged.commonTail.bytes++;
    if(kind==='accepted')target.accepted.bytes++;
    if(kind==='prior')target.validation.gitBlobSha1='0'.repeat(40);
    expect(()=>projectAppPcPublicationAcceptedSource(file,checkpoint,proof,forged)).toThrow('App PC publication exact metadata inventory differs');
   }
   const mutateMember=(change:(target:typeof member)=>typeof member)=>({predecessor_publication:proof.predecessor_publication.map(item=>item.file===file?change(item):item)});
   expect(()=>projectAppPcPublicationAcceptedSource(file,checkpoint,{predecessor_publication:[]})).toThrow('App PC publication original proof scope differs');
   expect(()=>projectAppPcPublicationAcceptedSource(file,checkpoint,mutateMember(item=>({...item,accepted_sha256:'0'.repeat(64)})))).toThrow('App PC publication original proof member differs');
   expect(()=>projectAppPcPublicationAcceptedSource(file,checkpoint,mutateMember(item=>({...item,accepted_source:item.accepted_source+' '})))).toThrow('App PC publication original complete proof image differs');
   expect(()=>projectAppPcPublicationAcceptedSource(file,checkpoint,mutateMember(item=>({...item,validation_source:item.validation_source+' '})))).toThrow('App PC publication original complete proof image differs');
  }
 });
 it('keeps exact PC2214 physical members separate from the unchanged deeper Open449 table',()=>{
  const prefixes=['view/admin-ts/dist/','view/uniapp-ts/dist/','view/pc-ts/dist/','view/kefu-ts/dist/'];
  const accepted=JSON.parse(proof.baseline_manifest.raw_utf8)as Member[];
  const expected=accepted.filter(row=>prefixes.some(prefix=>row.path.startsWith(prefix)));
  const members=proof.predecessor_generated_outputs;
  expect(members).toHaveLength(2214);expect(new Set(members.map(row=>row.path)).size).toBe(2214);
  expect(members.map(({origin:_,...row})=>row)).toEqual(expected);
  const receiptRaw=readOrigin(proof.predecessor_receipt);expect(receiptRaw).toBe(proof.predecessor_receipt.raw_utf8);
  expect(sha(receiptRaw)).toBe('2041e5352401888aea6bd2b6b728cd62db2f095d3bcc0f35207e8943f1f622f9');
  const receipt=JSON.parse(receiptRaw)as{cache_root:string};
  for(const [prefix,count]of [['view/admin-ts/dist/',335],['view/uniapp-ts/dist/',1762],['view/pc-ts/dist/',104],['view/kefu-ts/dist/',13]]as const){
   expect(members.filter(row=>row.path.startsWith(prefix))).toHaveLength(count);
   expect(()=>readWechatAppAuthorPredecessor(resolve(root,prefix+'no-pinned-member.js'))).toThrow();
  }
  for(const row of members){
   expect(resolve(row.origin)).toBe(resolve(receipt.cache_root,'inputs',row.path));
   const physical=readFileSync(row.origin);expect(physical.byteLength).toBe(row.bytes);expect(sha(physical)).toBe(row.sha256);
   const value=readWechatAppAuthorPredecessor(resolve(root,row.path));expect(value.byteLength).toBe(row.bytes);expect(sha(value)).toBe(row.sha256);
  }
  const open=(pcBaseAuthorSourceBinding as typeof pcBaseAuthorSourceBinding&{predecessor_generated_outputs:Array<Member&{origin:string}>}).predecessor_generated_outputs;
  expect(open).toHaveLength(449);expect(new Set(open.map(row=>row.path)).size).toBe(449);
  for(const [prefix,count]of [['view/admin-ts/dist/',333],['view/uniapp-ts/dist/',0],['view/pc-ts/dist/',103],['view/kefu-ts/dist/',13]]as const)
   expect(open.filter(row=>row.path.startsWith(prefix))).toHaveLength(count);
  for(const row of open){const value=readPcBaseAuthorPredecessor(resolve(root,row.path));expect(value.byteLength).toBe(row.bytes);expect(sha(value)).toBe(row.sha256);}
 });
 it('preserves the complete old855 API objects against the real current AST',()=>{
  const actual=buildAdminFrontendApiAuditReport(),previous=buildWechatAppAuthorPredecessorApiAuditReport();
  const canonical=JSON.stringify(actual,null,2)+'\n';
  expect(proof.current_report.file).toBe('workers-ts/audit/admin-frontend-api-contracts.json');
  expect(read(proof.current_report.file)).toBe(canonical);expect(sha(canonical)).toBe(proof.current_report.sha256);
  expect(previous.calls).toHaveLength(855);expect(previous.counts.callSites).toBe(817);
  expect(actual.counts.pathVariants).toBe(actual.calls.length);expect(actual.counts.unregistered).toBe(0);expect(actual.counts.unresolved).toBe(0);
  for(const old of previous.calls)expect(actual.calls).toContainEqual(old);
  expect(actual.calls.filter(row=>!previous.calls.some(old=>isDeepStrictEqual(old,row)))).toEqual(proof.new_api_calls);
  expect(proof.retired_api_calls).toEqual([]);
 },90_000);
 it('pins the real accepted PC7141 identities without claiming this source proof is their new runtime pass',()=>{
  const receiptRaw=readOrigin(proof.predecessor_receipt);expect(receiptRaw).toBe(proof.predecessor_receipt.raw_utf8);
  expect(sha(receiptRaw)).toBe('2041e5352401888aea6bd2b6b728cd62db2f095d3bcc0f35207e8943f1f622f9');
  const receipt=JSON.parse(receiptRaw)as{counts:{backend:number;frontend:number;native:number;source:number;unique:number};case_identities:Identity[]};
  expect(receipt.counts).toMatchObject({backend:629,frontend:544,native:130,source:5838,unique:7141});
  const raw=readOrigin(proof.predecessor_case_identities);expect(raw).toBe(proof.predecessor_case_identities.raw_utf8);
  const previous=JSON.parse(raw)as{counts:{unique:number};case_identities:Identity[];source_files:string[]};
  expect(previous.counts.unique).toBe(7141);expect(previous.case_identities).toEqual(receipt.case_identities);
  expect(new Set(previous.case_identities.map(row=>JSON.stringify(row))).size).toBe(7141);
  const sourceFiles=[...new Set(receipt.case_identities.filter(row=>row[0]==='source').map(row=>'workers-ts/'+row[1]))].sort();
  expect(sourceFiles).toHaveLength(40);expect(previous.source_files).toEqual(sourceFiles);
  expect([...proof.predecessor_readports].sort()).toEqual(sourceFiles);
  expect(wechatAppAuthorPredecessorExecFileSync('git',['ls-files','-co','--exclude-standard','-z'],{cwd:root,encoding:'utf8'}).split('\0').filter(Boolean)).toHaveLength(10037);
  // The new actual full7141 subset check belongs to the final report union and
  // external verifier, after this source gate. Embedding that future result in
  // the proof being tested would create a source/proof/report cycle.
 });
 it('binds actual business commands, results and logs to one complete earlier input',()=>{
  const raw=readOrigin(proof.runtime_execution_contract);expect(raw).toBe(proof.runtime_execution_contract.raw_utf8);
  const contract=JSON.parse(raw)as{jobs:Array<{name:string;cwd:string;argv:string[];kind:string|null}>;
   driver_sha256:string;runtime_jobs_sha256:string;driver:{file:string;sha256:string};
   runtime_jobs:Origin;result_extractor:{file:string;sha256:string};node_reporter:{file:string;sha256:string}};
  expect(contract.driver_sha256).toMatch(/^[a-f0-9]{64}$/u);expect(contract.runtime_jobs_sha256).toMatch(/^[a-f0-9]{64}$/u);
  expect(contract.driver.sha256).toBe(contract.driver_sha256);readOrigin(contract.driver);
  const jobsRaw=readOrigin(contract.runtime_jobs);expect(jobsRaw).toBe(contract.runtime_jobs.raw_utf8);
  expect(sha(jobsRaw)).toBe(contract.runtime_jobs_sha256);expect(JSON.parse(jobsRaw)).toEqual(contract.jobs);
  expect(contract.result_extractor.sha256).toBe('7cd4fa20705a38998efaf278e324c94c3ea680d66048fd29390706419f4503d7');
  readOrigin(contract.result_extractor);readOrigin(contract.node_reporter);
  expect(proof.runtime_evidence).toHaveLength(contract.jobs.length);expect(new Set(contract.jobs.map(row=>row.name)).size).toBe(contract.jobs.length);
  expect(contract.jobs.length).toBeGreaterThan(0);const commonInput=proof.runtime_evidence[0]!.inputs;
  const inputRaw=readOrigin(commonInput),manifest=JSON.parse(inputRaw)as Member[];
  const manifestByPath=new Map(manifest.map(row=>[row.path,row]));
  expect(manifest).toHaveLength(commonInput.count);expect(manifestByPath.size).toBe(manifest.length);
  for(const file of proof.predecessor_readports)expect(manifestByPath.get(file)!.sha256).toBe(proof.sources.find(row=>row.file===file)!.before_sha256);
  for(const file of ['workers-ts/test/helpers/wechatAppAuthorSourceBinding.ts','workers-ts/test/admin-wechat-app-author-source-binding.test.ts',
   'workers-ts/audit/wechat-app-author-source-binding-20261028.json'])expect(manifestByPath.has(file)).toBe(false);
  for(const row of proof.controlled_source_manifest){
   if(proof.predecessor_readports.includes(row.path)||row.path==='workers-ts/test/admin-wechat-app-author-source-binding.test.ts')continue;
   expect(manifestByPath.get(row.path),row.path).toMatchObject(row);
  }
  for(const [index,gate]of proof.runtime_evidence.entries()){
   expect(contract.jobs[index]).toMatchObject({name:gate.name,cwd:gate.cwd,argv:gate.argv,kind:gate.kind});expect(gate.exit_code).toBe(0);
   readOrigin(gate.log);const execution=JSON.parse(readOrigin(gate.execution))as{
    phase:string;argv:string[];cwd:string;driver_sha256:string;input_manifest_sha256:string;raw_log_sha256:string;
    report_sha256?:string;actual_cases?:number;host_closed?:boolean;exit_code:number;evidence_valid:boolean;source_unchanged:boolean};
   expect(execution).toMatchObject({phase:gate.name,argv:gate.argv,cwd:gate.cwd,driver_sha256:contract.driver_sha256,
    input_manifest_sha256:gate.inputs.sha256,raw_log_sha256:gate.log.sha256,exit_code:0,evidence_valid:true,source_unchanged:true});
   if(gate.kind==='native'||gate.kind==='native-pg16'){
    expect(execution.host_closed).toBe(true);expect(gate.host_closure).toBeDefined();
    const closure=JSON.parse(readOrigin(gate.host_closure!))as{closed:boolean;pg_ctl_exit_code:number;port_connect_errno:number;
     owned_processes:number[];remaining_socket_paths:string[];postmaster_pid_present:boolean;cluster:{host:string;port:number;tests:string[]}};
    expect(closure).toMatchObject({closed:true,pg_ctl_exit_code:3,owned_processes:[],remaining_socket_paths:[],postmaster_pid_present:false});
    expect(closure.port_connect_errno).not.toBe(0);expect(closure.cluster.host).toBe('127.0.0.1');
    expect(closure.cluster.tests).toEqual(gate.argv.filter(arg=>/^test\/[a-z0-9-]+\.test\.ts$/u.test(arg)));
   }
   // Every gate must name the same complete input. Recheck each physical
   // origin/hash without reparsing or repeating the identical inventory checks.
   expect(gate.inputs).toEqual(commonInput);expect(readOrigin(gate.inputs)).toBe(inputRaw);
   if(gate.cases){const cases=JSON.parse(readOrigin(gate.cases))as{
    count:number;identities:Array<[string,string]>;origin:{file:string;sha256:string};files:string[]};
    readOrigin(cases.origin);
    if(gate.kind==='native'||gate.kind==='native-pg16')expect(cases.origin.sha256).toBe(gate.log.sha256);
    expect(execution.report_sha256).toBe(gate.cases.sha256);expect(execution.actual_cases).toBe(gate.cases.count);
    expect(cases.count).toBe(gate.cases.count);expect(cases.identities).toHaveLength(cases.count);
    expect(new Set(cases.identities.map(row=>JSON.stringify(row))).size).toBe(cases.count);}
  }
 });
});
