import { eq, sql } from 'drizzle-orm';
import type { Env } from '@/env';
import { withTx, type Container, type DbClient } from '@/lib/di';
import { storeActivity, storeSeckill } from '@/models/schema';
import { themeDeadlines } from '@/services/content/ThemeReadService';
import { NotFoundException, ServiceUnavailableException, ValidateException } from '@/utils/errors';
import { emitOperationalEvent, operationalErrorCode } from '@/utils/observability';
import { readSeckillDefaultDetailData, renderSeckillDefaultDetailData } from './SeckillDefaultDetailData';
import { serializeSeckillDefaultDetailSuccess } from './SeckillDefaultDetailWire';
import { assertAuthority, requireActor, validOwner, type SeckillQrActor, type SeckillQrOwner } from './SeckillDefaultQrAuthority';
import { publishSeckillDefaultQrImage } from './SeckillDefaultQrImageService';
import { publishSeckillDefaultQrTicket } from './SeckillDefaultQrTicketService';
import { projectSeckillDefaultRequestContext } from './SeckillDefaultRequestContext';
import { createSeckillVisitEvent } from './SeckillVisitEventService';

type DataInput = Parameters<typeof readSeckillDefaultDetailData>[1];
type Sources = Required<Pick<DataInput, 'configFrame' | 'deliveryConfig' | 'vip'>> &
  Pick<DataInput, 'replyConfig'> & { thumbnail: NonNullable<Parameters<typeof renderSeckillDefaultDetailData>[2]> };

/** A server integration supplies independently observed effective PHP settings and
 * cache outcomes for this read. The two QR getters are conditional: only the
 * selected publisher's source is requested. No request parameter supplies any
 * of these observations. */
export interface SeckillDefaultDetailSources {
  read(tx: DbClient, owner: Readonly<SeckillQrOwner>, uid: number): Promise<Sources>;
  imageSiteOrigin(tx: DbClient): Promise<string>;
  officialAccountId(tx: DbClient): Promise<string>;
}

interface DetailInput {
  id: number;
  actor: SeckillQrActor;
  request: Parameters<typeof projectSeckillDefaultRequestContext>[0];
  now: Date;
}

const incomplete = () => new ServiceUnavailableException('秒杀详情来源不完整');

/** Candidate entry point for the default view. The actor comes from trusted
 * optional-auth middleware, and the request frame from the effective filter.
 * A public caller needs an admitted source adapter and commissioned QR/event
 * storage and recovery before selecting this path. */
export async function composeSeckillDefaultDetail(container: Container, env: Env, input: DetailInput,
  sources: SeckillDefaultDetailSources): Promise<Response> {
  const { id } = input, actor = Object.freeze({ ...input.actor });
  const now = new Date(input.now.getTime());
  if (!Number.isInteger(id) || id < 1 || id > 2_147_483_647 || !Number.isFinite(now.getTime())) {
    throw new ValidateException('秒杀详情查询参数无效');
  }
  requireActor(actor);
  const request = projectSeckillDefaultRequestContext(input.request);
  const snapshot = await withTx(container, async tx => {
    await tx.execute(sql`SET TRANSACTION ISOLATION LEVEL REPEATABLE READ, READ ONLY`);
    await themeDeadlines(tx);
    const [activity] = await tx.select().from(storeSeckill).where(eq(storeSeckill.id, id)).limit(1);
    if (!activity || activity.id !== id || activity.isShow !== 1 || activity.isDel !== 0 || activity.status !== 1 ||
        (activity.type !== 0 && activity.type !== 1 && activity.type !== 2)) throw new NotFoundException('秒杀商品不存在');
    const owner: Readonly<SeckillQrOwner> = Object.freeze({ activityId: activity.id, baseProductId: activity.productId,
      ownerType: activity.type, ownerRelationId: activity.relationId });
    if (!validOwner(owner)) throw new NotFoundException('秒杀商品归属异常');
    await assertAuthority(tx, owner, actor, false);
    const parent = activity.activityId === 0 ? null : (await tx.select({ id: storeActivity.id,
      startDay: storeActivity.startDay, endDay: storeActivity.endDay, timeId: storeActivity.timeId })
      .from(storeActivity).where(eq(storeActivity.id, activity.activityId)).limit(1))[0] ?? null;
    const observed = await sources.read(tx, owner, actor.uid);
    if (!observed?.configFrame || !observed.deliveryConfig || !observed.vip || !observed.thumbnail) throw incomplete();
    const data = await readSeckillDefaultDetailData(tx, { activity, parent, uid: actor.uid, now, requestTimeId: request.timeId,
      configFrame: observed.configFrame, deliveryConfig: observed.deliveryConfig, replyConfig: observed.replyConfig, vip: observed.vip });
    if (!data.configProjection) throw incomplete();
    const { shareQrcodeTruthy, topFields } = data.configProjection;
    const receipt = { ...owner, actor, request, shareQrcodeTruthy };
    const qr = shareQrcodeTruthy && request.isWechat
      ? { kind: 'temporary' as const, receipt: { ...receipt, expectedAppId: await sources.officialAccountId(tx) } }
      : { kind: 'image' as const, receipt: { ...receipt, admittedSiteOrigin: await sources.imageSiteOrigin(tx) } };
    return { data, thumbnail: observed.thumbnail, topFields, qr, visit: { uid: data.storeInfo.uid,
      activityId: data.storeInfo.id, baseProductId: data.storeInfo.product_id } };
  });

  const { storeInfo, buy_num, reply, replyChance, replyCount, productAttr, productValue } =
    await renderSeckillDefaultDetailData(env.APP_KEY, snapshot.data, snapshot.thumbnail);
  const { code_base } = snapshot.qr.kind === 'image'
    ? await publishSeckillDefaultQrImage(container, env, snapshot.qr.receipt)
    : await publishSeckillDefaultQrTicket(container, env, snapshot.qr.receipt);
  const body = serializeSeckillDefaultDetailSuccess({ buy_num, storeInfo: { ...storeInfo, code_base }, reply,
    replyChance, replyCount, productAttr, productValue, ...snapshot.topFields });
  const message = await createSeckillVisitEvent(container, snapshot.visit);
  try {
    await env.ORDER_QUEUE.send(message, { contentType: 'json' });
  } catch (error) {
    // The committed event is already recoverable by its durable UUID. A new
    // detail request would create a second visit for the same user action.
    emitOperationalEvent('warn', { component: 'queue', event: 'seckill_visit_dispatch_pending', operation: 'dispatch_seckill_visit',
      outcome: 'retry', errorCode: operationalErrorCode(error) });
  }
  return new Response(body, { headers: { 'Content-Type': 'application/json', 'Cache-Control': 'private, no-store' } });
}
