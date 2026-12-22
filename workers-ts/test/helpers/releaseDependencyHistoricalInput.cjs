'use strict';
// Only dated test readers import this adapter. The live npm and partition gates
// always validate the installed tree, physical lock and physical audit baseline.
const { createHash } = require('node:crypto');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');
const sha = source => createHash('sha256').update(source).digest('hex');
const bytes = readFileSync(join(__dirname, '../fixtures/release-dependencies-20261221.json'));
if (sha(bytes) !== 'bae9622c16f143cb7f3495b6544aee704bb357c5522016e113ecd40a446f773e') throw Error('Release dependency proof differs');
const { files } = JSON.parse(bytes);

function projectReleaseDependencyPredecessor(file, source) {
  if (!Object.hasOwn(files, file)) return source;
  const { current, previous, edits } = files[file];
  if (typeof source !== 'string' || Buffer.from(source).toString() !== source || sha(source) !== current)
    throw Error('Release dependency complete current source differs: ' + file);
  const lines = source.split(/(?<=\n)/u);
  for (const [line, count, restore] of edits.toReversed()) {
    // The three auth test source digests must be present in the live test too.
    const restored = Array.isArray(restore) ? restore.map(part => {
      if (typeof part === 'string') return part;
      if (!/^[0-9a-f]{64}$/u.test(part.sha256) || !source.includes(part.sha256))
        throw Error('Historical source digest differs: ' + file);
      return part.sha256;
    }).join('') : restore;
    lines.splice(line, count, restored);
  }
  const result = lines.join('');
  if (sha(result) !== previous) throw Error('Release dependency complete predecessor differs: ' + file);
  return result;
}
module.exports = { projectReleaseDependencyPredecessor };
