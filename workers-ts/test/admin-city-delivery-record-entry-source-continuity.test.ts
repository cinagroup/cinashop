/** Exact current D316 city-record route and test inputs for dated history only. */
import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {createRequire} from 'node:module';
import {resolve} from 'node:path';
import {describe,expect,it} from 'vitest';

const require=createRequire(import.meta.url);
const {projectAdminCityDeliveryRecordEntryPredecessor:project}=require('./helpers/adminCityDeliveryRecordEntryHistoricalInput.cjs') as {
 projectAdminCityDeliveryRecordEntryPredecessor(file:string,source:string):string;
};
const {projectLegacyBrowserEntryHistoricalInput:existingChain,projectD313LegacyBrowserEntryHistoricalInput:d313Leaf}=require('./helpers/legacyBrowserEntryHistoricalInput.cjs') as {
 projectLegacyBrowserEntryHistoricalInput(file:string,source:string):string;
 projectD313LegacyBrowserEntryHistoricalInput(file:string,source:string):string;
};
const root=resolve(import.meta.dirname,'../..');
const native=(file:string)=>readFileSync(resolve(root,file));
const sha=(bytes:Uint8Array)=>createHash('sha256').update(bytes).digest('hex');
const decode=(bytes:Uint8Array)=>new TextDecoder('utf-8',{fatal:true,ignoreBOM:true}).decode(bytes);
const image=(bytes:Uint8Array)=>({bytes:bytes.byteLength,sha256:sha(bytes),gitBlobSha1:createHash('sha1').update('blob '+bytes.byteLength+'\0').update(bytes).digest('hex')});
type Image=ReturnType<typeof image>;
const fixture='workers-ts/test/fixtures/admin-city-delivery-record-entry-predecessor-20261211.json';
const raw=native(fixture);
const proof=JSON.parse(decode(raw)) as {schema:string;predecessorCommit:string;predecessorTree:string;sources:Array<{file:string;current:Image;predecessor:Image;inverseEdits:Array<{offset:number;afterBase64:string;beforeBase64:string}>}>};
const files=[
 'view/admin-ts/scripts/read-only-report-entry-runtime.test.cjs',
 'view/admin-ts/src/router/index.ts',
] as const;

describe('D316 exact Admin city-delivery record entry historical input',()=>{
 it('pins only the two documented frontend source successors and keeps both older fixtures immutable',()=>{
  expect(sha(raw)).toBe('a46f02b6c58842f917b229b0846641ffa0b19dd881a804254ad6c9d578a502a0');
  expect([proof.schema,proof.predecessorCommit,proof.predecessorTree]).toEqual([
   'admin-city-delivery-record-entry-predecessor/v1','caec8181d96be2fab6e55874ce5697ab80f354e6','499b399e2d34022a2661167c8ad197c75b6bf9db']);
  expect(proof.sources.map(row=>[row.file,row.inverseEdits.length])).toEqual([[files[0],1],[files[1],2]]);
  expect(sha(native('workers-ts/test/fixtures/legacy-browser-entry-predecessors-20261210.json'))).toBe('8c31081e5a4d3a9f48f9e93254b3c94546d68fcf9b9ae45ad9bfad05f66d3cdc');
  expect(sha(native('workers-ts/test/fixtures/admzip-provider-identity-predecessor-20261211.json'))).toBe('68db925752f7baff68975593f20e74e0839a0af221e716cbfeee986c1728972a');
  const page='view/admin-ts/src/pages/setting/CityDeliveryRecords.vue';
  const current=decode(native(page));
  const prior=project(page,current);
  expect(image(Buffer.from(prior))).toEqual({bytes:29420,sha256:'a668bbfe75e2c497bb2e9f5397c8c7b518214daf9342b99cbf75c9f704910dc5',
   gitBlobSha1:'3c3001ee38ca34d03da18fedf6d61fdb94e0f5a9'});
  expect(proof.sources.some(row=>row.file===page)).toBe(false);
  for(const invalid of ['no source projection',prior,current+' '])
   expect(()=>project(page,invalid)).toThrow('complete current source differs');
  expect(project('./'+page,'no source projection')).toBe('no source projection');
  expect(project('./'+files[1],'no source projection')).toBe('no source projection');
 });
 it.each(proof.sources)('restores exact D314 bytes for $file and keeps the D313 leaf strict',row=>{
  const bytes=native(row.file),current=decode(bytes);
  const previous=project(row.file,current);
  expect(image(bytes)).toEqual(row.current);
  expect(image(Buffer.from(previous,'utf8'))).toEqual(row.predecessor);
  expect(previous).not.toBe(current);
  expect(existingChain(row.file,current)).toBe(d313Leaf(row.file,previous));
  expect(()=>d313Leaf(row.file,current)).toThrow('complete current source differs');
  for(const input of [previous,' '+current,current+'\n',current.slice(1),current+'\ud800'])
   expect(()=>project(row.file,input)).toThrow('City delivery record entry complete current source differs');
  expect(native(row.file)).toEqual(bytes);
 });
 it('keeps the full D314 mandatory report test byte prefix and the prior route registrations',()=>{
  const oldTest=project(files[0],decode(native(files[0])));
  const newTest=decode(native(files[0]));
  expect(newTest.startsWith(oldTest)).toBe(true);
  expect(newTest.slice(oldTest.length)).toContain('city-delivery record cold browser delimiter loss');
  const oldRouter=project(files[1],decode(native(files[1])));
  const newRouter=decode(native(files[1]));
  expect(oldRouter).not.toContain('path: "/admin/setting/city/delivery/record"');
  expect(newRouter.match(/path: "\/admin\/setting\/city\/delivery\/record"/gu)).toHaveLength(1);
  expect(newRouter).toContain('redirect: legacyReadOnlyReportEntry("/setting/city-delivery-records")');
 });
});
