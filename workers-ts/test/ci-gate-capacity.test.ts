import { readFileSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

const workflow=readFileSync(resolve(import.meta.dirname,"../../.github/workflows/workers-runtime-linux.yml"),"utf8").replace(/\r\n/g,"\n");
const job=(name:string)=>{
  const blocks=[...workflow.matchAll(/^  ([a-z-]+):\n([\s\S]*?)(?=^  [a-z-]+:\n|(?![\s\S]))/gm)];
  const selected=blocks.filter(m=>m[1]===name);
  expect(selected).toHaveLength(1);
  return selected[0][2];
};
const names=(source:string)=>[...source.matchAll(/^      - name: (.+)$/gm)].map(m=>m[1]);
const setup=["Check out repository","Set up Node.js","Verify pinned Node and npm","Install locked dependencies"];

describe("TEST-006 preserve required migration gate while separating catalog capacity",()=>{
  it.each(["push", "pull_request"])("%s triggers migration gates for shared browser protocol changes", event=>{
    const trigger=workflow.match(new RegExp(`^  ${event}:\\n([\\s\\S]*?)(?=^  [a-z_]+:|^permissions:)`, "m"));
    expect(trigger).not.toBeNull();
    expect(trigger![1]).toContain('      - "view/shared/**"');
    expect(trigger![1]).toContain('      - "view/common/**"');
  });
  it("keeps the exact previous required-check name and rejects skipped, failed or cancelled dependencies",()=>{
    const aggregate=job("worker-static");
    expect(workflow.match(/name: Worker type, unit, schema and route gates$/gm)).toHaveLength(1);
    expect(aggregate).toContain("if: ${{ always() }}");
    expect(aggregate).toContain("needs: [worker-unit, worker-catalog, enterprise-wechat-migration, worker-types]");
    expect(aggregate).toContain("timeout-minutes: 2");
    expect(names(aggregate)).toEqual(["Require every migration gate group to succeed"]);
    expect(aggregate).toContain("UNIT_RESULT: ${{ needs.worker-unit.result }}");
    expect(aggregate).toContain("CATALOG_RESULT: ${{ needs.worker-catalog.result }}");
    expect(aggregate).toContain("MIGRATION_RESULT: ${{ needs.enterprise-wechat-migration.result }}");
    expect(aggregate).toContain("TYPES_RESULT: ${{ needs.worker-types.result }}");
    expect(aggregate).toContain('run: |\n          test "$UNIT_RESULT" = "success"\n          test "$CATALOG_RESULT" = "success"\n          test "$MIGRATION_RESULT" = "success"\n          test "$TYPES_RESULT" = "success"');
    expect(aggregate).not.toMatch(/continue-on-error|if:.*success\(\)|\|\| true/);
  });
  it("checks both real TypeScript graphs without the protected PHP environment",()=>{
    const types=job("worker-types"),unit=job("worker-unit");
    expect(types).toContain("name: Worker real-source TypeScript checks");
    expect(types).toContain("runs-on: ubuntu-24.04");expect(types).toContain("timeout-minutes: 20");
    expect(types).toContain('node-version: "24.14.1"');expect(types).toContain('test "$(node --version)" = "v24.14.1"');expect(types).toContain('test "$(npm --version)" = "11.11.0"');
    expect(names(types)).toEqual([...setup,"Install locked Admin dependencies for cross-package unit tests","Install locked Supplier dependencies for cross-package unit tests","Install locked Kefu dependencies for cross-package unit tests","Install locked Uni dependencies for customer SFC unit tests","Verify exact compiler resource contract","Run both TypeScript configurations"]);
    for(const path of ['admin-ts','supplier-ts','kefu-ts','uniapp-ts'])expect(types).toContain(`run: npm ci --prefix ../view/${path}`);
    expect(types).toContain("run: node --test --test-concurrency=1 scripts/worker-compiler-budget.test.mjs");
    expect(types).toContain("run: node scripts/worker-typecheck-budget.mjs");expect(unit).toContain("run: npm run typecheck");
    const scripts=JSON.parse(readFileSync(resolve(import.meta.dirname,"../package.json"),"utf8")).scripts;
    expect(scripts.typecheck).toBe("npm run typecheck:unit && npm run typecheck:runtime");
    expect(scripts["typecheck:unit"]).toBe("node --max-old-space-size=8192 node_modules/typescript/bin/tsc --noEmit");
    expect(scripts["typecheck:runtime"]).toBe("node --max-old-space-size=8192 node_modules/typescript/bin/tsc -p tsconfig.runtime-test.json --noEmit");
    expect(types).not.toMatch(/^    environment:/m);expect(types).not.toMatch(/legacy-php|secrets\.|continue-on-error|--retry|\|\| true/);
  });
  it("runs portable enterprise migration contracts as an additional required group",()=>{
    const contracts=job("enterprise-wechat-migration");
    expect(contracts).toContain('node-version: "24.14.1"');
    expect(contracts).toContain('test "$(npm --version)" = "11.11.0"');
    expect(contracts).toContain("npm ci\n          npm ci --prefix ../view/admin-ts");
    expect(contracts).toContain("node node_modules/vitest/vitest.mjs run --config migration-test/vitest.config.ts --maxWorkers=1");
    expect(contracts).toContain("--reporter=json --outputFile.json=migration-test-results.json");
    expect(contracts).toContain("path: |\n            workers-ts/migration-test-results.json\n            workers-ts/pcre2-runtime-results.json");
    expect(contracts).toContain("if: ${{ always() }}");
    expect(contracts).toContain("if-no-files-found: error");
    expect(contracts).not.toMatch(/continue-on-error|--retry|--passWithNoTests|\|\| true/);
  });
  it("retains every gate, pins the measured unit job budget and preserves catalog and child limits",()=>{
    const unit=job("worker-unit"),catalog=job("worker-catalog");
    expect(names(unit)).toEqual([setup[0],"Fetch fixed TypeScript source proof predecessor",...setup.slice(1,3),"Check out fixed legacy PHP input","Verify full fixed legacy PHP checkout and expose sibling input",setup[3],"Audit production dependencies","Install locked Admin dependencies for cross-package unit tests","Install locked Supplier dependencies for cross-package unit tests","Install locked Kefu dependencies for cross-package unit tests","Install locked Uni dependencies for customer SFC unit tests","Run both TypeScript configurations","Begin isolated native child diagnostic capture","Run Worker unit tests",
      "Audit native child diagnostics including incomplete failed runs",
      "Preserve unit shard diagnostics even on failure",
      "Verify exact executed unit shard coverage",
      "Audit production observability contract","Audit legacy-to-PostgreSQL schema drift","Audit legacy-to-Worker route parity"]);
    expect(names(catalog)).toEqual([...setup,"Execute isolated PostgreSQL 16 ORM and migration catalog audit",
      "Verify NOT VALID generator semantics on isolated PostgreSQL 16", "Verify sequence generator semantics on isolated PostgreSQL 16",
      "Measure FK statistics candidates on isolated PostgreSQL 16",
      "Verify formal shipping indexes and measure isolated read/write costs", "Preserve complete synthetic shipping plans"]);
    // Run 39218895760 exhausted the 90-minute job budget while tests continued.
    // Only unit-job capacity changed; no per-test deadline or gate is relaxed.
    expect(unit.match(/^    timeout-minutes: (\d+)$/gm)).toEqual(["    timeout-minutes: 120"]);
    expect(catalog.match(/^    timeout-minutes: (\d+)$/gm)).toEqual(["    timeout-minutes: 20"]);
    for(const block of [unit,catalog]) {
      expect(block).toContain("image: postgres:16.14-alpine");
      expect(block).toContain("TEST_FINANCE_POSTGRES_URL: postgresql://finance_test:finance_test@127.0.0.1:5432/cinashop_finance_test");
      expect(block).toContain('node-version: "24.14.1"');
      expect(block).toContain('test "$(npm --version)" = "11.11.0"');
      expect(block).toContain("run: npm ci");
      expect(block).not.toMatch(/needs:|continue-on-error|--maxWorkers|--testTimeout|--no-isolate|--retry|--passWithNoTests/);
    }
    for(const command of ["npm run audit:prod","npm run typecheck","npm run audit:observability"])
      expect(unit).toContain("run: "+command);
    expect(catalog).toContain("run: npm run audit:orm\n");
    expect(catalog).toContain("run: npm run audit:orm:not-valid\n");
    expect(catalog).toContain("run: npm run audit:orm:sequences\n");
    expect(catalog).toContain("- name: Measure FK statistics candidates on isolated PostgreSQL 16\n        run: npm run audit:work-fk:statistics-scale\n");
    expect(catalog).toContain("run: npm run audit:shipping-lifecycle-capacity\n");
    expect(catalog).toContain("TMPDIR: ${{ runner.temp }}");
    expect(catalog).toContain("uses: actions/upload-artifact@ea165f8d65b6e75b540449e92b4886f43607fa02");
    expect(catalog).toContain("path: ${{ runner.temp }}/cinashop-shipping-capacity-*.json");
    expect(catalog).toContain("if-no-files-found: error");
    expect(unit).not.toContain("run: npm run audit:orm");
    expect(unit).toContain("- name: Install locked Admin dependencies for cross-package unit tests\n        run: npm ci --prefix ../view/admin-ts\n");
    expect(unit).toContain("- name: Install locked Supplier dependencies for cross-package unit tests\n        run: npm ci --prefix ../view/supplier-ts\n");
    expect(unit).toContain("- name: Install locked Kefu dependencies for cross-package unit tests\n        run: npm ci --prefix ../view/kefu-ts\n");
    expect(unit).toContain("- name: Install locked Uni dependencies for customer SFC unit tests\n        run: npm ci --prefix ../view/uniapp-ts\n");
    expect(unit).toContain("strategy:\n      fail-fast: false\n      matrix:\n        shard: [1, 2]");
    expect(unit.match(/--shard=/g)).toHaveLength(1);
    expect(unit).toContain("- name: Begin isolated native child diagnostic capture\n        run: node node_modules/tsx/dist/cli.mjs scripts/audit-native-child-diagnostics.ts --begin\n\n      - name: Run Worker unit tests");
    expect(unit).toContain("- name: Run Worker unit tests\n        shell: bash\n        run: |\n          set -o pipefail\n          npm run test:unit -- --shard=${{ matrix.shard }}/2 --reporter=verbose --reporter=json --outputFile.json=unit-shard-results.json 2>&1 | tee unit-shard.log");
    expect(unit).toContain("- name: Audit native child diagnostics including incomplete failed runs\n        if: ${{ always() }}\n        run: node node_modules/tsx/dist/cli.mjs scripts/audit-native-child-diagnostics.ts\n\n      - name: Preserve unit shard diagnostics even on failure");
    expect(unit).toContain("- name: Preserve unit shard diagnostics even on failure\n        if: ${{ always() }}\n        uses: actions/upload-artifact@ea165f8d65b6e75b540449e92b4886f43607fa02");
    expect(unit).toContain("name: unit-shard-${{ matrix.shard }}-${{ github.sha }}");
    expect(unit).toContain("name: unit-shard-${{ matrix.shard }}-${{ github.sha }}\n          include-hidden-files: true\n          path: |\n            workers-ts/unit-shard-results.json\n            workers-ts/unit-shard.log\n            workers-ts/legacy-php-input-receipt.json\n            workers-ts/.cache/native-child-diagnostics/published-*/*.json\n          if-no-files-found: error\n          retention-days: 7");
    expect(unit).not.toMatch(/\|\| true|continue-on-error|set \+e/);
    expect(unit).toContain("run: node scripts/audit-unit-shards.mjs ${{ matrix.shard }} unit-shard-results.json");
    expect(unit.match(/if: matrix.shard == 1/g)).toHaveLength(5);
    for(const name of ["Audit production dependencies", "Run both TypeScript configurations", "Audit production observability contract",
      "Audit legacy-to-PostgreSQL schema drift", "Audit legacy-to-Worker route parity"])
      expect(unit).toContain("- name: "+name+"\n        if: matrix.shard == 1\n");
    expect(unit).toContain("- name: Fetch fixed TypeScript source proof predecessor\n        run: |\n          git fetch --no-tags --depth=1 origin 78240b7801a617ed5b1c1e444860228c066311b8\n          git cat-file -e '78240b7801a617ed5b1c1e444860228c066311b8^{commit}'\n");
    expect(unit).toContain("git fetch --no-tags --depth=1 origin 353ec0ed03a860eafbc850e9983da505a7ade748\n          git cat-file -e '353ec0ed03a860eafbc850e9983da505a7ade748^{commit}'\n");
    expect(unit.match(/git fetch --no-tags --depth=1 origin /g)).toHaveLength(2);
    expect(catalog).not.toContain("Fetch fixed TypeScript source proof predecessor");
    expect(catalog).not.toContain("--shard");
    expect(unit).toContain("environment: legacy-php-readonly");
    expect(workflow.match(/secrets\.[A-Z_]+/g)).toEqual(["secrets.LEGACY_PHP_READONLY_SSH_KEY"]);
    expect(unit).toContain("ssh-key: ${{ secrets.LEGACY_PHP_READONLY_SSH_KEY }}\n          ssh-strict: true\n          persist-credentials: false");
  });
  it("uses the real native partition and refuses omitted, duplicate, skipped or failed executed results",()=>{
    const environment={...process.env};
    const allowed=new Set(["PATH","Path","SystemRoot","WINDIR","COMSPEC","PATHEXT","TEMP","TMP","LOCALAPPDATA"]);
    for(const key of Object.keys(environment))if(!allowed.has(key))delete environment[key];
    environment.CI="1";
    const result=spawnSync(process.execPath,[resolve(import.meta.dirname,"helpers/unitShardPartitionAudit.mjs")],{
      cwd:resolve(import.meta.dirname,".."),env:environment,encoding:"utf8",timeout:45_000,windowsHide:true,
    });
    expect(result.error,result.stdout+result.stderr).toBeUndefined();
    expect(result.status,result.stdout+result.stderr).toBe(0);
    expect(result.stdout).toContain("nativePartitionCompleteAndDisjoint");
    expect(result.stdout).toContain('"invalidResultRefusals":14');
  },60_000);
});
