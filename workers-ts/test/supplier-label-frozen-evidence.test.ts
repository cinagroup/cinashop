import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {resolve} from 'node:path';
import {expect,it} from 'vitest';
import {adminStoreLocalFrozenEvidence,readCheckedLocalFrozenLog} from './helpers/adminStoreLocalFrozenEvidence';
import {readCheckpointAcceptedAuthorView} from './helpers/migrationMergeSourceBinding';

const sha=(bytes:Uint8Array)=>createHash('sha256').update(bytes).digest('hex');
it('requires exact identity for every relocated supplier label log',()=>{
  const proof=JSON.parse(readFileSync(resolve(import.meta.dirname,
    '../audit/supplier-product-label-runtime-source-binding-20261027.json'),'utf8')) as {
    frozen_predecessor_evidence:Record<string,string>;
  };
  expect(adminStoreLocalFrozenEvidence.members).toHaveLength(150);
  for(const {file,sha256,bytes} of adminStoreLocalFrozenEvidence.members){
    expect(proof.frozen_predecessor_evidence[file],file).toBe(sha256);
    const raw=readCheckedLocalFrozenLog(file,sha256);
    expect(raw.length,file).toBe(bytes);
    expect(sha(raw),file).toBe(sha256);
    expect(()=>readCheckedLocalFrozenLog('./'+file,sha256)).toThrow('identity differs');
    expect(()=>readCheckedLocalFrozenLog(file,'0'.repeat(64))).toThrow('identity differs');
  }
});
it('preserves the entire supplier source test as seen by the earlier App proof',()=>{
  const path=resolve(import.meta.dirname,'supplier-product-label-runtime-source-binding.test.ts');
  const previous=readCheckpointAcceptedAuthorView(path);
  expect(sha(previous)).toBe('f9834e4ec9d08b34237dc42fe546df1df7e8f3cace332cd4bb232d7eb8f11f7f');
  expect(sha(readFileSync(path))).not.toBe(sha(previous));
});
