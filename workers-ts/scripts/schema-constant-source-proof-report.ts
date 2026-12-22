/**
 * Supplemental metadata-only declaration proof. Explicitly not installation
 * equivalence, migration execution, a replacement for schema-audit, or a
 * reason to waive its existing failures.
 */
import { beforeReleaseDeclarations } from "./schema-release-declarations.js";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { resolveSchemaDeclarations } from "./data-migration/schema-declaration-resolution.js";
import { extractStaticMigrationSql } from "./data-migration/schema-source-extraction.js";
import { comparePostgresDefinitions, parseCreateTables } from "./data-migration/schema-audit.js";
import { proveStaticSqlConstants, proveExplicitMaintenancePair, sourceProofSha256,
  type ExplicitMaintenancePair, type StaticConstantProofMetadata } from "./data-migration/schema-constant-source-proof.js";
import { PROJECTION_TRANSITION_FIXTURE, HISTORICAL_RAW_PROJECTION_FIXTURE, HISTORICAL_CONSTANT_PROJECTION_FIXTURE,
  readProjectionTransitionFixture, projectCookedProjectionToRaw } from "./schema-raw-to-cooked-projection-transition.js";
import { COOKED_DDL_COHORT_SHA256, OUTBOX_REVIEW_DDL_COHORT_SHA256,
  reconstructCookedDdlPredecessor, reconstructOutboxReviewPredecessor } from "./schema-cooked-ddl-successor.js";

const decoder = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true });
const utf8 = new TextEncoder();
const BASELINE_FIXTURE = "test/fixtures/schema-constant-source-proof-20261206.json";
const REPO_WORKER = "workers-ts/";
const MAX_FILE_BYTES = 4_000_000;
const MAX_COHORT_FILES = 2_000;
const MANIFEST_INPUT = "scripts/data-migration/manifest.ts";
const CITY_TIMESTAMP_MANIFEST_SUCCESSOR = {
  path: MANIFEST_INPUT,
  predecessor: {
    head: "be40d20224635b7619c838cf4a09542664482cad",
    tree: "a1e8170515c39f2a9fd4324b84b7fbf4fa88112d",
    blob: "c7f05fecae9834512127fd63bdcaa02d021c5a97",
    bytes: 35_420,
    sha256: "9668231ce2b89336befab2780e63dbb962df3012d474437194a99296e23a79f1",
  },
  current: {
    head: "e6d73b051c9dcef529d65faff79bb07ae35bed1e",
    tree: "9a481e6acab9c028b23a703923893c7f487fc968",
    blob: "13ed5308d95fd601126e46e3f9a3de5c8d4f62b8",
    bytes: 35_543,
    sha256: "4f569f1f5985698d230306e644b202dfe47cc80193e00bd3582e868c5acf0761",
  },
} as const;
const CITY_TIMESTAMP_MANIFEST_INVERSE = [
  {
    offset: 878,
    after: '    Record<string, "numeric_string_to_integer" | "epoch_string_to_timestamp" | "mysql_timestamp_to_epoch_seconds">\n',
    before: '    Record<string, "numeric_string_to_integer" | "epoch_string_to_timestamp">\n',
  },
  {
    offset: 3647,
    after: '    columnConversions: { create_time: "mysql_timestamp_to_epoch_seconds" },\n' +
      '    note: "The PHP order path expands city_area.path into ancestor IDs for shipping rules; create_time preserves the MySQL TIMESTAMP instant as epoch seconds.",\n',
    before: '    note: "The PHP order path expands city_area.path into ancestor IDs for shipping rules; create_time is converted from timestamp to epoch seconds.",\n',
  },
  {
    offset: 35484,
    after: 'export const MIGRATION_MANIFEST_VERSION = "2026-08-11.58";\n',
    before: 'export const MIGRATION_MANIFEST_VERSION = "2026-08-11.57";\n',
  },
] as const;
const MYSQL2_RELEASE_INPUTS = {
  "package.json": "619cde417c588fc5656ff50a353146ead826fd3846c6d5e54917abd2cd2803e1",
  "package-lock.json": "06a1c7f49057c617e8264b17e5e4dfe5b55717953f9332a23daae8bd3703f971",
} as const;
const PROTECTED_GATE_INPUTS = [
  "scripts/data-migration/schema-source-extraction.ts",
  "scripts/data-migration/schema-audit.ts",
  MANIFEST_INPUT,
  "scripts/mysql-to-postgres.ts",
  "package.json",
  "package-lock.json",
] as const;

export interface CohortBinding {
  files: number;
  topLevelTypeScript: number;
  numberedRootSql: number;
  explicitMaintenanceSql: number;
  immutableEntriesSha256: string;
}
interface PairMetadata extends ExplicitMaintenancePair {
  tableCount: number;
  workerOnlyTableCount: number;
  declaredTableNamesSha256: string;
}
export interface SourceProofFixture {
  version: 1;
  baselineHead: string;
  baselineTree: string;
  cohort: CohortBinding;
  protectedGateInputsSha256: Record<string, string>;
  existing: {
    unresolved: number;
    staticLiterals: number;
    externalTables: number;
    workerDeclaredTables: number;
    externalOnly: number;
    workerOnly: number;
    columnDrift: number;
    workerOnlyNamesSha256: string;
  };
  supplemental: {
    provenConstants: number;
    recognizedCreateTableExpressions: number;
    proofMetadataSha256: string;
    exactMaintenancePairs: number;
    pairedWorkerOnlyTables: number;
    pairedWorkerOnlyNamesSha256: string;
  };
  maintenancePairs: PairMetadata[];
}
export interface SourceProofReport {
  version: 1;
  candidateHead: string;
  candidateTree: string;
  interpretation: "supplemental-source-proof-not-installed-catalog";
  cohort: CohortBinding;
  protectedGateInputsSha256: Record<string, string>;
  existing: SourceProofFixture["existing"];
  supplemental: SourceProofFixture["supplemental"];
  maintenancePairs: PairMetadata[];
  proofMetadata: StaticConstantProofMetadata[];
  installationEquivalenceProven: false;
  completeStaticSqlExtraction: false;
  unresolvedListExhaustive: false;
  strictGateChanged: false;
  maintenanceIncludedInNumberedRootComparison: false;
}

function assert(condition: unknown, message: string): asserts condition {
  if (!condition) throw new Error(message);
}
function exactHash(value: string) { return /^[a-f0-9]{40}$/u.test(value) && value.length === 40; }
function encodeMetadata(value: unknown) { return JSON.stringify(value); }

function gitRead(root: string, ...args: string[]) {
  return decoder.decode(execFileSync("git", ["-C", root, ...args], {
    maxBuffer: 32 * 1024 * 1024,
    // Node child env is intentionally this partial allowlist, not the Worker
    // application bindings required by the generated ProcessEnv augmentation.
    env: ({ PATH: process.env.PATH ?? "/usr/bin:/bin", HOME: process.env.HOME ?? "", GIT_OPTIONAL_LOCKS: "0",
      GIT_CONFIG_NOSYSTEM: "1", GIT_CONFIG_GLOBAL: "/dev/null" } satisfies Record<
        "PATH" | "HOME" | "GIT_OPTIONAL_LOCKS" | "GIT_CONFIG_NOSYSTEM" | "GIT_CONFIG_GLOBAL", string
      >) as unknown as NodeJS.ProcessEnv,
  }));
}

/** Only exact Git-tracked public Worker SQL/TS cohorts. No source-schema input,
 * private PHP paths, env overrides, module evaluation, or arbitrary files. */
interface TrackedSourceProofInputs {
  root: string;
  candidateHead: string;
  candidateTree: string;
  protectedGateInputsSha256: Record<string, string>;
  typescript: string[];
  numbers: string[];
  maintenance: string[];
  ordered: string[];
  inputs: Map<string, string>;
}
function readTrackedSourceProofInputs(workerRoot: string, candidateHead: string): TrackedSourceProofInputs {
  assert(exactHash(candidateHead), "A full exact Git candidate SHA is required");
  const root = gitRead(workerRoot, "rev-parse", "--show-toplevel").trim();
  assert(resolve(root, "workers-ts") === resolve(workerRoot), "Expected the repository Worker root");
  assert(gitRead(root, "rev-parse", candidateHead + "^{commit}").trim() === candidateHead, "Candidate commit identity mismatch");
  const candidateTree = gitRead(root, "rev-parse", candidateHead + "^{tree}").trim();
  // Bind the exact existing parser/gate and locked tool inputs. The current
  // imported parser source cannot drift from the selected Git candidate.
  const protectedGateInputsSha256: Record<string, string> = {};
  for (const path of PROTECTED_GATE_INPUTS) {
    const exact = gitRead(root, "show", candidateHead + ":" + REPO_WORKER + path);
    const current = decoder.decode(readFileSync(resolve(workerRoot, path)));
    assert(exact===current, "Protected gate working copy differs from selected candidate");
    protectedGateInputsSha256[path] = sourceProofSha256(exact);
  }
  const files = gitRead(root, "ls-tree", "-r", "-z", "--name-only", candidateHead, "--", "workers-ts/src/migrations", "workers-ts/migrations")
    .split("\0").filter(Boolean);
  const numbers = files.filter(p => /^workers-ts\/migrations\/\d+[^/]*\.sql$/iu.test(p)).sort();
  const maintenance = files.filter(p => /^workers-ts\/src\/migrations\/maintenance\/[^/]+\.sql$/u.test(p)).sort();
  const typescript = ["workers-ts/src/services/MigrationService.ts",
    ...files.filter(p => /^workers-ts\/src\/migrations\/[^/]+\.ts$/u.test(p)).sort()];
  const ordered = [...typescript, ...numbers, ...maintenance];
  assert(ordered.length <= MAX_COHORT_FILES && new Set(ordered).size === ordered.length, "Unexpected proof cohort shape");
  const inputs = new Map<string, string>();
  for (const file of ordered) {
    assert(file.startsWith(REPO_WORKER) && !file.includes("\n") && !file.includes("\r"), "Unexpected tracked migration path");
    const source = gitRead(root, "show", candidateHead + ":" + file);
    assert(utf8.encode(source).length <= MAX_FILE_BYTES, "Migration source exceeds supplemental proof bounds");
    inputs.set(file, source);
  }
  return { root,candidateHead,candidateTree,protectedGateInputsSha256,typescript,numbers,maintenance,ordered,inputs };
}

function deriveSourceProof(source: TrackedSourceProofInputs): SourceProofReport {
  const { candidateHead,candidateTree,protectedGateInputsSha256,typescript,numbers,maintenance,ordered,inputs } = source;
  const digestEntries = ordered.map(path => {
    const source = inputs.get(path)!;
    return { path, bytes: utf8.encode(source).length, sha256: sourceProofSha256(source) };
  });
  const cohort: CohortBinding = { files: ordered.length, topLevelTypeScript: typescript.length,
    numberedRootSql: numbers.length, explicitMaintenanceSql: maintenance.length,
    immutableEntriesSha256: sourceProofSha256(encodeMetadata(digestEntries)) };
  const extracts = typescript.map(path => extractStaticMigrationSql(inputs.get(path)!, path.slice(REPO_WORKER.length)));
  const existingLiterals = extracts.flatMap(x => x.staticSqlLiterals);
  const rawSources = typescript.map(path => inputs.get(path)!).join("\n");
  const externalSql = numbers.map(path => inputs.get(path)!).join("\n");
  // Exactly the existing raw+literal declaration comparison, not a changed gate.
  const drift = comparePostgresDefinitions(externalSql, [rawSources, ...existingLiterals.map(l => l.sql)].join("\n"));
  const only = new Set(drift.workerOnlyTables);
  const existing: SourceProofFixture["existing"] = {
    unresolved: extracts.reduce((n,x) => n+x.unresolved.length,0), staticLiterals: existingLiterals.length,
    externalTables: drift.externalTableCount, workerDeclaredTables: drift.workerTableCount,
    externalOnly: drift.externalOnlyTables.length, workerOnly: drift.workerOnlyTables.length,
    columnDrift: drift.columnDrift.length, workerOnlyNamesSha256: sourceProofSha256([...only].sort().join("\n")),
  };

  const proofs = typescript.flatMap(path => proveStaticSqlConstants(inputs.get(path)!, path.slice(REPO_WORKER.length)));
  const proofMetadata = proofs.map(p => p.metadata);
  const proofTableNames = proofs.map(p => [...parseCreateTables(p.value,"postgres").keys()].sort());
  const maintenancePairs: PairMetadata[] = [], pairedWorkerOnly = new Set<string>();
  for (const [index, proof] of proofs.entries()) {
    const pairs = maintenance.map(path => proveExplicitMaintenancePair(proof, path.slice(REPO_WORKER.length), inputs.get(path)!))
      .filter((p): p is ExplicitMaintenancePair => p !== null);
    assert(pairs.length <= 1, "Ambiguous explicit maintenance mapping (no one-to-one proof)");
    if (!pairs.length) continue;
    const tables = proofTableNames[index], workerOnlyTables = tables.filter(t => only.has(t));
    for (const name of workerOnlyTables) pairedWorkerOnly.add(name);
    maintenancePairs.push({ ...pairs[0], tableCount: tables.length, workerOnlyTableCount: workerOnlyTables.length,
      declaredTableNamesSha256: sourceProofSha256(tables.join("\n")) });
  }
  assert(new Set(maintenancePairs.map(p => p.maintenancePath)).size === maintenancePairs.length, "Duplicate explicit maintenance mapping");
  maintenancePairs.sort((a,b) => a.maintenancePath < b.maintenancePath ? -1 : a.maintenancePath > b.maintenancePath ? 1 : 0);
  const supplemental: SourceProofFixture["supplemental"] = {
    provenConstants: proofMetadata.length, recognizedCreateTableExpressions: proofTableNames.filter(t=>t.length>0).length,
    proofMetadataSha256: sourceProofSha256(encodeMetadata(proofMetadata)), exactMaintenancePairs: maintenancePairs.length,
    pairedWorkerOnlyTables: pairedWorkerOnly.size, pairedWorkerOnlyNamesSha256: sourceProofSha256([...pairedWorkerOnly].sort().join("\n")),
  };
  return { version:1,candidateHead,candidateTree,interpretation:"supplemental-source-proof-not-installed-catalog",
    cohort,protectedGateInputsSha256,existing,supplemental,maintenancePairs,proofMetadata,
    installationEquivalenceProven:false,completeStaticSqlExtraction:false,unresolvedListExhaustive:false,
    strictGateChanged:false,maintenanceIncludedInNumberedRootComparison:false };
}

/** The original collector still observes only actual exact Git-tracked sources. */
export function collectSchemaConstantSourceProof(workerRoot: string, candidateHead: string): SourceProofReport {
  return deriveSourceProof(readTrackedSourceProofInputs(workerRoot, candidateHead));
}

export interface SourceProofTransitionReport {
  version: 1;
  interpretation: "exact-public-static-cooked-projection-source-transition-not-installed-catalog";
  current: SourceProofReport;
  historicalD307: SourceProofReport;
  historicalD325?: SourceProofReport;
  historicalOutbox?: SourceProofReport;
  manifestSuccessor?: typeof CITY_TIMESTAMP_MANIFEST_SUCCESSOR;
  historicalSourceView: "three-pinned-inverses-from-current-exact-tracked-cohort-not-checkout" |
    "seven-pinned-inverses-from-current-exact-tracked-cohort-not-checkout" |
    "ten-pinned-inverses-from-current-exact-tracked-cohort-not-checkout";
  historicalCommitCheckoutObserved: false;
  convertedSymbols: string[];
  strictGateChanged: false;
  installationEquivalenceProven: false;
  completeStaticExtractionProven: false;
}

function verifyManifestImage(bytes: Buffer, image: { bytes: number; sha256: string; blob: string }) {
  assert(bytes.length === image.bytes && createHash("sha256").update(bytes).digest("hex") === image.sha256 &&
    createHash("sha1").update("blob " + bytes.length + "\0").update(bytes).digest("hex") === image.blob,
  "City timestamp manifest whole source differs");
}

/** Reconstruct the exact earlier manifest from the reviewed current bytes.
 * Shared by supplemental schema evidence and the selected historical App digest.
 */
export function projectCityTimestampManifestPredecessor(source: Uint8Array): Buffer {
  const bytes = Buffer.from(source);
  const binding = CITY_TIMESTAMP_MANIFEST_SUCCESSOR;
  verifyManifestImage(bytes, binding.current);

  const pieces: Buffer[] = [];
  let cursor = 0;
  for (const edit of CITY_TIMESTAMP_MANIFEST_INVERSE) {
    const after = Buffer.from(edit.after, "utf8");
    const end = edit.offset + after.length;
    assert(edit.offset >= cursor && bytes.subarray(edit.offset, end).equals(after),
      "City timestamp manifest exact inverse differs");
    pieces.push(bytes.subarray(cursor, edit.offset), Buffer.from(edit.before, "utf8"));
    cursor = end;
  }
  pieces.push(bytes.subarray(cursor));
  const predecessor = Buffer.concat(pieces);
  verifyManifestImage(predecessor, binding.predecessor);
  return predecessor;
}

function verifyManifestSuccessor(inputs: TrackedSourceProofInputs, historical: SourceProofFixture) {
  const currentDigest = inputs.protectedGateInputsSha256[MANIFEST_INPUT];
  const predecessorDigest = historical.protectedGateInputsSha256[MANIFEST_INPUT];
  if (currentDigest === predecessorDigest) return undefined;

  const binding = CITY_TIMESTAMP_MANIFEST_SUCCESSOR;
  const { root, candidateHead } = inputs;
  const ref = candidateHead + ":" + REPO_WORKER + binding.path;
  assert(currentDigest === binding.current.sha256 && predecessorDigest === binding.predecessor.sha256,
    "Supplemental proof fixture mismatch: protectedGateInputsSha256");
  assert(gitRead(root, "rev-parse", ref).trim() === binding.current.blob, "City timestamp manifest candidate blob differs");
  // The exact inverse uses the selected candidate bytes even in a shallow checkout.
  projectCityTimestampManifestPredecessor(Buffer.from(gitRead(root, "show", ref), "utf8"));
  return structuredClone(binding);
}

/** Reconstruct pinned predecessor declarations only for the D325 and D307 proofs.
 * The live comparison uses the exact selected Git candidate.
 */
export function collectSchemaConstantTransitionProof(workerRoot: string, candidateHead: string): SourceProofTransitionReport {
  return deriveTransitionProof(workerRoot, readTrackedSourceProofInputs(workerRoot, candidateHead));
}

function deriveTransitionProof(workerRoot: string, currentInputs: TrackedSourceProofInputs): SourceProofTransitionReport {
  const { candidateHead } = currentInputs;
  const transition = readProjectionTransitionFixture(workerRoot);
  // All three immutable fixture files must also be in the selected candidate;
  // the physical current fixture or an ad hoc old fixture is not sufficient.
  for (const path of [PROJECTION_TRANSITION_FIXTURE,HISTORICAL_RAW_PROJECTION_FIXTURE,HISTORICAL_CONSTANT_PROJECTION_FIXTURE]) {
    assert(gitRead(currentInputs.root, "show", candidateHead + ":" + REPO_WORKER + path) ===
      decoder.decode(readFileSync(resolve(workerRoot, path))), "Transition fixture differs from selected candidate");
  }
  const oldFixture = readSchemaConstantSourceProofFixture(workerRoot);
  assert(oldFixture.cohort.immutableEntriesSha256 === transition.oldCohortSha256 &&
    oldFixture.existing.unresolved === transition.oldUnresolved &&
    oldFixture.existing.staticLiterals === transition.oldStaticLiterals, "Historical aggregate fixture differs");
  // Keep the actual Git input hashes in the live report. Only the dated D307
  // and D325 reconstructions use the preceding toolchain. Refuse mixed pairs.
  const originalPins = { ...currentInputs.protectedGateInputsSha256 };
  const dependencyFiles = Object.keys(MYSQL2_RELEASE_INPUTS) as Array<keyof typeof MYSQL2_RELEASE_INPUTS>;
  const previous = dependencyFiles.every(path => originalPins[path] === oldFixture.protectedGateInputsSha256[path]);
  if (!previous) {
    for (const path of dependencyFiles) {
      assert(originalPins[path] === MYSQL2_RELEASE_INPUTS[path], "Supplemental proof fixture mismatch: protectedGateInputsSha256");
      originalPins[path] = oldFixture.protectedGateInputsSha256[path];
    }
  }
  const manifestSuccessor = verifyManifestSuccessor(currentInputs, oldFixture);
  // The older reports have 23 fewer TS inputs and two fewer maintenance files.
  // Restrict only their inventories after validating every individual successor.
  const earlier = beforeReleaseDeclarations(currentInputs.inputs);
  const historicalScope = earlier ? { ...currentInputs, inputs: earlier,
    typescript: currentInputs.typescript.filter(path => earlier.has(path)),
    maintenance: currentInputs.maintenance.filter(path => earlier.has(path)),
    ordered: currentInputs.ordered.filter(path => earlier.has(path)),
  } : currentInputs;
  const outboxReview = reconstructOutboxReviewPredecessor(currentInputs.root, historicalScope.inputs);
  if (earlier) assert(outboxReview, "Release inputs require the complete outbox predecessor");
  const ddlSuccessor = reconstructCookedDdlPredecessor(currentInputs.root, outboxReview?.before ?? historicalScope.inputs);
  if (outboxReview) {
    assert(ddlSuccessor && manifestSuccessor, "Outbox and review DDL requires the complete D325 source cohort");
  }
  const historicalInputs = ddlSuccessor?.before ?? new Map(historicalScope.inputs);
  for (const row of transition.rows) {
    assert(currentInputs.typescript.includes(row.file) && currentInputs.numbers.includes(row.numberedFile),
      "Transition pair is outside the tracked declaration cohort");
    const actualSource = currentInputs.inputs.get(row.file), numberedSource = currentInputs.inputs.get(row.numberedFile);
    assert(actualSource !== undefined && numberedSource !== undefined, "Transition source is missing");
    assert(decoder.decode(readFileSync(resolve(currentInputs.root,row.file))) === actualSource &&
      decoder.decode(readFileSync(resolve(currentInputs.root,row.numberedFile))) === numberedSource,
      "Transition projection or numbered worktree differs from selected candidate");
    historicalInputs.set(row.file, projectCookedProjectionToRaw(workerRoot, row.file, actualSource, numberedSource));
  }
  const historicalD307 = deriveSourceProof({ ...historicalScope, inputs: historicalInputs,
    protectedGateInputsSha256: manifestSuccessor ? { ...originalPins,
      [MANIFEST_INPUT]: manifestSuccessor.predecessor.sha256 } : originalPins,
    candidateHead: transition.historicalCandidate, candidateTree: transition.historicalTree });
  verifySchemaConstantSourceProof(historicalD307, oldFixture);
  const current = deriveSourceProof(currentInputs);
  const ddlSymbols = ddlSuccessor?.convertedSymbols ?? [];
  const successorFixture: SourceProofFixture = { ...oldFixture,
    protectedGateInputsSha256: manifestSuccessor ? { ...oldFixture.protectedGateInputsSha256,
      [MANIFEST_INPUT]: manifestSuccessor.current.sha256 } : oldFixture.protectedGateInputsSha256,
    cohort: { ...oldFixture.cohort, immutableEntriesSha256: ddlSuccessor ? COOKED_DDL_COHORT_SHA256 : transition.currentCohortSha256 },
    existing: { ...oldFixture.existing, unresolved: transition.currentUnresolved - ddlSymbols.length,
      staticLiterals: transition.currentStaticLiterals + ddlSymbols.length } };
  // Undo just the three later declarations for D325. Its independent source
  // digest and counts must still match before accepting the live successor.
  const liveFixture = previous ? successorFixture : { ...successorFixture,
    protectedGateInputsSha256: { ...successorFixture.protectedGateInputsSha256, ...MYSQL2_RELEASE_INPUTS } };
  let historicalD325: SourceProofReport | undefined;
  let historicalOutbox: SourceProofReport | undefined;
  if (outboxReview) {
    historicalD325 = deriveSourceProof({ ...historicalScope, inputs: outboxReview.before, protectedGateInputsSha256: originalPins,
      candidateHead: "b548609daa311311fdd3478c511b39a15eae16ee", candidateTree: "08d16ceadd8d247e848b63d395be1809ded272b6" });
    verifySchemaConstantSourceProof(historicalD325, successorFixture);
    const count = outboxReview.convertedSymbols.length;
    if (earlier) {
      historicalOutbox = deriveSourceProof({ ...historicalScope, protectedGateInputsSha256: originalPins,
        candidateHead: "fa8ba61741faeafb87ae79fef86dca9faa5a036d", candidateTree: "30898a929e7fb5bfc68d00bbf3a36dc226105455" });
      verifySchemaConstantSourceProof(current, { ...liveFixture,
        cohort: { files: 677, topLevelTypeScript: 463, numberedRootSql: 183, explicitMaintenanceSql: 31,
          immutableEntriesSha256: "4a9b26f7cd3862a6436b4deb13a185bcb91049d79a82099ea3d142da2decfb78" },
        existing: { ...oldFixture.existing, unresolved: 667, staticLiterals: 49, workerDeclaredTables: 397,
          workerOnly: 110, workerOnlyNamesSha256: "08721a59f3cd353ed148c93170d2776778ba8e147c8f87a3233fbadf83194250" },
        supplemental: { ...oldFixture.supplemental, provenConstants: 75,
          proofMetadataSha256: "8e16477af0e3315d2c65134d203f04ca8a67366d812be2c7c44694e83b89041b" } });
      const retained = current.proofMetadata.filter(row => earlier.has(REPO_WORKER + row.sourceName));
      assert(encodeMetadata(retained) === encodeMetadata(historicalOutbox.proofMetadata),
        "Historical declaration proof metadata differs");
    }
    verifySchemaConstantSourceProof(historicalOutbox ?? current, { ...(historicalOutbox ? successorFixture : liveFixture),
      cohort: { ...successorFixture.cohort, immutableEntriesSha256: OUTBOX_REVIEW_DDL_COHORT_SHA256 },
      existing: { ...successorFixture.existing, unresolved: successorFixture.existing.unresolved - count,
        staticLiterals: successorFixture.existing.staticLiterals + count } });
  } else {
    verifySchemaConstantSourceProof(current, liveFixture);
  }
  return { version: 1, interpretation: transition.interpretation, current, historicalD307,
    ...(historicalD325 ? { historicalD325 } : {}),
    ...(historicalOutbox ? { historicalOutbox } : {}),
    ...(manifestSuccessor ? { manifestSuccessor } : {}),
    historicalSourceView: outboxReview ? "ten-pinned-inverses-from-current-exact-tracked-cohort-not-checkout" :
      ddlSuccessor ? "seven-pinned-inverses-from-current-exact-tracked-cohort-not-checkout" :
      "three-pinned-inverses-from-current-exact-tracked-cohort-not-checkout",
    historicalCommitCheckoutObserved: false,
    convertedSymbols: [...transition.rows.map(row => row.symbol), ...ddlSymbols, ...(outboxReview?.convertedSymbols ?? [])],
    strictGateChanged: false,
    installationEquivalenceProven: false, completeStaticExtractionProven: false };
}

/** A changed, added, removed, ambiguous or mismatched definition is not
 * accepted by the immutable current cohort proof. */
export function verifySchemaConstantSourceProof(report: SourceProofReport, fixture: SourceProofFixture): void {
  assert(report.version===1 && fixture.version===1 && exactHash(fixture.baselineHead) && exactHash(fixture.baselineTree), "Invalid supplemental proof fixture version or baseline");
  for (const key of ["cohort","protectedGateInputsSha256","existing","supplemental","maintenancePairs"] as const)
    assert(encodeMetadata(report[key])===encodeMetadata(fixture[key]), "Supplemental proof fixture mismatch: "+key);
  assert(report.proofMetadata.length===report.supplemental.provenConstants &&
    sourceProofSha256(encodeMetadata(report.proofMetadata))===report.supplemental.proofMetadataSha256,
    "Supplemental expression proof metadata mismatch");
  assert(report.installationEquivalenceProven===false && report.completeStaticSqlExtraction===false &&
    report.unresolvedListExhaustive===false && report.strictGateChanged===false &&
    report.maintenanceIncludedInNumberedRootComparison===false, "Supplemental proof cannot grant installation authority");
}

export function readSchemaConstantSourceProofFixture(workerRoot: string): SourceProofFixture {
  return JSON.parse(decoder.decode(readFileSync(resolve(workerRoot,BASELINE_FIXTURE)))) as SourceProofFixture;
}

/** Partition the still-unresolved source locations without changing the
 * literal-only comparison, altering its exit status, or publishing SQL. */
export function collectSchemaDeclarationResolution(workerRoot: string, candidateHead: string) {
  const inputs = readTrackedSourceProofInputs(workerRoot, candidateHead);
  for (const path of ["scripts/data-migration/schema-declaration-resolution.ts",
    "scripts/data-migration/schema-constant-source-proof.ts", "scripts/schema-release-declarations.ts", "scripts/schema-constant-source-proof-report.ts"]) {
    const tracked = gitRead(inputs.root, "show", candidateHead + ":" + REPO_WORKER + path);
    assert(decoder.decode(readFileSync(resolve(workerRoot, path))) === tracked,
      "Declaration proof working copy differs from selected candidate");
  }
  const { current } = deriveTransitionProof(workerRoot, inputs);
  const scan = resolveSchemaDeclarations(inputs.typescript.map(path => ({
    sourceName: path.slice(REPO_WORKER.length), sourceText: inputs.inputs.get(path)!,
  })));
  const { originalUnresolved, provenDeclarations, provenTableNames, unresolved } = scan;
  assert(originalUnresolved.length === current.existing.unresolved &&
    scan.staticSqlLiterals.length === current.existing.staticLiterals &&
    originalUnresolved.length === provenDeclarations.length + unresolved.length,
    "Declaration source partition differs from the original scan");
  const constants = new Set(current.proofMetadata.map(encodeMetadata));
  assert(provenDeclarations.every(row => constants.has(encodeMetadata(row))),
    "Declaration proof is outside the immutable constant cohort");
  return {
    version: 1, candidateHead, candidateTree: current.candidateTree, cohort: current.cohort,
    interpretation: "supplemental-source-declarations-only",
    originalComparison: current.existing,
    originalUnresolvedSha256: sourceProofSha256(encodeMetadata(originalUnresolved)),
    provenDeclarations, provenTableNames, unresolved,
    strictGateChanged: false, installationEquivalenceProven: false, completeStaticExtractionProven: false,
  };
}

export function main(args: readonly string[]=process.argv.slice(2)): void {
  assert(args.length===2 && ["--head","--transition-head","--declarations-head"].includes(args[0]) && exactHash(args[1]),
    "Usage: schema-constant-source-proof-report.ts --head|--transition-head|--declarations-head <exact candidate SHA>");
  const workerRoot=resolve(dirname(fileURLToPath(import.meta.url)),"..");
  if (args[0] === "--declarations-head") {
    const report = collectSchemaDeclarationResolution(workerRoot, args[1]);
    process.stdout.write(JSON.stringify(report, null, 2) + "\n");
    return;
  }
  if (args[0] === "--transition-head") {
    const transition=collectSchemaConstantTransitionProof(workerRoot,args[1]);
    process.stdout.write(JSON.stringify(transition,null,2)+"\n");
    return;
  }
  const report=collectSchemaConstantSourceProof(workerRoot,args[1]);
  verifySchemaConstantSourceProof(report,readSchemaConstantSourceProofFixture(workerRoot));
  process.stdout.write(JSON.stringify(report,null,2)+"\n");
}

if (process.argv[1] && resolve(process.argv[1])===fileURLToPath(import.meta.url)) {
  try { main(); } catch {
    // Keep the CLI output metadata-only even on a malformed source.
    process.stderr.write("Supplemental schema source proof failed. Existing schema-audit unchanged.\n");
    process.exitCode=1;
  }
}
