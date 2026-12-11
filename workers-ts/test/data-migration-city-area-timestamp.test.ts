import { afterEach, describe, expect, it, vi } from "vitest";
import {
  MIGRATION_MANIFEST_VERSION,
  MIGRATION_TABLES,
  type MigrationTableSpec,
} from "../scripts/data-migration/manifest";
import {
  buildTransferPlans,
  readSourceBatch,
  verifyEligibleTables,
  type LiveColumn,
} from "../scripts/data-migration/runner";

const epoch = 1_704_067_200;
const shiftedEpoch = epoch + 8 * 60 * 60;
const projection = "CASE WHEN `create_time` IS NULL THEN NULL " +
  "ELSE COALESCE(UNIX_TIMESTAMP(`create_time`), 0) END AS `create_time`";
const runId = "synthetic-city-timestamp-run";
const fingerprint = "synthetic-city-timestamp-source";
const citySpec = MIGRATION_TABLES.find(({ table }) => table === "city_area")!;
type SourceDriver = Parameters<typeof readSourceBatch>[0];
type TargetDriver = Parameters<typeof verifyEligibleTables>[1];

function column(
  table: string,
  name: string,
  dataType: string,
  overrides: Partial<LiveColumn> = {},
): LiveColumn {
  return {
    table, name, dataType, nullable: false, hasDefault: false, identity: false,
    primaryKey: name === "id",
    ...overrides,
  };
}

function cityPlan(
  sourceType = "timestamp",
  targetType = "integer",
  spec: MigrationTableSpec = citySpec,
  sourceNullable = false,
) {
  return buildTransferPlans({
    source: new Map([["eb_city_area", [
      column("eb_city_area", "id", "int"),
      column("eb_city_area", "name", "varchar", { characterMaximumLength: 100 }),
      column("eb_city_area", "create_time", sourceType, { nullable: sourceNullable }),
    ]]]),
    target: new Map([["city_area", [
      column("city_area", "id", "integer", { identity: true }),
      column("city_area", "name", "character varying", { characterMaximumLength: 100 }),
      column("city_area", "create_time", targetType, { hasDefault: true }),
    ]]]),
  }, "eb_", [spec])[0];
}

function driverRows(rows: Array<Record<string, unknown>>) {
  const query = vi.fn(async (_sql: string, _parameters: Array<string | number>) => [rows, []]);
  return { driver: { query } as unknown as SourceDriver, query };
}

function verificationDrivers(storedEpoch: number, manifestVersion = MIGRATION_MANIFEST_VERSION) {
  const query = vi.fn(async (sql: string, values: Array<string | number>) => {
    if (values.length === 2) return [[], []];
    return [[{
      id: "9",
      name: "synthetic city",
      create_time: sql.includes(projection) ? String(epoch) : "2024-01-01 08:00:00",
    }], []];
  });

  const sql = vi.fn((template: TemplateStringsArray | string | string[]) => {
    const fragment = Symbol("synthetic PG SQL fragment");
    if (typeof template === "string" || !("raw" in template)) return fragment;
    const statement = template.join("?").trim();
    if (!statement.startsWith("SELECT")) return fragment;
    if (statement.includes("SELECT to_regclass")) return Promise.resolve([{ ready: true }]);
    if (statement.includes("FROM data_migration_run")) {
      return Promise.resolve([{
        manifest_version: manifestVersion,
        source_fingerprint: fingerprint,
        source_prefix: "eb_",
        status: "COMPLETED",
      }]);
    }
    if (statement.includes("FROM data_migration_checkpoint")) {
      return Promise.resolve([{
        status: "COMPLETED",
        source_count: "1",
        inserted_count: "1",
        conflict_count: "0",
      }]);
    }
    return Promise.resolve([{ id: 9, name: "synthetic city", create_time: storedEpoch }]);
  });
  return {
    source: { query } as unknown as SourceDriver,
    target: sql as unknown as TargetDriver,
    sourceQuery: query,
    targetQuery: sql,
  };
}

async function verifyCity(drivers: ReturnType<typeof verificationDrivers>) {
  const plan = cityPlan();
  plan.sourceCount = 1;
  plan.targetCount = 1;
  plan.liveChecksVerified = true;
  return verifyEligibleTables(drivers.source, drivers.target, [plan], {
    runId,
    batchSize: 10,
    issueLimit: 5,
  }, fingerprint, "eb_");
}

afterEach(() => vi.unstubAllEnvs());

describe("city_area MySQL TIMESTAMP migration", () => {
  it("opts in only city_area.create_time and requires the exact physical source and target types", () => {
    expect(MIGRATION_TABLES.flatMap(({ table, columnConversions }) =>
      Object.entries(columnConversions ?? {})
        .filter(([, conversion]) => conversion === "mysql_timestamp_to_epoch_seconds")
        .map(([columnName]) => [table, columnName]),
    )).toEqual([["city_area", "create_time"]]);

    const plan = cityPlan();
    expect(plan.eligible).toBe(true);
    expect(plan.conversions).toEqual([
      { column: "create_time", kind: "mysql_timestamp_to_epoch_seconds" },
    ]);
    for (const [sourceType, targetType] of [
      ["datetime", "integer"], ["date", "integer"], ["int", "integer"], ["text", "integer"],
      ["timestamp", "smallint"], ["timestamp", "bigint"], ["timestamp", "numeric"],
      ["timestamp", "timestamp without time zone"],
    ]) {
      const invalid = cityPlan(sourceType, targetType);
      expect(invalid.eligible, sourceType + " → " + targetType).toBe(false);
      expect(invalid.blockers).toContain(
        "incompatible type for create_time: " + sourceType + " -> " + targetType,
      );
    }
  });

  it("requests the timestamp instant in MySQL on the initial and resumed keyset reads", async () => {
    const plan = cityPlan();
    const input = { id: "9", name: "synthetic city", create_time: "1704067200.735000" };
    const { driver, query } = driverRows([input]);

    const expected = [{ ...input, create_time: epoch }];
    await expect(readSourceBatch(driver, plan, null, 3)).resolves.toEqual(expected);
    await expect(readSourceBatch(driver, plan, ["8"], 3)).resolves.toEqual(expected);
    expect(input.create_time).toBe("1704067200.735000");
    expect(query).toHaveBeenCalledTimes(2);

    const [first, resumed] = query.mock.calls;
    const normalized = (sql: string) => sql.replace(/\s+/g, " ").trim();
    const selects = "SELECT `id` AS `id`, `name` AS `name`, " + projection + " FROM `eb_city_area`";
    expect(normalized(first[0])).toBe(selects + " ORDER BY `id` ASC LIMIT ?");
    expect(normalized(resumed[0])).toBe(selects + " WHERE (`id` > ?) ORDER BY `id` ASC LIMIT ?");
    expect(first[1]).toEqual([3]);
    expect(resumed[1]).toEqual(["8", 3]);
  });

  it("floors canonical positive seconds in the signed integer range and maps SQL NULL to zero", async () => {
    const cases = [
      [1, 1],
      ["1", 1],
      ["1.1", 1],
      ["1704067200.999999", epoch],
      [epoch, epoch],
      ["2147483647", 2_147_483_647],
      ["2147483647.999999", 2_147_483_647],
      [null, 0],
    ] as const;
    const plan = cityPlan("timestamp", "integer", citySpec, true);
    const rows = cases.map(([create_time], id) => ({ id: String(id + 1), name: "city", create_time }));
    const { driver } = driverRows(rows);
    await expect(readSourceBatch(driver, plan, null, 10)).resolves.toEqual(
      rows.map((row, index) => ({ ...row, create_time: cases[index][1] })),
    );
  });

  it("rejects zero sentinels, malformed projections, unexpected driver values and overflow", async () => {
    const plan = cityPlan();
    const bad = [
      0, "0", "0.000000", "0.999999", "-1", "-0", "", " 1", "1 ", "1\n",
      "+1", "01", ".5", "1.", "1.0000000", "1e3", "0000-00-00 00:00:00",
      "2024-01-01 00:00:00", "2147483648", 2_147_483_648,
      undefined, true, 1n, NaN, Infinity, new Date("2024-01-01T00:00:00Z"),
    ];
    for (const value of bad) {
      const { driver } = driverRows([{ id: 9, name: "synthetic city", create_time: value }]);
      await expect(readSourceBatch(driver, plan, null, 1), String(value))
        .rejects.toThrow(/MySQL TIMESTAMP epoch seconds.*create_time/);
    }
  });

  it("keeps ordinary timestamp conversion and the raw select when the manifest does not opt in", async () => {
    const plan = cityPlan("timestamp", "integer", {
      table: citySpec.table, key: citySpec.key, phase: citySpec.phase,
    });
    expect(plan.conversions).toEqual([{ column: "create_time", kind: "timestamp_to_epoch_seconds" }]);
    const { driver, query } = driverRows([{
      id: 9, name: "ordinary timestamp", create_time: new Date("2024-01-01T00:00:00Z"),
    }]);
    await expect(readSourceBatch(driver, plan, null, 2)).resolves.toEqual([
      { id: 9, name: "ordinary timestamp", create_time: epoch },
    ]);
    expect(query.mock.calls[0][0]).toContain("`create_time` AS `create_time`");
    expect(query.mock.calls[0][0]).not.toContain("UNIX_TIMESTAMP");
  });

  it("ordinary verification fails a shifted pre-existing row and accepts the original instant", async () => {
    vi.stubEnv("TZ", "UTC");
    const shifted = verificationDrivers(shiftedEpoch);
    await expect(verifyCity(shifted)).resolves.toMatchObject({
      runId,
      runStatus: "COMPLETED",
      passed: false,
      tables: [{
        table: "city_area",
        checkedCount: 1,
        missingTargetCount: 0,
        mismatchedRowCount: 1,
        extraTargetCount: 0,
        status: "failed",
        issues: [{ key: "9", kind: "value_mismatch", columns: ["create_time"] }],
      }],
    });
    expect(shifted.sourceQuery.mock.calls.map((call) => call[1])).toEqual([[10], ["9", 10]]);
    expect(shifted.sourceQuery.mock.calls.every(([text]) => text.includes(projection))).toBe(true);
    const matching = verificationDrivers(epoch);
    await expect(verifyCity(matching)).resolves.toMatchObject({
      passed: true,
      tables: [{ table: "city_area", status: "passed", mismatchedRowCount: 0, issues: [] }],
    });
  });

  it("refuses a predecessor-manifest verification run before querying any city rows", async () => {
    const previous = verificationDrivers(epoch, "2026-08-11.57");
    await expect(verifyCity(previous)).rejects.toThrow(
      "Migration run does not match this manifest or source fingerprint",
    );
    expect(previous.sourceQuery).not.toHaveBeenCalled();
    expect(previous.targetQuery).toHaveBeenCalledTimes(2);
  });
});
