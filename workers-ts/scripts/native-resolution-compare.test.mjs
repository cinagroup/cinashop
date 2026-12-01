import test from 'node:test';
import assert from 'node:assert/strict';
import { parseResolutionTrace as parse, parseResolutionTraceLines as parseLines, compareResolutionTraces as compare } from './native-resolution-compare.mjs';

const opts = { captureComplete:true, repoRoot:'/repo', compilerLibRoot:'/compiler/lib',
  rootFiles:['/repo/src/main.ts'], ambientFiles:['/repo/node_modules/@types/a/index.d.ts'],
  ambientOrigins:['/repo/__inferred type names__.ts','/tmp/candidate/__inferred type names__.ts'],
  ambientRequestMap:{a:'a','/repo/node_modules/@types/a/index.d.ts':'a'} };
const moduleBlock = (from='/repo/src/main.ts', target='/repo/src/value.ts') => [
  `======== Resolving module './value' from '${from}'. ========`,
  "Explicitly specified module resolution kind: 'Bundler'.",
  "Resolving in CJS mode with conditions 'import', 'types'.",
  `File '${target}' exists - use it as a name resolution result.`,
  `======== Module name './value' was successfully resolved to '${target}'. ========`,
];
const typeBlock = (name='a',origin='/repo/__inferred type names__.ts',target='/repo/node_modules/@types/a/index.d.ts') => [
  `======== Resolving type reference directive '${name}', containing file '${origin}', root directory '/repo/node_modules/@types'. ========`,
  "Resolving with primary search path '/repo/node_modules/@types'.",
  `======== Type reference directive '${name}' was successfully resolved to '${target}', primary: true. ========`,
];
const output = (lines, files=['/compiler/lib/lib.es2022.d.ts','/repo/src/main.ts','/repo/src/value.ts','/repo/node_modules/@types/a/index.d.ts']) => [...lines,...files].join('\n')+'\n';
const basic = output([...moduleBlock(),...typeBlock()]);

test('normalizes only verified explicit ambient origins while preserving module identity and compiler libraries',()=>{
  const a=parse(basic,opts);
  const b=parse(output([...moduleBlock(),...typeBlock('/repo/node_modules/@types/a/index.d.ts','/tmp/candidate/__inferred type names__.ts')]),opts);
  const result=compare(a,b);assert.equal(result.projectEqual,true);assert.equal(result.equal,true);
  assert.deepEqual(result.mismatches.projectEdges,{leftOnly:[],rightOnly:[]});
  assert.equal(a.edges.find(x=>x.kind==='module').mode,'CJS');
  assert.equal(a.edges.find(x=>x.kind==='type').from,'@explicit-types');
  assert.equal(a.files.find(x=>x.path.startsWith('/compiler/')).category,'compiler-library');
});
test('accepts the observed TS5 cached package lookup between completed blocks',()=>{
  const cached="File '/repo/node_modules/fixture-pkg/package.json' exists according to earlier cached lookups.";
  const captured=output([...moduleBlock(),cached,...typeBlock()]);
  assert.equal(compare(parse(captured,opts),parse(basic,opts)).projectEqual,true);
});
test('unknown lines report their line number and a bounded sample without accepting them',()=>{
  const unfamiliar='Unrecognized diagnostic '+ 'x'.repeat(300);
  const captured=output([unfamiliar,...moduleBlock(),...typeBlock()]);
  assert.throws(()=>parse(captured,opts),e=>e.message.startsWith('resolution trace: unknown trace line 1: Unrecognized diagnostic ') && e.message.length<220);
});
test('reports changed target, package identity, unresolved, extra project file and library difference',()=>{
  const from=parse(basic,opts), to=parse(output([
    ...moduleBlock('/repo/src/main.ts','/repo/src/other.ts').slice(0,-1),
    "======== Module name './value' was successfully resolved to '/repo/src/other.ts' with Package ID 'x/index.d.ts@1.0.0'. ========",
    "======== Resolving module 'missing' from '/repo/src/main.ts'. ========",
    "======== Module name 'missing' was not resolved. ========",...typeBlock(),
  ],['/compiler/lib/lib.es2023.d.ts','/repo/src/main.ts','/repo/src/other.ts','/repo/node_modules/@types/a/index.d.ts']),opts);
  const r=compare(from,to);assert.equal(r.projectEqual,false);assert.ok(r.mismatches.projectEdges.leftOnly.length);assert.ok(r.mismatches.projectEdges.rightOnly.length);assert.ok(r.mismatches.projectFiles.leftOnly.length);assert.deepEqual(r.mismatches.libraryFiles,{leftOnly:['lib.es2022.d.ts'],rightOnly:['lib.es2023.d.ts']});
});
test('cached same-directory module inherits prior verified mode without losing source edge',()=>{
 const cached=["======== Resolving module './value' from '/repo/src/other.ts'. ========","Resolution for module './value' was found in cache from location '/repo/src'.","======== Module name './value' was successfully resolved to '/repo/src/value.ts'. ========"];
 const a=parse(output([...moduleBlock(),...cached,...typeBlock()]),opts);const edge=a.edges.find(x=>x.from==='/repo/src/other.ts');assert.equal(edge.mode,'CJS');assert.equal(edge.resolved,'/repo/src/value.ts');
 assert.throws(()=>parse(output([...cached,...typeBlock()]),opts),/ambiguous cached resolution/);
});
test('rejects incomplete boundaries, unknown lines, omitted roots, ambient and incomplete capture',()=>{
 assert.throws(()=>parse(basic,{...opts,captureComplete:false}),/incomplete capture/);
 assert.throws(()=>parse(basic.slice(0,-1),opts),/incomplete capture/);
 assert.throws(()=>parse(output([...moduleBlock().slice(0,-1),...typeBlock()]),opts),/nested/);
 assert.throws(()=>parse(basic.replace("Explicitly specified module resolution kind: 'Bundler'.","Unexpected important trace."),opts),/unknown trace line/);
 assert.throws(()=>parse(basic.replace('/repo/src/main.ts\n','/repo/src/absent.ts\n'),opts),/incomplete/);
 assert.throws(()=>parse(basic.replace("directive 'a', containing", "directive 'b', containing").replace("directive 'a' was", "directive 'b' was"),opts),/unverified inferred ambient/);
});
test('rejects duplicate key with conflicting result and malformed trace boundary',()=>{
 const altered=moduleBlock().map(x=>x.replaceAll('/repo/src/value.ts','/repo/src/different.ts'));
 assert.throws(()=>parse(output([...moduleBlock(),...altered,...typeBlock()]),opts),/conflicting resolution/);
 assert.throws(()=>parse(basic.replace("======== Module name './value' was successfully", "======== Module name 'wrong' was successfully"),opts),/unmatched/);
});
test('separately exposes compiler library lookup even when project edges match',()=>{
 const lib=["======== Resolving module '@typescript/lib-es2022' from '/repo/__lib_node_modules_lookup_lib.es2022.d.ts__.ts'. ========","======== Module name '@typescript/lib-es2022' was not resolved. ========"];
 const left=parse(output([...moduleBlock(),...typeBlock(),...lib]),opts),right=parse(basic,opts),r=compare(left,right);
 assert.equal(r.projectEqual,true);assert.equal(r.equal,false);assert.equal(r.mismatches.libraryEdges.leftOnly.length,1);assert.equal(r.mismatches.libraryEdges.leftOnly[0].resolved,null);
});
test('treats package identity and conditional resolution mode as project differences',()=>{
 const base=output([...moduleBlock(),...typeBlock()]);
 const pkg=base.replace("was successfully resolved to '/repo/src/value.ts'.", "was successfully resolved to '/repo/src/value.ts' with Package ID 'p/index.d.ts@1.0.0'.");
 const esm=base.replace('Resolving in CJS mode', 'Resolving in ESM mode');
 assert.equal(compare(parse(base,opts),parse(pkg,opts)).projectEqual,false);
 assert.equal(compare(parse(base,opts),parse(esm,opts)).projectEqual,false);
});

test('retains the observed primary flag when explicit ambient files match',()=>{
 const original=parse(basic,opts);
 const projected=parse(basic.replace('primary: true.', 'primary: false.'),opts);
 assert.equal(original.edges.find(e=>e.kind==='type').primary,true);
 assert.equal(projected.edges.find(e=>e.kind==='type').primary,false);
 assert.equal(compare(original,projected).projectEqual,false);
});
test('iterable parsing agrees with text parsing and rejects malformed input lines',()=>{
 function* lines(){for(const line of basic.slice(0,-1).split('\n'))yield line;}
 assert.deepEqual(parseLines(lines(),opts),parse(basic,opts));
 assert.throws(()=>parseLines(['valid\ninvalid'],opts),/invalid line/);
 assert.throws(()=>parseLines(lines(),{...opts,captureComplete:false}),/incomplete capture/);
});
test('retains standalone locally declared ambient-module observations without inventing an importer',()=>{
 const event="Module 'node:assert' was resolved as locally declared ambient module in file '/repo/node_modules/@types/a/index.d.ts'.";
 const a=parse(output([...moduleBlock(),event,...typeBlock()]),opts), b=parse(basic,opts);
 assert.deepEqual(a.ambientModules,[{request:'node:assert',resolved:'/repo/node_modules/@types/a/index.d.ts'}]);
 assert.equal(compare(a,b).projectEqual,false);assert.equal(compare(a,b).mismatches.ambientModules.leftOnly.length,1);
});
test('recognizes observed package explanation and type-reference cache without dropping results',()=>{
 const extra=["'package.json' has a 'peerDependencies' field.","Failed to find peerDependency '@aws-sdk/client-rds-data'.","Found peerDependency 'node' with '1.0' version.","Saw non-matching condition 'import'.","'package.json' has a 'typesVersions' field with version-specific path mappings.","'package.json' has a 'typesVersions' entry '>=4.1' that matches compiler version '5.9.3', looking for a pattern to match module name 'lib/index.d.ts'.","'package.json' does not have a 'typesVersions' entry that matches version '5.9'."];
 const type=["======== Resolving type reference directive 'node', containing file '/repo/src/main.ts'. ========","Resolution for type reference directive 'node' was found in cache from location '/repo/node_modules'.","======== Type reference directive 'node' was successfully resolved to '/repo/node_modules/@types/a/index.d.ts' with Package ID 'node/index.d.ts@1.0.0', primary: false. ========"];
 const observed=parse(output([...moduleBlock().slice(0,-1),...extra,moduleBlock().at(-1),...typeBlock(),...type]),opts);
 assert.equal(observed.edges.find(e=>e.kind==='type'&&e.request==='node').packageId,'node/index.d.ts@1.0.0');
});
test('uses explicit cached-block mode but refuses to guess between multiple prior modes',()=>{
 const cached=["======== Resolving module './value' from '/repo/src/third.ts'. ========","Resolution for module './value' was found in cache from location '/repo/src'.","======== Module name './value' was successfully resolved to '/repo/src/value.ts'. ========"];
 const esm=moduleBlock('/repo/src/other.ts').map(x=>x.replace('Resolving in CJS mode','Resolving in ESM mode'));
 assert.throws(()=>parse(output([...moduleBlock(),...esm,...cached,...typeBlock()]),opts),/2 mode candidates/);
 const explicit=[cached[0],"Resolving in CJS mode with conditions 'require', 'types'.",cached[1],cached[2]];
 assert.equal(parse(output([...explicit,...typeBlock()]),opts).edges.find(e=>e.kind==='module').conditions,"'require', 'types'");
});
