import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve, dirname, delimiter } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';
import contract from './worker-compiler-budget-contract.cjs';
import { parseHostMeminfo, parseCgroupMembership, readCgroupMemory, actualMemorySnapshot,
  executeCanonical } from './worker-typecheck-budget.mjs';

// Synthetic resource/argv tests only. No full Worker compiler or native
// diagnostic is invoked locally or by this guard's subprocess doubles.
const worker=resolve(dirname(fileURLToPath(import.meta.url)),'..'),root=resolve(worker,'..');
const requireUni=createRequire(resolve(root,'view/uniapp-ts/package.json')),YAML=requireUni('yaml');
const { baseline, verifyOriginalInputs, chooseHeap, compilerArgs, verifyCurrentCompilerWorkflow,
  projectCompilerJobsToD288, verifyNativeBudgetSource }=contract;
const files=Object.fromEntries(['package.json','package-lock.json','tsconfig.json','tsconfig.runtime-test.json']
  .map(file=>[file,readFileSync(resolve(worker,file))]));
const spec=verifyOriginalInputs(files),workflow=YAML.parse(readFileSync(resolve(root,'.github/workflows/workers-runtime-linux.yml'),'utf8'));
const native=readFileSync(resolve(worker,'scripts/native-typecheck-candidate.mjs'),'utf8');
const M=1048576,G=1024*M;
const snapshot=(total=16*G,available=15*G,limits=[])=>({hostTotalBytes:total,hostAvailableBytes:available,osTotalBytes:total,
  cgroupVersion:2,measuredCgroupAncestors:1,unboundedCgroupAncestors:limits.length?0:1,finiteCgroupLimits:limits});
function syntheticRead(map){
  return path=>{if(!Object.hasOwn(map,path)){const error=Error('synthetic missing file');error.code='ENOENT';throw error;}return map[path];};
}
test('physical current workflow and exact native source preserve original canonical and native full configs, only approved resource budgets differ',()=>{
  verifyCurrentCompilerWorkflow(workflow);
  verifyNativeBudgetSource(native);
  assert.equal(workflow.jobs['worker-types']['timeout-minutes'],20);
  assert.equal(workflow.jobs['worker-types-native-candidate']['timeout-minutes'],30);
  const prior=projectCompilerJobsToD288(workflow);
  assert.equal(prior.jobs['worker-types'].steps.at(-1).run,'npm run typecheck');
  assert.equal(prior.jobs['worker-types-native-candidate']['timeout-minutes'],20);
  assert.equal(workflow.jobs['uni-toolchain']['timeout-minutes'],20);
  assert.equal(workflow.jobs['uni-toolchain'].strategy['fail-fast'],false);
});
test('actual package and lock and complete two original configs remain exact and noEmit argv changes heap only',()=>{
  assert.deepEqual(spec.map(row=>row.project),['tsconfig.json','tsconfig.runtime-test.json']);
  assert.deepEqual(compilerArgs(spec[0],10240),['--max-old-space-size=10240','node_modules/typescript/bin/tsc','--noEmit']);
  assert.deepEqual(compilerArgs(spec[1],12288),['--max-old-space-size=12288','node_modules/typescript/bin/tsc','-p','tsconfig.runtime-test.json','--noEmit']);
  for(const file of Object.keys(files)){
    const changed={...files,[file]:Buffer.concat([files[file],Buffer.from('\n')])};
    assert.throws(()=>verifyOriginalInputs(changed),/exact original compiler input differs/u);
  }
  for(const heap of [8192,10239,10241,12544,Infinity,NaN])assert.throws(()=>compilerArgs(spec[0],heap));
  assert.throws(()=>compilerArgs({...spec[1],args:spec[1].args.slice(0,-1)},10240),/complete original canonical compiler argv differs/u);
});
test('measured memory budget caps at12GiB and reserves at least3GiB without assumed host size',()=>{
  const full=chooseHeap(snapshot());assert.equal(full.chosenHeapMiB,12288);assert.equal(full.reserveMiB,3072);
  assert.equal(full.effectiveAvailableBytes,15*G);assert.equal(full.sufficient,true);
  const bounded=chooseHeap(snapshot(16*G,14*G));
  assert.equal(bounded.chosenHeapMiB,11264);assert.ok(bounded.chosenHeapMiB*M+bounded.reserveMiB*M<=bounded.effectiveAvailableBytes);
  const rounded=chooseHeap(snapshot(16*G,14*G+123*M));assert.equal(rounded.chosenHeapMiB,11264);
  const large=chooseHeap(snapshot(32*G,25*G));assert.equal(large.chosenHeapMiB,12288);assert.ok(large.reserveMiB>3072);
});
test('actual finite cgroup parent/child bounds and already-used memory are accounted, insufficient memory never guesses heap',()=>{
  const constrained=chooseHeap(snapshot(32*G,24*G,[{limitBytes:16*G,usedBytes:1*G},{limitBytes:14*G,usedBytes:1*G}]));
  assert.equal(constrained.effectiveTotalBytes,14*G);assert.equal(constrained.effectiveAvailableBytes,13*G);
  assert.equal(constrained.chosenHeapMiB,10240);assert.equal(constrained.sufficient,true);
  const insufficient=chooseHeap(snapshot(16*G,15*G,[{limitBytes:12*G,usedBytes:1*G}]));
  assert.equal(insufficient.sufficient,false);assert.equal(insufficient.chosenHeapMiB,null);
  const overused=chooseHeap(snapshot(16*G,15*G,[{limitBytes:12*G,usedBytes:13*G}]));
  assert.equal(overused.effectiveAvailableBytes,0);assert.equal(overused.sufficient,false);
  const hostLimited=chooseHeap({...snapshot(16*G,15*G),osTotalBytes:8*G});assert.equal(hostLimited.sufficient,false);
  for(const changed of [{...snapshot(),hostAvailableBytes:-1},{...snapshot(),hostAvailableBytes:17*G},
    {...snapshot(),finiteCgroupLimits:[{limitBytes:0,usedBytes:0}]},{...snapshot(),finiteCgroupLimits:[{limitBytes:8*G,usedBytes:-1}]}])
    assert.throws(()=>chooseHeap(changed));
});
test('Linux meminfo and v2 memory control group parse real finite ancestor margins and unbounded entries only from numeric facts',()=>{
  const mem='MemTotal:       16777216 kB\nMemAvailable:   15728640 kB\n';
  assert.deepEqual(parseHostMeminfo(mem),{hostTotalBytes:16*G,hostAvailableBytes:15*G});
  const membership=parseCgroupMembership('0::/agent/job\n');assert.deepEqual(membership,{version:2,path:'/agent/job'});
  const read=syntheticRead({
    '/proc/meminfo':mem,'/proc/self/cgroup':'0::/agent/job\n',
    '/sys/fs/cgroup/agent/job/memory.max':String(14*G),
    '/sys/fs/cgroup/agent/job/memory.current':String(1*G),
    '/sys/fs/cgroup/agent/memory.max':String(16*G),'/sys/fs/cgroup/agent/memory.current':String(2*G),
    '/sys/fs/cgroup/memory.max':'max\n','/sys/fs/cgroup/memory.current':String(3*G),
  });
  const measured=actualMemorySnapshot(read,()=>16*G,path=>path==='/sys/fs/cgroup/agent/job');
  assert.deepEqual(measured,{hostTotalBytes:16*G,hostAvailableBytes:15*G,osTotalBytes:16*G,cgroupVersion:2,
    measuredCgroupAncestors:3,unboundedCgroupAncestors:1,finiteCgroupLimits:[
      {limitBytes:14*G,usedBytes:1*G},{limitBytes:16*G,usedBytes:2*G}]});
  assert.equal(chooseHeap(measured).chosenHeapMiB,10240);
});
test('Linux legacy memory controller sentinel and finite current usage are handled; incomplete/unreadable measurements fail closed',()=>{
  const membership=parseCgroupMembership('4:memory:/agent\n0::/\n');assert.deepEqual(membership,{version:1,path:'/agent'});
  const measured=readCgroupMemory(membership,syntheticRead({
    '/sys/fs/cgroup/memory/agent/memory.limit_in_bytes':String(14*G),
    '/sys/fs/cgroup/memory/agent/memory.usage_in_bytes':String(1*G),
    '/sys/fs/cgroup/memory/memory.limit_in_bytes':'9223372036854771712',
    '/sys/fs/cgroup/memory/memory.usage_in_bytes':String(1*G),
  }),path=>path==='/sys/fs/cgroup/memory/agent');
  assert.deepEqual(measured,{cgroupVersion:1,measuredCgroupAncestors:2,unboundedCgroupAncestors:1,
    finiteCgroupLimits:[{limitBytes:14*G,usedBytes:1*G}]});
  for(const raw of ['', 'MemTotal: 100 kB\n','MemTotal: 100 kB\nMemAvailable: 101 kB\n'])assert.throws(()=>parseHostMeminfo(raw));
  for(const raw of ['invalid','0::/../escape','7:cpu:/x'])assert.throws(()=>parseCgroupMembership(raw));
  assert.throws(()=>readCgroupMemory({version:2,path:'/missing'},syntheticRead({'/sys/fs/cgroup/memory.max':'max','/sys/fs/cgroup/memory.current':'0'}),()=>false),/membership directory unavailable/u);
  assert.throws(()=>readCgroupMemory({version:2,path:'/'},syntheticRead({}),()=>true),/measurement unavailable/u);
  assert.throws(()=>readCgroupMemory({version:2,path:'/'},syntheticRead({'/sys/fs/cgroup/memory.max':'max'}),()=>true),/incomplete/u);
  assert.throws(()=>readCgroupMemory({version:2,path:'/'},syntheticRead({'/sys/fs/cgroup/memory.max':'unknown','/sys/fs/cgroup/memory.current':'0'}),()=>true));
});
test('actual resource executor runs both exact noEmit configurations in original order, separately measuring with transparent metadata',()=>{
  const calls=[],lines=[];let measures=0;
  const code=executeCanonical(spec,{cwd:worker,measure:()=>++measures===1?snapshot():snapshot(16*G,14*G),
    emit:line=>lines.push(line),spawn:(file,args,options)=>{
      assert.equal(file,process.execPath);assert.equal(options.cwd,worker);assert.equal(options.shell,false);
      assert.equal(options.env.PATH.split(delimiter)[0],resolve(worker,'node_modules/.bin'));
      calls.push(args);return {status:0,signal:null};
    }});
  assert.equal(code,0);assert.equal(measures,2);
  assert.deepEqual(calls,[compilerArgs(spec[0],12288),compilerArgs(spec[1],11264)]);
  assert.equal(lines.length,4);
  const payload=lines.map(line=>JSON.parse(line.slice(line.indexOf(' ')+1)));
  assert.deepEqual(payload.map(x=>x.phase),['unit','unit','runtime','runtime']);
  assert.equal(payload[0].hostTotalBytes,16*G);assert.equal(payload[0].reserveMiB,3072);
  assert.equal(payload[0].chosenHeapMiB,12288);assert.equal(payload[2].chosenHeapMiB,11264);
  assert.equal(payload[1].exitCode,0);assert.equal(payload[3].exitCode,0);
  assert.deepEqual(payload[0].argv,calls[0]);assert.deepEqual(payload[2].argv,calls[1]);
});
test('canonical preserves unit failure stop, runtime failure status and insufficient measurement no false pass or fallback',()=>{
  let calls=0,measures=0;const lines=[];
  assert.equal(executeCanonical(spec,{measure:()=>{measures++;return snapshot();},emit:()=>{},spawn:()=>{calls++;return {status:134};}}),134);
  assert.equal(calls,1);assert.equal(measures,1);
  calls=0;
  assert.equal(executeCanonical(spec,{measure:()=>snapshot(),emit:()=>{},spawn:()=>({status:++calls===1?0:2})}),2);assert.equal(calls,2);
  calls=0;
  assert.equal(executeCanonical(spec,{measure:()=>snapshot(12*G,9*G),emit:line=>lines.push(line),spawn:()=>{calls++;throw Error('must not spawn');}}),1);
  assert.equal(calls,0);
  assert.equal(JSON.parse(lines[0].split(' ').slice(1).join(' ')).sufficient,false);
  assert.equal(JSON.parse(lines[1].split(' ').slice(1).join(' ')).resourceInsufficient,true);
  assert.equal(executeCanonical(spec,{measure:()=>snapshot(),emit:()=>{},spawn:()=>({status:null,signal:'SIGTERM'})}),1);
  assert.throws(()=>executeCanonical(spec.slice(0,1),{measure:()=>{throw Error('must not measure');}}),/both complete canonical configurations/u);
});
for(const [label,mutate]of [
  ['removed canonical resource guard',d=>{d.jobs['worker-types'].steps.splice(-2,1);}],
  ['canonical command fallback',d=>{d.jobs['worker-types'].steps.at(-1).run='npm run typecheck';}],
  ['canonical timeout changed',d=>{d.jobs['worker-types']['timeout-minutes']=21;}],
  ['ignored canonical failure',d=>{d.jobs['worker-types']['continue-on-error']=true;}],
  ['native shared job cap altered',d=>{d.jobs['worker-types-native-candidate']['timeout-minutes']=31;}],
  ['native candidate execution skipped',d=>{d.jobs['worker-types-native-candidate'].steps.splice(-2,1);}],
  ['unrelated Uni partition dropped',d=>{d.jobs['uni-toolchain'].strategy.matrix.partition.pop();}],
  ['protected job policy altered',d=>{delete d.jobs['worker-unit'].environment;}],
])test('physical compiler graph rejects '+label,()=>{
  const changed=structuredClone(workflow);mutate(changed);assert.throws(()=>verifyCurrentCompilerWorkflow(changed));
});
for(const [label,from,to]of [
  ['old shared deadline','performance.now() + 1320000','performance.now() + 900000'],
  ['changed per-child deadline','Math.min(120000, remaining)','Math.min(180000, remaining)'],
  ['reduced semantic partition count','index < 16; index++','index < 15; index++'],
  ['removed finalize','finalization = await captureOne(\'finalize\');','finalization = null;'],
])test('physical native proof rejects '+label,()=>{
  assert.equal(native.split(from).length,2);assert.throws(()=>verifyNativeBudgetSource(native.replace(from,to)));
});
test('forged compiler baseline or larger arbitrary heap cannot pass the physical resource contract',()=>{
  const forged=structuredClone(baseline);forged.currentBudget.maxHeapMiB++;
  assert.throws(()=>chooseHeap(snapshot(),forged),/exact Worker compiler budget metadata differs/u);
  assert.throws(()=>verifyCurrentCompilerWorkflow(workflow,forged),/exact Worker compiler budget metadata differs/u);
});
