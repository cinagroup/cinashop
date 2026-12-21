import { describe, expect, it } from "vitest";
import { execFileSync } from "node:child_process";
import { maskPhpComments } from "../scripts/php-source";
import { readFileSync } from "node:fs";
import { legacyRouteAuthorityEvidenceFiles, RESTORED_STATISTICS_EVIDENCE } from "../scripts/route-authority-evidence";

describe("route parity PHP source handling", () => {
  it("counts mounted ERP routes without crediting disabled import or receipt-only callbacks", () => {
    const report = JSON.parse(execFileSync(process.execPath, ["--import", "tsx", "scripts/route-parity-audit.ts"], {
      encoding: "utf8", maxBuffer: 8 * 1024 * 1024,
      env: { ...process.env, CINASHOP_PHP_ROOT: "audit/no-local-php" },
    }));
    const ledger = JSON.parse(readFileSync("audit/legacy-api-continuation-20261211.json", "utf8"));
    const erp = report.surfaces.find((s: { surface: string }) => s.surface === "erp");
    expect(erp).toMatchObject({ php: 8, ts: 8, matched: 8, executableMatched: 4, unavailable: 4, actionableMissing: 0 });
    const reasons = Object.fromEntries(erp.unavailableRoutes.map((r: { method: string; path: string; reason: string }) =>
      [`${r.method} ${r.path}`, r.reason]));
    for (const path of ledger.erpRuntimeReview.pendingOrderMapping) expect(reasons[path]).toBe("pending_order_mapping");
    for (const path of ledger.erpRuntimeReview.disabledProductImport) expect(reasons[path]).toBe("disabled_product_import");
    const admin = report.surfaces.find((s: { surface: string }) => s.surface === "admin");
    const missing = admin.actionableMissingRoutes.map((r: { method: string; path: string }) => `${r.method} ${r.path}`);
    expect(missing).toEqual(expect.arrayContaining(ledger.confirmedEmptyActions));
    // This is a historical ceiling, not a requirement to keep routes missing.
    const backlog = JSON.parse(readFileSync('audit/legacy-route-backlog-20261214.json', 'utf8'));
    const key = (route: { method: string; path: string }) => `${route.method} ${route.path}`;
    for (const surface of report.surfaces) {
      const prior = backlog.surfaces[surface.surface];
      expect(prior.actionableMissing).toEqual(expect.arrayContaining(surface.actionableMissingRoutes.map(key)));
      expect(prior.unavailable).toEqual(expect.arrayContaining(surface.unavailableRoutes.map(key)));
    }
    const integration = JSON.parse(readFileSync('test/fixtures/admin-d336-integration-20261214.json', 'utf8'));
    const remaining = new Set([...missing, ...admin.retiredRoutes.map(key), ...admin.unavailableRoutes.map(key)]);
    expect(integration.report.insertions).toHaveLength(64);
    for (const { route } of integration.report.insertions) {
      const name = `${route.method} /adminapi${route.path}`;
      expect(ledger.surfaces.admin.actionableRemaining).not.toContain(name);
      expect(ledger.surfaces.admin.addedExecutable[name]).toBe(route.handler);
      expect(remaining.has(name), name).toBe(false);
    }
  });

  it("preserves the complete reviewed evidence inventory after the statistics retirement is superseded", () => {
    const authority = JSON.parse(readFileSync("audit/legacy-route-authority.json", "utf8"));
    const decisions = JSON.parse(readFileSync("audit/legacy-route-decisions.json", "utf8"));
    const restoration = JSON.parse(readFileSync("audit/statistics-script-restoration-20261015.json", "utf8"));
    const routes = ["api", "admin", "supplier", "kefu", "out", "erp"].map(name => `cinashop-php/route/${name}.php`);
    expect(RESTORED_STATISTICS_EVIDENCE).toEqual(restoration.php_sources.map((proof: { file: string }) => proof.file));
    expect(decisions.decisions.some((decision: { path: string }) => decision.path === "/api/get_script")).toBe(false);
    const actual = legacyRouteAuthorityEvidenceFiles(routes, decisions.decisions);
    expect(actual).toHaveLength(26);
    expect(actual).toEqual(Object.keys(authority.files).sort());
    // Keeping the old decision as historical input neither drops nor duplicates
    // evidence. It is not reintroduced into the live retirement manifest.
    expect(legacyRouteAuthorityEvidenceFiles(routes, [...decisions.decisions, restoration.previous_retirement])).toEqual(actual);
  });

  it("masks disabled route declarations without changing offsets or lines", () => {
    const source = [
      "Route::get('active', 'Active@index');",
      "// Route::get('disabled', 'Disabled@index');",
      "# Route::post('disabled-hash', 'Disabled@save');",
      "/* Route::delete('disabled-block', 'Disabled@delete'); */",
      "Route::get('tail', 'Tail@index');",
    ].join("\n");
    const masked = maskPhpComments(source);

    expect(masked).toHaveLength(source.length);
    expect(masked.split("\n")).toHaveLength(source.split("\n").length);
    expect(masked).toContain("Route::get('active'");
    expect(masked).toContain("Route::get('tail'");
    expect(masked).not.toContain("disabled");
  });

  it("does not treat comment markers inside quoted strings as comments", () => {
    const source = [
      "Route::get('https://example.test/path#fragment', 'Url@index');",
      "Route::get('escaped-\\\'//value', 'Escaped@index');",
      "// Route::get('disabled', 'Disabled@index');",
    ].join("\n");
    const masked = maskPhpComments(source);

    expect(masked).toContain("https://example.test/path#fragment");
    expect(masked).toContain("escaped-\\\'//value");
    expect(masked).not.toContain("disabled");
  });
});
