'use strict';

// Lossless execution of a reviewed, exact existing npm test:toolchain
// partition. No arbitrary command comes from workflow inputs: only seven
// fixed IDs and validated literal argv from the unchanged package.
const {createHash}=require('node:crypto');
const {readFileSync,lstatSync,realpathSync}=require('node:fs');
const {resolve,delimiter}=require('node:path');
const {spawnSync}=require('node:child_process');
const assert=require('node:assert/strict');
const {projectCompilerJobsToD288}=require('../../../workers-ts/scripts/worker-compiler-budget-contract.cjs');
const base=resolve(__dirname,'..');
const sha=value=>createHash('sha256').update(value).digest('hex');
const image=bytes=>({bytes:bytes.length,sha256:sha(bytes),gitBlobSha1:createHash('sha1')
  .update('blob '+bytes.length+'\0').update(bytes).digest('hex')});
const manifestRaw=readFileSync(resolve(__dirname,'uni-runtime-ci-partition.json'));
const MANIFEST_SHA='6a2965ea721658b3f9692d85a65c56018c7c7962c4d9532de5779fece8cc12ba';
assert.equal(sha(manifestRaw),MANIFEST_SHA,'exact Uni runtime partition manifest bytes');
const parsed=JSON.parse(new TextDecoder('utf-8',{fatal:true,ignoreBOM:true}).decode(manifestRaw));
const canonicalManifestSha=sha(JSON.stringify(parsed));
const freeze=value=>{
  if(value&&typeof value==='object'){for(const child of Object.values(value))freeze(child);Object.freeze(value);}
  return value;
};
const manifest=freeze(parsed);
const prefix=['node','--test','--test-concurrency=1'];
const admittedPlans=new WeakSet();
const groupIds=['node-1','node-2','node-3','node-4','tail-1','tail-2','tail-3'];
const currentGuard='node --test --test-concurrency=1 scripts/ci-migration-gates.test.cjs scripts/ci-uni-runtime-partition.test.cjs';
const previousGuard='node --test --test-concurrency=1 scripts/ci-migration-gates.test.cjs';
const aggregateRun='test "$CORE_RESULT" = "success"\ntest "$TOOLCHAIN_RESULT" = "success"\ntest "$AUTHORS_RESULT" = "success"\n';
const partitionRun='node scripts/uni-runtime-ci-partition.cjs "$UNI_RUNTIME_PARTITION"';
const regularSource=file=>{
  const path=resolve(base,file),stat=lstatSync(path);
  assert.ok(stat.isFile()&&!stat.isSymbolicLink()&&realpathSync(path)===path,'partition source must be a regular canonical path: '+file);
};
function verifyManifest(candidate=manifest){
  assert.equal(sha(JSON.stringify(candidate)),canonicalManifestSha,'exact Uni runtime partition metadata differs');
  assert.equal(candidate.schema,'uni-runtime-ci-partition/v1');
  assert.equal(candidate.predecessorCommit,'c8e489d49e82632c127b18fc4cd4046dd032a358');
  assert.equal(candidate.predecessorTree,'38faa04aa197bb3090138e1c1e14cb943cd58e4b');
  assert.deepEqual(candidate.groups.map(group=>group.id),groupIds);
  assert.equal(candidate.toolchain.nodeCount,100);assert.equal(candidate.toolchain.tailCount,24);
}
function sourcePlan(packageRaw,lockRaw,candidate=manifest){
  verifyManifest(candidate);
  assert.deepEqual(image(packageRaw),candidate.package,'actual package bytes differ');
  assert.deepEqual(image(lockRaw),candidate.packageLock,'actual lock bytes differ');
  const pkg=JSON.parse(new TextDecoder('utf-8',{fatal:true,ignoreBOM:true}).decode(packageRaw));
  const command=pkg.scripts?.['test:toolchain'];
  assert.equal(typeof command,'string');
  assert.equal(sha(command),candidate.toolchain.sha256,'exact toolchain command differs');
  const parts=command.split(' && '),first=parts[0].split(' '),tail=parts.slice(1);
  assert.deepEqual(first.slice(0,prefix.length),prefix);
  const files=first.slice(prefix.length);
  assert.equal(files.length,candidate.toolchain.nodeCount);
  assert.equal(tail.length,candidate.toolchain.tailCount);
  assert.equal(sha(JSON.stringify(files)),candidate.toolchain.nodeOrderedSha256,'ordered node occurrence inventory differs');
  assert.equal(sha(JSON.stringify(tail)),candidate.toolchain.tailOrderedSha256,'ordered npm occurrence inventory differs');
  assert.equal(new Set(files).size,files.length);assert.equal(new Set(tail).size,tail.length);
  assert.ok(files.every(file=>/^scripts\/[A-Za-z0-9._-]+\.test\.cjs$/u.test(file)));
  assert.ok(tail.every(part=>/^npm run test:[a-z0-9-]+$/u.test(part)&&typeof pkg.scripts[part.slice(8)]==='string'));
  assert.equal([prefix.join(' ')+' '+files.join(' '),...tail].join(' && '),command,'lossless literal command reconstruction');
  const cursors={node:0,tail:0},seen={node:[],tail:[]};
  const groups=candidate.groups.map(group=>{
    assert.ok(group.kind==='node'||group.kind==='tail');
    assert.ok(Number.isSafeInteger(group.start)&&Number.isSafeInteger(group.end)&&group.start===cursors[group.kind]&&group.end>group.start);
    const source=group.kind==='node'?files:tail;
    assert.ok(group.end<=source.length);
    const occurrences=source.slice(group.start,group.end);
    cursors[group.kind]=group.end;seen[group.kind].push(...occurrences);
    return {id:group.id,kind:group.kind,start:group.start,end:group.end,occurrences,
      commands:group.kind==='node'
        ? [{file:process.execPath,args:[...prefix.slice(1),...occurrences]}]
        : occurrences.map(part=>({file:'npm',args:['run',part.slice(8)]}))};
  });
  assert.deepEqual(seen.node,files,'all ordered original node occurrences exactly once');
  assert.deepEqual(seen.tail,tail,'all ordered original npm occurrences exactly once');
  const plan=freeze({command,files,tail,groups});admittedPlans.add(plan);return plan;
}
function actualPlan(){
  regularSource('package.json');regularSource('package-lock.json');
  const plan=sourcePlan(readFileSync(resolve(base,'package.json')),readFileSync(resolve(base,'package-lock.json')));
  for(const file of plan.files)regularSource(file);
  return plan;
}
function selectedGroup(plan,id){
  assert.ok(admittedPlans.has(plan),'unverified Uni runtime partition plan');
  const group=plan.groups.find(group=>group.id===id);
  assert.ok(group&&groupIds.includes(id),'unknown exact Uni runtime partition');
  return group;
}
function commandsFor(plan,id){return selectedGroup(plan,id).commands;}
// Official matrix evidence contains only exact ordered metadata, no source
// contents, command expansion or inherited environment values.
function partitionEvidence(plan,id){
  const group=selectedGroup(plan,id);
  return freeze({id:group.id,kind:group.kind,occurrenceCount:group.occurrences.length,
    orderedOccurrenceSha256:sha(JSON.stringify(group.occurrences)),commandCount:group.commands.length,
    manifestSha256:MANIFEST_SHA});
}
// Execute only a validated plan. The caller in the real CI path cannot
// inject commands; test-only subprocess doubles witness argv/exit handling.
// Local npm's executable bin directory is the same first PATH entry npm run
// supplies to its script. Do not introduce per-shard env or test filtering.
function executePartition(plan,id,spawn=spawnSync){
  const commands=commandsFor(plan,id),env={...process.env,PATH:resolve(base,'node_modules/.bin')+delimiter+(process.env.PATH||'')};
  for(const command of commands){
    const result=spawn(command.file,command.args,{cwd:base,env,stdio:'inherit',shell:false});
    if(result.error)throw result.error;
    if(result.signal||!Number.isSafeInteger(result.status)||result.status<0||result.status>255)return 1;
    if(result.status!==0)return result.status;
  }
  return 0;
}
function verifyWorkflow(document,candidate=manifest){
  verifyManifest(candidate);
  // D289 admits exactly the two separately pinned Worker resource job
  // changes. The existing Uni graph and every unrelated job are still
  // verified by the original complete D288 physical partition assertions.
  document=projectCompilerJobsToD288(document);
  const preserved=structuredClone(document);
  for(const id of ['uniapp','uni-core','uni-toolchain'])delete preserved.jobs[id];
  assert.equal(sha(JSON.stringify(preserved)),candidate.unchangedWorkflowGraphSha256,
    'every non-partition job, author gate, permission, trigger and environment remains exact');
  const core=document.jobs['uni-core'],originalCore=structuredClone(core);
  assert.ok(core&&Array.isArray(core.steps));
  const guard=originalCore.steps.find(step=>step.name==='Verify complete frontend gate partition');
  const contract=originalCore.steps.find(step=>step.name==='Run type, test and build contract');
  assert.equal(guard.run,currentGuard);
  assert.equal(typeof contract.run,'string');
  const reduced=contract.run.split(' && ');
  assert.equal(reduced[0],'npm run typecheck');
  assert.ok(!reduced.includes('npm run test:toolchain'));
  const restored=[reduced[0],'npm run test:toolchain',...reduced.slice(1)].join(' && ');
  assert.equal(sha(restored),candidate.originalCore.commandSha256,'one original toolchain command only is partitioned');
  guard.run=previousGuard;contract.run=restored;
  assert.equal(sha(JSON.stringify(originalCore)),candidate.originalCore.jobGraphSha256,
    'exact type/build/audit/security/install group and 20-minute budget');
  assert.deepEqual(document.jobs['uni-toolchain'],{
    name:'UniApp toolchain partition (${{ matrix.partition }})',
    'runs-on':'ubuntu-24.04','timeout-minutes':20,
    strategy:{'fail-fast':false,matrix:{partition:groupIds}},
    defaults:{run:{'working-directory':'view/uniapp-ts'}},
    steps:[...core.steps.slice(0,5),{name:'Run exact toolchain partition',
      env:{UNI_RUNTIME_PARTITION:'${{ matrix.partition }}'},run:partitionRun}],
  },'all seven exact independent runtime partitions');
  assert.deepEqual(document.jobs.uniapp,{
    name:'UniApp build',if:'${{ always() }}',needs:['uni-core','uni-toolchain','uni-authors'],
    'runs-on':'ubuntu-24.04','timeout-minutes':2,
    steps:[{name:'Require every complete UniApp gate group to succeed',shell:'bash',
      env:{CORE_RESULT:'${{ needs.uni-core.result }}',TOOLCHAIN_RESULT:'${{ needs.uni-toolchain.result }}',AUTHORS_RESULT:'${{ needs.uni-authors.result }}'},
      run:aggregateRun}],
  },'unique required aggregate demands every existing and partitioned group');
  assert.equal(Object.values(document.jobs).filter(job=>job.name==='UniApp build').length,1);
}
if(require.main===module){
  assert.equal(process.argv.length,3,'exactly one partition ID');
  const plan=actualPlan(),id=process.argv[2],evidence=partitionEvidence(plan,id);
  console.log('UNI_RUNTIME_PARTITION_START '+JSON.stringify(evidence));
  const status=executePartition(plan,id);
  console.log('UNI_RUNTIME_PARTITION_END '+JSON.stringify({...evidence,exitCode:status}));
  process.exitCode=status;
}
module.exports={MANIFEST_SHA,manifest,groupIds:freeze(groupIds),currentGuard,aggregateRun,sourcePlan,actualPlan,commandsFor,
  partitionEvidence,executePartition,verifyWorkflow};
