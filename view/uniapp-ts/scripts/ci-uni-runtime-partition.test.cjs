'use strict';

// Verify the physical current workflow, not any dated predecessor readport.
// These tests only inspect literal source/argv and exercise the aggregate with
// synthetic results. They do not execute the toolchain test files themselves.
const test=require('node:test');
const assert=require('node:assert/strict');
const {readFileSync}=require('node:fs');
const {resolve,delimiter}=require('node:path');
const {createHash}=require('node:crypto');
const {spawnSync}=require('node:child_process');
const YAML=require('yaml');
const {MANIFEST_SHA,manifest,groupIds,currentGuard,aggregateRun,sourcePlan,actualPlan,commandsFor,
  partitionEvidence,executePartition,verifyWorkflow}=require('./uni-runtime-ci-partition.cjs');
const base=resolve(__dirname,'..'),root=resolve(base,'../..');
const packageRaw=readFileSync(resolve(base,'package.json')),lockRaw=readFileSync(resolve(base,'package-lock.json'));
const workflow=YAML.parse(readFileSync(resolve(root,'.github/workflows/workers-runtime-linux.yml'),'utf8'));
const sha=value=>createHash('sha256').update(value).digest('hex');
const plan=actualPlan();

test('physical current workflow preserves exact nonpartition jobs, all seven toolchain lanes and strict required aggregate',()=>{
  verifyWorkflow(workflow);
  assert.equal(sha(readFileSync(resolve(__dirname,'uni-runtime-ci-partition.json'))),MANIFEST_SHA);
  assert.equal(workflow.jobs['uni-core']['timeout-minutes'],20);
  assert.equal(workflow.jobs['uni-toolchain']['timeout-minutes'],20);
  assert.equal(workflow.jobs['uni-authors']['timeout-minutes'],20);
  assert.deepEqual(workflow.jobs['uni-toolchain'].strategy.matrix.partition,groupIds);
  assert.equal(workflow.jobs['uni-toolchain'].strategy['fail-fast'],false);
});
test('actual unchanged package and lock exactly expand all 124 ordered test:toolchain occurrences',()=>{
  const command=JSON.parse(packageRaw.toString('utf8')).scripts['test:toolchain'],parts=command.split(' && ');
  assert.equal(plan.command,command);
  assert.equal(plan.files.length,100);assert.equal(plan.tail.length,24);
  assert.deepEqual(plan.groups.filter(x=>x.kind==='node').flatMap(x=>x.occurrences),parts[0].split(' ').slice(3));
  assert.deepEqual(plan.groups.filter(x=>x.kind==='tail').flatMap(x=>x.occurrences),parts.slice(1));
  assert.deepEqual(plan.groups.map(g=>[g.id,g.start,g.end]),[
    ['node-1',0,25],['node-2',25,50],['node-3',50,75],['node-4',75,100],
    ['tail-1',0,8],['tail-2',8,16],['tail-3',16,24],
  ]);
  assert.equal(plan.groups[3].occurrences[0],'scripts/diy-state-widgets-runtime.test.cjs');
  assert.ok(Object.isFrozen(plan)&&Object.isFrozen(plan.groups[0].commands[0].args)&&Object.isFrozen(manifest));
});
for(const id of groupIds)test('exact argv and working directory for '+id,()=>{
  const group=plan.groups.find(g=>g.id===id),calls=[];
  const result=executePartition(plan,id,(file,args,options)=>{
    calls.push({file,args});assert.equal(options.cwd,base);assert.equal(options.shell,false);
    assert.equal(options.stdio,'inherit');
    assert.equal(options.env.PATH.split(delimiter)[0],resolve(base,'node_modules/.bin'));
    return {status:0,signal:null};
  });
  const expected=group.kind==='node'
    ? [{file:process.execPath,args:['--test','--test-concurrency=1',...group.occurrences]}]
    : group.occurrences.map(command=>({file:'npm',args:['run',command.slice('npm run '.length)]}));
  assert.deepEqual(calls,expected);assert.equal(result,0);assert.deepEqual(commandsFor(plan,id),expected);
  assert.deepEqual(partitionEvidence(plan,id),{id,kind:group.kind,occurrenceCount:group.occurrences.length,
    orderedOccurrenceSha256:sha(JSON.stringify(group.occurrences)),commandCount:expected.length,manifestSha256:MANIFEST_SHA});
});
test('actual partition executor fails closed on toolchain child error or signal and never skips a failing tail command',()=>{
  let count=0;
  assert.equal(executePartition(plan,'tail-1',()=>({status:++count===3?7:0,signal:null})),7);assert.equal(count,3);
  assert.equal(executePartition(plan,'node-1',()=>({status:null,signal:'SIGTERM'})),1);
  assert.equal(executePartition(plan,'node-1',()=>({status:null,signal:null})),1);
  assert.throws(()=>executePartition(plan,'node-1',()=>({error:Error('synthetic spawn failure')})),/synthetic spawn failure/u);
  assert.throws(()=>executePartition(plan,'node-5',()=>{throw Error('must not spawn');}),/unknown exact Uni runtime partition/u);
  const fabricated=structuredClone(plan);fabricated.groups[0].commands=[];
  assert.throws(()=>executePartition(fabricated,'node-1',()=>{throw Error('must not spawn');}),/unverified Uni runtime partition plan/u);
  assert.throws(()=>partitionEvidence(fabricated,'node-1'),/unverified Uni runtime partition plan/u);
});
for(const [label,mutate]of [
  ['missing node occurrence',p=>{p.groups[0].end--; }],
  ['duplicate node occurrence',p=>{p.groups[1].start--; }],
  ['reordered groups',p=>{p.groups.reverse();}],
  ['omitted tail group',p=>{p.groups.pop();}],
  ['forged tail count',p=>{p.toolchain.tailCount--; }],
  ['forged command digest',p=>{p.toolchain.sha256='0'.repeat(64);}],
  ['forged lock digest',p=>{p.packageLock.sha256='0'.repeat(64);}],
])test('partition metadata rejects '+label,()=>{
  const forged=structuredClone(manifest);mutate(forged);
  assert.throws(()=>sourcePlan(packageRaw,lockRaw,forged),/exact Uni runtime partition metadata differs/u);
});
test('rejects any changed actual package or lock bytes before expanding commands',()=>{
  for(const changed of [Buffer.concat([packageRaw,Buffer.from('\n')]),packageRaw.subarray(1)])
    assert.throws(()=>sourcePlan(changed,lockRaw),/actual package bytes differ/u);
  for(const changed of [Buffer.concat([lockRaw,Buffer.from('\n')]),lockRaw.subarray(1)])
    assert.throws(()=>sourcePlan(packageRaw,changed),/actual lock bytes differ/u);
});
test('locked YAML parser rejects duplicate physical job keys',()=>{
  assert.throws(()=>YAML.parse('jobs:\n  uni-core: 1\n  uni-core: 2\n'));
});
for(const [label,mutate]of [
  ['missing matrix lane',d=>{d.jobs['uni-toolchain'].strategy.matrix.partition.pop();}],
  ['duplicate matrix lane',d=>{d.jobs['uni-toolchain'].strategy.matrix.partition.push('node-1');}],
  ['reordered matrix lanes',d=>{d.jobs['uni-toolchain'].strategy.matrix.partition.reverse();}],
  ['matrix fast fail',d=>{d.jobs['uni-toolchain'].strategy['fail-fast']=true;}],
  ['larger runtime budget',d=>{d.jobs['uni-toolchain']['timeout-minutes']=21;}],
  ['larger core budget',d=>{d.jobs['uni-core']['timeout-minutes']=21;}],
  ['matrix ignored failure',d=>{d.jobs['uni-toolchain']['continue-on-error']=true;}],
  ['conditional matrix skip',d=>{d.jobs['uni-toolchain'].if='${{ false }}';}],
  ['removed current core guard',d=>{d.jobs['uni-core'].steps.find(x=>x.name==='Verify complete frontend gate partition').run=currentGuard.split(' scripts/ci-uni-runtime-partition.test.cjs')[0];}],
  ['removed current matrix guard',d=>{d.jobs['uni-toolchain'].steps.find(x=>x.name==='Verify complete frontend gate partition').run=currentGuard.split(' scripts/ci-uni-runtime-partition.test.cjs')[0];}],
  ['replaced runtime partition command',d=>{d.jobs['uni-toolchain'].steps.at(-1).run='true';}],
  ['wrong runtime partition input',d=>{d.jobs['uni-toolchain'].steps.at(-1).env.UNI_RUNTIME_PARTITION='node-1';}],
  ['removed core audit artifact',d=>{d.jobs['uni-core'].steps.splice(-2,1);}],
  ['removed shared security regression',d=>{d.jobs['uni-core'].steps.pop();}],
  ['removed actual audit command',d=>{const x=d.jobs['uni-core'].steps.find(x=>x.name==='Run type, test and build contract');x.run=x.run.replace(' && npm run test:d3-advisories','');}],
  ['removed actual build command',d=>{const x=d.jobs['uni-core'].steps.find(x=>x.name==='Run type, test and build contract');x.run=x.run.replace(' && npm run build:mp-weixin','');}],
  ['changed audit evidence scope',d=>{const x=d.jobs['uni-core'].steps.find(x=>x.name==='Preserve Uni live audit evidence even on failure');x.with.path='unreviewed';}],
  ['conditional old author skip',d=>{d.jobs['uni-authors'].if='${{ false }}';}],
  ['aggregate missing runtime result',d=>{d.jobs.uniapp.needs.splice(1,1);}],
  ['aggregate skip on dependency failure',d=>{delete d.jobs.uniapp.if;}],
  ['aggregate ignores runtime failure',d=>{d.jobs.uniapp.steps[0].run=aggregateRun.replace('test "$TOOLCHAIN_RESULT" = "success"\n','');}],
  ['unrelated protected job change',d=>{d.jobs.runtime['timeout-minutes']++;}],
])test('physical gate rejects '+label,()=>{
  const mutant=structuredClone(workflow);mutate(mutant);
  assert.throws(()=>verifyWorkflow(mutant));
});
const outcomes=['success','failure','cancelled','skipped'];
for(const core of outcomes)for(const toolchain of outcomes)for(const authors of outcomes)
  test('actual bash aggregate core='+core+' toolchain='+toolchain+' authors='+authors,()=>{
    verifyWorkflow(workflow);
    const result=spawnSync('bash',['--noprofile','--norc','-eo','pipefail','-c',workflow.jobs.uniapp.steps[0].run],{
      env:{PATH:process.env.PATH,LANG:'C',CORE_RESULT:core,TOOLCHAIN_RESULT:toolchain,AUTHORS_RESULT:authors},
      encoding:'utf8',timeout:3000,windowsHide:true,
    });
    assert.equal(result.error,undefined);
    assert.equal(result.status===0,core==='success'&&toolchain==='success'&&authors==='success');
  });
