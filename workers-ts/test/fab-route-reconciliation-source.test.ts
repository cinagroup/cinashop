import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {resolve} from 'node:path';
import {describe,expect,it} from 'vitest';
import {projectFabRouteHistoricalInput,projectIntegralCouponWorkHistoricalInput} from './helpers/providerHistoricalInputs';
import {readMainMergePredecessor} from './helpers/migrationMergeSourceBinding';
import {projectInviteDashboardHistoricalInput} from './helpers/inviteDashboardHistoricalInput';
const root=resolve(import.meta.dirname,'../..');
const sha=(value:string)=>createHash('sha256').update(value).digest('hex');
describe('exact server navigation reconciliation predecessor',()=>{
  it('reads the accepted unchanged main server source through the reviewed inverse only',()=>{
    const file='workers-ts/src/services/content/FabRouteRegistry.ts';
    const physical=readFileSync(resolve(root,file),'utf8');
    const current=projectInviteDashboardHistoricalInput(file,physical);
    const source=projectIntegralCouponWorkHistoricalInput(file,current);
    expect(sha(source)).toBe('b25e932ff7d81f9c224bf44c59dc93e7f6260bb93f778028b26dd7364a7b557c');
    for (const changed of [source,current+'\n',current.slice(1)]) {
      expect(()=>projectIntegralCouponWorkHistoricalInput(file,changed)).toThrow('complete current source differs');
    }
    const old=projectFabRouteHistoricalInput(file,source);
    expect(sha(old)).toBe('f1f462e1767ec99a0b5febc70e7578d418fea7f3253910303fc50789ce1b251e');
    expect(readMainMergePredecessor(resolve(root,file),'utf8')).toBe(old);
    expect(sha(source)).not.toBe(sha(old));
    for(const changed of [old,source+'\n',source.slice(1)])expect(()=>projectFabRouteHistoricalInput(file,changed)).toThrow('complete current source differs');
    expect(projectFabRouteHistoricalInput('./'+file,source)).toBe(source);
  });
});
