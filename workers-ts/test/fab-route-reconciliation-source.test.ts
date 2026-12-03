import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {resolve} from 'node:path';
import {describe,expect,it} from 'vitest';
import {projectFabRouteHistoricalInput} from './helpers/providerHistoricalInputs';
import {readMainMergePredecessor} from './helpers/migrationMergeSourceBinding';
const root=resolve(import.meta.dirname,'../..');
const sha=(value:string)=>createHash('sha256').update(value).digest('hex');
describe('exact server navigation reconciliation predecessor',()=>{
  it('reads the accepted unchanged main server source through the reviewed inverse only',()=>{
    const file='workers-ts/src/services/content/FabRouteRegistry.ts';
    const source=readFileSync(resolve(root,file),'utf8'),old=projectFabRouteHistoricalInput(file,source);
    expect(sha(old)).toBe('f1f462e1767ec99a0b5febc70e7578d418fea7f3253910303fc50789ce1b251e');
    expect(readMainMergePredecessor(resolve(root,file),'utf8')).toBe(old);
    expect(sha(source)).not.toBe(sha(old));
    for(const changed of [old,source+'\n',source.slice(1)])expect(()=>projectFabRouteHistoricalInput(file,changed)).toThrow('complete current source differs');
    expect(projectFabRouteHistoricalInput('./'+file,source)).toBe(source);
  });
});
