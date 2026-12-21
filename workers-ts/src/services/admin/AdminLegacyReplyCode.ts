import { and, eq } from 'drizzle-orm';
import type { Env } from '@/env';
import { readOfficialAccountCredentialsInTx } from '@/services/wechat/OfficialAccountRuntimeConfig';
import { replyCodeOrigin, verifyOrRecordReplyOrigin } from '@/services/wechat/ReplyCodeOrigin';
import type { Container } from '@/lib/di';
import { qrcode, wechatReply } from '@/models/schema';
import { ApiErrorCode, AuthException, NotFoundException, ValidateException } from '@/utils/errors';
import { adminAuthorityWriteError, assertAdminAuthoritySession, loadAdminAuthorityReadActor,
  type AdminAuthorityActor } from './AdminAuthorityWriteService';
import { assertAdminLegacyProductReadDeadline } from './AdminLegacyProductReadAuthority';
import { adminReadSnapshot } from './AdminReadSnapshot';

// The local permanent-code writer stores both a ticket and its encoded image URL.
// Never pass through a stored URL or fetch it on behalf of the administrator.
function image(ticket: string, stored: string) {
  if (!/^[!-~]{1,255}$/u.test(ticket)) throw new ValidateException('回复二维码票据异常');
  const url = 'https://mp.weixin.qq.com/cgi-bin/showqrcode?ticket=' + encodeURIComponent(ticket);
  if (url.length > 255 || url !== stored) throw new ValidateException('回复二维码地址不匹配');
  return url;
}

export async function readLegacyReplyCode(container: Container, actor: AdminAuthorityActor, id: number, env: Env) {
  assertAdminAuthoritySession(actor);
  const snapshot = () => adminReadSnapshot(container, async ({ db }) => {
    const live = await loadAdminAuthorityReadActor(db, actor, 'wechat_content.view');
    if (live.divisionId !== 0) throw new AuthException('无权读取平台回复二维码', ApiErrorCode.ERR_AUTH);
    const rows = await db.select({
      codeId: qrcode.id, ticket: qrcode.ticket, url: qrcode.url, type: qrcode.type,
      status: qrcode.status, expiry: qrcode.expireSeconds,
    }).from(wechatReply).leftJoin(qrcode, and(eq(qrcode.thirdType, 'reply'), eq(qrcode.thirdId, wechatReply.id)))
      .where(and(eq(wechatReply.id, id), eq(wechatReply.hide, 0), eq(wechatReply.status, 1))).limit(2);
    if (!rows.length) throw new NotFoundException('回复未启用或不存在');
    if (rows.length !== 1) throw new ValidateException('回复二维码不唯一');
    const row = rows[0];
    let verified: { url: string; origin: ReturnType<typeof replyCodeOrigin> } | null = null;
    if (row.codeId !== null && row.status !== 0) {
      if (row.status !== 1 || row.type !== 2 || row.expiry !== 0 || row.codeId < 1)
        throw new ValidateException('只支持永久回复二维码');
      const ticket = row.ticket ?? '', url = image(ticket, row.url ?? '');
      const owners = await db.select({ id: qrcode.id }).from(qrcode)
        .where(and(eq(qrcode.ticket, ticket), eq(qrcode.status, 1))).limit(2);
      if (owners.length !== 1 || owners[0].id !== row.codeId) throw new ValidateException('回复二维码票据归属不明确');
      const { appId } = await readOfficialAccountCredentialsInTx(db, env);
      verified = { url, origin: replyCodeOrigin(env, appId, id, ticket) };
    }
    await assertAdminLegacyProductReadDeadline(db, actor);
    return verified;
  }).catch(adminAuthorityWriteError);
  const before = await snapshot();
  if (!before) return { id, status: 'pending', url: '' };
  await verifyOrRecordReplyOrigin(env, before.origin, 'verify');
  const current = await snapshot();
  if (!current || current.origin.key !== before.origin.key || current.url !== before.url)
    throw new ValidateException('回复二维码已变化，请刷新');
  return { id, status: 'ready', url: current.url };
}
