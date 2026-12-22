'use strict';

// Physical D289 resource contract only. Strictly project the two reviewed
// Worker job changes to the exact D288 graph for the existing Uni verifier;
// never alter runtime/source semantics or historical proof inputs.
const {createHash}=require('node:crypto');
const {readFileSync}=require('node:fs');
const {resolve}=require('node:path');
const assert=require('node:assert/strict');
const sha=value=>createHash('sha256').update(value).digest('hex');
const image=bytes=>({bytes:bytes.length,sha256:sha(bytes),gitBlobSha1:createHash('sha1')
  .update('blob '+bytes.length+'\0').update(bytes).digest('hex')});
const raw=readFileSync(resolve(__dirname,'worker-compiler-budget-baseline.json'));
const BASELINE_SHA='cae2cb0b788fc836bc7347da05538dd6a03d0bc05a5bb2bd7a2e239d58a2e265';
assert.equal(sha(raw),BASELINE_SHA,'exact Worker compiler budget baseline bytes');
const parsed=JSON.parse(new TextDecoder('utf-8',{fatal:true,ignoreBOM:true}).decode(raw));
const canonical=sha(JSON.stringify(parsed));
const freeze=value=>{if(value&&typeof value==='object'){for(const child of Object.values(value))freeze(child);Object.freeze(value);}return value;};
const baseline=freeze(parsed);
const MIB=1048576;
const guardStep={name:'Verify exact compiler resource contract',run:'node --test --test-concurrency=1 scripts/worker-compiler-budget.test.mjs'};
const canonicalCommand='node scripts/worker-typecheck-budget.mjs';
const OLD_NATIVE=[
  '  // Leave time within the unchanged20-minute job for setup, fixtures and upload.',
  '  // Earlier compiler/trace/API work consumes this same15-minute script budget.',
  '  const originalDiagnosticDeadline = performance.now() + 900000;',
].join('\n');
const NEW_NATIVE=[
  '  // Leave bounded setup/upload margin within the independent 30-minute job.',
  '  // Earlier compiler/trace/API work consumes this same22-minute script budget.',
  '  const originalDiagnosticDeadline = performance.now() + 1320000;',
].join('\n');
const verifyBaseline=value=>{
  assert.equal(sha(JSON.stringify(value)),canonical,'exact Worker compiler budget metadata differs');
  assert.equal(value.schema,'worker-compiler-budget-baseline/v1');
  assert.equal(value.predecessorCommit,'db26711f8841e824ec2daed82848865ac772f38b');
  assert.equal(value.predecessorTree,'d473e34b9c66c341a454746731ecd01e03e93f51');
  assert.deepEqual(value.currentBudget,{minHeapMiB:10240,maxHeapMiB:12288,heapStepMiB:256,minReserveMiB:3072,
    reservePercent:15,canonicalTimeoutMinutes:20,nativeTimeoutMinutes:30,nativeSharedDeadlineMs:1320000,
    nativeChildTimeoutMs:120000,nativeChildHeapMiB:8192});
};
function projectCompilerJobsToD288(document,candidate=baseline){
  verifyBaseline(candidate);
  const prior=structuredClone(document),canonicalJob=prior.jobs['worker-types'],native=prior.jobs['worker-types-native-candidate'];
  assert.ok(canonicalJob&&native&&Array.isArray(canonicalJob.steps));
  assert.equal(canonicalJob.name,'Worker real-source TypeScript checks');
  assert.equal(canonicalJob['timeout-minutes'],candidate.currentBudget.canonicalTimeoutMinutes);
  const index=canonicalJob.steps.findIndex(step=>step.name==='Run both TypeScript configurations');
  assert.ok(index>0);
  assert.deepEqual(canonicalJob.steps[index-1],guardStep,'exact new physical compiler guard step');
  assert.equal(canonicalJob.steps[index].run,canonicalCommand,'exact bounded canonical execution step');
  canonicalJob.steps[index].run='npm run typecheck';
  canonicalJob.steps.splice(index-1,1);
  assert.equal(sha(JSON.stringify(canonicalJob)),candidate.originalCanonicalJobGraphSha256,
    'only the approved canonical guard and resource execution may differ');
  assert.equal(native.name,'Worker native compiler full-source diagnostic');
  assert.equal(native['timeout-minutes'],candidate.currentBudget.nativeTimeoutMinutes);
  native['timeout-minutes']=20;
  assert.equal(sha(JSON.stringify(native)),candidate.originalNativeJobGraphSha256,
    'only the independent native job budget may differ');
  return prior;
}
function verifyCurrentCompilerWorkflow(document,candidate=baseline){
  const prior=projectCompilerJobsToD288(document,candidate);
  assert.equal(sha(JSON.stringify(prior)),candidate.workflowGraphSha256,
    'every unrelated workflow, Uni lane, protected environment and permission remains exact');
}
function verifyNativeBudgetSource(source,candidate=baseline){
  verifyBaseline(candidate);
  assert.equal(typeof source,'string');
  assert.equal(source.split(NEW_NATIVE).length,2,'one exact current shared native deadline region');
  assert.ok(!source.includes(OLD_NATIVE),'old native budget cannot remain active');
  const previous=source.replace(NEW_NATIVE,OLD_NATIVE);
  assert.deepEqual(image(Buffer.from(previous,'utf8')),candidate.originalFiles['scripts/native-typecheck-candidate.mjs'],
    'all other native compiler, trace, pilot, 16 partitions and finalize/noEmit bytes remain exact');
}
const {projectReleaseDependencyPredecessor}=require('../test/helpers/releaseDependencyHistoricalInput.cjs');
function verifyOriginalInputs(files,candidate=baseline){
  verifyBaseline(candidate);
  for(const file of ['package.json','package-lock.json','tsconfig.json','tsconfig.runtime-test.json']){
    assert.ok(files[file] instanceof Uint8Array);
    let original=files[file];
    if(file==='package.json'||file==='package-lock.json'){
      // Check the complete current mysql2 successor before reconstructing D289.
      // Compiler arguments and the installed TypeScript are checked on live bytes.
      try {
        const source=new TextDecoder('utf-8',{fatal:true,ignoreBOM:true}).decode(original);
        original=Buffer.from(projectReleaseDependencyPredecessor('workers-ts/'+file,source));
      } catch (cause) {
        throw new Error('exact original compiler input differs: '+file,{cause});
      }
    }
    assert.deepEqual(image(original),candidate.originalFiles[file],'exact original compiler input differs: '+file);
  }
  const pkg=JSON.parse(new TextDecoder('utf-8',{fatal:true,ignoreBOM:true}).decode(files['package.json']));
  for(const [name,value]of Object.entries(candidate.originalScripts))assert.equal(pkg.scripts[name],value);
  assert.equal(pkg.scripts.typecheck,'npm run typecheck:unit && npm run typecheck:runtime');
  const spec=[
    {phase:'unit',script:pkg.scripts['typecheck:unit'],project:'tsconfig.json'},
    {phase:'runtime',script:pkg.scripts['typecheck:runtime'],project:'tsconfig.runtime-test.json'},
  ].map(row=>{
    const tokens=row.script.split(' ');
    assert.deepEqual(tokens,row.phase==='unit'
      ?['node','--max-old-space-size=8192','node_modules/typescript/bin/tsc','--noEmit']
      :['node','--max-old-space-size=8192','node_modules/typescript/bin/tsc','-p','tsconfig.runtime-test.json','--noEmit']);
    return {phase:row.phase,project:row.project,args:tokens.slice(1)};
  });
  return freeze(spec);
}
function positiveBytes(value){return Number.isSafeInteger(value)&&value>0;}
function nonnegativeBytes(value){return Number.isSafeInteger(value)&&value>=0;}
/** No guessed hosted RAM. The actual Linux host and effective finite memory
 * control group bounds are combined; reserve memory for the runner/native
 * overhead, and fail closed if an actual >8192 MiB budget cannot fit. */
function chooseHeap(snapshot,candidate=baseline){
  verifyBaseline(candidate);
  assert.ok(positiveBytes(snapshot.hostTotalBytes)&&positiveBytes(snapshot.osTotalBytes)
    &&nonnegativeBytes(snapshot.hostAvailableBytes)&&snapshot.hostAvailableBytes<=snapshot.hostTotalBytes);
  assert.ok(Array.isArray(snapshot.finiteCgroupLimits)&&snapshot.finiteCgroupLimits.every(x=>
    positiveBytes(x.limitBytes)&&nonnegativeBytes(x.usedBytes)));
  let effectiveTotalBytes=Math.min(snapshot.hostTotalBytes,snapshot.osTotalBytes);
  let effectiveAvailableBytes=Math.min(snapshot.hostAvailableBytes,effectiveTotalBytes);
  for(const x of snapshot.finiteCgroupLimits){
    effectiveTotalBytes=Math.min(effectiveTotalBytes,x.limitBytes);
    effectiveAvailableBytes=Math.min(effectiveAvailableBytes,Math.max(0,x.limitBytes-x.usedBytes));
  }
  effectiveAvailableBytes=Math.min(effectiveAvailableBytes,effectiveTotalBytes);
  const b=candidate.currentBudget,reserveMiB=Math.max(b.minReserveMiB,Math.ceil(effectiveTotalBytes*b.reservePercent/100/MIB));
  const affordableMiB=Math.max(0,Math.floor((effectiveAvailableBytes-reserveMiB*MIB)/MIB/b.heapStepMiB)*b.heapStepMiB);
  const chosenHeapMiB=Math.min(b.maxHeapMiB,affordableMiB),sufficient=chosenHeapMiB>=b.minHeapMiB;
  assert.ok(!sufficient||chosenHeapMiB*MIB+reserveMiB*MIB<=effectiveAvailableBytes);
  return freeze({hostTotalBytes:snapshot.hostTotalBytes,hostAvailableBytes:snapshot.hostAvailableBytes,
    osTotalBytes:snapshot.osTotalBytes,finiteCgroupLimits:snapshot.finiteCgroupLimits.map(x=>({...x})),
    effectiveTotalBytes,effectiveAvailableBytes,reserveMiB,chosenHeapMiB:sufficient?chosenHeapMiB:null,
    minHeapMiB:b.minHeapMiB,maxHeapMiB:b.maxHeapMiB,sufficient});
}
function compilerArgs(spec,heapMiB,candidate=baseline){
  verifyBaseline(candidate);
  assert.ok(Number.isSafeInteger(heapMiB)&&heapMiB>=candidate.currentBudget.minHeapMiB
    &&heapMiB<=candidate.currentBudget.maxHeapMiB&&heapMiB%candidate.currentBudget.heapStepMiB===0);
  const exact=spec.phase==='unit'
    ?{project:'tsconfig.json',args:['--max-old-space-size=8192','node_modules/typescript/bin/tsc','--noEmit']}
    :spec.phase==='runtime'
      ?{project:'tsconfig.runtime-test.json',args:['--max-old-space-size=8192','node_modules/typescript/bin/tsc','-p','tsconfig.runtime-test.json','--noEmit']}:null;
  assert.ok(exact&&spec.project===exact.project);
  assert.deepEqual(spec.args,exact.args,'complete original canonical compiler argv differs');
  return ['--max-old-space-size='+heapMiB,...exact.args.slice(1)];
}
module.exports={BASELINE_SHA,baseline,guardStep:freeze(guardStep),canonicalCommand,projectCompilerJobsToD288,
  verifyCurrentCompilerWorkflow,verifyNativeBudgetSource,verifyOriginalInputs,chooseHeap,compilerArgs};
