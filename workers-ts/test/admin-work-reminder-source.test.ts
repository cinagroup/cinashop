import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { expect, it } from 'vitest';
import { beforeDailyAudit } from './helpers/workDailyAuditPredecessor';
import { readMainMergePredecessor, readCheckpointAcceptedAuthorView } from './helpers/migrationMergeSourceBinding';

it('verifies the exact pre-reminder transport before recovering both historical provider views',()=>{
  const file='workers-ts/src/services/work/EnterpriseWechatProviderClient.ts';
  const path=resolve(import.meta.dirname,'../..',file);
  const sha=(text:string)=>createHash('sha256').update(text).digest('hex');
  const physical=readFileSync(path,'utf8');
  const previous=beforeDailyAudit(file,physical);
  expect(sha(previous)).toBe('7ab6ba753b0a97c76056d556a7fdd15882442f23d07748c65502cd358c8e70dd');
  for (const bad of [previous,physical.replace('remind_groupmsg_send','send'),physical+'\n'])
    expect(()=>beforeDailyAudit(file,bad)).toThrow();
  expect(sha(readCheckpointAcceptedAuthorView(path,'utf8'))).toBe('dd45343f0ad36d1e0f54274e0131c427e5e08571efb4a3453f82c0887df9cbc7');
  expect(sha(readMainMergePredecessor(path,'utf8'))).toBe('38f86e562fd23a83b96f4e582845d5b0a2ad5f033de5680fcc7a5a6dcd9bc35f');
});
