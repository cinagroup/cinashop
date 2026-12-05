import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { sql } from 'drizzle-orm';
import type { AnyColumn, Column } from 'drizzle-orm/column';
import type { OptionalKeyOnly, RequiredKeyOnly } from 'drizzle-orm/operations';
import { integer, pgTable, text } from 'drizzle-orm/pg-core';
import { drizzle } from 'drizzle-orm/postgres-js';
import type { Equal } from 'drizzle-orm/utils';
import { describe, expect, it } from 'vitest';

const records = pgTable('insert_contract', {
  id: integer().generatedAlwaysAsIdentity(),
  sequence: integer().generatedByDefaultAsIdentity(),
  label: text().notNull(),
  units: integer().notNull().default(1),
  note: text(),
  computed: integer().generatedAlwaysAs(sql`1`),
});
const db = drizzle.mock();

type UpstreamRequired<K extends string, C extends Column> =
  C extends AnyColumn<{ notNull: true; hasDefault: false }> ? K : never;

export function checkRequired<K extends string, C extends Column>(
  original: UpstreamRequired<K, C>, current: RequiredKeyOnly<K, C>,
): [RequiredKeyOnly<K, C>, UpstreamRequired<K, C>] {
  return [original, current];
}

// The unfactored 0.45.2 conditional, including its distribution over column
// unions and the explicit override for GENERATED ALWAYS identity columns.
type UpstreamOptional<K extends string, C extends Column, O extends boolean | undefined> =
  K extends UpstreamRequired<K, C> ? never
    : C extends { _: { generated: undefined } }
      ? C extends { _: { identity: undefined } } ? K
        : C['_']['identity'] extends 'always' ? O extends true ? K : never : K
      : never;

export function checkGeneric<K extends string, C extends Column, O extends boolean | undefined>(
  original: UpstreamOptional<K, C, O>, current: OptionalKeyOnly<K, C, O>,
): [OptionalKeyOnly<K, C, O>, UpstreamOptional<K, C, O>] {
  return [original, current];
}

type Assert<T extends true> = T;
export type InsertContracts = [
  Assert<Equal<typeof records.$inferInsert, {
    sequence?: number | undefined; label: string; units?: number | undefined; note?: string | null | undefined;
  }>>,
  Assert<Equal<RequiredKeyOnly<'label', typeof records.label>, 'label'>>,
  Assert<Equal<RequiredKeyOnly<'key', typeof records.units | typeof records.note>, never>>,
  Assert<Equal<RequiredKeyOnly<'key', typeof records.label | typeof records.units>, 'key'>>,
  Assert<Equal<OptionalKeyOnly<'id', typeof records.id, true>, 'id'>>,
  Assert<Equal<OptionalKeyOnly<'a' | 'b', typeof records.label | typeof records.units>, never>>,
  Assert<Equal<OptionalKeyOnly<'computed', typeof records.computed, true>, never>>,
];

export function checkValues() {
  // @ts-expect-error The required non-defaulted label is missing.
  db.insert(records).values({ units: 3 });
  // @ts-expect-error Explicit identity values require an override.
  db.insert(records).values({ id: 7, label: 'sample' });
  // @ts-expect-error An identity override does not make a generated expression writable.
  db.insert(records).overridingSystemValue().values({ computed: 1, label: 'sample' });
}

describe('Drizzle INSERT declaration patch', () => {
  it('builds an INSERT with a required value and an explicit identity override', () => {
    const query = db.insert(records).overridingSystemValue().values({ id: 7, label: 'sample' }).toSQL();
    expect(query.sql).toContain('overriding system value');
    expect(query.params).toEqual([7, 'sample']);
  });

  it('verifies both locked module formats before writing and supports a second install', () => {
    const require = createRequire(import.meta.url);
    const { patchDirectory } = require('../scripts/patch-drizzle-insert-types.cjs') as {
      patchDirectory(directory: string): number;
    };
    const installed = dirname(require.resolve('drizzle-orm'));
    const directory = mkdtempSync(join(tmpdir(), 'drizzle-insert-types-'));
    const filenames = ['operations.d.ts', 'operations.d.cts'];
    const namedFlags = /type RequiredColumnFlags = (\{[^}]+\});\n(export type RequiredKeyOnly<[^\n]+?AnyColumn<)RequiredColumnFlags>/;
    try {
      writeFileSync(join(directory, 'package.json'), JSON.stringify({ name: 'drizzle-orm', version: '0.45.2' }));
      for (const name of filenames) {
        const current = readFileSync(join(installed, name), 'utf8');
        const previous = current.replace(namedFlags, '$2$1>');
        expect(previous).not.toBe(current);
        const original = previous.replace(/OptionalWhenWritable<TKey, T, OverrideT>;\ntype OptionalWhenWritable<[^\n]+> = /, '');
        expect(original).not.toBe(previous);
        writeFileSync(join(directory, name), original);
      }
      const [esm, cjs] = filenames.map(name => join(directory, name));
      const originalEsm = readFileSync(esm, 'utf8'), originalCjs = readFileSync(cjs, 'utf8');
      writeFileSync(cjs, originalCjs + '\n');
      expect(() => patchDirectory(directory)).toThrow('Unexpected drizzle-orm declaration');
      expect(readFileSync(esm, 'utf8')).toBe(originalEsm);
      writeFileSync(cjs, originalCjs);
      expect(patchDirectory(directory)).toBe(2);
      expect(patchDirectory(directory)).toBe(0);
      // An installation carrying only the prior optional-key optimization upgrades too.
      const previousEsm = readFileSync(esm, 'utf8').replace(namedFlags, '$2$1>');
      writeFileSync(esm, previousEsm);
      expect(patchDirectory(directory)).toBe(1);
      for (const name of filenames) {
        expect(readFileSync(join(directory, name))).toEqual(readFileSync(join(installed, name)));
      }
      writeFileSync(join(directory, 'package.json'), JSON.stringify({ name: 'drizzle-orm', version: '0.45.3' }));
      expect(() => patchDirectory(directory)).toThrow('Re-audit');
    } finally {
      rmSync(directory, { recursive: true, force: true });
    }
  });
});
