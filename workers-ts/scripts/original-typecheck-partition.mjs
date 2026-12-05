/** Diagnostic experiment for a full, already-created TS 5.9.3 Program.
 * Partial results never establish a successful CLI check or replace the gate. */
import { isDeepStrictEqual } from 'node:util';
import { rankCheckerWork, sampleCheckerWork } from './original-checker-work.mjs';

function check(ts, program) {
  if (ts.version !== '5.9.3') throw new Error('pinned TypeScript 5.9.3 required');
  const options = program.getCompilerOptions();
  if (options.noEmit !== true || options.listFilesOnly || options.incremental || options.composite || options.declaration || options.declarationMap
      || options.emitDeclarationOnly || options.tsBuildInfoFile || program.getProjectReferences()?.length)
    throw new Error('only noEmit programs without declaration, project references, build-info or listFilesOnly are supported');
}
function identity(program) {
  return program.getSourceFiles().map(f => ({ fileName: f.fileName, path: f.path }));
}
function chain(value) {
  if (typeof value === 'string') return value;
  return { messageText: value.messageText, category: value.category, code: value.code,
    ...(value.next ? { next: value.next.map(chain) } : {}) };
}
/** Preserve TypeScript's comparison-relevant fields and the complete message tree. */
export function serializeDiagnostic(d) {
  return { ...(d.file ? { file: { fileName: d.file.fileName, path: d.file.path } } : {}),
    ...(d.start !== undefined ? { start: d.start } : {}), ...(d.length !== undefined ? { length: d.length } : {}),
    category: d.category, code: d.code, messageText: chain(d.messageText),
    ...(d.relatedInformation ? { relatedInformation: d.relatedInformation.map(serializeDiagnostic) } : {}),
    ...(d.canonicalHead ? { canonicalHead: { code: d.canonicalHead.code, messageText: chain(d.canonicalHead.messageText) } } : {}),
    ...(d.source !== undefined ? { source: d.source } : {}),
    ...(d.reportsUnnecessary !== undefined ? { reportsUnnecessary: d.reportsUnnecessary } : {}),
    ...(d.reportsDeprecated !== undefined ? { reportsDeprecated: d.reportsDeprecated } : {}) };
}
function normalize(ts, diagnostics) {
  return ts.sortAndDeduplicateDiagnostics(diagnostics).map(serializeDiagnostic);
}
function inventory(program) {
  const files = identity(program);
  if (new Set(files.map(f => f.fileName)).size !== files.length) throw new Error('duplicate source fileName');
  return files;
}
/** All syntactic, options and global work follows the pinned CLI stage order. */
export function captureEarlyDiagnostics(ts, program) {
  check(ts, program);
  const config = program.getConfigFileParsingDiagnostics();
  const syntax = program.getSyntacticDiagnostics();
  const options = syntax.length ? [] : program.getOptionsDiagnostics();
  const global = syntax.length ? [] : program.getGlobalDiagnostics();
  return { schema: 'ts5-diagnostic-early/v1', files: inventory(program),
    diagnostics: normalize(ts, [...config, ...syntax, ...options, ...global]),
    semanticRequired: syntax.length === 0 && options.length === 0 && global.length === 0,
    declarationEnabled: Boolean(program.getCompilerOptions().declaration) };
}
/** Fixed source inventory index modulo total; no file is excluded, including lib and aliases. */
export function captureDiagnosticPartition(ts, program, { phase, index, total, observeCheckerWork = false }) {
  check(ts, program);
  if (phase !== 'semantic' || !Number.isSafeInteger(total) || total < 1
      || !Number.isSafeInteger(index) || index < 0 || index >= total) throw new Error('invalid partition');
  const sources = program.getSourceFiles(), files = inventory(program), selected = [], diagnostics = [];
  const rows = [];
  for (let i = index; i < sources.length; i += total) {
    selected.push(i);
    const before = observeCheckerWork && sampleCheckerWork(program);
    const fileDiagnostics = program.getSemanticDiagnostics(sources[i]);
    if (observeCheckerWork) rows.push({ sourceIndex: i, before, after: sampleCheckerWork(program) });
    diagnostics.push(...fileDiagnostics);
  }
  return { schema: 'ts5-diagnostic-partition/v1', phase, index, total, files, selected,
    ...(observeCheckerWork ? { checkerWork: { schema: 'ts5-checker-work/v1', rows, topPositiveDelta: rankCheckerWork(rows) } } : {}),
    diagnostics: normalize(ts, diagnostics), complete: true };
}
function collect(ts, phase, parts, files) {
  if (!Array.isArray(parts) || !parts.length) throw new Error(`missing ${phase} partitions`);
  const total = parts[0].total;
  if (!Number.isSafeInteger(total) || total < 1 || parts.length !== total) throw new Error(`incomplete ${phase} partitions`);
  const seen = new Set(), all = [];
  for (const p of parts) {
    if (p.schema !== 'ts5-diagnostic-partition/v1' || p.phase !== phase || p.total !== total || !p.complete
        || !Number.isSafeInteger(p.index) || p.index < 0 || p.index >= total || seen.has(p.index)
        || !isDeepStrictEqual(p.files, files) || !Array.isArray(p.diagnostics)) throw new Error(`inconsistent ${phase} partition`);
    const selected = [];
    for (let i = p.index; i < files.length; i += total) selected.push(i);
    if (!isDeepStrictEqual(p.selected, selected)) throw new Error(`incomplete ${phase} coverage`);
    seen.add(p.index); all.push(...p.diagnostics);
  }
  return normalize(ts, all);
}
/** Complete only after every required partition; executes real noEmit boundary. */
export function finalizeDiagnostics(ts, program, early, semanticParts = [], declarationParts = []) {
  check(ts, program);
  const files = inventory(program);
  if (!isDeepStrictEqual(early, captureEarlyDiagnostics(ts, program)))
    throw new Error('early diagnostics or source inventory differs');
  let semantic = [], declaration = [];
  if (early.semanticRequired) {
    semantic = collect(ts, 'semantic', semanticParts, files);
    if (declarationParts.length) throw new Error('unexpected declaration partitions');
  } else if (semanticParts.length || declarationParts.length) throw new Error('unexpected partitions');
  const emitted = program.emit(undefined, () => { throw new Error('unexpected output write'); });
  const diagnostics = normalize(ts, [...early.diagnostics, ...semantic, ...declaration, ...emitted.diagnostics]);
  return { schema: 'ts5-diagnostic-result/v1', diagnostics, emitSkipped: emitted.emitSkipped,
    exitStatus: diagnostics.length ? (emitted.emitSkipped ? 1 : 2) : 0,
    complete: true, equivalenceAccepted: false };
}
