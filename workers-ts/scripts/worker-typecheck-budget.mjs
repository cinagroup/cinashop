/** Actual hosted canonical TS5 noEmit resource execution, not a new compiler
 * or source partition. Importing exports does not read host memory or run TS. */
import assert from 'node:assert/strict';
import { readFileSync, realpathSync, lstatSync } from 'node:fs';
import { dirname, resolve, delimiter, sep } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { totalmem } from 'node:os';
import { spawnSync } from 'node:child_process';
import contract from './worker-compiler-budget-contract.cjs';
const { baseline, verifyOriginalInputs, chooseHeap, compilerArgs }=contract;
const workerDir=resolve(dirname(fileURLToPath(import.meta.url)),'..');
const decimal=value=>{
  assert.match(value,/^(?:0|[1-9]\d*)$/u,'kernel memory numeric value required');
  return BigInt(value);
};
const safe=value=>{
  assert.ok(value>=0n&&value<=BigInt(Number.MAX_SAFE_INTEGER),'kernel memory value out of range');
  return Number(value);
};
const decode=bytes=>new TextDecoder('utf-8',{fatal:true,ignoreBOM:true}).decode(bytes);
function optionalRead(file,read){
  try{return read(file,'utf8');}catch(error){if(error?.code==='ENOENT')return null;throw error;}
}
export function parseHostMeminfo(text){
  const field=name=>{
    const rows=[...text.matchAll(new RegExp('^'+name+':\\s+(\\d+)\\s+kB\\s*$','gm'))];
    assert.equal(rows.length,1,'exact Linux '+name+' required');
    return safe(decimal(rows[0][1])*1024n);
  };
  const hostTotalBytes=field('MemTotal'),hostAvailableBytes=field('MemAvailable');
  assert.ok(hostTotalBytes>0&&hostAvailableBytes>=0&&hostAvailableBytes<=hostTotalBytes);
  return {hostTotalBytes,hostAvailableBytes};
}
export function parseCgroupMembership(text){
  const entries=text.trim().split('\n').map(line=>{
    const match=/^(\d+):([^:]*):(\/[^\u0000]*)$/u.exec(line);
    assert.ok(match,'exact Linux cgroup membership required');
    const path=match[3];
    assert.ok(path.split('/').every(part=>part!=='.'&&part!=='..'),'invalid cgroup membership path');
    return {id:match[1],controllers:match[2].split(',').filter(Boolean),path};
  });
  const v2=entries.filter(x=>x.id==='0'&&x.controllers.length===0);
  assert.ok(v2.length<=1);
  const v1=entries.filter(x=>x.controllers.includes('memory'));
  assert.ok(v1.length<=1);
  // Hybrid systems can expose a memory v1 controller and unified v2
  // metadata. The actual memory controller wins in that case.
  if(v1.length)return {version:1,path:v1[0].path};
  if(v2.length)return {version:2,path:v2[0].path};
  throw Error('Linux memory control group unavailable; refuse guessed heap');
}
function ancestors(root,path){
  const target=resolve(root,'.'+path);
  assert.ok(target===root||target.startsWith(root+sep),'cgroup path must remain inside memory controller');
  const rows=[];
  for(let value=target;;value=dirname(value)){
    rows.push(value);if(value===root)break;
  }
  return rows;
}
const actualCgroupDirectory=path=>{
  try{const stat=lstatSync(path);return stat.isDirectory()&&!stat.isSymbolicLink()&&realpathSync(path)===path;}catch{return false;}
};
export function readCgroupMemory(membership,read=readFileSync,isDirectory=actualCgroupDirectory){
  const root=membership.version===2?'/sys/fs/cgroup':'/sys/fs/cgroup/memory';
  const maxName=membership.version===2?'memory.max':'memory.limit_in_bytes';
  const currentName=membership.version===2?'memory.current':'memory.usage_in_bytes';
  const chain=ancestors(root,membership.path);
  assert.ok(isDirectory(chain[0]),'actual Linux cgroup membership directory unavailable; refuse guessed heap');
  const finiteCgroupLimits=[];let measured=0,unbounded=0;
  for(const dir of chain){
    const limitRaw=optionalRead(resolve(dir,maxName),read),usedRaw=optionalRead(resolve(dir,currentName),read);
    if(limitRaw===null&&usedRaw===null)continue;
    assert.ok(limitRaw!==null&&usedRaw!==null,'incomplete Linux cgroup memory measurement');
    measured++;
    const limit=limitRaw.trim(),used=safe(decimal(usedRaw.trim()));
    if(membership.version===2&&limit==='max'){unbounded++;continue;}
    const value=decimal(limit);
    // Linux legacy v1 uses a large sentinel for no effective memory cap.
    if(membership.version===1&&value>=(1n<<60n)){unbounded++;continue;}
    const limitBytes=safe(value);assert.ok(limitBytes>0);
    finiteCgroupLimits.push({limitBytes,usedBytes:used});
  }
  assert.ok(measured>0,'Linux memory control group measurement unavailable; refuse guessed heap');
  return {cgroupVersion:membership.version,measuredCgroupAncestors:measured,unboundedCgroupAncestors:unbounded,finiteCgroupLimits};
}
export function actualMemorySnapshot(read=readFileSync,osTotal=totalmem,isDirectory=actualCgroupDirectory){
  const host=parseHostMeminfo(read('/proc/meminfo','utf8'));
  const membership=parseCgroupMembership(read('/proc/self/cgroup','utf8'));
  const cgroups=readCgroupMemory(membership,read,isDirectory);
  return {...host,osTotalBytes:osTotal(),...cgroups};
}
export function executeCanonical(spec,{measure=actualMemorySnapshot,spawn=spawnSync,emit=console.log,cwd=workerDir}={}){
  assert.deepEqual(spec.map(x=>x.phase),['unit','runtime'],'both complete canonical configurations in original order required');
  // Validate both unmodified argv shapes before any execution.
  for(const row of spec)compilerArgs(row,baseline.currentBudget.minHeapMiB);
  const env={...process.env,PATH:resolve(cwd,'node_modules/.bin')+delimiter+(process.env.PATH||'')};
  for(const row of spec){
    const snapshot=measure(),budget=chooseHeap(snapshot);
    const common={phase:row.phase,project:row.project,noEmit:true,cgroupVersion:snapshot.cgroupVersion,
      measuredCgroupAncestors:snapshot.measuredCgroupAncestors,unboundedCgroupAncestors:snapshot.unboundedCgroupAncestors,
      ...budget};
    const args=budget.sufficient?compilerArgs(row,budget.chosenHeapMiB):null;
    emit('WORKER_COMPILER_BUDGET_START '+JSON.stringify({...common,argv:args}));
    if(!args){
      emit('WORKER_COMPILER_BUDGET_END '+JSON.stringify({phase:row.phase,chosenHeapMiB:null,exitCode:1,resourceInsufficient:true}));
      return 1;
    }
    const result=spawn(process.execPath,args,{cwd,env,stdio:'inherit',shell:false});
    const status=result.error||result.signal||!Number.isSafeInteger(result.status)||result.status<0||result.status>255?1:result.status;
    emit('WORKER_COMPILER_BUDGET_END '+JSON.stringify({phase:row.phase,chosenHeapMiB:budget.chosenHeapMiB,
      exitCode:status,resourceInsufficient:false,childSignal:result.signal??null,spawnError:!!result.error}));
    if(status!==0)return status; // exact original npm unit && runtime semantics
  }
  return 0;
}
function actualInputs(){
  const files={};
  for(const file of ['package.json','package-lock.json','tsconfig.json','tsconfig.runtime-test.json']){
    const path=resolve(workerDir,file),stat=lstatSync(path);
    assert.ok(stat.isFile()&&!stat.isSymbolicLink()&&realpathSync(path)===path,'canonical compiler input path differs');
    files[file]=readFileSync(path);
  }
  const tsPackage=resolve(workerDir,'node_modules/typescript/package.json');
  assert.equal(realpathSync(tsPackage),tsPackage,'canonical locked TypeScript package path differs');
  assert.equal(JSON.parse(decode(readFileSync(tsPackage))).version,baseline.canonicalCompilerVersion);
  return verifyOriginalInputs(files);
}
function main(){
  assert.equal(process.argv.length,2,'no compiler resource overrides accepted');
  assert.ok(process.env.GITHUB_ACTIONS==='true'&&process.platform==='linux'&&process.arch==='x64'
    &&process.env.GITHUB_WORKSPACE&&process.env.RUNNER_TEMP,'actual CI Linux x64 runner required');
  assert.equal(realpathSync(resolve(process.env.GITHUB_WORKSPACE,'workers-ts')),realpathSync(workerDir));
  process.exitCode=executeCanonical(actualInputs());
}
if(process.argv[1]&&pathToFileURL(resolve(process.argv[1])).href===import.meta.url){
  try{main();}catch(error){
    // Keep failure explicit without exposing inherited environment values or
    // attempting a second compiler/unsafe fallback after measurement failure.
    console.error('Worker canonical compiler resource gate: '+(error instanceof Error?error.message:'failed'));
    process.exitCode=1;
  }
}
