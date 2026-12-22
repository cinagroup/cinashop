import { execFileSync } from "node:child_process";
import { readFileSync, readdirSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { resolveSchemaDeclarations } from "../scripts/data-migration/schema-declaration-resolution";
import { extractStaticMigrationSql } from "../scripts/data-migration/schema-source-extraction";
import { proveStaticSqlConstants, sourceProofSha256 as sha } from "../scripts/data-migration/schema-constant-source-proof";
import { beforeReleaseDeclarations } from "../scripts/schema-release-declarations";
import { collectSchemaDeclarationResolution, main } from "../scripts/schema-constant-source-proof-report";

const source = (sourceText: string, sourceName = "src/migrations/synthetic.ts") => ({ sourceName, sourceText });
const body = "BEGIN RETURN NEW; END";
const binding = "export const BODY = `" + body + "`;\n";
const table = "CREATE TABLE public.test_table (id integer PRIMARY KEY);";
const guard = "CREATE FUNCTION public.test_guard() RETURNS trigger LANGUAGE plpgsql AS $guard$${BODY}$guard$;";
const declaration = (sql: string) => "export const GOOD_SQL = `" + sql + "`;";
const example = binding + declaration(table + "\n" + guard);
const hash = (data: unknown) => sha(JSON.stringify(data));

describe("static table declarations with complete constant function bodies", () => {
  it("matches the original source positions and checks every digest without emitting SQL", () => {
    const file = source("// 前置 😀\n" + example);
    const { sourceName, sourceText } = file;
    const original = extractStaticMigrationSql(sourceText, sourceName);
    const result = resolveSchemaDeclarations([file]);
    expect(result.originalUnresolved).toEqual(original.unresolved);
    expect(result.originalUnresolved).toHaveLength(1);
    expect(result.unresolved).toEqual([]);
    expect(result.staticSqlLiterals).toHaveLength(0);
    expect(result.provenTableNames).toEqual(["test_table"]);
    expect(result.provenDeclarations).toHaveLength(1);
    const proof = result.provenDeclarations[0];
    expect(proof).toEqual(proveStaticSqlConstants(sourceText, sourceName)[0].metadata);
    const exact = table + "\n" + guard.replace("${BODY}", body);
    expect(proof).toMatchObject({ sourceName, sourceSha256: sha(sourceText), symbol: "GOOD_SQL",
      valueBytes: Buffer.byteLength(exact), valueSha256: sha(exact), expressionKind: "TemplateExpression",
      unresolvedReason: "interpolated-template" });
    expect(proof.dependencies.map(dep => dep.symbol)).toEqual(["BODY"]);
    for (const part of [proof.declaration, proof.expression, proof.dependencies[0].declaration, proof.dependencies[0].initializer]) {
      expect(part.sourceName).toBe(sourceName);
      expect(sha(sourceText.slice(part.start, part.end))).toBe(part.sha256);
    }
    expect(JSON.stringify(result)).not.toMatch(/CREATE TABLE|CREATE FUNCTION|BEGIN RETURN|PRIMARY KEY/);
  });

  it.each([
    ["call", example.replace("${BODY}", "${buildBody()}")],
    ["computed expression", example.replace("${BODY}", "${BODY + ''}")],
    ["tagged template", example.replace("GOOD_SQL = `", "GOOD_SQL = String.raw`")],
    ["import", example.replace(binding, "import { BODY } from './other';\n")],
    ["forward reference", example.slice(binding.length) + "\n" + binding],
    ["mutable reference", example.replace("const BODY", "let BODY")],
    ["overwritten binding", example + "\nBODY = 'other';"],
    ["shadowed binding", example + "\nfunction other(BODY: string) { return BODY; }"],
    ["duplicate binding", binding + example],
    ["property", example.replace("${BODY}", "${db.BODY}")],
    ["second substitution of one body", binding + declaration(table + guard + guard.replace("test_guard", "other_guard"))],
    ["partial body", example.replace("${BODY}", "BEGIN ${BODY} END")],
    ["mismatched dollar tags", example.replace("$guard$;", "$other$;")],
    ["closing tag inside body", example.replace(body, "BEGIN $guard$; END")],
    ["escaped template text", example.replace(body, "BEGIN\\nRETURN NEW; END")],
    ["comment in SQL", example.replace(table, "/* scope */ " + table)],
    ["table after interpolation", binding + declaration(guard + "\n" + table)],
    ["interpolated table name", example.replace("public.test_table", "public.${BODY}")],
    ["duplicate table in one value", example.replace(table, table + "\n" + table)],
    ["dynamic function body", example.replace(body, "BEGIN EXECUTE format('SELECT %I', target); END")],
    ["dynamic tail", binding + declaration(table + "\n" + guard + "\nDO $x$ BEGIN EXECUTE cmd; END $x$;")],
  ])("retains every unresolved range for %s", (_label, input) => {
    const file = source(input);
    const original = extractStaticMigrationSql(input, file.sourceName);
    const result = resolveSchemaDeclarations([file]);
    expect(original.unresolved.length).toBeGreaterThan(0);
    expect(result.originalUnresolved).toEqual(original.unresolved);
    expect(result.unresolved).toEqual(original.unresolved);
    expect(result.provenDeclarations).toHaveLength(0);
    expect(result.provenTableNames).toHaveLength(0);
  });

  it.each([
    ["quoted name", 'const text = `CREATE TABLE IF NOT EXISTS "public"."test_table" (id bigint);`;'],
    ["same declaration", example.replace("GOOD_SQL", "OTHER_SQL")],
    ["conflicting declaration", example.replace("GOOD_SQL", "OTHER_SQL").replace("integer", "bigint")],
    ["existing literal", "export const EXISTING_SQL = `" + table + "`;"],
    ["raw source", "const existing = `" + table.replace("integer", "bigint") + "`;"],
  ])("rejects overlapping names in either order across files with %s", (_label, input) => {
    const first = source(example);
    const second = source(input, "src/migrations/another.ts");
    for (const files of [[first, second], [second, first]]) {
      const result = resolveSchemaDeclarations(files);
      expect(result.provenDeclarations).toHaveLength(0);
      expect(result.provenTableNames).toHaveLength(0);
      expect(result.unresolved).toEqual(files.flatMap(f => extractStaticMigrationSql(f.sourceText, f.sourceName).unresolved));
    }
  });

  it("retains all members when one table overlaps a split constant in another file", () => {
    const multi = source(binding + declaration(table + table.replace("test_table", "other_table") + guard));
    const split = source('const PART = "CREATE TA"; export const OTHER_SQL = PART + "BLE public.other_table (id bigint);";',
      "src/migrations/split.ts");
    const result = resolveSchemaDeclarations([multi, split]);
    expect(result.provenDeclarations).toHaveLength(0);
    expect(result.unresolved).toEqual(result.originalUnresolved);
    expect(result.unresolved).toHaveLength(2);
    expect(() => resolveSchemaDeclarations([multi, multi])).toThrow(/Duplicate migration declaration source/);
  });

  it("does not consume unrelated anonymous templates, literals or other files' unknowns", () => {
    const sources = [source(example + "\nfunction later(role: string) { return `GRANT USAGE ON SCHEMA public TO ${role}`; }"),
      source("export const OTHER_SQL = call();\nexport const OLD_SQL = `CREATE TABLE public.old_entry (id integer);`;",
        "src/migrations/other.ts")];
    const result = resolveSchemaDeclarations(sources);
    expect(result.provenDeclarations.map(p => p.symbol)).toEqual(["GOOD_SQL"]);
    expect(result.originalUnresolved.map(r => r.symbol)).toEqual(["GOOD_SQL", undefined, "OTHER_SQL"]);
    expect(result.unresolved).toEqual(result.originalUnresolved.slice(1));
    expect(result.staticSqlLiterals.map(item => item.symbol)).toEqual(["OLD_SQL"]);
  });

  it("refuses syntax recovery before reporting a partial proof", () => {
    expect(() => resolveSchemaDeclarations([source(example + "\nexport const BAD_SQL = `")]))
      .toThrow(/Invalid TypeScript migration declaration source/);
  });

  it("partitions the full historical declaration scan once and preserves every remaining range in order", () => {
    const root = resolve(import.meta.dirname, "..");
    const paths = ["src/services/MigrationService.ts",
      ...readdirSync(resolve(root, "src/migrations")).filter(name => name.endsWith(".ts")).sort()
        .map(name => "src/migrations/" + name)];
    expect(paths).toHaveLength(463);
    const maintenance = readdirSync(resolve(root, "src/migrations/maintenance")).filter(name => name.endsWith(".sql"))
      .map(name => "src/migrations/maintenance/" + name);
    const live = new Map([...paths, ...maintenance].map(path =>
      ["workers-ts/" + path, readFileSync(resolve(root, path), "utf8")] as const));
    // The earlier scan and the complete current scan below are independent.
    const previous = beforeReleaseDeclarations(live);
    if (!previous) throw Error("Missing release transition");
    for (const file of ["adminWorkChannelCreate.ts", "maintenance/0211_ordinary_level_tasks.sql",
      "auditRuntimeBusinessPrivileges.ts"]) {
      const key = "workers-ts/src/migrations/" + file;
      const changed = new Map(live);
      changed.set(key, live.get(key) + "\n");
      expect(() => beforeReleaseDeclarations(changed)).toThrow();
      changed.delete(key);
      expect(() => beforeReleaseDeclarations(changed)).toThrow();
    }
    const files = paths.filter(path => previous.has("workers-ts/" + path))
      .map(path => source(previous.get("workers-ts/" + path)!, path));
    expect(files).toHaveLength(440);
    const { originalUnresolved, unresolved, provenDeclarations, provenTableNames, staticSqlLiterals } =
      resolveSchemaDeclarations(files);
    expect(originalUnresolved).toHaveLength(649);
    expect(staticSqlLiterals).toHaveLength(46);
    expect(provenDeclarations).toHaveLength(47);
    expect(hash(provenDeclarations)).toBe("2d2b504cfda7dbd6ea510624efbafb95059a02f7d051090c5f08ba1e21ef9ed4");
    expect(provenDeclarations.reduce((sum, p) => sum + p.dependencies.length, 0)).toBe(50);
    expect(provenDeclarations.reduce((sum, p) => sum + p.valueBytes, 0)).toBe(123234);
    expect(provenTableNames).toHaveLength(60);
    expect(sha([...provenTableNames].sort().join("\n"))).toBe("872c0ae8230f53ac4a08c36c872bb68d7877eef8e7b1ec0a927dad51ff55356e");
    expect(unresolved).toHaveLength(602);
    expect(hash(unresolved)).toBe("c9c7ea556a740ee29c3ed1392ebc3eb567bca97b736ed3775555012c8a2fa9e9");
    expect(unresolved.filter(r => !r.symbol)).toHaveLength(421);
    expect(unresolved.map(r => r.symbol)).toEqual(expect.arrayContaining([
      "SUPPLIER_MANUAL_REFUND_SQL", "CUSTOMER_USER_OPERATION_SQL", "PRODUCT_VIDEO_UPLOAD_SQL",
      "SUPPLIER_VIDEO_UPLOAD_SQL", "INVOICE_EVIDENCE_SQL", "ROUTINE_VIRTUAL_SHIPPING_STRUCTURE_SQL",
    ]));
    const retained = originalUnresolved.filter(r => !provenDeclarations.some(p =>
      p.sourceName === r.sourceName && p.symbol === r.symbol && p.unresolvedReason === r.reason &&
      p.expression.start === r.start && p.expression.end === r.end));
    expect(hash(retained)).toBe(hash(unresolved));
    expect(JSON.stringify(provenDeclarations)).not.toMatch(/CREATE TABLE|CREATE FUNCTION|PRIMARY KEY/);
  }, 30_000);
});

it("binds the metadata-only report to the full selected commit without changing the strict comparison", () => {
  const root = resolve(import.meta.dirname, "..");
  const git = (revision: string) => new TextDecoder().decode(
    execFileSync("git", ["-C", root, "rev-parse", revision])).trim();
  const head = git("HEAD");
  const report = collectSchemaDeclarationResolution(root, head);
  expect(report).toMatchObject({
    candidateHead: head, candidateTree: git("HEAD^{tree}"),
    originalComparison: { unresolved: 667, staticLiterals: 49, workerOnly: 110 },
    strictGateChanged: false, installationEquivalenceProven: false, completeStaticExtractionProven: false,
  });
  expect(report.cohort).toMatchObject({files:677,topLevelTypeScript:463,numberedRootSql:183,explicitMaintenanceSql:31});
  expect(report.originalUnresolvedSha256).toBe("65a7ccef1aaa714caff2837b91a4bdd4905be3b0b33e7f5979b56a9c210cd7ca");
  expect(report.provenDeclarations).toHaveLength(47);
  expect(report.unresolved).toHaveLength(620);
  expect(hash(report.provenDeclarations)).toBe("2d2b504cfda7dbd6ea510624efbafb95059a02f7d051090c5f08ba1e21ef9ed4");
  expect(hash(report.unresolved)).toBe("e2753d799938669b821eb3ee44cffa77f68f15f8892737aea601b3940f51b2a0");
  expect(report.provenTableNames).toHaveLength(60);
  expect(JSON.stringify(report)).not.toMatch(/CREATE TABLE|CREATE FUNCTION|PRIMARY KEY|"sql":/);
  expect(() => main(["--declarations-head", head.slice(0, 8)])).toThrow();
  expect(() => main(["--declarations-head", head, "--override"])).toThrow();
}, 90_000);
