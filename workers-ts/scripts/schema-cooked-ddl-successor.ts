import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { sourceProofSha256 } from "./data-migration/schema-constant-source-proof.js";
import { extractStaticMigrationSql } from "./data-migration/schema-source-extraction.js";

export const COOKED_DDL_COHORT_SHA256 = "5d7779d7a220ba6698fff695bbdea3abcf9f4f718fc3d4da8223cbbc8973591b";

// Three full outbox stages and the exact table/index segment of numbered 0184.
const declarations = [
  {
    file: "workers-ts/src/migrations/productStockEffects.ts",
    symbol: "PRODUCT_STOCK_EFFECTS_SQL",
    numbered: "workers-ts/migrations/0175_product_stock_effects.sql",
    before: "d7e0fe72d2378a47abec20951ab2853ba3b5cbb30d96cf3e6a3ece56494cfbdf",
    after: "9f8435964da8203c25a02fade251787ac2400f062983036a9232f55bae18af95",
    numberedSha: "31e2ec53cd275c77d8add059b89bd71c5d84871c3ce167ff48edc2abb56f35fc",
    start: 0,
    end: 4437,
  },
  {
    file: "workers-ts/src/migrations/productRecycleEffects.ts",
    symbol: "PRODUCT_RECYCLE_EFFECTS_SQL",
    numbered: "workers-ts/migrations/0177_product_recycle_effects.sql",
    before: "048e957691e934d92b26a142f301aafea6d3d6b52fc7d7607337214aeacd62ca",
    after: "d8ccfbc2d55f40106d677b8f472ac8a8baf7a99d333d23f7c725b23cfcef8f0b",
    numberedSha: "bd77226f8f5733e979483f4b0a5999a1c233ecfcdae230e5f8c20126d175b43c",
    start: 0,
    end: 4568,
  },
  {
    file: "workers-ts/src/migrations/productSaveEffects.ts",
    symbol: "PRODUCT_SAVE_EFFECTS_SQL",
    numbered: "workers-ts/migrations/0178_product_save_effects.sql",
    before: "cb04b623e0950f2653fe430a187bc568662b4d009e9cd30dd986e24b6d6e8043",
    after: "ac1a0843097d735819b291ebc0c8cacb8cff61d72d2df3053dcc6061e1acb7fb",
    numberedSha: "0fcf472e56130811dfdd7812aa718cd4e131cbc010e21d792f9c9e8b442f4319",
    start: 0,
    end: 4670,
  },
  {
    file: "workers-ts/src/migrations/purchasePhysicalOriginEvidence.ts",
    symbol: "PURCHASE_PHYSICAL_ORIGIN_TABLE_SQL",
    numbered: "workers-ts/migrations/0184_purchase_physical_origin_evidence.sql",
    before: "2a8c8f14fdec99a0fe984e9ee59fad8877833b5e25ecec0367457266ebd67215",
    after: "0aed334a51816b57b9fede460cd7933d4be22ea7c3512a262cf926a5fc821059",
    numberedSha: "ee9e83e670985533ec35c5230e5aee8173db1a0a420c948009e28f24d173af6c",
    start: 77446,
    end: 78164,
  },
] as const;

function matchesSource(path: string, source: string): boolean {
  const actual = readFileSync(path);
  const expected = Buffer.from(source, "utf8");
  return actual.byteLength === expected.byteLength && expected.every((byte: number, index: number) => actual[index] === byte);
}

/** Read only exact committed inputs. This reconstructs earlier source strings
 * for historical proof; the live comparison uses the unmodified input map. */
export function reconstructCookedDdlPredecessor(root: string, inputs: ReadonlyMap<string, string>) {
  const before = new Map(inputs);
  const convertedSymbols: string[] = [];
  for (const row of declarations) {
    const source = inputs.get(row.file);
    if (source === undefined) throw new Error("Cooked DDL source is absent from the tracked cohort");
    const digest = sourceProofSha256(source);
    if (digest === row.before) continue;
    if (digest !== row.after) throw new Error("Cooked DDL source differs from its reviewed image");

    const numbered = inputs.get(row.numbered);
    if (numbered === undefined || sourceProofSha256(numbered) !== row.numberedSha ||
        !matchesSource(resolve(root, row.file), source) ||
        !matchesSource(resolve(root, row.numbered), numbered)) {
      throw new Error("Cooked DDL source or numbered SQL differs from the tracked image");
    }
    const { staticSqlLiterals } = extractStaticMigrationSql(source, row.file);
    const literals = staticSqlLiterals.filter(({ symbol }) => symbol === row.symbol);
    const literal = literals[0];
    const sql = Buffer.from(numbered).subarray(row.start, row.end);
    const prefix = `export const ${row.symbol}: string = `;
    if (literals.length !== 1 || literal.representation !== "no-substitution-template" ||
        !Buffer.from(literal.sql).equals(sql) || source.slice(literal.start + 1, literal.end - 1) !== literal.sql ||
        source.slice(literal.start - prefix.length, literal.start) !== prefix) {
      throw new Error("Cooked DDL differs from the exact numbered SQL segment");
    }
    const predecessor = source.slice(0, literal.start - prefix.length) +
      `export const ${row.symbol} = String.raw` + source.slice(literal.start);
    if (sourceProofSha256(predecessor) !== row.before) {
      throw new Error("Cooked DDL inverse differs from the reviewed predecessor");
    }
    before.set(row.file, predecessor);
    convertedSymbols.push(row.symbol);
  }
  if (convertedSymbols.length === 0) return undefined;
  if (convertedSymbols.length !== declarations.length) throw new Error("Cooked DDL transition is incomplete");
  return { before, convertedSymbols };
}
