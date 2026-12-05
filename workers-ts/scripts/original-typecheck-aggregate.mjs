import { createHash } from 'node:crypto';
import { isDeepStrictEqual } from 'node:util';

const fail = message => { throw new Error(`original diagnostic coverage: ${message}`); };
const sha = bytes => createHash('sha256').update(bytes).digest('hex');
function diagnostics(rows) {
  if (!Array.isArray(rows) || rows.length > 10000) fail('diagnostic budget or shape differs');
  function message(value, depth, allowString = true) {
    if (typeof value === 'string') {
      if (!allowString || depth > 64) fail('diagnostic chain element differs');
      return;
    }
    if (depth > 64 || !value || typeof value.messageText !== 'string'
        || !Number.isSafeInteger(value.code) || value.code < 0
        || !Number.isInteger(value.category) || value.category < 0 || value.category > 3
        || (value.next !== undefined && !Array.isArray(value.next))) fail('diagnostic message differs');
    for (const child of value.next ?? []) message(child, depth + 1, false);
  }
  function row(value, depth) {
    if (depth > 64 || !value || !Number.isSafeInteger(value.code) || value.code < 0
        || !Number.isInteger(value.category) || value.category < 0 || value.category > 3
        || (value.start !== undefined && (!Number.isSafeInteger(value.start) || value.start < 0))
        || (value.length !== undefined && (!Number.isSafeInteger(value.length) || value.length < 0))
        || (value.file !== undefined && (typeof value.file?.fileName !== 'string' || typeof value.file?.path !== 'string')))
      fail('diagnostic row differs');
    message(value.messageText, 0);
    if (value.canonicalHead !== undefined) {
      if (!Number.isSafeInteger(value.canonicalHead?.code)) fail('canonical diagnostic differs');
      message(value.canonicalHead.messageText, 0);
    }
    if (value.relatedInformation !== undefined) {
      if (!Array.isArray(value.relatedInformation)) fail('related diagnostics differ');
      for (const child of value.relatedInformation) row(child, depth + 1);
    }
  }
  for (const value of rows) row(value, 0);
}

export function verifyOriginalEarlyInventory(early, baseline) {
  const byPath = new Map(baseline.files.map(file => [file.path, file.sourcePath]));
  if (early?.schema !== 'ts5-diagnostic-early/v1' || early.declarationEnabled !== false
      || typeof early.semanticRequired !== 'boolean' || !Array.isArray(early.files)
      || early.files.length !== baseline.files.length
      || new Set(early.files.map(file => file?.fileName)).size !== early.files.length
      || early.files.some(file => !file || !byPath.has(file.fileName) || byPath.get(file.fileName) !== file.path))
    fail('early ordered inventory differs');
  diagnostics(early.diagnostics);
  if (!early.semanticRequired && !early.diagnostics.length) fail('empty early short-circuit');
}

export function verifyOriginalFinalizationReport(bytes, summary, baseline, output) {
  if (!Buffer.isBuffer(bytes) || !bytes.length || bytes.length > 67108864
      || summary?.schema !== 'original-typecheck-finalization-summary/v1' || summary.output !== output
      || summary.bytes !== bytes.length || summary.sha256 !== sha(bytes)) fail('finalization bytes differ');
  let report;
  try { report = JSON.parse(new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(bytes)); }
  catch { fail('finalization is not exact UTF8 JSON'); }
  if (report?.schema !== 'original-typecheck-finalization/v1' || !isDeepStrictEqual(report.input, baseline)
      || report.fullConfigurationCheckComplete !== false || report.equivalenceAccepted !== false
      || summary.fullConfigurationCheckComplete !== false || summary.equivalenceAccepted !== false)
    fail('finalization inputs or partial status differ');
  verifyOriginalEarlyInventory(report.early, baseline);
  const emission = report.emission;
  if (!emission || !isDeepStrictEqual(Object.keys(emission).sort(), ['diagnostics', 'emitSkipped'])
      || typeof emission.emitSkipped !== 'boolean') fail('noEmit boundary differs');
  diagnostics(emission.diagnostics);
  const counts = { sourceCount: baseline.files.length, rootCount: baseline.roots.length,
    earlyDiagnostics: report.early.diagnostics.length, semanticRequired: report.early.semanticRequired,
    emitSkipped: emission.emitSkipped, emissionDiagnostics: emission.diagnostics.length };
  if (Object.entries(counts).some(([key, value]) => summary[key] !== value)) fail('finalization summary differs');
  return report;
}

/** Inputs have already been admitted against one independently captured
 * original configuration. File order here is Program order, not sorted roots.
 * Complete coverage remains an observation, not a replacement CLI gate. */
export function aggregateOriginalDiagnostics(ts, early, partitions, finalization) {
  if (ts?.version !== '5.9.3' || typeof ts.sortAndDeduplicateDiagnostics !== 'function') fail('pinned TS5 required');
  if (early?.schema !== 'ts5-diagnostic-early/v1' || early.declarationEnabled !== false
      || typeof early.semanticRequired !== 'boolean' || !Array.isArray(early.files)
      || !isDeepStrictEqual(early, finalization?.early)) fail('final early stage differs');
  diagnostics(early.diagnostics);
  const emission = finalization.emission;
  if (!emission || typeof emission.emitSkipped !== 'boolean') fail('missing noEmit boundary');
  diagnostics(emission.diagnostics);
  if (!Array.isArray(partitions) || partitions.length !== (early.semanticRequired ? 16 : 0)) fail('incomplete semantic partitions');
  const seen = new Set(), rows = [...early.diagnostics, ...emission.diagnostics];
  let selectedFiles = 0;
  for (const part of partitions) {
    if (part?.schema !== 'ts5-diagnostic-partition/v1' || part.phase !== 'semantic' || part.total !== 16
        || !Number.isInteger(part.index) || part.index < 0 || part.index >= 16 || seen.has(part.index)
        || part.complete !== true || !isDeepStrictEqual(part.files, early.files)) fail('inconsistent semantic partition');
    const selected = [];
    for (let index = part.index; index < early.files.length; index += 16) selected.push(index);
    if (!isDeepStrictEqual(part.selected, selected)) fail('semantic selection differs');
    diagnostics(part.diagnostics); rows.push(...part.diagnostics);
    selectedFiles += selected.length; seen.add(part.index);
  }
  if (rows.length > 10000 || (early.semanticRequired && selectedFiles !== early.files.length)) fail('aggregate diagnostic budget or coverage differs');
  const result = ts.sortAndDeduplicateDiagnostics(rows);
  return { schema: 'original-diagnostic-coverage/v1', observationComplete: true, diagnosticCoverageComplete: true,
    sourceCount: early.files.length, semanticRequired: early.semanticRequired,
    semanticPartitionsObserved: partitions.length, semanticFilesObserved: selectedFiles,
    noEmitBoundaryObserved: true, diagnostics: result, diagnosticCount: result.length,
    observedExitStatus: result.length ? (emission.emitSkipped ? 1 : 2) : 0,
    fullConfigurationCheckComplete: false, equivalenceAccepted: false,
    limitations: ['All required diagnostics were observed across fresh identical original Programs and a real noEmit boundary.',
      'This does not prove universal checker-order equivalence or replace the required original CLI gate.'] };
}
