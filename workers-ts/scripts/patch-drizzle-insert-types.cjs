// Keep the locked INSERT predicates intact while giving TS5 reusable names for
// the required column flags and the optional identity/generated-column branch.
const { createHash } = require('node:crypto');
const { chmodSync, mkdtempSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } = require('node:fs');
const { join } = require('node:path');

const upstreamHashes = {
  'operations.d.ts': '8e10049294ca78d6ddffe8628ec671f165bd06db35b858e6c6ce6eeaeb546ba3',
  'operations.d.cts': '14ba4e57a0ccc6d1aa24b4ed5464ac303a70508a648c6ea39e0f8568358e84bf',
};
const requiredFlags = `{
    notNull: true;
    hasDefault: false;
}`;
const requiredKey = 'export type RequiredKeyOnly<TKey extends string, T extends Column> = T extends AnyColumn<';
const namedRequiredKey = `type RequiredColumnFlags = ${requiredFlags};\n${requiredKey}RequiredColumnFlags>`;
const parameters = '<TKey extends string, T extends Column, OverrideT extends boolean | undefined = false>';
const optionalKey = `export type OptionalKeyOnly${parameters} = TKey extends RequiredKeyOnly<TKey, T> ? never : `;
const factoredKey = `${optionalKey}OptionalWhenWritable<TKey, T, OverrideT>;\ntype OptionalWhenWritable${parameters} = `;

function patchDirectory(directory) {
  const manifest = JSON.parse(readFileSync(join(directory, 'package.json'), 'utf8'));
  if (manifest.name !== 'drizzle-orm' || manifest.version !== '0.45.2') {
    throw new Error('Re-audit the INSERT type patch for this drizzle-orm version');
  }

  const changes = [];
  for (const [filename, checksum] of Object.entries(upstreamHashes)) {
    const path = join(directory, filename);
    const source = readFileSync(path, 'utf8');
    const original = source.replace(factoredKey, optionalKey)
      .replace(namedRequiredKey, `${requiredKey}${requiredFlags}>`);
    if (createHash('sha256').update(original).digest('hex') !== checksum) {
      throw new Error(`Unexpected drizzle-orm declaration contents in ${filename}`);
    }
    const patched = original.replace(optionalKey, factoredKey)
      .replace(`${requiredKey}${requiredFlags}>`, namedRequiredKey);
    if (source !== patched) changes.push({ filename, path, patched });
  }
  if (changes.length === 0) return 0;
  const staging = mkdtempSync(join(directory, '.insert-declarations-'));
  try {
    for (const { filename, path, patched } of changes) {
      const temporary = join(staging, filename);
      writeFileSync(temporary, patched);
      chmodSync(temporary, statSync(path).mode & 0o777);
    }
    for (const { filename, path } of changes) renameSync(join(staging, filename), path);
  } finally {
    rmSync(staging, { recursive: true, force: true });
  }
  return changes.length;
}

module.exports = { patchDirectory };
