import { createHash } from 'node:crypto';
import { projectReleaseDependencyPredecessor } from './helpers/releaseHistoricalInput';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  beforeShelfScheduleTest, isCityAreaManifestCheckpointTest, projectCityAreaManifestCheckpointTestPredecessor,
} from './helpers/cityAreaManifestCheckpointTestPredecessor';
import { projectCityAreaMergeTestHistoricalInput } from './helpers/cityAreaMergeTestHistoricalInput';
import {
  readCheckpointAcceptedAuthorView, readCheckpointMergePredecessor, readMainMergePredecessor,
} from './helpers/migrationMergeSourceBinding';
import {
  readMembershipContinuityHistoricalFile, readRechargeNoticePredecessorFile, readRechargeRefundPredecessorFile,
} from './helpers/rechargeRefundSourceContinuity';
import { readUniCiHistoricalWorkflow } from './helpers/uniCiWorkflowSourceBinding';

const root = resolve(import.meta.dirname, '../..');
const raw = readFileSync(resolve(root, 'workers-ts/audit/wechat-app-author-source-binding-20261028.json'));
const sha = (data: Uint8Array | string) => createHash('sha256').update(data).digest('hex');
const catalog = JSON.parse(new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(raw)) as {
  observed_unchanged: Record<string, string>;
};
const observed = Object.entries(catalog.observed_unchanged);

describe('city manifest versions in historical checkpoint readers', () => {
  it('uses the unmodified App source catalog', () => {
    expect(sha(raw)).toBe('2b7be99b30a9e637f93656e89cea53e7fde7c36c9c19dd626ec5b4259a323c8d');
    expect(observed).toHaveLength(5992);
  });

  it.each([4633, 5256, 5371, 5878, 5882, 5883, 5888])('restores member %i before the merge inverse', index => {
    const [file, expected] = observed[index];
    const path = resolve(root, file);
    const physical = readFileSync(path, 'utf8');
    expect(isCityAreaManifestCheckpointTest(file)).toBe(true);
    expect(isCityAreaManifestCheckpointTest(file + '.other')).toBe(false);
    const input = projectCityAreaManifestCheckpointTestPredecessor(file, physical);
    expect(input).not.toBe(physical);
    const current = index === 4633 ? projectReleaseDependencyPredecessor(file, physical) : beforeShelfScheduleTest(file, physical);
    if (index === 4633) {
      expect(file).toBe('workers-ts/test/enterprise-wechat-migration.test.ts');
      expect(sha(current)).toBe('4dbbf226f0b5c35d401909a19af3adf66093acfb098c6486ded02b2005058317');
      expect(() => projectCityAreaManifestCheckpointTestPredecessor(file,current)).toThrow('complete current source differs');
    } else if(index===5256){
      expect(sha(current)).toBe('00925c08f54d207b0dff27d5f767a9afd189d0cc50cf75034f0c8bc95695f749');
      expect(current).not.toBe(physical);
      expect(()=>beforeShelfScheduleTest(file,current)).toThrow('complete current source differs');
    }else expect(current).toBe(physical);
    expect(input).toBe(current.replace('2026-08-11.58', '2026-08-11.57'));
    for (const reader of [readMembershipContinuityHistoricalFile, readUniCiHistoricalWorkflow, readMainMergePredecessor]) {
      expect(reader(path, 'utf8')).toBe(input);
      expect(reader(path)).toEqual(Buffer.from(input));
    }
    for (const reader of [readCheckpointMergePredecessor, readCheckpointAcceptedAuthorView]) {
      expect(sha(reader(path, 'utf8'))).toBe(expected);
      expect(sha(reader(path))).toBe(expected);
    }
    expect(readRechargeNoticePredecessorFile(path, 'utf8')).toBe(physical);
    expect(readRechargeRefundPredecessorFile(path, 'utf8')).toBe(physical);
    expect(readFileSync(path, 'utf8')).toBe(physical);
    for (const invalid of [input, physical.slice(1), physical.replace('2026-08-11.58', '2026-08-11.59')]) {
      expect(() => projectCityAreaManifestCheckpointTestPredecessor(file, invalid)).toThrow('complete current source differs');
    }
  });

  it('keeps the earlier merge test proof and rejects earlier or corrupted input', () => {
    const file = 'workers-ts/test/migration-merge-source-binding.test.ts';
    const physical = readFileSync(resolve(root, file), 'utf8');
    const prior = projectCityAreaMergeTestHistoricalInput(file, physical);
    expect(sha(prior)).toBe('5bbf352e0b19d8489ed9f1dd407ba64423ad2e4f522fed15874b165e2110071d');
    expect(projectCityAreaMergeTestHistoricalInput(file + '.other', physical)).toBe(physical);
    for (const invalid of [prior, physical + '\n', physical.slice(1)]) {
      expect(() => projectCityAreaMergeTestHistoricalInput(file, invalid)).toThrow('complete current source differs');
    }
  });
});
