import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {resolve} from 'node:path';
import {describe, expect, it} from 'vitest';
import {readCheckpointAcceptedAuthorView} from './helpers/migrationMergeSourceBinding';
import {isAdminStoreCheckpointHistoricalSource, reverseAdminStoreCheckpointSource} from './helpers/adminStoreCheckpointSourceBinding';
import {readBargainRecordsPredecessor, readSupplierProductLabelRuntimePredecessor} from './helpers/wechatAppAuthorSourceBinding';

const file='workers-ts/src/migrations/checkoutPricingLock.ts';
const path=resolve(import.meta.dirname,'../..',file);
const sha=(input:string|Uint8Array)=>createHash('sha256').update(input).digest('hex');

describe('supplier label pricing audit checkpoint',()=>{
  it('keeps native, merged, author and pre-label sources distinct',()=>{
    const native=readFileSync(path);
    const checkpoint=readCheckpointAcceptedAuthorView(path,'utf8');
    const author=reverseAdminStoreCheckpointSource(file,checkpoint);
    expect(sha(checkpoint)).toBe('09fc1d2d06075a74f153010bacc3abebd972d044f678c22f1e63d619cde430e3');
    expect(sha(author)).toBe('1093c07986e57746a488b80577d50a0a5bcbd3af6dbfb6cdb42b5875373c93fb');
    expect(sha(native)).not.toBe(sha(checkpoint));
    expect(readBargainRecordsPredecessor(path,'utf8')).toBe(author);
    expect(readBargainRecordsPredecessor(path)).toEqual(Buffer.from(author));
    expect(sha(readSupplierProductLabelRuntimePredecessor(path))).toBe('ce6c25002dcb7009110371ce503292bed4c95c42d61aa256b54514f9fa727c00');
    expect(readFileSync(path)).toEqual(native);
  });
  it('rejects drift in each removed span, replay, aliases and incompatible encodings',()=>{
    const checkpoint=readCheckpointAcceptedAuthorView(path,'utf8');
    for(const offset of [0,619,4893,6042,6427,11497]){
      const bytes=Buffer.from(checkpoint);
      bytes[offset]^=1;
      expect(()=>reverseAdminStoreCheckpointSource(file,bytes.toString())).toThrow('complete checkpoint source differs');
    }
    for(const invalid of [readFileSync(path,'utf8'),readBargainRecordsPredecessor(path,'utf8'),checkpoint+'\ud800']){
      expect(()=>reverseAdminStoreCheckpointSource(file,invalid)).toThrow('complete checkpoint source differs');
    }
    expect(isAdminStoreCheckpointHistoricalSource('./'+file)).toBe(false);
    expect(()=>reverseAdminStoreCheckpointSource('./'+file,checkpoint)).toThrow('source absent');
    expect(()=>readBargainRecordsPredecessor(path,'ascii')).toThrow();
  });
});
