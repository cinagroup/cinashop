import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { extractStaticMigrationSql } from "../scripts/data-migration/schema-source-extraction";
import { proveStaticSqlConstants } from "../scripts/data-migration/schema-constant-source-proof";
import { parseCreateTables } from "../scripts/data-migration/schema-audit";
import { CONDITIONAL_RAW_TEMPLATE_ASSUMPTION, assertConditionalRawTemplatePairIdentity, proveConditionalNumberedRootPair, proveConditionalRawTemplateSource,
  type ConditionalRawTemplatePairMetadata } from "./helpers/schemaConditionalRawTemplateSourceProof";
import { readProjectionTransitionFixture, projectCookedProjectionToRaw } from "../scripts/schema-raw-to-cooked-projection-transition";
import { reconstructOutboxReviewPredecessor } from "../scripts/schema-cooked-ddl-successor";
import { PRESALE_DELIVERY_OUTBOX_SQL } from "../src/migrations/presaleDeliveryOutbox";
import { PINK_SUCCESS_NOTICE_SQL } from "../src/migrations/pinkSuccessNotice";
import { REVIEW_COMMUNITY_SYNC_SQL } from "../src/migrations/reviewCommunitySync";
import { WORK_CLIENT_CURRENT_PROJECTION_SQL } from "../src/migrations/workClientCurrentProjection";
import { WORK_EXTERNAL_TAG_CURRENT_PROJECTION_SQL } from "../src/migrations/workExternalTagCurrentProjection";
import { WORK_GROUP_CHAT_CURRENT_PROJECTION_SQL } from "../src/migrations/workGroupChatCurrentProjection";

const root=resolve(import.meta.dirname,"../..");
const read=(path:string)=>readFileSync(resolve(root,path));
const sha=(value:Uint8Array|string)=>createHash("sha256").update(value).digest("hex");
const fixtureBytes=read("workers-ts/test/fixtures/schema-conditional-raw-template-source-pairs-20261207.json");
const fixtureHash="b62a2dccebe5b80ba2c32c5d5f79efb0803f223e385e44947b80df40085bdc03";
const workerRoot=resolve(root,"workers-ts"), transition=readProjectionTransitionFixture(workerRoot);
const outboxReviewPairs = [
  { symbol: "PRESALE_DELIVERY_OUTBOX_SQL", value: PRESALE_DELIVERY_OUTBOX_SQL,
    file: "workers-ts/src/migrations/presaleDeliveryOutbox.ts", numbered: "workers-ts/migrations/0161_presale_delivery_outbox.sql" },
  { symbol: "PINK_SUCCESS_NOTICE_SQL", value: PINK_SUCCESS_NOTICE_SQL,
    file: "workers-ts/src/migrations/pinkSuccessNotice.ts", numbered: "workers-ts/migrations/0168_pink_success_notice.sql" },
  { symbol: "REVIEW_COMMUNITY_SYNC_SQL", value: REVIEW_COMMUNITY_SYNC_SQL,
    file: "workers-ts/src/migrations/reviewCommunitySync.ts", numbered: "workers-ts/migrations/0185_review_community_sync.sql" },
];
const outboxReviewInputs = new Map<string, string>();
for (const { file, numbered } of outboxReviewPairs) {
  for (const path of [file, numbered]) {
    outboxReviewInputs.set(path, new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(read(path)));
  }
}
const previous = reconstructOutboxReviewPredecessor(root, outboxReviewInputs);
if (!previous) throw new Error("Missing outbox and review predecessor sources");
const outboxReviewBefore = previous.before;

// The D307 fixture covers three projections, two later ALTER TABLE sources
// and five physically unchanged raw templates. It does not include 0168.
function historicalRawSource(path:string):Uint8Array {
  const prior = outboxReviewBefore.get(path);
  if (prior !== undefined) return Buffer.from(prior, "utf8");
  const row=transition.rows.find(candidate=>candidate.file===path);
  return row?Buffer.from(projectCookedProjectionToRaw(workerRoot,path,read(path),read(row.numberedFile)),"utf8"):read(path);
}
const fixture=JSON.parse(new TextDecoder("utf-8",{fatal:true,ignoreBOM:true}).decode(fixtureBytes)) as {
  version:number;predecessorCommit:string;predecessorTree:string;candidateReceiptSha256:string;
  assumption:string;interpretation:string;exactPairCount:number;distinctSharedParsedTables:number;sharedTableNamesSha256:string;
  parsedColumnCount:number;parsedPrimaryKeyColumnCount:number;strictGateUnresolvedStill:number;workerOnlyStill:number;
  workerOnlyDelta:number;existingProvenConstants:number;strictGateChanged:boolean;installationEquivalenceProven:boolean;
  completeStaticExtractionProven:boolean;rows:ConditionalRawTemplatePairMetadata[];
};
const identities=[
  ["BROKERAGE_PAID_ORDER_FENCE_SQL","brokeragePaidOrderFence.ts","0150_brokerage_paid_order_fence.sql"],
  ["FOREIGN_KEY_NAME_ALIGNMENT_SQL","foreignKeyNameAlignment.ts","0143_foreign_key_name_alignment.sql"],
  ["PRESALE_DELIVERY_OUTBOX_SQL","presaleDeliveryOutbox.ts","0161_presale_delivery_outbox.sql"],
  ["PRODUCT_AUTO_SHELF_SQL","productAutoShelf.ts","0176_product_auto_shelf.sql"],
  ["REPOSITORY_COLUMN_WIDTH_ALIGNMENT_SQL","repositoryColumnWidthAlignment.ts","0134_repository_column_width_alignment.sql"],
  ["REVIEW_COMMUNITY_SYNC_SQL","reviewCommunitySync.ts","0185_review_community_sync.sql"],
  ["SUPPLIER_REFUND_LOOKUP_INDEX_SQL","supplierRefundLookupIndexes.ts","0162_supplier_refund_lookup_indexes.sql"],
  ["WORK_CLIENT_CURRENT_PROJECTION_SQL","workClientCurrentProjection.ts","0115_work_client_current_projection.sql"],
  ["WORK_EXTERNAL_TAG_CURRENT_PROJECTION_SQL","workExternalTagCurrentProjection.ts","0117_work_external_tag_current_projection.sql"],
  ["WORK_GROUP_CHAT_CURRENT_PROJECTION_SQL","workGroupChatCurrentProjection.ts","0116_work_group_chat_current_projection.sql"],
].map(([symbol,source,numbered])=>[symbol,`workers-ts/src/migrations/${source}`,`workers-ts/migrations/${numbered}`]);
const SYNTHETIC_FILE="workers-ts/src/migrations/Synthetic.ts", SYNTHETIC_SYMBOL="SYNTHETIC_SQL", SYNTHETIC_NUMBERED="workers-ts/migrations/0999_synthetic.sql";
const body="CREATE TABLE public.synthetic_table (id integer, name text);\n";
const synthetic=(value=body)=>"export const SYNTHETIC_SQL = String.raw`"+value+"`;\n";
const source=(text:string|Uint8Array)=>proveConditionalRawTemplateSource(typeof text==="string"?Buffer.from(text):text,SYNTHETIC_FILE,SYNTHETIC_SYMBOL);
const validPair=()=>source(synthetic());

describe("historical D307 conditional authored raw-template source-only numbered-root pairing",()=>{
  it("pins exactly the ten reviewed numbered identities with explicit intrinsic assumption and no strict or installed-catalog reclassification",()=>{
    expect(sha(fixtureBytes)).toBe(fixtureHash);
    expect([fixture.version,fixture.predecessorCommit,fixture.predecessorTree,fixture.candidateReceiptSha256]).toEqual([1,"7644bfdc805cef48957ded42f883abe12e59625a","4ec37cd12439e95571ebd0441e951c95d90e0d4e","ad73ef4b1ca432131a05d89d28cc753936b4edc5b4ada6b94f36962483818ca3"]);
    expect(fixture.assumption).toBe(CONDITIONAL_RAW_TEMPLATE_ASSUMPTION);
    expect(fixture.interpretation).toBe("conditional-authored-raw-template-numbered-root-source-bytes-not-runtime-evaluation-or-installation");
    expect(fixture.rows.map(r=>[r.source.symbol,r.source.file,r.numbered.file])).toEqual(identities);
    expect(new Set(fixture.rows.map(r=>r.source.file)).size).toBe(10);expect(new Set(fixture.rows.map(r=>r.numbered.file)).size).toBe(10);
    expect([fixture.exactPairCount,fixture.strictGateUnresolvedStill,fixture.workerOnlyStill,fixture.workerOnlyDelta,fixture.existingProvenConstants]).toEqual([10,659,106,0,67]);
    expect([fixture.strictGateChanged,fixture.installationEquivalenceProven,fixture.completeStaticExtractionProven]).toEqual([false,false,false]);
  });

  it.each(fixture.rows)("pins authored source and complete numbered body bytes for $source.symbol",row=>{
    const proof=proveConditionalRawTemplateSource(historicalRawSource(row.source.file),row.source.file,row.source.symbol);
    expect(proof.assumption).toBe(CONDITIONAL_RAW_TEMPLATE_ASSUMPTION);
    expect(proof.metadata).toEqual(row.source);
    // Compare only metadata; SQL bytes remain transient and never appear in a
    // fixture, assertion failure, output or executable migration context.
    const metadata=proveConditionalNumberedRootPair(proof,row.numbered.file,read(row.numbered.file));
    expect(()=>assertConditionalRawTemplatePairIdentity(metadata,row)).not.toThrow();expect(metadata).toEqual(row);
  });

  it("retains eleven distinct shared static table declarations and 173 parsed columns, with byte-pair drift zero",()=>{
    const distinct=new Set<string>();let columns=0,primaryKeys=0;
    for(const row of fixture.rows){
      const proof=proveConditionalRawTemplateSource(historicalRawSource(row.source.file),row.source.file,row.source.symbol);
      const pair=proveConditionalNumberedRootPair(proof,row.numbered.file,read(row.numbered.file));
      const tables=parseCreateTables(proof.rawTemplate,"postgres");
      for(const name of tables.keys()){expect(distinct.has(name)).toBe(false);distinct.add(name);}
      columns+=pair.parsedColumnCount;primaryKeys+=pair.parsedPrimaryKeyColumnCount;
      expect(pair.exactPairStaticTableDefinitionDrift).toBe(0);
    }
    expect([distinct.size,sha([...distinct].sort().join("\n")),columns,primaryKeys]).toEqual([fixture.distinctSharedParsedTables,fixture.sharedTableNamesSha256,fixture.parsedColumnCount,fixture.parsedPrimaryKeyColumnCount]);
    expect(distinct.size).toBe(11);expect(columns).toBe(173);
    expect(fixture.rows.filter(r=>r.createTableCount>0).map(r=>[r.source.symbol,r.createTableCount,r.parsedColumnCount])).toEqual([
      ["WORK_CLIENT_CURRENT_PROJECTION_SQL",5,77],["WORK_EXTERNAL_TAG_CURRENT_PROJECTION_SQL",3,44],["WORK_GROUP_CHAT_CURRENT_PROJECTION_SQL",3,52],
    ]);
  });

  it("in the exact historical D307 view leaves all ten ordinary static extraction rows unresolved and preserves the immutable 67-proof fixture",()=>{
    for(const row of fixture.rows){
      const text=new TextDecoder("utf-8",{fatal:true,ignoreBOM:true}).decode(historicalRawSource(row.source.file)),name=row.source.file.slice("workers-ts/".length);
      const old=extractStaticMigrationSql(text,name),unresolved=old.unresolved.filter(u=>u.symbol===row.source.symbol);
      expect(unresolved.map(u=>[u.start,u.end,u.reason])).toEqual([[row.source.expressionStart,row.source.expressionEnd,"non-literal-sql-expression"]]);
      expect(proveStaticSqlConstants(text,name).some(p=>p.metadata.symbol===row.source.symbol)).toBe(false);
    }
    const protectedSources=[
      ["schema-audit.ts","2ff18bb9f918f86c4c70b20921eb700dab90aefee5c1a8cafcba1a2a969f46d2"],
      ["schema-source-extraction.ts","c0b94ca0ee740217db25c897188949da9329b0c6136c0b4beafe904b666203e2"],
      ["schema-constant-source-proof.ts","01924bb801a815b462ddfeac32ddd3a92063240db429f98b704db1a1181bad4b"],
    ];
    for(const [file,hash] of protectedSources)expect(sha(read("workers-ts/scripts/data-migration/"+file))).toBe(hash);
    const oldFixture=read("workers-ts/test/fixtures/schema-constant-source-proof-20261206.json");
    expect(sha(oldFixture)).toBe("1611cf1a930f415a6e4f9f17f3bfdf9256e97a5362b3707d17b8bd424fb2b5df");
    const old=JSON.parse(new TextDecoder("utf-8",{fatal:true,ignoreBOM:true}).decode(oldFixture));
    expect([old.existing.unresolved,old.existing.workerOnly,old.supplemental.provenConstants,old.supplemental.recognizedCreateTableExpressions,old.supplemental.exactMaintenancePairs,old.supplemental.pairedWorkerOnlyTables]).toEqual([659,106,67,66,11,15]);
  });

  it("retains authored backslash and UTF-8 bytes under the explicit conditional intrinsic assumption and complete comment-prefix rule",()=>{

    const raw=body+"-- literal backslash \\n and Unicode 数据 😀\n";
    const proof=source("import type { Example } from './types';\ninterface Before { item: string }\n"+synthetic(raw));
    expect(proof.metadata.rawSha256).toBe(sha(raw));expect(proof.metadata.rawBytes).toBe(Buffer.byteLength(raw));
    const prefix="-- reviewed prefix\n \t\n  -- another complete comment\n";
    const pair=proveConditionalNumberedRootPair(proof,SYNTHETIC_NUMBERED,Buffer.from(prefix+raw));
    expect([pair.numbered.leadingCommentOnlyPrefixBytes,pair.numbered.prefixSha256,pair.createTableCount]).toEqual([Buffer.byteLength(prefix),sha(prefix),1]);
    expect(proveConditionalNumberedRootPair(proof,SYNTHETIC_NUMBERED,Buffer.from(raw)).numbered.leadingCommentOnlyPrefixBytes).toBe(0);
  });

  it.each([
    ["tag alias",`const raw=String.raw; export const SYNTHETIC_SQL=raw\`${body}\`;`],
    ["computed member",`export const SYNTHETIC_SQL=String['raw']\`${body}\`;`],
    ["global member",`export const SYNTHETIC_SQL=globalThis.String.raw\`${body}\`;`],
    ["arbitrary tag",`export const SYNTHETIC_SQL=other.raw\`${body}\`;`],
    ["escaped intrinsic spelling",synthetic().replace("String.raw","Str\\u0069ng.raw")],
    ["escaped member spelling",synthetic().replace("String.raw","String.r\\u0061w")],
    ["commented member spelling",synthetic().replace("String.raw","String /* comment */ .raw")],
    ["escaped symbol spelling",synthetic().replace("SYNTHETIC_SQL","SYNTHET\\u0049C_SQL")],
    ["optional member",`export const SYNTHETIC_SQL=String?.raw\`${body}\`;`],
    ["ordinary cooked literal",`export const SYNTHETIC_SQL=\`${body}\`;`],
    ["literal interpolation",'export const SYNTHETIC_SQL=String.raw`CREATE TABLE ${"synthetic"} (id integer);`;'],
    ["identifier interpolation",'export const SYNTHETIC_SQL=String.raw`CREATE TABLE ${name} (id integer);`;'],
    ["local String type shadow",`type String = unknown;\n${synthetic()}`],
    ["nested String shadow",`${synthetic()}function later(String: unknown) { return String; }`],
    ["other String reference",`${synthetic()}const later=String;`],
    ["other String assignment",`${synthetic()}String.raw=other;`],
    ["side effect import",`import './side-effects';\n${synthetic()}`],
    ["runtime import after declaration",`${synthetic()}import { value } from './other';`],
    ["runtime re-export",`${synthetic()}export { value } from './other';`],
    ["preceding executable",`prepare();\n${synthetic()}`],
    ["preceding initialized const",`const before=1;\n${synthetic()}`],
    ["mutable declaration",synthetic().replace("export const","export let")],
    ["nonexported declaration",synthetic().replace("export const","const")],
    ["multiple declarations",synthetic().replace("`;","`, EXTRA=1;")],
    ["duplicate symbol",synthetic()+synthetic()],
    ["nested same-name binding",`${synthetic()}function later(SYNTHETIC_SQL: string) { return SYNTHETIC_SQL; }`],
    ["nested destructured declaration",`${synthetic()}function later() { const { outer: [{ value: SYNTHETIC_SQL }] } = input; }`],
    ["nested destructured parameter",`${synthetic()}function later({outer: [SYNTHETIC_SQL]}: any) {}`],
    ["top-level destructured binding",`${synthetic()}const [SYNTHETIC_SQL]=input;`],
    ["escaped destructured symbol shadow",synthetic()+"function later(){ const { value: SYNTHET\\u0049C_SQL }=input; }"],
    ["type-only default import symbol shadow",`import type SYNTHETIC_SQL from './types';
${synthetic()}`],
    ["type-only namespace import symbol shadow",`import type * as SYNTHETIC_SQL from './types';
${synthetic()}`],
    ["type-only named import symbol shadow",`import type { Example as SYNTHETIC_SQL } from './types';
${synthetic()}`],
    ["nested class expression symbol shadow",`${synthetic()}const later=class SYNTHETIC_SQL {};`],
    ["nested function expression symbol shadow",`${synthetic()}const later=function SYNTHETIC_SQL() {};`],
    ["different symbol",synthetic().replace("SYNTHETIC_SQL","OTHER_SQL")],
    ["malformed syntax",synthetic().slice(0,-3)],
    ["empty raw authored body",synthetic("")],
  ] as const)("rejects unsupported lexical grammar: %s",(_label,text)=>{
    expect(()=>source(text)).toThrow("Conditional raw-template source proof rejected");
  });

  it("rejects invalid UTF-8, BOM, CRLF/CR, oversized source, and noncanonical identity before retaining any value",()=>{
    for(const invalid of [new Uint8Array([0xc3,0x28]),Buffer.from("\uFEFF"+synthetic()),Buffer.from(synthetic().replaceAll("\n","\r\n")),
      Buffer.from(synthetic().replaceAll("\n","\r")),Buffer.alloc(4_000_001)])expect(()=>source(invalid)).toThrow("Conditional raw-template source proof rejected");
    expect(()=>proveConditionalRawTemplateSource(Buffer.from(synthetic()),"workers-ts/src/migrations/../outside.ts",SYNTHETIC_SYMBOL)).toThrow();
    expect(()=>proveConditionalRawTemplateSource(Buffer.from(synthetic()),SYNTHETIC_FILE,"synthetic")).toThrow();
  });

  it.each([
    ["SQL prefix",`SELECT 1;\n${body}`], ["block-comment prefix",`/* comment */\n${body}`],
    ["incomplete comment prefix",`-- comment ${body}`], ["control character prefix",`-- bad\u0001\n${body}`],
    ["extra tail newline",body+"\n"], ["missing tail newline",body.slice(0,-1)],
    ["inside-body byte change",body.replace("integer","bigint")], ["body space change",body.replace("name text","name  text")],
    ["duplicate full body",body+body], ["CRLF prefix",`-- prefix\r\n${body}`], ["BOM",`\uFEFF${body}`],
  ] as const)("rejects non-exact numbered bytes: %s",(_label,text)=>{
    expect(()=>proveConditionalNumberedRootPair(validPair(),SYNTHETIC_NUMBERED,Buffer.from(text))).toThrow("Conditional raw-template source proof rejected");
  });

  it("rejects malformed parsed declarations without echoing authored text",()=>{
    const raw="CREATE TABLE public.synthetic_unclosed (\n",proof=source(synthetic(raw));
    expect(()=>proveConditionalNumberedRootPair(proof,SYNTHETIC_NUMBERED,Buffer.from(raw)))
      .toThrow(/^Conditional raw-template source proof rejected: static declaration parser rejected$/u);
  });

  it("rejects invalid counterpart encoding, unknown numbered identity and tampered transient proof metadata",()=>{
    const proof=validPair();
    expect(()=>proveConditionalNumberedRootPair(proof,SYNTHETIC_NUMBERED,new Uint8Array([0xc3,0x28]))).toThrow();
    for(const path of ["workers-ts/src/migrations/maintenance/0999_synthetic.sql","workers-ts/migrations/../0999_synthetic.sql","workers-ts/migrations/999_synthetic.sql"])
      expect(()=>proveConditionalNumberedRootPair(proof,path,Buffer.from(body))).toThrow();
    expect(()=>proveConditionalNumberedRootPair({...proof,metadata:{...proof.metadata,rawSha256:"0".repeat(64)}},SYNTHETIC_NUMBERED,Buffer.from(body))).toThrow();
    expect(()=>proveConditionalNumberedRootPair({...proof,rawTemplate:body+"\n"},SYNTHETIC_NUMBERED,Buffer.from(body+"\n"))).toThrow();
    const expected=proveConditionalNumberedRootPair(proof,SYNTHETIC_NUMBERED,Buffer.from(body));
    const alternate=proveConditionalNumberedRootPair(proof,"workers-ts/migrations/0998_other.sql",Buffer.from(body));
    expect(()=>assertConditionalRawTemplatePairIdentity(alternate,expected)).toThrow("explicit reviewed pair metadata differs");
  });
});

describe("exact cooked schema projection successor values and ordinary static declarations",()=>{
  // These three pure modules expose strings only; importing the values neither
  // imports an installer nor evaluates, sends, or executes any SQL.
  const currentRuntimeValues = new Map<string,string>([
    ["WORK_CLIENT_CURRENT_PROJECTION_SQL",WORK_CLIENT_CURRENT_PROJECTION_SQL],
    ["WORK_EXTERNAL_TAG_CURRENT_PROJECTION_SQL",WORK_EXTERNAL_TAG_CURRENT_PROJECTION_SQL],
    ["WORK_GROUP_CHAT_CURRENT_PROJECTION_SQL",WORK_GROUP_CHAT_CURRENT_PROJECTION_SQL],
  ]);
  it.each(transition.rows)("recognizes each exact physical cooked successor in the unchanged ordinary extractor: $symbol",row=>{
    const current=read(row.file),numbered=read(row.numberedFile);
    const text=new TextDecoder("utf-8",{fatal:true,ignoreBOM:true}).decode(current);
    const sourceName=row.file.slice("workers-ts/".length);
    expect(sha(current)).toBe(row.sourceSha256);
    expect(current.byteLength).toBe(row.sourceBytes);
    const prior=projectCookedProjectionToRaw(workerRoot,row.file,current,numbered);
    const old=fixture.rows.find(candidate=>candidate.source.file===row.file);
    expect(old).toBeDefined();
    expect(sha(prior)).toBe(old!.source.sourceSha256);
    expect(sha(numbered)).toBe(row.cookedSha256);
    const runtimeValue=currentRuntimeValues.get(row.symbol);
    expect(typeof runtimeValue).toBe("string");
    expect(runtimeValue!==undefined && Buffer.from(runtimeValue,"utf8").equals(numbered)).toBe(true);
    const extraction=extractStaticMigrationSql(text,sourceName);
    expect(extraction.unresolved.filter(candidate=>candidate.symbol===row.symbol)).toEqual([]);
    const literals=extraction.staticSqlLiterals.filter(candidate=>candidate.symbol===row.symbol);
    expect(literals.map(candidate=>({representation:candidate.representation,start:candidate.start,end:candidate.end,
      bytes:Buffer.byteLength(candidate.sql),sha256:sha(candidate.sql)}))).toEqual([{
      representation:"no-substitution-template",start:row.expressionStart,end:row.expressionEnd,
      bytes:row.cookedBytes,sha256:row.cookedSha256,
    }]);
    expect(proveStaticSqlConstants(text,sourceName).some(p=>p.metadata.symbol===row.symbol)).toBe(false);
    // No other source image or numbered input is admitted to the inverse.
    expect(()=>projectCookedProjectionToRaw(workerRoot,row.file,Buffer.concat([current,Buffer.from("\n")]),numbered)).toThrow("complete current source differs");
    expect(()=>projectCookedProjectionToRaw(workerRoot,row.file,prior,numbered)).toThrow("complete current source differs");
    expect(()=>projectCookedProjectionToRaw(workerRoot,row.file,current,Buffer.concat([numbered,Buffer.from("\n")]))).toThrow("complete numbered SQL differs");
    expect(()=>projectCookedProjectionToRaw(workerRoot,"workers-ts/src/migrations/Unknown.ts",current,numbered)).toThrow("not an admitted projection");
  });
});

describe("outbox and review ALTER TABLE declarations", () => {
  it.each(outboxReviewPairs)("preserves the complete numbered bytes and recovers the raw source for $symbol", row => {
    const source = outboxReviewInputs.get(row.file)!;
    const sql = outboxReviewInputs.get(row.numbered)!;
    const before = outboxReviewBefore.get(row.file)!;
    const prior = extractStaticMigrationSql(before, row.file);
    const current = extractStaticMigrationSql(source, row.file);
    expect(prior.unresolved.map(u => [u.symbol, u.reason])).toEqual([[row.symbol, "non-literal-sql-expression"]]);
    expect(prior.staticSqlLiterals).toHaveLength(0);
    expect(current.unresolved).toHaveLength(0);
    expect(current.staticSqlLiterals.map(l => [l.symbol, l.representation, sha(l.sql)]))
      .toEqual([[row.symbol, "no-substitution-template", sha(sql)]]);
    expect(Buffer.from(row.value, "utf8").equals(read(row.numbered))).toBe(true);
    expect(before === source.replace("export const " + row.symbol + ": string = ",
      "export const " + row.symbol + " = String.raw")).toBe(true);
    const projectWith = (file: string, value: string) =>
      reconstructOutboxReviewPredecessor(root, new Map(outboxReviewInputs).set(file, value));
    expect(() => projectWith(row.file, source + "\n")).toThrow("differs from its reviewed image");
    expect(() => projectWith(row.numbered, sql + "\n")).toThrow("differs from the tracked image");
    expect(() => projectWith(row.file, before)).toThrow("transition is incomplete");
  });
});
