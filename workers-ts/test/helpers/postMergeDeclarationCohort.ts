import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { basename, dirname, resolve } from 'node:path';
import ts from 'typescript';
import { parseCreateTables, type ParsedColumn } from '../../scripts/data-migration/schema-audit';

interface Position { start: number; end: number; line: number; column: number }
interface SourceImage { file: string; sha256: string; bytes: number; rawUtf8: string }
interface StaticSegment extends Position { index: number; sha256: string; bytes: number }
interface Interpolation extends Position { text: string; syntaxKind: string }
interface DeclarationTable {
  name: string;
  columns: ParsedColumn[];
  primaryKey: string[];
  staticSegment: number;
}
interface DeclarationModule {
  file: string;
  sqlSymbol: string;
  representation: 'string-literal' | 'no-substitution-template' | 'interpolated-template';
  sqlRange: Position;
  staticSegments: StaticSegment[];
  interpolations: Interpolation[];
  ownerFiles: string[];
  tables: DeclarationTable[];
}
interface OwnerInstallation {
  file: string;
  entryPoints: Array<Position & { name: string }>;
  executions: Array<Position & { text: string }>;
}
export interface PostMergeDeclarationProof {
  formatVersion: number;
  basisCommit: string;
  meaning: string;
  installationEquivalenceProven: false;
  runAllRegistrationProven: false;
  completeSqlEvaluation: false;
  unresolvedListExhaustive: false;
  sourceImages: SourceImage[];
  modules: DeclarationModule[];
  owners: OwnerInstallation[];
  atomicOwnerBundles: Array<{ ownerFile: string; moduleFiles: string[]; tableNames: string[] }>;
  declarationTableNames: string[];
  declarationSourceNames: string[];
}

export const POST_MERGE_DECLARATION_PROOF_FILE = 'test/fixtures/post-merge-declaration-cohort-20261103.json';
export const POST_MERGE_DECLARATION_PROOF_SHA256 = 'ae97e9e557a7bb669ea618e9b267fb4c001aba3cda1d051e3c7a1e41ffde5dae';
const canonicalProofSha256 = 'c1a897f95876877c2726d2cba0b22d3074378a1f92c68411f7d026e0975eed5d';
const workerRoot = resolve(import.meta.dirname, '../..');
const digest = (value: string | Uint8Array) => createHash('sha256').update(value).digest('hex');
const proofBytes = readFileSync(resolve(workerRoot, POST_MERGE_DECLARATION_PROOF_FILE));
assert.equal(digest(proofBytes), POST_MERGE_DECLARATION_PROOF_SHA256, 'Complete post-merge declaration fixture differs');
function freeze<T>(value: T): T {
  if (value && typeof value === 'object') { for (const child of Object.values(value)) freeze(child); Object.freeze(value); }
  return value;
}
// Read as data, rather than importing a large JSON type or executing migrations.
export const postMergeDeclarationProof = freeze(JSON.parse(
  new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(proofBytes),
) as PostMergeDeclarationProof);

function exported(node: ts.Node): boolean {
  return ts.canHaveModifiers(node) && (ts.getModifiers(node)?.some(modifier => modifier.kind === ts.SyntaxKind.ExportKeyword) ?? false);
}

function position(file: ts.SourceFile, node: ts.Node): Position {
  const start = node.getStart(file), location = file.getLineAndCharacterOfPosition(start);
  return { start, end: node.end, line: location.line + 1, column: location.character + 1 };
}

function parseSource(source: string, name: string): ts.SourceFile {
  const file = ts.createSourceFile(name, source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS);
  const diagnostics = (file as ts.SourceFile & { parseDiagnostics: readonly ts.Diagnostic[] }).parseDiagnostics;
  assert.equal(diagnostics.length, 0, `Invalid declaration TypeScript: ${name}`);
  return file;
}

/** Inspect only complete CREATE TABLE declarations within one literal segment.
 * Interpolations remain separate, unexecuted source expressions. Concatenating
 * segments, replacing expressions with blanks, or claiming full SQL would erase
 * the installation boundary this fixture is intended to preserve. */
function inspectModule(file: ts.SourceFile, expected: DeclarationModule) {
  const statements = file.statements.filter((node): node is ts.VariableStatement => ts.isVariableStatement(node) && exported(node));
  const declarations = statements.flatMap(statement => [...statement.declarationList.declarations])
    .filter(declaration => ts.isIdentifier(declaration.name) && declaration.name.text === expected.sqlSymbol);
  assert.equal(declarations.length, 1, `Expected one exported SQL declaration: ${expected.file}`);
  const declaration = declarations[0]!, initializer = declaration.initializer;
  const statement = declaration.parent;
  assert.ok(ts.isVariableDeclarationList(statement) && (statement.flags & ts.NodeFlags.Const) !== 0, 'SQL declaration must remain const');
  assert.ok(initializer, 'SQL declaration requires an initializer');
  let literals: Array<ts.TemplateLiteralLikeNode | ts.StringLiteral>, interpolations: Interpolation[];
  let representation: DeclarationModule['representation'];
  if (ts.isTemplateExpression(initializer)) {
    representation = 'interpolated-template';
    literals = [initializer.head, ...initializer.templateSpans.map(span => span.literal)];
    interpolations = initializer.templateSpans.map(span => ({ text: span.expression.getText(file),
      syntaxKind: ts.SyntaxKind[span.expression.kind], ...position(file, span.expression) }));
  } else {
    assert.ok(ts.isStringLiteral(initializer) || ts.isNoSubstitutionTemplateLiteral(initializer), 'SQL declaration must retain reviewed literal segments');
    representation = ts.isStringLiteral(initializer) ? 'string-literal' : 'no-substitution-template';
    literals = [initializer]; interpolations = [];
  }
  const staticSegments = literals.map((literal, index) => ({ index, sha256: digest(literal.text),
    bytes: Buffer.byteLength(literal.text), ...position(file, literal) }));
  const tables = literals.flatMap((literal, staticSegment) => {
    const parsed = parseCreateTables(literal.text, 'postgres');
    // The reviewed cohort uses explicit public-qualified, static identifiers.
    // Reject duplicate declarations instead of accepting the parser's first-definition behavior.
    const creates = [...literal.text.matchAll(/\bCREATE\s+TABLE\s+public\.(?:"([a-z_][a-z0-9_]*)"|([a-z_][a-z0-9_]*))\s*\(/gi)];
    assert.equal(creates.length, parsed.size, `Duplicate or unreviewed CREATE shape: ${expected.file}`);
    return [...parsed.values()].map(table => ({ name: table.name,
      columns: [...table.columns.values()].map(column => ({ ...column, primaryKey: table.primaryKey.includes(column.name) })),
      primaryKey: table.primaryKey, staticSegment }));
  });
  assert.deepEqual({ representation, sqlRange: position(file, initializer), staticSegments, interpolations, tables },
    { representation: expected.representation, sqlRange: expected.sqlRange, staticSegments: expected.staticSegments,
      interpolations: expected.interpolations, tables: expected.tables }, `Reviewed declaration structure differs: ${expected.file}`);
}

function inspectOwner(file: ts.SourceFile, expected: OwnerInstallation) {
  for (const entry of expected.entryPoints) {
    const declarations = file.statements.filter((node): node is ts.FunctionDeclaration =>
      ts.isFunctionDeclaration(node) && exported(node) && node.name?.text === entry.name);
    assert.equal(declarations.length, 1, `Missing explicit owner entry: ${expected.file}:${entry.name}`);
    assert.deepEqual(position(file, declarations[0]!), { start: entry.start, end: entry.end, line: entry.line, column: entry.column });
  }
  for (const execution of expected.executions) {
    assert.ok(expected.entryPoints.some(entry => entry.start <= execution.start && execution.end <= entry.end),
      `SQL execution must belong to a named owner entry: ${expected.file}`);
    let matched = false;
    const visit = (node: ts.Node) => {
      if (ts.isExpressionStatement(node) && node.getStart(file) === execution.start) {
        assert.equal(node.getText(file), execution.text, `Owner SQL execution differs: ${expected.file}`);
        assert.deepEqual(position(file, node), { start: execution.start, end: execution.end, line: execution.line, column: execution.column });
        matched = true;
      }
      ts.forEachChild(node, visit);
    };
    visit(file);
    assert.ok(matched, `Missing actual owner SQL execution: ${expected.file}`);
  }
}

/** Pure read port used by the real-filesystem wrapper and controlled negative
 * tests. A replacement manifest cannot redefine the expected current sources. */
export function verifyPostMergeDeclarationCohort(
  readSource: (file: string) => string,
  proof: PostMergeDeclarationProof = postMergeDeclarationProof,
) {
  assert.equal(digest(JSON.stringify(proof)), canonicalProofSha256, 'Complete post-merge declaration proof differs');
  const files = new Set(proof.sourceImages.map(image => image.file));
  assert.equal(proof.sourceImages.length, 63); assert.equal(files.size, 63);
  assert.equal(proof.modules.length, 33); assert.equal(proof.owners.length, 31);
  const wanted = [...new Set([...proof.modules.map(module => module.file), ...proof.owners.map(owner => owner.file)])].sort();
  assert.deepEqual([...files].sort(), wanted, 'Source image inventory must cover exactly every module and owner');
  const asts = new Map<string, ts.SourceFile>();
  for (const image of proof.sourceImages) {
    assert.match(image.file, /^src\/migrations\/[A-Za-z][A-Za-z0-9]*\.ts$/);
    assert.equal(digest(image.rawUtf8), image.sha256, `Invalid frozen source digest: ${image.file}`);
    assert.equal(Buffer.byteLength(image.rawUtf8), image.bytes, `Invalid frozen source length: ${image.file}`);
    const source = readSource(image.file);
    assert.equal(digest(source), image.sha256, `Post-merge declaration source differs: ${image.file}`);
    // Hash plus full comparison binds every byte, including comments and owner
    // guards outside the bounded table/entry inspection below.
    assert.ok(source === image.rawUtf8, `Post-merge declaration bytes differ: ${image.file}`);
    asts.set(image.file, parseSource(source, image.file));
  }
  for (const module of proof.modules) {
    inspectModule(asts.get(module.file)!, module);
    for (const ownerFile of module.ownerFiles) {
      const owner = proof.owners.find(row => row.file === ownerFile);
      assert.ok(owner, `Missing owner mapping: ${module.file}`);
      assert.ok(owner.executions.some(execution => new RegExp(`\\b${module.sqlSymbol}\\b`).test(execution.text)),
        `Owner must execute the declared SQL symbol: ${module.file}`);
      if (ownerFile !== module.file) {
        const importsSql = asts.get(ownerFile)!.statements.some(node => ts.isImportDeclaration(node)
          && ts.isStringLiteral(node.moduleSpecifier)
          && resolve(workerRoot, dirname(ownerFile), node.moduleSpecifier.text + '.ts') === resolve(workerRoot, module.file)
          && node.importClause?.namedBindings && ts.isNamedImports(node.importClause.namedBindings)
          && node.importClause.namedBindings.elements.some(element => element.name.text === module.sqlSymbol
            && (element.propertyName?.text ?? element.name.text) === module.sqlSymbol));
        assert.ok(importsSql, `Owner must import the named declaration from its actual module: ${module.file}`);
      }
    }
  }
  for (const owner of proof.owners) inspectOwner(asts.get(owner.file)!, owner);
  const tableNames = proof.modules.flatMap(module => module.tables.map(table => table.name)).sort();
  const sourceNames = proof.modules.map(module => basename(module.file)).sort();
  assert.equal(tableNames.length, 41); assert.equal(new Set(tableNames).size, 41);
  assert.deepEqual(tableNames, proof.declarationTableNames);
  assert.deepEqual(sourceNames, proof.declarationSourceNames);
  for (const bundle of proof.atomicOwnerBundles) {
    const modules = proof.modules.filter(module => bundle.moduleFiles.includes(module.file));
    assert.equal(modules.length, bundle.moduleFiles.length);
    assert.ok(modules.every(module => module.ownerFiles.includes(bundle.ownerFile)));
    assert.deepEqual(modules.flatMap(module => module.tables.map(table => table.name)).sort(), [...bundle.tableNames].sort());
  }
  return { sourceNames, tableNames, modules: proof.modules, owners: proof.owners,
    atomicOwnerBundles: proof.atomicOwnerBundles, installationEquivalenceProven: false as const,
    runAllRegistrationProven: false as const, completeSqlEvaluation: false as const, unresolvedListExhaustive: false as const };
}

// 353ec0ed renamed the imported ACL check at its import and two call sites.
// All declaration and owner bytes are still checked against the original proof.
export function projectRoutineRefundDeclaration(source: string): string {
  assert.equal(digest(source), 'fec4d79416017e521a32daf223e800a4845c3659fa150b1d97e3583c5c9cf92b',
    'Routine refund ACL successor differs');
  const name = 'inspectRoutineRefundSourceAclWithRecharge';
  assert.equal(source.split(name).length, 4);
  const previous = source.replaceAll(name, 'inspectRoutineRefundSourceAclMatrix');
  assert.equal(digest(previous), '7c0eaebf596d22b7b3516bd807ff8bd9c06fa9c8321dea1609cf3c0a0f66ec36');
  return previous;
}

export function assertPostMergeDeclarationCohort(root: string = workerRoot) {
  return verifyPostMergeDeclarationCohort(file => {
    const current = readFileSync(resolve(root, file), 'utf8');
    return file === 'src/migrations/routineRefund.ts' ? projectRoutineRefundDeclaration(current) : current;
  });
}

// Only these exact, verified basenames may leave a historical declaration view.
// New/unrecognized directory entries are never silently classified or filtered.
export function reviewedPostMergeDeclarationSources(root: string = workerRoot): string[] {
  return assertPostMergeDeclarationCohort(root).sourceNames;
}

export function reviewedPostMergeDeclarationTableNames(root: string = workerRoot): string[] {
  return assertPostMergeDeclarationCohort(root).tableNames;
}

// Later declaration modules have no implied installation or role grants.
// Verify all of their actual SQL table names and all source bytes before using
// their independent inventory alongside the older 41-table proof.
const laterDeclarations: Record<string, {sha256: string; tables: string[]}> = {
  "adminOrderEditOperation.ts": { sha256: "e7d0b3300f5daaacfef9960432844eb0a4d5fb18fb411413f1d01a67065ecb55", tables: ["admin_order_edit_operation_v1"] },
  "adminOrderGainPartition.ts": { sha256: "9875b29a13697b6c86fa6d36e7ceed30ff83066ae281c97f59bcd7bb73ad0372", tables: ["admin_order_gain_partition_v1"] },
  "adminOrderPriceOperation.ts": { sha256: "d17283593d15b7b684e1fcd57d50ff2c176a9880e63672e5859d967e38e2fe2e", tables: ["admin_order_price_operation_v1"] },
  "adminWorkChannelCreate.ts": { sha256: "ad541797ad5c57d53d3e8878ce46ace75633ed4c5267faa0ccee891ea029404b", tables: ["work_channel_create_ack", "work_channel_create_intent"] },
  "adminWorkChatCreate.ts": { sha256: "b573d04fc5a5b407086fb402cb27564791ace564e5c75e0b120cdb2c39277fb8", tables: ["work_chat_create_ack", "work_chat_create_intent"] },
  "purchasedProductLabelContract.ts": { sha256: "af40efd31079f13a17ebdde11bb05fca01480daa0a9aaf7094be179754db2591", tables: ["purchased_product_label_intent", "purchased_product_label_result", "purchased_product_label_state"] },
  "rechargeRoutineRefundAccount.ts": { sha256: "ee12909a54c7ae00c3abf9471bfc734a3ebf8bb37115d32e1bc331ff61402e38", tables: ["recharge_routine_refund_account_policy"] },
  "workCallbackAssetGrant.ts": { sha256: "a766e4c28057a2bdecbd14346b2731cdf78be767aa6749a2676313039b900ab8", tables: ["wcb_channel_asset_grant_candidate_v1"] },
  "workCallbackContentGrant.ts": { sha256: "29af8407101245a2eb13621badea7361610f40abe88440be118ee8c3cebcb479", tables: ["wcb_channel_content_bundle_v218", "wcb_channel_content_grant_v218"] },
  "workCallbackMediaLedger.ts": { sha256: "d035970e06abadcff49205920bce523651cdb41f948bbd71b2b09e51d7a44bd9", tables: ["wcb_welcome_media_mark_v217", "wcb_welcome_media_outcome_v217", "wcb_welcome_media_request_v217"] },
  "workCallbackMediaLifecycle.ts": { sha256: "b7ad8532088efc2500dbee2b69d642a4ed5267c5e021610e2b37779fb88861d9", tables: ["wcb_welcome_media_mark_candidate_v1", "wcb_welcome_media_outcome_candidate_v1", "wcb_welcome_media_request_candidate_v1"] },
  "workChannelPurposeContext.ts": { sha256: "b39104a4c7cca67dacfbb29c6248e4e96c2070c2a0bdc1651f64441700086ef8", tables: ["wcb_channel_purpose_scope_candidate_v1"] },
  "workContactActionDecision.ts": { sha256: "b3efcb09e5702056b84cc01144811ab4ab663db2cf651179aa91efc17207255b", tables: ["wcb_action_decision_marker_v231", "wcb_action_decision_receipt_v231"] },
  "workContactActionReservation.ts": { sha256: "5b5e40c91a2e716727d7d54bc57ce30dc0a87f07e2cd64cc6d39cc0f0897582e", tables: ["wcb_action_reservation_v231"] },
  "workContactActionVersion.ts": { sha256: "05c0b6c674af31015c3b0b370b1118fedc2e56af1145e90518bf47c813e9c058", tables: ["wcb_action_version_v230"] },
  "workWelcomeContentUse.ts": { sha256: "3953a1682e8a325fe24345d04df2208bc020f44b3068965171e8e91127dd255c", tables: ["wcb_welcome_content_bundle_v219", "wcb_welcome_content_grant_v219", "wcb_welcome_content_source_v219"] },
  "workWelcomeCrud.ts": { sha256: "b41943575c056213f6802b6ed9fefeb4fa5044053ecb9231868c6763879286bb", tables: ["wcb_welcome_receipt_v220", "wcb_welcome_tombstone_v220", "wcb_welcome_tx_cap_v220"] },
  "workWelcomeOutcome.ts": { sha256: "d1b59e1c20e334f268ec0c9d85860086b2ebe0ad6035ede326c256c76c9672ad", tables: ["wcb_welcome_wire_v225"] },
  "workWelcomeReservation.ts": { sha256: "829558ae4fd787a3d5bb226a914d55eb0c3ba0fe76a9aa09e002e7f774cfb5a6", tables: ["wcb_welcome_reservation_v227"] },
};

export function reviewedLaterDeclarations(sources: Array<{name: string; sql: string}>) {
  const modules = sources.filter(({name}) => Object.hasOwn(laterDeclarations, name));
  const sourceNames = modules.map(({name}) => name);
  assert.deepEqual(sourceNames, Object.keys(laterDeclarations).sort());
  const tableNames = modules.flatMap(({name,sql}) => {
    const expected = laterDeclarations[name]!;
    assert.equal(digest(sql), expected.sha256, 'Later declaration source differs: ' + name);
    const tables = [...parseCreateTables(sql, 'postgres').keys()].sort();
    assert.deepEqual(tables, expected.tables, 'Later table declarations differ: ' + name);
    return tables;
  }).sort();
  assert.equal(sourceNames.length, 19);
  assert.equal(new Set(tableNames).size, 33);
  return {sourceNames, tableNames};
}
