import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {resolve} from 'node:path';
import {expect,it} from 'vitest';
import {readCheckpointAcceptedAuthorView} from './helpers/migrationMergeSourceBinding';
import {readStaffPredecessor} from './helpers/wechatAppAuthorSourceBinding';
import {reverseAdminStoreCheckpointSource} from './helpers/adminStoreCheckpointSourceBinding';

it.each([
  ['workers-ts/src/services/admin/AdminStoreAuthorService.ts','1f53a07b5e98744b570205aa22e13cb04f1800c57c69f95571e6c625662b0edc'],
  ['workers-ts/test/admin-store-author-http.test.ts','a9930c2daf6d30ff415a14c583ff7c8166c7d816e548c6e64db96b0128fd64b5'],
])('restores the complete store directory input only from its exact successor %s',(file,expected)=>{
  const path=resolve(import.meta.dirname,'../..',file);
  const physical=readFileSync(path,'utf8');
  expect(readCheckpointAcceptedAuthorView(path,'utf8')).toBe(physical);
  const previous=reverseAdminStoreCheckpointSource(file,physical);
  expect(createHash('sha256').update(previous).digest('hex')).toBe(expected);
  expect(readStaffPredecessor(path)).toEqual(Buffer.from(previous));
  expect(readStaffPredecessor(path,'utf8')).toBe(previous);
  for(const invalid of [previous,physical.slice(1),physical+'\ud800',physical+'\n']){
    expect(()=>reverseAdminStoreCheckpointSource(file,invalid)).toThrow('complete current source differs');
  }
  expect(()=>readStaffPredecessor(path,'ascii')).toThrow();
  expect(readFileSync(path,'utf8')).toBe(physical);
});
