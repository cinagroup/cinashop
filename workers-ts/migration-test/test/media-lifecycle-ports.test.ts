import {describe,it,expect,vi} from 'vitest';
import {readWelcomeMediaObservations} from '../../src/services/work/EnterpriseWechatMediaLifecyclePorts';
const holdId='5f1c15a1-ef82-4614-9ce0-1d40f188e295';
const unavailable={version:1,kind:'unavailable',holdId,corpId:'corp',eventId:12,reason:'media_uncommissioned',authorization:'HOLD',requiresTrustedTransactionVerification:true};
class Result<T> extends Array<T>{ count=1; command='SELECT'; }
function tx(result:unknown){return {execute:vi.fn(async()=>result)} as never;}
describe('strict media observation reader',()=>{
 it('accepts a postgres-js-like Result array subclass and metadata',async()=>{const r=new Result<{evidence:unknown}>();r.push({evidence:unavailable});expect(await readWelcomeMediaObservations(tx(r),holdId)).toEqual(unavailable);});
 it('never evaluates an accessor on result index',async()=>{const getter=vi.fn();const r=new Result();Object.defineProperty(r,'0',{get:getter,configurable:true});r.length=1;await expect(readWelcomeMediaObservations(tx(r),holdId)).rejects.toThrow();expect(getter).not.toHaveBeenCalled();});
 it('rejects expired observations and duplicate attachment indices',async()=>{const entry={index:0,kind:'image',sourceRef:'/x',mediaId:'abc',expiresAt:100};const observed={version:1,kind:'observed',holdId,corpId:'corp',eventId:12,authorHash:'a'.repeat(64),origin:'inline',sourceSnapshotHash:'a'.repeat(64),credentialGeneration:'g1',dbNow:100,entries:[entry],authorization:'HOLD',requiresTrustedTransactionVerification:true};await expect(readWelcomeMediaObservations(tx([{evidence:observed}]),holdId)).rejects.toThrow();observed.entries=[{...entry,expiresAt:101},{...entry,expiresAt:101}];await expect(readWelcomeMediaObservations(tx([{evidence:observed}]),holdId)).rejects.toThrow();});
 it('rejects foreign hold rather than treating it as unavailable',async()=>{await expect(readWelcomeMediaObservations(tx([{evidence:{...unavailable,holdId:'x'}}]),holdId)).rejects.toThrow();});
});
