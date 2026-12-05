import { sql } from 'drizzle-orm';
import type { Env } from '@/env';
import { withTx, type Container } from '@/lib/di';
import { integralPublicH5Origin } from '../activity/IntegralProductDetailData';
import { publicProductPictures } from '../activity/ProductAssetPolicy';
import { parseCanonicalAttachmentId, signAttachmentReferences } from '../system/AttachmentService';
import { ServiceUnavailableException, ValidateException } from '@/utils/errors';
import { prepareOfficialCustomerNewsAttempt } from './OfficialCustomerNewsTransport';

/** The receipt freezes the active factor-5 lottery and website. The delivery
 * reader binds the account and recipient to the original first follow. */
export interface SeckillFirstFollowNews {
  readonly appId: string;
  readonly recipient: string;
  readonly eventTime: number;
  readonly siteOrigin: string;
  readonly subscriberUid: number;
  readonly lotteryId: number;
  readonly lotteryName: string | null;
  readonly lotteryImage: string | null;
}

function invalid(): never { throw new ValidateException('首次关注抽奖图文来源无效'); }
function pictureUnavailable(): never { throw new ServiceUnavailableException('首次关注抽奖图片暂不可用'); }
const positiveId = (value: number) => Number.isInteger(value) && value > 0 && value <= 2_147_483_647;

async function lotteryPicture(container: Container, env: Env, origin: string, value: string | null) {
  if (value === '' || value === null) return { url: '', expiresAt: Infinity };
  if (typeof value !== 'string' || [...value].length > 255) return invalid();
  // A same-site absolute URL must pass exactly the same path policy as a
  // relative reference. Never forward an embedded asset signature or fetch it.
  const path = value.startsWith(origin + '/') ? value.slice(origin.length) : value;
  if (/^\/(?:static|statics|uploads)\/(?:[A-Za-z0-9_-]+\/)*[A-Za-z0-9_.-]+\.(?:png|jpe?g|gif|webp)$/iu.test(path)) {
    return { url: origin + path, expiresAt: Infinity };
  }
  // Older attachment pickers sometimes saved a signed preview URL. Recover
  // only the stable ID from our own URL format, then authorize it from SQL.
  const assetPath = /^(\/api\/assets\/[1-9]\d*)\?expires=[1-9]\d{0,15}&signature=[A-Za-z0-9_-]{43}$/u.exec(path)?.[1] ?? path;
  const id = parseCanonicalAttachmentId(assetPath);
  if (id === null || !positiveId(id)) return pictureUnavailable();
  try {
    const reference = await withTx(container, async tx => {
      await tx.execute(sql`SET TRANSACTION ISOLATION LEVEL REPEATABLE READ, READ ONLY`);
      await tx.execute(sql`SET LOCAL search_path TO pg_catalog,public,pg_temp`);
      await tx.execute(sql`SET LOCAL statement_timeout='5s'`);
      await tx.execute(sql`SET LOCAL lock_timeout='2s'`);
      // The shared image policy reads system_attachment through the ORM.
      // Prove it resolves to the ordinary platform table with no inherited rows.
      const rows = await tx.execute<{ safe: boolean }>(sql`SELECT
        c.relkind='r' AND c.relpersistence='p' AND NOT c.relispartition AND NOT c.relrowsecurity
        AND NOT c.relforcerowsecurity AND pg_catalog.to_regclass('system_attachment')=c.oid
        AND NOT EXISTS (SELECT FROM pg_catalog.pg_inherits i WHERE i.inhrelid=c.oid OR i.inhparent=c.oid)
        AND EXISTS (SELECT FROM ONLY public.system_attachment WHERE att_id=${id} AND att_dir=${assetPath}) AS safe
        FROM pg_catalog.pg_class c WHERE c.oid=pg_catalog.to_regclass('public.system_attachment')`);
      if (rows.length !== 1 || rows[0].safe !== true) return pictureUnavailable();
      const [allowed] = await publicProductPictures(tx, [{ image: assetPath, type: 0, relationId: 0 }]);
      if (allowed !== assetPath) return pictureUnavailable();
      return allowed;
    });
    const [signed] = await signAttachmentReferences(env.APP_KEY, [reference]);
    const url = new URL(signed, origin);
    return { url: url.href, expiresAt: Number(url.searchParams.get('expires')) };
  } catch { return pictureUnavailable(); }
}

export async function prepareSeckillFirstFollowNewsSend(container: Container, env: Env,
  news: SeckillFirstFollowNews, fetcher: typeof fetch = fetch) {
  const { appId, recipient, eventTime, siteOrigin, subscriberUid, lotteryId, lotteryName, lotteryImage } = news;
  const origin = integralPublicH5Origin(env.PUBLIC_H5_ORIGIN);
  const siteIsCurrent = () => env.PUBLIC_H5_ORIGIN === origin && env.SECKILL_QR_CALLBACK_SITE_ORIGIN === origin;
  if (!origin || siteOrigin !== origin || !siteIsCurrent() || !positiveId(subscriberUid) || !positiveId(lotteryId) ||
      !Number.isSafeInteger(eventTime) || eventTime < 1 ||
      (lotteryName !== null && (typeof lotteryName !== 'string' || [...lotteryName].length > 255))) return invalid();
  const picture = await lotteryPicture(container, env, origin, lotteryImage);
  const article = {
    title: lotteryName ?? '关注成功，立即参与抽奖',
    description: lotteryName ?? '关注成功，获得一次抽奖机会',
    url: origin + `/pages/goods/lottery/grids/index?type=5&spread=${subscriberUid}&spid=${subscriberUid}`,
    image: picture.url,
  };
  return prepareOfficialCustomerNewsAttempt(container, env, appId, recipient, article,
    () => siteIsCurrent() && Math.floor(Date.now() / 1000) < picture.expiresAt, fetcher);
}
