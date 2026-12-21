import { and, desc, eq, sql } from 'drizzle-orm';
import type { Container } from '@/lib/di';
import { wechatCard as card } from '@/models/schema';
import { ApiErrorCode, AuthException, ValidateException } from '@/utils/errors';
import { adminAuthorityWriteError, assertAdminAuthoritySession, loadAdminAuthorityReadActor,
  type AdminAuthorityActor } from './AdminAuthorityWriteService';
import { assertAdminLegacyProductReadDeadline } from './AdminLegacyProductReadAuthority';
import { adminReadSnapshot } from './AdminReadSnapshot';

const maximum = 100;

function display(column: typeof card.title | typeof card.brandName) {
  return sql<string>`CASE WHEN (${card.cardId}='' OR strpos(${column},${card.cardId})=0)
    AND (${card.servicePhone}='' OR strpos(${column},${card.servicePhone})=0)
    AND ${column} !~ '[[:cntrl:]<>@]|//|[[:digit:]]{7}' THEN ${column} ELSE '' END`;
}

// wechatCardListApi has no paging or ID argument. Return the complete bounded
// configuration set. Only a singleton can also be identified as the detail.
export function readLegacyMemberCards(container: Container, actor: AdminAuthorityActor, hasLegacyChannel: boolean) {
  assertAdminAuthoritySession(actor);
  return adminReadSnapshot(container, async ({ db }) => {
    const live = await loadAdminAuthorityReadActor(db, actor, 'wechat_member_card.view');
    if (live.divisionId !== 0) throw new AuthException('无权读取平台会员卡', ApiErrorCode.ERR_AUTH);
    const list = await db.select({
      id: card.id, brand_name: display(card.brandName), title: display(card.title), card_type: card.cardType,
      code_type: sql<string>`CASE WHEN ${card.codeType} ~ '^CODE_TYPE_[A-Z_]+$' THEN ${card.codeType} ELSE '' END`,
      color: sql<string>`CASE WHEN ${card.color} ~ '^Color[0-9]{3}$' THEN ${card.color} ELSE '' END`,
      // Avoid overlapping prefix/suffix on short identifiers. No remote ID,
      // ticket, phone, claim, or opaque benefit JSON crosses the SQL boundary.
      remote_card_id_masked: sql<string>`CASE WHEN ${card.cardId}='' THEN ''
        WHEN ${card.cardId} ~ '^[a-zA-Z0-9_-]{9,50}$' AND ${card.cardId}<>${card.servicePhone}
        THEN left(${card.cardId},3)||'***'||right(${card.cardId},3) ELSE '***' END`,
      status: card.status, add_time: card.addTime,
    }).from(card).where(and(eq(card.isDel, 0), eq(card.cardType, 'member_card')))
      .orderBy(desc(card.addTime), desc(card.id)).limit(maximum + 1);
    if (list.length > maximum) throw new ValidateException('会员卡超过100条，请使用分页目录');
    if (list.some(row => row.id < 1 || ![0, 1].includes(row.status) || row.add_time < 0))
      throw new ValidateException('会员卡历史数据异常，请先核对');
    await assertAdminLegacyProductReadDeadline(db, actor);
    return { list, count: list.length, info: list.length === 1 ? list[0] : null,
      catalog_authority: hasLegacyChannel ? 'postgresql' : 'postgresql_imported_history',
      remote_write_authority: hasLegacyChannel ? 'legacy_channel_requires_verification' : 'not_migrated_requires_idempotent_outbox',
      callback_authority: 'disabled', pii_display: 'masked' };
  }).catch(adminAuthorityWriteError);
}
