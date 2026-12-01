import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { captureResolutionProcess } from './native-resolution-process.mjs';
const sha = x => createHash('sha256').update(x).digest('hex');
const fixture = () => { const root=mkdtempSync(join(tmpdir(),'resolution-process-')); return {
  root, stdoutPath:join(root,'out'), stderrPath:join(root,'err'), clean:()=>rmSync(root,{recursive:true,force:true}) }; };
const base = f => ({ command:process.execPath, cwd:f.root, env:process.env, stdoutPath:f.stdoutPath, stderrPath:f.stderrPath });

test('captures separate streams and their exact hashes', async () => {
 const f=fixture();try {const r=await captureResolutionProcess({...base(f),args:['-e',"process.stdout.write('out');process.stderr.write('err')"]});
  assert.equal(r.complete,true);assert.equal(r.status,0);assert.equal(r.signal,null);assert.equal(r.error,null);
  assert.deepEqual(r.stdout,{path:f.stdoutPath,bytes:3,sha256:sha('out')});assert.deepEqual(r.stderr,{path:f.stderrPath,bytes:3,sha256:sha('err')});
 } finally {f.clean();}
});
test('records nonzero exit and spawn failure without inventing completion',async()=>{
 const f=fixture(),g=fixture();try{
  const r=await captureResolutionProcess({...base(f),args:['-e','process.exit(7)']});assert.equal(r.status,7);assert.equal(r.complete,false);
  const missing=await captureResolutionProcess({...base(g),command:join(g.root,'missing-executable'),args:[]});assert.notEqual(missing.status,0);assert.equal(missing.complete,false);assert.ok(missing.error);assert.equal(missing.stdout.bytes,0);assert.equal(missing.stderr.bytes,0);
 }finally{f.clean();g.clean();}
});
test('marks output over the combined cap incomplete even when child exits before monitoring',async()=>{
 const f=fixture();try{const r=await captureResolutionProcess({...base(f),args:['-e',"process.stdout.write('0123456789');process.stderr.write('abc')"],maxOutputBytes:12});
  assert.equal(r.outputLimitExceeded,true);assert.equal(r.complete,false);assert.equal(r.stdout.bytes+r.stderr.bytes,13);
 }finally{f.clean();}
});
test('stops a still-running producer after its output exceeds the cap',async()=>{
 const f=fixture();try{const r=await captureResolutionProcess({...base(f),args:['-e',"setInterval(()=>process.stdout.write('x'.repeat(4096)),10)"],maxOutputBytes:4096,timeoutMs:5000});
  assert.equal(r.outputLimitExceeded,true);assert.equal(r.timedOut,false);assert.equal(r.complete,false);assert.notEqual(r.signal,null);assert.ok(r.stdout.bytes+r.stderr.bytes>4096);
 }finally{f.clean();}
});
test('terminates a process after timeout without declaring completion',async()=>{
 const f=fixture();try{const r=await captureResolutionProcess({...base(f),args:['-e','setInterval(()=>{},1000)'],timeoutMs:250});
  assert.equal(r.timedOut,true);assert.equal(r.complete,false);assert.notEqual(r.signal,null);
 }finally{f.clean();}
});
test('does not overwrite existing output and closes the first file if the second open fails',async()=>{
 const f=fixture();try{writeFileSync(f.stderrPath,'keep');await assert.rejects(captureResolutionProcess({...base(f),args:[]}));
  assert.equal(readFileSync(f.stderrPath,'utf8'),'keep');assert.equal(readFileSync(f.stdoutPath).length,0);
 }finally{f.clean();}
});
