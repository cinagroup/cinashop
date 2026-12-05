import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {URL as NodeURL} from 'node:url';
import {describe,expect,it} from 'vitest';
import {validatePhpUrl} from '../../src/services/work/PhpUrl';
const bytes=(s:string)=>new Uint8Array(Buffer.from(s,'hex'));
const hex=(v:Uint8Array)=>Buffer.from(v).toString('hex');
const options={phpMinor:'8.3',locale:'C',maxUrlBytes:4096} as const;
const root=new NodeURL('../oracle/',import.meta.url);
const input=JSON.parse(readFileSync(new NodeURL('php-url-oracle-input.json',root),'utf8')) as {id:string;hex:string}[];
const output=JSON.parse(readFileSync(new NodeURL('php-url-oracle-output.json',root),'utf8')) as {schema:string;runtime:Record<string,unknown>;results:Array<Record<string,unknown>>};
const provenance=JSON.parse(readFileSync(new NodeURL('php-url-oracle-provenance.json',root),'utf8')) as {
 schema:string;phpSource:{version:string;archiveSha256:string};runtime:Record<string,unknown>;caseCount:number;
 files:Record<'harness'|'input'|'output',{path:string;bytes:number;sha256:string}>;
};
describe('PHP 8.3 URL byte profile',()=>{
 it('binds the recorded profile and all oracle files to the capture metadata',()=>{
  expect(provenance.schema).toBe('php-url-oracle-provenance/v1');
  expect(provenance.phpSource).toMatchObject({version:'8.3.36',archiveSha256:'dd54693aa334c5c4d72e9aee96b082c2473750a18a6c1d105789c93a3b1692fd'});
  const paths={harness:'php-url-oracle.php',input:'php-url-oracle-input.json',output:'php-url-oracle-output.json'};
  for(const key of ['harness','input','output'] as const){const file=provenance.files[key];expect(file.path).toBe(paths[key]);
   const content=readFileSync(new NodeURL(paths[key],root));expect(content.length).toBe(file.bytes);expect(createHash('sha256').update(content).digest('hex')).toBe(file.sha256);}
  expect(output.runtime).toEqual(provenance.runtime);expect(input).toHaveLength(provenance.caseCount);expect(provenance.caseCount).toBe(114);
 });
 it('compares every native validator and parser result',()=>{
  expect(output.schema).toBe('php-url-oracle/v1');expect(output.runtime).toMatchObject({phpVersion:'8.3.36',phpVersionId:80336,phpIntSize:8,pcreVersion:'10.42 2022-12-12',pcreJit:false,backtrackLimit:'100000',recursionLimit:'1000',locale:'C',filterExtension:true});
  expect(output.results.map(({id,hex})=>({id,hex}))).toEqual(input);
  expect(new Set(input.map(x=>x.id)).size).toBe(input.length);
  for(const row of input){const result=validatePhpUrl(bytes(row.hex),options);const actual:Record<string,unknown>={id:row.id,hex:row.hex,valid:result.valid};
   if(result.valid)for(const [key,value] of Object.entries(result)){if(key!=='valid')actual[key]=typeof value==='number'?value:hex(value as Uint8Array);}
   expect(actual,row.id).toEqual(output.results.find(x=>x.id===row.id));}
 });
 it('enforces explicit byte limits and profile',()=>{
  expect(()=>validatePhpUrl(bytes('68747470'),{...options,maxUrlBytes:3})).toThrow(RangeError);
  expect(()=>validatePhpUrl(bytes(''),{...options,locale:'x' as 'C'})).toThrow(TypeError);
 });
});
