import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { appendFileSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { captureResolutionProcess, readResolutionLines } from './native-resolution-process.mjs';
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

test('streams complete LF lines, preserving CR, empty lines and UTF-8 split across chunks',()=>{
 const f=fixture();try{
  const body=Buffer.from('x'.repeat(65535)+'€\r\n\nlast\n');writeFileSync(f.stdoutPath,body);
  const lines=[...readResolutionLines(f.stdoutPath,{expectedBytes:body.length,expectedSha256:sha(body),maxLineBytes:65540})];
  assert.deepEqual(lines,['x'.repeat(65535)+'€\r','','last']);
 }finally{f.clean();}
});
test('rejects byte, line and count limits, incomplete EOF, invalid UTF-8 and hash mismatch',()=>{
 const f=fixture();try{
  const body=Buffer.from('abc\ndef\n');writeFileSync(f.stdoutPath,body);
  const opts={expectedBytes:body.length,expectedSha256:sha(body)};
  assert.throws(()=>[...readResolutionLines(f.stdoutPath,{...opts,maxBytes:7})],/size differs/);
  assert.throws(()=>[...readResolutionLines(f.stdoutPath,{...opts,maxLineBytes:2})],/line limit/);
  assert.throws(()=>[...readResolutionLines(f.stdoutPath,{...opts,maxLines:1})],/line limit/);
  assert.throws(()=>[...readResolutionLines(f.stdoutPath,{...opts,expectedSha256:'0'.repeat(64)})],/hash differs/);
  const tail=Buffer.from('abc');writeFileSync(f.stdoutPath,tail);
  assert.throws(()=>[...readResolutionLines(f.stdoutPath,{expectedBytes:tail.length,expectedSha256:sha(tail)})],/incomplete EOF/);
  const invalid=Buffer.from([0x61,0xff,0x0a]);writeFileSync(f.stdoutPath,invalid);
  assert.throws(()=>[...readResolutionLines(f.stdoutPath,{expectedBytes:invalid.length,expectedSha256:sha(invalid)})],TypeError);
 }finally{f.clean();}
});
test('rejects symbolic-link input and preserves BOM for the caller to validate',()=>{
 const f=fixture();try{
  const body=Buffer.from([0xef,0xbb,0xbf,0x78,0x0a]);writeFileSync(f.stdoutPath,body);symlinkSync(f.stdoutPath,f.stderrPath);
  const opts={expectedBytes:body.length,expectedSha256:sha(body)};
  assert.throws(()=>[...readResolutionLines(f.stderrPath,opts)],/regular file/);
  assert.deepEqual([...readResolutionLines(f.stdoutPath,opts)],['\ufeffx']);
 }finally{f.clean();}
});
test('rejects a file that grows while its lines are being consumed',()=>{
 const f=fixture();try{
  const body=Buffer.from('first\n');writeFileSync(f.stdoutPath,body);
  const iter=readResolutionLines(f.stdoutPath,{expectedBytes:body.length,expectedSha256:sha(body)});
  assert.deepEqual(iter.next(),{value:'first',done:false});
  appendFileSync(f.stdoutPath,'later\n');
  assert.throws(()=>[...iter],/byte limit|changed/);
 }finally{f.clean();}
});
