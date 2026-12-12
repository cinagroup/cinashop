import { asc, eq, inArray, sql } from "drizzle-orm";
import { withTx, type Container, type DbClient } from "@/lib/di";
import { cityArea } from "@/models/schema/geography";
import { NotFoundException, ValidateException } from "@/utils/errors";

import { assertAdminAuthoritySession, loadAdminAuthorityReadActor, type AdminAuthorityActor } from './AdminAuthorityWriteService';

const MAX_ROWS = 1000;
const MAX_ID = 2_147_483_647;
// city_area is the complete province/city/area/street hierarchy. system_city
// is a different shipping hierarchy and is not used here.
const MAX_LEVEL = 4;

const parentColumns = { id: cityArea.id, pid: cityArea.parentId, level: cityArea.level, name: cityArea.name };
const childColumns = { id: cityArea.id, pid: cityArea.parentId, level: cityArea.level, label: cityArea.name };
type Parent = { id: number; pid: number; level: number; name: string };
export type GeographicDefinition = {
  value: number; id: number; label: string; pid: number; level: number; parent_name: string;
  children?: never[]; loading?: false; _loading?: false;
};

function boundedName(value: string): string {
  // Match the existing picker name shaping exactly for admitted valid rows.
  return value.replace(/[\u0000-\u001f\u007f]/gu, "").trim().slice(0, 100);
}

function integer(value: number, min: number, max = MAX_ID): boolean {
  return Number.isSafeInteger(value) && value >= min && value <= max;
}

function checkedNode(row: {id: number; pid: number; level: number}, name: string): string {
  if (!integer(row.id, 1) || !integer(row.pid, 0) || row.id === row.pid
    || !integer(row.level, 1, MAX_LEVEL) || (row.level === 1) !== (row.pid === 0)
    || typeof name !== "string" || !boundedName(name)) {
    throw new ValidateException("地区定义父级或字段异常");
  }
  return boundedName(name);
}

/** Read-only compatibility for the existing immediate-child picker DTO.
 * No actor-selected scope, cache, addresses, store or provider services. */
export class AdminLegacyGeographicDefinitionService {
  constructor(private readonly container: Container, private readonly actor?: AdminAuthorityActor) {}

  private read<T>(run: (tx: DbClient) => Promise<T>): Promise<T> {
    return withTx(this.container, async tx => {
      await tx.execute(sql`SET TRANSACTION ISOLATION LEVEL REPEATABLE READ, READ ONLY`);
      await tx.execute(sql`SELECT
        set_config('statement_timeout',LEAST(NULLIF((SELECT setting::bigint FROM pg_settings WHERE name='statement_timeout'),0),5000)::text||'ms',true),
        set_config('lock_timeout',LEAST(NULLIF((SELECT setting::bigint FROM pg_settings WHERE name='lock_timeout'),0),2000)::text||'ms',true),
        set_config('idle_in_transaction_session_timeout',LEAST(NULLIF((SELECT setting::bigint FROM pg_settings WHERE name='idle_in_transaction_session_timeout'),0),5000)::text||'ms',true)`);
      // Common/city supplies its actor for an in-snapshot recheck. Keep the
      // original mounted setting/city picker and its authority witness intact.
      if (this.actor) await loadAdminAuthorityReadActor(tx, this.actor, 'config.view');
      const result = await run(tx);
      if (this.actor) assertAdminAuthoritySession(this.actor);
      return result;
    });
  }

  private async parent(tx: DbClient, pid: number): Promise<{name: string; level: number}> {
    if (!pid) return { name: "中国", level: 0 };
    // Verify the requested positive parent and its short lineage to root in
    // the same snapshot. A missing, cyclic or inconsistent parent is not an
    // empty directory, and no synthetic parent name is manufactured.
    const ancestry = new Set<number>();
    let node = pid, expectedLevel: number | undefined, found: Parent | undefined;
    for (let i = 0; i < MAX_LEVEL; i++) {
      if (ancestry.has(node)) throw new ValidateException("地区父级链存在歧义");
      ancestry.add(node);
      const rows = await tx.select(parentColumns).from(cityArea).where(eq(cityArea.id, node)).limit(2);
      if (!rows.length && !i) throw new NotFoundException("地区父级不存在");
      if (rows.length !== 1 || rows[0].id !== node) throw new ValidateException("地区定义父级链不完整");
      const row = rows[0];
      checkedNode(row, row.name);
      if (expectedLevel !== undefined && row.level !== expectedLevel) throw new ValidateException("地区父级层级异常");
      found ??= row;
      if (!row.pid) return { name: boundedName(found.name), level: found.level };
      node = row.pid; expectedLevel = row.level - 1;
    }
    throw new ValidateException("地区定义父级链不完整");
  }

  children(pid: number): Promise<GeographicDefinition[]> {
    if (!integer(pid, 0)) throw new ValidateException("地区父级ID无效");
    return this.read(async tx => {
      const parent = await this.parent(tx, pid);
      const rows = await tx.select(childColumns).from(cityArea)
        .where(eq(cityArea.parentId, pid)).orderBy(asc(cityArea.id)).limit(MAX_ROWS + 1);
      if (rows.length > MAX_ROWS) throw new ValidateException("地区子定义超过1000项，不能截断");
      const seen = new Set<number>(), labels = new Set<string>();
      const children = rows.map(row => {
        const label = checkedNode(row, row.label);
        if (row.pid !== pid || row.level !== parent.level + 1 || seen.has(row.id) || labels.has(label)) {
          throw new ValidateException("地区子定义存在歧义或层级异常");
        }
        seen.add(row.id); labels.add(label);
        return { value: row.id, id: row.id, label, pid: row.pid, level: row.level, parent_name: parent.name };
      });
      // Only grouped identity/level metadata for the selected immediate
      // children crosses this database boundary, never full grandchild rows.
      const expandable = new Set<number>();
      if (children.length) {
        const byId = new Map(children.map(row => [row.id, row]));
        const metadata = await tx.select({
          parentId: cityArea.parentId,
          minLevel: sql<number>`min(${cityArea.level})`,
          maxLevel: sql<number>`max(${cityArea.level})`,
          minId: sql<number>`min(${cityArea.id})`,
        }).from(cityArea).where(inArray(cityArea.parentId, [...seen])).groupBy(cityArea.parentId).limit(MAX_ROWS + 1);
        if (metadata.length > MAX_ROWS) throw new ValidateException("地区子定义元数据超过读取范围");
        for (const row of metadata) {
          const child = byId.get(row.parentId);
          if (!child || expandable.has(row.parentId) || !integer(row.minId, 1)
            || child.level === MAX_LEVEL || row.minLevel !== child.level + 1 || row.maxLevel !== child.level + 1) {
            throw new ValidateException("地区子定义元数据不完整或层级异常");
          }
          expandable.add(row.parentId);
        }
      }
      return children.map(row => expandable.has(row.id)
        ? { ...row, children: [], loading: false, _loading: false } : row);
    });
  }
}
