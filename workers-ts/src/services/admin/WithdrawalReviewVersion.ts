import { createHmac } from 'node:crypto';
import type { userExtract } from '@/models/schema';
import type { AdminAuthorityActor } from './AdminAuthorityWriteService';
import { ServiceUnavailableException } from '@/utils/errors';

type ReviewFields = Pick<typeof userExtract.$inferSelect, 'id' | 'uid' | 'extractType' | 'extractPrice' | 'extractFee' |
  'realName' | 'extractNumber' | 'bankName' | 'bankCode' | 'bankAddress' | 'alipayCode' | 'wechat' | 'qrcodeUrl' | 'addTime'>;

export function withdrawalReviewVersion(key: string, actor: AdminAuthorityActor, row: ReviewFields) {
  if (!key || !actor.id || !actor.authVersion || !actor.expiresAt)
    throw new ServiceUnavailableException('无法核对提现审核版本');
  return createHmac('sha256', key).update(JSON.stringify([
    'withdrawal-review-v1', actor.id, actor.authVersion, actor.expiresAt, row.id, row.uid, row.addTime,
    row.extractType, row.extractPrice, row.extractFee, row.realName, row.extractNumber, row.bankName,
    row.bankCode, row.bankAddress, row.alipayCode, row.wechat, row.qrcodeUrl,
  ])).digest('hex');
}

export function withdrawalReviewCheck(key: string, actor: AdminAuthorityActor, value: unknown) {
  if (value === undefined) return undefined;
  return (row: ReviewFields) => typeof value === 'string' && value === withdrawalReviewVersion(key, actor, row);
}
