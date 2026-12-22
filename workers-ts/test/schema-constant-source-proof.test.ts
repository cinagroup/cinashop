import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { extractStaticMigrationSql } from "../scripts/data-migration/schema-source-extraction";
import { proveExplicitMaintenancePair, proveStaticSqlConstants, sourceProofSha256 } from "../scripts/data-migration/schema-constant-source-proof";
import { collectSchemaConstantTransitionProof, readSchemaConstantSourceProofFixture,
  verifySchemaConstantSourceProof, main, type SourceProofReport } from "../scripts/schema-constant-source-proof-report";

describe("supplemental immutable schema declaration source proof", () => {
  it("proves only exact previously unresolved exported SQL constants and their earlier literal dependencies", () => {
    const sourceName = "src/migrations/synthetic-constant.ts";
    const source = [
      'const HEADER = "CREATE TABLE public.";',
      'const BODY = "fixture (id int PRIMARY KEY);";',
      'const TRAILER = `\\n-- exact footer\\n`;',
      'const JOINED = HEADER + BODY;',
      'export const DDL_SQL = `${JOINED}${TRAILER}`;',
      'export const DDL_ALIAS_SQL = DDL_SQL;',
      'const unexported_SQL = DDL_SQL;',
      'export const LOOKS_STATIC_SQL = "CREATE TABLE public.extra (id int);";',
    ].join("\n");
    const original = extractStaticMigrationSql(source, sourceName);
    expect(original.unresolved.map(x=>x.symbol)).toEqual(["DDL_SQL","DDL_ALIAS_SQL"]);
    expect(original.staticSqlLiterals.map(x=>x.symbol)).toEqual(["LOOKS_STATIC_SQL"]);
    const proofs=proveStaticSqlConstants(source,sourceName);
    expect(proofs.map(p=>p.metadata.symbol)).toEqual(["DDL_SQL","DDL_ALIAS_SQL"]);
    const exact="CREATE TABLE public.fixture (id int PRIMARY KEY);\n-- exact footer\n";
    for(const proof of proofs){
      expect(proof.value).toBe(exact);
      expect(proof.metadata.sourceSha256).toBe(sourceProofSha256(source));
      expect(proof.metadata.valueSha256).toBe(sourceProofSha256(exact));
      expect(proof.metadata.valueBytes).toBe(new TextEncoder().encode(exact).length);
      for(const range of [proof.metadata.expression,proof.metadata.declaration,
        ...proof.metadata.dependencies.flatMap(d=>[d.declaration,d.initializer])])
        expect(range.sha256).toBe(sourceProofSha256(source.slice(range.start,range.end)));
      expect(JSON.stringify(proof.metadata)).not.toContain("CREATE TABLE");
      expect(proof.metadata.expression.line).toBeGreaterThan(0);
    }
    expect(proofs[0].metadata.dependencies.map(d=>d.symbol)).toEqual(["BODY","HEADER","JOINED","TRAILER"]);
    expect(proofs[1].metadata.dependencies.map(d=>d.symbol)).toEqual(["BODY","DDL_SQL","HEADER","JOINED","TRAILER"]);
    // The actual existing extraction is still unresolved and is not mutated.
    expect(extractStaticMigrationSql(source,sourceName)).toEqual(original);
  });

  it("refuses dynamic or ambiguous binding, interpolation, calls, imports, writes, coercion and unsupported expression forms", () => {
    const cases = [
      'import { EXTERNAL } from "elsewhere"; export const DDL_SQL = EXTERNAL;',
      'const A = "CREATE "; export const DDL_SQL = A + String("TABLE x");',
      'const A = {sql:"CREATE TABLE x"}; export const DDL_SQL = A.sql;',
      'let A = "CREATE TABLE x"; export const DDL_SQL = A;',
      'export let DDL_SQL = "CREATE TABLE x";',
      'export const DDL_SQL = A; const A = "CREATE TABLE x";',
      'const A = "CREATE TABLE x"; const A = "other"; export const DDL_SQL = A;',
      'const A = "CREATE TABLE x"; function independent(A:string){return A} export const DDL_SQL = A;',
      'const A = "CREATE TABLE x"; function independent(){const A="other";return A} export const DDL_SQL = A;',
      'const A = "CREATE TABLE x"; export const DDL_SQL=A; A="other";',
      'const A = "CREATE TABLE x"; export const DDL_SQL=A; A+="other";',
      'const A = "CREATE TABLE x"; export const DDL_SQL=A; A++;',
      'const A = "CREATE TABLE x"; export const DDL_SQL=A; [A]=["other"];',
      'const A = "CREATE TABLE x"; export const DDL_SQL=A; ({field:A}={field:"other"});',
      'const A = "CREATE TABLE x"; export const DDL_SQL=A; for(A of []){}',
      'const A = "CREATE TABLE x"; export const DDL_SQL=A; DDL_SQL="other";',
      'const A = "CREATE TABLE x"; export const DDL_SQL=A; A.field="other";',
      'const A = "CREATE TABLE x"; export const DDL_SQL=A; A! = "other";',
      'const A = "CREATE TABLE x"; export const DDL_SQL=A; (A as string)="other";',
      'export const DDL_SQL = "CREATE " + 123;',
      'export const DDL_SQL = `CREATE TABLE ${"x"}`;',
      'const A = "CREATE"; export const DDL_SQL = `${A + " table"}`;',
      'const A = "CREATE TABLE x"; export const DDL_SQL = A as string;',
      'export const DDL_SQL = sql`CREATE TABLE x`;',
      'export const DDL_SQL = `CREATE ${(() => { throw Error("must not run") })()}`;',
      'const A=B; const B=A; export const DDL_SQL=A;',
      'export const DDL_SQL=MISSING;',
    ];
    for(const source of cases){
      expect(extractStaticMigrationSql(source,"synthetic.ts").unresolved.length).toBeGreaterThan(0);
      expect(proveStaticSqlConstants(source,"synthetic.ts")).toEqual([]);
    }
  });

  it("bounds proof depth, value size and UTF-8 representability without executing anything", () => {
    const deep=['const A0="CREATE TABLE x";',...Array.from({length:40},(_,i)=>'const A'+(i+1)+'=A'+i+';'),'export const DDL_SQL=A40;'].join("\n");
    expect(proveStaticSqlConstants(deep,"deep.ts")).toEqual([]);
    const large='const A='+JSON.stringify("x".repeat(2_000_001))+'; export const DDL_SQL=A;';
    expect(proveStaticSqlConstants(large,"large.ts")).toEqual([]);
    expect(proveStaticSqlConstants('const A="\\uD800";export const DDL_SQL=A;',"invalid-unicode.ts")).toEqual([]);
    expect(proveStaticSqlConstants('const A="😀";export const DDL_SQL=A;',"unicode.ts")[0].metadata.valueBytes).toBe(4);
    expect(()=>proveStaticSqlConstants('export const BAD_SQL = "unterminated',"broken.ts")).toThrow();
  });

  it("allows only an exact entire maintenance SQL suffix with full leading blank/comment lines", () => {
    const source='const DDL = "CREATE TABLE public.fixture (id integer);\\n"; export const DDL_SQL=DDL;';
    const proof=proveStaticSqlConstants(source,"synthetic.ts")[0];
    const path="src/migrations/maintenance/0000_fixture.sql",prefix="-- reviewed header\r\n\n";
    const full=prefix+proof.value;
    expect(proveExplicitMaintenancePair(proof,path,full)).toEqual({
      maintenancePath:path,maintenanceBytes:new TextEncoder().encode(full).length,maintenanceSha256:sourceProofSha256(full),
      leadingCommentPrefixBytes:new TextEncoder().encode(prefix).length,leadingCommentPrefixSha256:sourceProofSha256(prefix),
      sourceName:"synthetic.ts",sourceSha256:sourceProofSha256(source),symbol:"DDL_SQL",
      valueBytes:proof.metadata.valueBytes,valueSha256:proof.metadata.valueSha256,
    });
    expect(proveExplicitMaintenancePair(proof,path,proof.value)?.leadingCommentPrefixBytes).toBe(0);
    for(const other of ["BEGIN;\n"+proof.value,"/* owner */\n"+proof.value,"-- no newline "+proof.value,
      "-- invalid\u2028 fiscal line\n"+proof.value,
      prefix+proof.value+"\n",prefix+proof.value.replace("integer","bigint"),prefix+proof.value.replace("fixture","different")])
      expect(proveExplicitMaintenancePair(proof,path,other)).toBeNull();
    expect(proveExplicitMaintenancePair({...proof,value:proof.value+"changed"},path,full+"changed")).toBeNull();
  });

  it("binds D307, D325, the 652-file predecessor and all 677 live files with 11 independent maintenance pairs and the existing failed gate", () => {
    const workerRoot=resolve(import.meta.dirname,"..");
    const head=new TextDecoder("utf-8",{fatal:true,ignoreBOM:true}).decode(execFileSync("git",["-C",workerRoot,"rev-parse","HEAD"])).trim();
    const fixture=readSchemaConstantSourceProofFixture(workerRoot);
    const transition=collectSchemaConstantTransitionProof(workerRoot,head);
    const report=transition.historicalD307;
    verifySchemaConstantSourceProof(report,fixture);
    expect([report.candidateHead,report.candidateTree]).toEqual([
      "8d312d6270d4d7fe90fdef6ad6062768c8f2efbf","b77e8b721956718eaacf18525f360713877635cf",
    ]);
    const current=transition.current;
    expect(current.candidateHead).toBe(head);
    const d325=transition.historicalD325;
    if (!d325) throw new Error("Missing exact D325 predecessor proof");
    expect([d325.candidateHead,d325.candidateTree]).toEqual([
      "b548609daa311311fdd3478c511b39a15eae16ee","08d16ceadd8d247e848b63d395be1809ded272b6",
    ]);
    expect(d325.cohort).toEqual({...report.cohort,immutableEntriesSha256:"5d7779d7a220ba6698fff695bbdea3abcf9f4f718fc3d4da8223cbbc8973591b"});
    expect(d325.existing).toEqual({...report.existing,unresolved:652,staticLiterals:43});
    const livePackages = {
      "package.json": sourceProofSha256(readFileSync(resolve(workerRoot,"package.json"), "utf8")),
      "package-lock.json": sourceProofSha256(readFileSync(resolve(workerRoot,"package-lock.json"), "utf8")),
    };
    expect(livePackages).toEqual({
      "package.json": "619cde417c588fc5656ff50a353146ead826fd3846c6d5e54917abd2cd2803e1",
      "package-lock.json": "06a1c7f49057c617e8264b17e5e4dfe5b55717953f9332a23daae8bd3703f971",
    });
    for (const path of Object.keys(livePackages))
      expect(d325.protectedGateInputsSha256[path]).toBe(fixture.protectedGateInputsSha256[path]);
    expect(current.protectedGateInputsSha256).toEqual({...d325.protectedGateInputsSha256, ...livePackages});
    expect(d325.supplemental).toEqual(report.supplemental);
    expect(d325.proofMetadata).toEqual(report.proofMetadata);
    expect(d325.maintenancePairs).toEqual(report.maintenancePairs);
    const outbox = transition.historicalOutbox;
    if (!outbox) throw new Error("Missing complete outbox predecessor proof");
    expect(outbox.candidateHead).toBe("fa8ba61741faeafb87ae79fef86dca9faa5a036d");
    expect(outbox.cohort).toEqual({...report.cohort,immutableEntriesSha256:"67077c0ac032c168cfe57957a6961e31a9c19f41c0942fb84870ba867dd0de9d"});
    expect(outbox.existing).toEqual({...report.existing,unresolved:649,staticLiterals:46});
    expect(outbox.protectedGateInputsSha256).toEqual(d325.protectedGateInputsSha256);
    expect(outbox.supplemental).toEqual(report.supplemental);
    expect(outbox.proofMetadata).toEqual(report.proofMetadata);
    expect(current.cohort).toEqual({files:677,topLevelTypeScript:463,numberedRootSql:183,explicitMaintenanceSql:31,
      immutableEntriesSha256:"4a9b26f7cd3862a6436b4deb13a185bcb91049d79a82099ea3d142da2decfb78"});
    expect(current.existing).toEqual({...report.existing,unresolved:667,staticLiterals:49,workerDeclaredTables:397,workerOnly:110,
      workerOnlyNamesSha256:"08721a59f3cd353ed148c93170d2776778ba8e147c8f87a3233fbadf83194250"});
    const d325Fixture={...fixture,cohort:d325.cohort,existing:d325.existing,protectedGateInputsSha256:d325.protectedGateInputsSha256};
    verifySchemaConstantSourceProof(d325,d325Fixture);
    expect(()=>verifySchemaConstantSourceProof(current,d325Fixture)).toThrow("Supplemental proof fixture mismatch: cohort");
    expect(current.supplemental).toEqual({...report.supplemental,provenConstants:75,
      proofMetadataSha256:"8e16477af0e3315d2c65134d203f04ca8a67366d812be2c7c44694e83b89041b"});
    const original = new Set(report.proofMetadata.map(row => row.sourceName));
    expect(current.proofMetadata.filter(row => original.has(row.sourceName))).toEqual(report.proofMetadata);
    expect(current.proofMetadata.filter(row => !original.has(row.sourceName)).map(row => row.symbol)).toEqual([
      "ADMIN_CITY_CANCELLATION_SQL", "ADMIN_QUEUE_CLEAR_SQL", "ADMIN_TIMER_DELETE_SQL", "ADMIN_RECHARGE_DELETION_SQL",
      "ADMIN_SHELF_SCHEDULE_SQL", "ADMIN_SHELF_TIMER_SQL", "ADMIN_SYSTEM_LOG_ARCHIVE_SQL", "ADMIN_TABLE_MAINTENANCE_SQL",
    ]);
    expect(current.maintenancePairs).toEqual(report.maintenancePairs);
    const manifestPath = "scripts/data-migration/manifest.ts";
    const manifest = readFileSync(resolve(workerRoot, manifestPath), "utf8");
    const manifestSha = sourceProofSha256(manifest);
    expect(current.protectedGateInputsSha256[manifestPath]).toBe(manifestSha);
    if (manifestSha === fixture.protectedGateInputsSha256[manifestPath]) {
      expect(transition.manifestSuccessor).toBeUndefined();
      expect(current.protectedGateInputsSha256).toEqual({ ...report.protectedGateInputsSha256, ...livePackages });
    } else {
      expect(manifestSha).toBe("4f569f1f5985698d230306e644b202dfe47cc80193e00bd3582e868c5acf0761");
      expect(manifest).toContain('columnConversions: { create_time: "mysql_timestamp_to_epoch_seconds" }');
      expect(report.protectedGateInputsSha256[manifestPath]).toBe("9668231ce2b89336befab2780e63dbb962df3012d474437194a99296e23a79f1");
      expect(transition.manifestSuccessor).toEqual({
        path: manifestPath,
        predecessor: { head: "be40d20224635b7619c838cf4a09542664482cad", tree: "a1e8170515c39f2a9fd4324b84b7fbf4fa88112d",
          blob: "c7f05fecae9834512127fd63bdcaa02d021c5a97", bytes: 35_420, sha256: report.protectedGateInputsSha256[manifestPath] },
        current: { head: "e6d73b051c9dcef529d65faff79bb07ae35bed1e", tree: "9a481e6acab9c028b23a703923893c7f487fc968",
          blob: "13ed5308d95fd601126e46e3f9a3de5c8d4f62b8", bytes: 35_543, sha256: manifestSha },
      });
      expect(current.protectedGateInputsSha256).toEqual({ ...report.protectedGateInputsSha256, ...livePackages, [manifestPath]: manifestSha });
    }
    const unknownManifest = { ...current, protectedGateInputsSha256: { ...current.protectedGateInputsSha256,
      [manifestPath]: sourceProofSha256(manifest + "\n") } };
    expect(() => verifySchemaConstantSourceProof(unknownManifest, { ...fixture, cohort: current.cohort, existing: current.existing,
      protectedGateInputsSha256: { ...fixture.protectedGateInputsSha256, ...livePackages, [manifestPath]: manifestSha } }))
      .toThrow("Supplemental proof fixture mismatch: protectedGateInputsSha256");
    expect(current.interpretation).toBe(report.interpretation);
    expect([current.installationEquivalenceProven,current.completeStaticSqlExtraction,current.unresolvedListExhaustive,
      current.strictGateChanged,current.maintenanceIncludedInNumberedRootComparison]).toEqual([false,false,false,false,false]);
    expect(transition.historicalSourceView).toBe("ten-pinned-inverses-from-current-exact-tracked-cohort-not-checkout");
    expect(transition.historicalCommitCheckoutObserved).toBe(false);
    expect(transition.convertedSymbols).toEqual([
      "WORK_CLIENT_CURRENT_PROJECTION_SQL", "WORK_EXTERNAL_TAG_CURRENT_PROJECTION_SQL", "WORK_GROUP_CHAT_CURRENT_PROJECTION_SQL",
      "PRODUCT_STOCK_EFFECTS_SQL", "PRODUCT_RECYCLE_EFFECTS_SQL", "PRODUCT_SAVE_EFFECTS_SQL", "PURCHASE_PHYSICAL_ORIGIN_TABLE_SQL",
      "PRESALE_DELIVERY_OUTBOX_SQL", "PINK_SUCCESS_NOTICE_SQL", "REVIEW_COMMUNITY_SYNC_SQL",
    ]);
    expect([transition.strictGateChanged,transition.installationEquivalenceProven,transition.completeStaticExtractionProven]).toEqual([false,false,false]);
    // The old exact verifier is not allowed to accept even this reviewed new
    // cohort. Only the explicit separately verified successor path admits it.
    expect(()=>verifySchemaConstantSourceProof(current,fixture)).toThrow("Supplemental proof fixture mismatch: cohort");

    expect(report.cohort).toMatchObject({files:652,topLevelTypeScript:440,numberedRootSql:183,explicitMaintenanceSql:29});
    expect(report.existing).toMatchObject({unresolved:659,staticLiterals:36,externalTables:287,workerDeclaredTables:393,externalOnly:0,workerOnly:106,columnDrift:0});
    expect(report.supplemental).toMatchObject({provenConstants:67,recognizedCreateTableExpressions:66,exactMaintenancePairs:11,pairedWorkerOnlyTables:15});
    expect(report.maintenancePairs.map(p=>p.maintenancePath)).toEqual([
      "src/migrations/maintenance/0184_admin_product_editor_operation.sql",
      "src/migrations/maintenance/0185_admin_product_video_upload.sql",
      "src/migrations/maintenance/0186_supplier_product_video_upload.sql",
      "src/migrations/maintenance/0187_product_video_gc.sql",
      "src/migrations/maintenance/0190_supplier_product_copy_operation.sql",
      "src/migrations/maintenance/0191_supplier_order_edit_operation.sql",
      "src/migrations/maintenance/0192_legacy_order_gain_partition.sql",
      "src/migrations/maintenance/0194_supplier_offline_payment_operation.sql",
      "src/migrations/maintenance/0195_supplier_manual_refund.sql",
      "src/migrations/maintenance/0196_supplier_proactive_refund.sql",
      "src/migrations/maintenance/0197_supplier_extract_application.sql",
    ]);
    expect(report.interpretation).toBe("supplemental-source-proof-not-installed-catalog");
    expect(report.installationEquivalenceProven).toBe(false);
    expect(report.completeStaticSqlExtraction).toBe(false);
    expect(report.unresolvedListExhaustive).toBe(false);
    expect(report.strictGateChanged).toBe(false);
    expect(report.maintenanceIncludedInNumberedRootComparison).toBe(false);
    expect(report.proofMetadata).toHaveLength(67);
    expect(JSON.stringify(report)).not.toContain("CREATE TABLE public.");
    for(const change of [
      (copy:typeof fixture)=>{copy.cohort.files--;},
      (copy:typeof fixture)=>{copy.existing.unresolved--;},
      (copy:typeof fixture)=>{copy.supplemental.pairedWorkerOnlyTables++;},
      (copy:typeof fixture)=>{copy.maintenancePairs.pop();},
      (copy:typeof fixture)=>{copy.maintenancePairs[0].leadingCommentPrefixSha256="invalid";},
      (copy:typeof fixture)=>{copy.protectedGateInputsSha256["scripts/mysql-to-postgres.ts"]="invalid";},
    ]) {
      const copy=structuredClone(fixture);change(copy);expect(()=>verifySchemaConstantSourceProof(report,copy)).toThrow();
    }
    const alteredProof=structuredClone(report);
    alteredProof.proofMetadata[0].valueSha256="invalid";
    expect(()=>verifySchemaConstantSourceProof(alteredProof,fixture)).toThrow();
    const falseAcceptance={...report,installationEquivalenceProven:true} as unknown as SourceProofReport;
    expect(()=>verifySchemaConstantSourceProof(falseAcceptance,fixture)).toThrow();
    expect(()=>main(["--head",head,"--override"])).toThrow();
    expect(()=>main(["--transition-head",head,"--override"])).toThrow();
  },30_000);
});
