import { and, eq, gt, inArray, isNull, sql } from 'drizzle-orm';
import type { Env } from '@/env';
import type { Container, DbClient } from '@/lib/di';
import { systemConfig, workClient as client, workClientFollow as follow, workMember as member } from '@/models/schema';
import { normalizeConfigScalar } from '@/utils/config';
import { NotFoundException, ValidateException } from '@/utils/errors';
import type { AdminAuthorityActor } from './AdminAuthorityWriteService';
import { readWorkHistory } from './AdminLegacyWorkHistoryRead';

type Source = Pick<Env, 'WECHAT_WORK_MEMBER_CURRENT_AUTHORITY' | 'WECHAT_WORK_CLIENT_CURRENT_AUTHORITY'>;
const unavailable = () => new NotFoundException('无法核对企微成员和客户范围');
const invalid = () => new ValidateException('请指定有效的企微成员编号列表');

// A local ID returned by the imported directory may refer to someone else in
// the current projection. Never reinterpret the selection across authorities.
export async function importedCorp(db: DbClient, source: Source) {
  if (source.WECHAT_WORK_MEMBER_CURRENT_AUTHORITY?.trim() === 'verified' ||
      source.WECHAT_WORK_CLIENT_CURRENT_AUTHORITY?.trim() === 'verified') throw unavailable();
  const rows = await db.select({ value: systemConfig.value,
    blocked: sql<boolean>`exists (select from work_member_current) or exists (select from work_member_identity_alias)
      or exists (select from work_client_current) or exists (select from work_client_projection_fence)
      or exists (select from work_client_follow_current) or exists (select from work_client_follow_projection_fence)
      or exists (select from work_client_follow_tag_current)`,
  }).from(systemConfig).where(and(eq(systemConfig.menuName, 'wechat_work_corpid'), eq(systemConfig.isStore, 0))).limit(2);
  if (rows.length !== 1 || rows[0].blocked !== false) throw unavailable();
  const corp = normalizeConfigScalar(rows[0].value);
  if (!/^[A-Za-z0-9_-]{1,18}$/u.test(corp) || corp === '0') throw unavailable();
  return corp;
}

function selection(body: Record<string, unknown>) {
  const raw = body.member_ids;
  if (Object.keys(body).length !== 1 || !Array.isArray(raw) || !raw.length || raw.length > 100) throw invalid();
  const ids = raw.map((value: unknown) => {
    const id = typeof value === 'string' && /^[1-9][0-9]{0,9}$/u.test(value) ? Number(value) : value;
    if (typeof id !== 'number' || !Number.isInteger(id) || id <= 0 || id > 2147483647) throw invalid();
    return id;
  });
  if (new Set(ids).size !== ids.length) throw invalid();
  return ids;
}

export function countWorkClients(container: Container, actor: AdminAuthorityActor, source: Source, body: Record<string, unknown>) {
  const ids = selection(body);
  return readWorkHistory(container, actor, async db => {
    const corp = await importedCorp(db, source);
    const eligible = and(inArray(member.id, ids), eq(member.corpId, corp), eq(member.enable, 1), eq(member.status, 1),
      sql`${member.userid} ~ '^[A-Za-z0-9_-]{1,64}$' and ${member.userid} <> '0'`,
      // Follow records have no corp_id. The userid must be unambiguous.
      sql`not exists (select from work_member peer where peer.userid = ${member.userid} and peer.id <> ${member.id})`);
    const selected = await db.select({ id: member.id }).from(member).where(eligible);
    if (selected.length !== ids.length) throw unavailable();

    // Count a client once even if multiple selected employees follow them.
    // Follow deletion and client deletion are independent.
    const [result] = await db.select({ count: sql<number>`count(distinct ${client.id})::integer` }).from(member)
      .innerJoin(follow, and(eq(follow.userid, member.userid), eq(follow.isDelUser, 0)))
      .innerJoin(client, and(eq(client.id, follow.clientId), eq(client.corpId, member.corpId)))
      .where(and(eligible, isNull(client.deleteTime), gt(client.id, 0)));
    return { count: result.count, member_count: selected.length, catalog_authority: 'postgresql_imported_history' };
  });
}
