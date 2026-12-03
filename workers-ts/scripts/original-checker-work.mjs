import { isDeepStrictEqual } from 'node:util';

// getGlobalDiagnostics has already initialized the pinned checker. These are
// cumulative Program counters, including any work requested transitively.
const counters = ['instantiations', 'types', 'symbols'];
const fields = [...counters, 'heapUsedBytes', 'rssBytes'];

export function sampleCheckerWork(program) {
  const instantiations = program.getInstantiationCount();
  const types = program.getTypeCount();
  const symbols = program.getSymbolCount();
  const { heapUsed, rss } = process.memoryUsage();
  return { instantiations, types, symbols, heapUsedBytes: heapUsed, rssBytes: rss };
}

// Report only source indices; file names resolve through the independently
// verified partition inventory. Heap/RSS can decrease between samples.
export function rankCheckerWork(rows) {
  return Object.fromEntries(fields.map(field => {
    const delta = row => row.after[field] - row.before[field];
    const ranked = rows.filter(row => delta(row) > 0)
      .sort((a, b) => delta(b) - delta(a) || a.sourceIndex - b.sourceIndex);
    return [field, ranked.slice(0, 10).map(row => row.sourceIndex)];
  }));
}

export function verifyCheckerWork(work, selected) {
  const keysMatch = (value, keys) => value !== null && typeof value === 'object' && !Array.isArray(value)
    && Object.keys(value).length === keys.length && keys.every(key => Object.hasOwn(value, key));
  const validSample = sample => keysMatch(sample, fields)
    && fields.every(key => Number.isSafeInteger(sample[key]) && sample[key] >= 0);
  if (!keysMatch(work, ['schema', 'rows', 'topPositiveDelta']) || work.schema !== 'ts5-checker-work/v1'
      || !Array.isArray(work.rows) || work.rows.length !== selected.length || selected.length > 20_000)
    throw new Error('original pilot checker work coverage differs');
  let prior;
  for (const [position, row] of work.rows.entries()) {
    if (!keysMatch(row, ['sourceIndex', 'before', 'after']) || row.sourceIndex !== selected[position]
        || !validSample(row.before) || !validSample(row.after)
        || counters.some(key => row.after[key] < row.before[key] || (prior && row.before[key] !== prior[key])))
      throw new Error('original pilot checker work sample differs');
    prior = row.after;
  }
  if (!isDeepStrictEqual(work.topPositiveDelta, rankCheckerWork(work.rows)))
    throw new Error('original pilot checker work ranking differs');
}
