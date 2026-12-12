import type { Context } from 'hono';
import type { AppVariables, Env } from '@/env';
import { configClassInteger, configClassQuery, type ConfigClassRow } from '@/services/admin/AdminConfigClassInput';
import { AdminConfigClassService } from '@/services/admin/AdminConfigClassService';
import { buildConfigTabTree } from '@/services/system/SystemMetadataService';
import { ServiceUnavailableException } from '@/utils/errors';
import { jsonOk } from '@/utils/json';

// A filtered tree must not silently reparent or drop broken branches.
// Keep the depth limit used by the existing metadata form.
function assertAncestry(rows: ConfigClassRow[], source: ConfigClassRow[]) {
  const byId = new Map(source.map(row => [row.id, row]));
  const depth = new Map([[0, 0]]);
  for (const row of rows) {
    if (row.id <= 0 || ![0, 1].includes(row.is_store))
      throw new ServiceUnavailableException('配置导航标识或范围异常，请核对配置分类');
    const trail: number[] = [];
    let id = row.id;
    while (!depth.has(id)) {
      const parent = byId.get(id);
      if (!parent || parent.pid < 0 || parent.is_store !== row.is_store || trail.length >= 128 || trail.includes(id))
        throw new ServiceUnavailableException('配置导航父级缺失、跨范围、循环或过深，请核对配置分类');
      trail.push(id);
      id = parent.pid;
    }
    if (id && byId.get(id)?.is_store !== row.is_store)
      throw new ServiceUnavailableException('配置导航父级跨范围，请核对配置分类');
    let level = depth.get(id)!;
    while (trail.length) {
      if (++level > 128) throw new ServiceUnavailableException('配置导航超过128层，请核对配置分类');
      depth.set(trail.pop()!, level);
    }
  }
}

export async function header(c: Context<{ Bindings: Env; Variables: AppVariables }>) {
  const query = configClassQuery(new URL(c.req.url).searchParams, ['type', 'pid']);
  const type = configClassInteger(query.type ?? '0', '配置类型', true);
  const pid = configClassInteger(query.pid ?? '0', '父分类ID', true);
  const { list } = await new AdminConfigClassService(c.get('container')).catalog(new URLSearchParams(), {
    id: c.get('adminId') ?? 0, authVersion: c.get('socketAuthVersion') ?? '', expiresAt: c.get('socketTokenExp') ?? 0,
  });
  // Direct-tab pages skip navigation, but still require live config.view.
  if (type === 3) return jsonOk(c, []);
  // The original zero PID selected every system node for tree construction.
  // A positive PID selected direct children regardless of their type.
  const rows = list.filter(row => pid ? row.pid === pid : row.type === 0);
  assertAncestry(rows, pid ? list : rows);
  return jsonOk(c, buildConfigTabTree(rows.map(row => ({ ...row }))));
}
