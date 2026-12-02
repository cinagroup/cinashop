import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { projectAdminAuthorInput } from './helpers/providerHistoricalInputs';
import {
  ensureSourceBinding, parameterSourceBinding, ruleSourceBinding, unitSourceBinding,
  readEnsurePredecessor, readHotwordPredecessor, readParameterPredecessor, readRulePredecessor,
} from './helpers/wechatAppAuthorSourceBinding';

const root = resolve(import.meta.dirname, '../..');
const files = [
  'workers-ts/src/services/product/ProductAssociationService.ts',
  'workers-ts/src/services/supplier/SupplierProductManagementService.ts',
];
const authors = [
  { name: 'unit', proof: unitSourceBinding, read: readEnsurePredecessor },
  { name: 'ensure', proof: ensureSourceBinding, read: readRulePredecessor },
  { name: 'rule', proof: ruleSourceBinding, read: readParameterPredecessor },
  { name: 'parameter', proof: parameterSourceBinding, read: readHotwordPredecessor },
];

describe('October product authors consume their original source bytes', () => {
  it.each(authors)('checks both product services against the immutable $name proof', ({ proof, read }) => {
    for (const file of files) {
      const bytes = read(resolve(root, file));
      expect(createHash('sha256').update(bytes).digest('hex')).toBe(proof.observed_unchanged[file]);
    }
  });

  it.each(files)('rejects old or mutated input for %s', file => {
    const current = readFileSync(resolve(root, file), 'utf8');
    const previous = projectAdminAuthorInput(file, current);
    for (const altered of [previous, current + '\n', 'X' + current.slice(1)]) {
      expect(() => projectAdminAuthorInput(file, altered)).toThrow('complete current source differs');
    }
  });
});
