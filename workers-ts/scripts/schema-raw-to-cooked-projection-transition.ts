/**
 * Exact successor/source-history bridge for three reviewed schema projections.
 * This metadata-only proof neither evaluates migration modules nor grants
 * schema-audit or installed-catalog authority. No arbitrary history input.
 */
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import ts from "typescript";

export const PROJECTION_TRANSITION_FIXTURE = "test/fixtures/schema-raw-to-cooked-projection-transition-20261207.json";
export const HISTORICAL_RAW_PROJECTION_FIXTURE = "test/fixtures/schema-conditional-raw-template-source-pairs-20261207.json";
export const HISTORICAL_CONSTANT_PROJECTION_FIXTURE = "test/fixtures/schema-constant-source-proof-20261206.json";
const TRANSITION_SHA = "a6799c08151f7541cf32fb114aa8dba959cbaf0ff4ea80020c84e96c074dae04";
const HISTORICAL_RAW_SHA = "b62a2dccebe5b80ba2c32c5d5f79efb0803f223e385e44947b80df40085bdc03";
const HISTORICAL_CONSTANT_SHA = "1611cf1a930f415a6e4f9f17f3bfdf9256e97a5362b3707d17b8bd424fb2b5df";
const INTERPRETATION = "exact-public-static-cooked-projection-source-transition-not-installed-catalog";
const allowed = [
  ["workClientCurrentProjection.ts", "WORK_CLIENT_CURRENT_PROJECTION_SQL", "0115_work_client_current_projection.sql"],
  ["workExternalTagCurrentProjection.ts", "WORK_EXTERNAL_TAG_CURRENT_PROJECTION_SQL", "0117_work_external_tag_current_projection.sql"],
  ["workGroupChatCurrentProjection.ts", "WORK_GROUP_CHAT_CURRENT_PROJECTION_SQL", "0116_work_group_chat_current_projection.sql"],
].map(([file, symbol, numbered]) => [`workers-ts/src/migrations/${file}`, symbol, `workers-ts/migrations/${numbered}`]);

const decoder = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true });
const sha = (value: string | Uint8Array) => createHash("sha256").update(value).digest("hex");
const blob = (value: Uint8Array) => createHash("sha1").update("blob " + value.byteLength + "\0").update(value).digest("hex");
const reject = (message: string): never => { throw new Error("Cooked projection transition rejected: " + message); };
function requireCheck(value: unknown, reason: string): asserts value {
  if (!value) reject(reason);
}
function canonical(value: Uint8Array | string): string {
  const bytes = typeof value === "string" ? Buffer.from(value, "utf8") : Buffer.from(value);
  let text: string;
  try { text = decoder.decode(bytes); } catch { return reject("invalid UTF-8"); }
  requireCheck(bytes.byteLength <= 4_000_000 && !text.startsWith("\uFEFF") && !text.includes("\r") &&
    !/[\uD800-\uDFFF]/u.test(text) && Buffer.from(text).equals(bytes) &&
    (typeof value !== "string" || value === text), "noncanonical LF UTF-8");
  return text;
}
function fixtureJson<T>(workerRoot: string, path: string, expected: string): T {
  const bytes = readFileSync(resolve(workerRoot, path));
  requireCheck(sha(bytes) === expected, "fixture bytes differ");
  try { return JSON.parse(canonical(bytes)) as T; } catch { return reject("fixture parse"); }
}

export interface ProjectionTransitionRow {
  file: string; symbol: string; numberedFile: string;
  sourceBytes: number; sourceSha256: string; gitBlob: string;
  expressionStart: number; expressionEnd: number; expressionSha256: string;
  cookedBytes: number; cookedSha256: string;
}
export interface ProjectionTransitionFixture {
  version: 1; historicalCandidate: string; historicalTree: string;
  historicalRawFixtureSha256: string; historicalConstantFixtureSha256: string;
  interpretation: typeof INTERPRETATION;
  oldCohortSha256: string; currentCohortSha256: string;
  oldUnresolved: number; currentUnresolved: number;
  oldStaticLiterals: number; currentStaticLiterals: number;
  strictGateChanged: false; installationEquivalenceProven: false; completeStaticExtractionProven: false;
  rows: ProjectionTransitionRow[];
}
interface HistoricalPair {
  source: {
    file: string; symbol: string; sourceBytes: number; sourceSha256: string; gitBlob: string;
    expressionStart: number; expressionEnd: number; expressionSha256: string; rawBytes: number; rawSha256: string;
  };
  numbered: {
    file: string; gitBlob: string; bytes: number; sha256: string;
    leadingCommentOnlyPrefixBytes: number;
  };
  createTableCount: number;
}

export function readProjectionTransitionFixture(workerRoot: string): ProjectionTransitionFixture {
  const fixture = fixtureJson<ProjectionTransitionFixture>(workerRoot, PROJECTION_TRANSITION_FIXTURE, TRANSITION_SHA);
  // Both historical witnesses are fixed and remain separate from this
  // successor. Refuse an edited fixture even if the current three files match.
  fixtureJson(workerRoot, HISTORICAL_CONSTANT_PROJECTION_FIXTURE, HISTORICAL_CONSTANT_SHA);
  requireCheck(fixture.version === 1 && fixture.historicalCandidate === "8d312d6270d4d7fe90fdef6ad6062768c8f2efbf" &&
    fixture.historicalTree === "b77e8b721956718eaacf18525f360713877635cf" &&
    fixture.historicalRawFixtureSha256 === HISTORICAL_RAW_SHA && fixture.historicalConstantFixtureSha256 === HISTORICAL_CONSTANT_SHA &&
    fixture.interpretation === INTERPRETATION && fixture.strictGateChanged === false &&
    fixture.installationEquivalenceProven === false && fixture.completeStaticExtractionProven === false &&
    fixture.oldUnresolved === 659 && fixture.currentUnresolved === 656 &&
    fixture.oldStaticLiterals === 36 && fixture.currentStaticLiterals === 39 &&
    JSON.stringify(fixture.rows.map(row => [row.file, row.symbol, row.numberedFile])) === JSON.stringify(allowed),
  "transition identity differs");
  return fixture;
}

/** Accept only the three exact complete successor sources and their unchanged
 * numbered root bytes. Return the exact predecessor source, transiently, for
 * the historical-only proof. All current reports must use the actual source.
 * No Git predecessor checkout is necessary, including in a shallow checkout.
 */
export function projectCookedProjectionToRaw(
  workerRoot: string, file: string, currentInput: Uint8Array | string, numberedInput: Uint8Array | string,
): string {
  const fixture = readProjectionTransitionFixture(workerRoot);
  const row = fixture.rows.find(entry => entry.file === file);
  requireCheck(row, "source is not an admitted projection");
  const previous = fixtureJson<{ rows: HistoricalPair[] }>(workerRoot, HISTORICAL_RAW_PROJECTION_FIXTURE, HISTORICAL_RAW_SHA);
  const oldRows = previous.rows.filter(pair => pair.source.file === file && pair.source.symbol === row.symbol);
  requireCheck(oldRows.length === 1, "historical source identity differs");
  const old = oldRows[0];
  requireCheck(old.createTableCount > 0 && old.numbered.file === row.numberedFile &&
    old.numbered.leadingCommentOnlyPrefixBytes === 0 && old.numbered.bytes === old.source.rawBytes &&
    old.numbered.sha256 === old.source.rawSha256 && row.cookedBytes === old.source.rawBytes &&
    row.cookedSha256 === old.source.rawSha256, "historical numbered/body identity differs");

  const current = canonical(currentInput), currentBytes = Buffer.from(current, "utf8");
  const numbered = canonical(numberedInput), numberedBytes = Buffer.from(numbered, "utf8");
  requireCheck(currentBytes.byteLength === row.sourceBytes && sha(currentBytes) === row.sourceSha256 &&
    blob(currentBytes) === row.gitBlob, "complete current source differs");
  requireCheck(numberedBytes.byteLength === old.numbered.bytes && sha(numberedBytes) === old.numbered.sha256 &&
    blob(numberedBytes) === old.numbered.gitBlob, "complete numbered SQL differs");
  const parsed = ts.createSourceFile(file, current, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS);
  requireCheck(!(parsed as ts.SourceFile & { parseDiagnostics: readonly ts.Diagnostic[] }).parseDiagnostics.length,
    "invalid current declaration syntax");
  const matches = parsed.statements.flatMap(statement => ts.isVariableStatement(statement)
    ? statement.declarationList.declarations.map(declaration => ({ statement, declaration })) : [])
    .filter(({ declaration }) => ts.isIdentifier(declaration.name) && declaration.name.text === row.symbol);
  requireCheck(matches.length === 1, "current declaration is not unique");
  const { statement, declaration } = matches[0];
  const expr = declaration.initializer;
  requireCheck(Boolean(statement.declarationList.flags & ts.NodeFlags.Const) &&
    statement.declarationList.declarations.length === 1 &&
    statement.modifiers?.some(modifier => modifier.kind === ts.SyntaxKind.ExportKeyword) &&
    declaration.type?.kind === ts.SyntaxKind.StringKeyword && expr && ts.isNoSubstitutionTemplateLiteral(expr),
  "not an explicitly typed cooked exported constant");
  requireCheck(expr.getStart(parsed) === row.expressionStart && expr.end === row.expressionEnd &&
    sha(current.slice(row.expressionStart, row.expressionEnd)) === row.expressionSha256,
  "current expression range differs");
  const cooked = Buffer.from(expr.text, "utf8");
  requireCheck(cooked.byteLength === row.cookedBytes && sha(cooked) === row.cookedSha256 &&
    cooked.equals(numberedBytes), "cooked and numbered bytes differ");
  // The inverse is deliberately restricted to the exact changed declaration
  // boundary and the exact numbered SQL body (no trim, normalization or edits).
  const prefix = current.slice(0, row.expressionStart);
  requireCheck(prefix.endsWith("export const " + row.symbol + ": string = "), "current declaration prefix differs");
  const historicalPrefix = prefix.slice(0, -": string = ".length) + " = ";
  const historicalExpression = "String.raw`" + expr.text + "`";
  const historical = historicalPrefix + historicalExpression + current.slice(row.expressionEnd);
  const historicalBytes = Buffer.from(historical, "utf8");
  requireCheck(historicalPrefix.length === old.source.expressionStart &&
    historicalPrefix.length + historicalExpression.length === old.source.expressionEnd &&
    sha(historicalExpression) === old.source.expressionSha256 && historicalBytes.byteLength === old.source.sourceBytes &&
    sha(historicalBytes) === old.source.sourceSha256 && blob(historicalBytes) === old.source.gitBlob,
  "exact historical source differs");
  return historical;
}
