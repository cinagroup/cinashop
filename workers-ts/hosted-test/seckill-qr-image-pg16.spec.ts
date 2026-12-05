import { createHash } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { Container, DbClient } from '../src/lib/di';
import type { Env } from '../src/env';
import { publishSeckillDefaultQrImage, type SeckillDefaultQrImageReadReceipt } from '../src/services/activity/SeckillDefaultQrImageService';
import { AttachmentService } from '../src/services/system/AttachmentService';
import { hostedQrImageBucket } from './qr-image-bucket';
import { openHostedQrDatabase } from './qr-pg16-database';

let container: Container;
let db: DbClient['$client'];
const origin = 'https://fixture.invalid';

beforeAll(async () => { container=await openHostedQrDatabase(); db=container.db.$client; });
afterAll(async () => { if (db) await db.end({ timeout: 5 }); });

async function fixture() {
  const [product] = await db`INSERT INTO public.store_product(store_name,is_verify) VALUES ('图片原商品',1) RETURNING id`;
  const [activity] = await db`INSERT INTO public.store_seckill(id,product_id,store_name,is_show,is_del,status)
    VALUES (1100000+nextval(pg_get_serial_sequence('public.store_seckill','id')),${product.id},'图片活动',1,0,1) RETURNING id`;
  const [member] = await db`INSERT INTO public."user" (pwd) VALUES ('fixture-pwd') RETURNING uid`;
  const receipt: SeckillDefaultQrImageReadReceipt = { activityId: activity.id, baseProductId: product.id,
    ownerType: 0, ownerRelationId: 0, actor: { uid: member.uid,
      authVersion: createHash('md5').update('fixture-pwd').digest('hex'), expiresAt: Math.floor(Date.now()/1000)+600 },
    request: { timeId: 0,time: '08:00',status: '1',isWechat: false,isSsl: true },
    shareQrcodeTruthy: false, admittedSiteOrigin: 'http://fixture.invalid/' };
  return receipt;
}

async function winner(receipt: SeckillDefaultQrImageReadReceipt) {
  return db`SELECT activity_id,base_product_id,winner_uid,winner_time,winner_status,ssl,site_origin,destination,
      legacy_name,object_key,attachment_id,sha256,byte_length FROM public.seckill_default_qr_image_v1
    WHERE activity_id=${receipt.activityId}`;
}

function environment(bucket: R2Bucket) {
  return { APP_KEY: 'fixture-image-key', PUBLIC_H5_ORIGIN: origin, ASSETS_BUCKET: bucket } as unknown as Env;
}

describe.sequential('actual website QR winner and storage metadata in PostgreSQL 16', () => {
  it('serializes two initial producers and retains only the committed PNG and attachment', async () => {
    const receipt = await fixture();
    let releaseBoth!: () => void;
    const staged = new Promise<void>(resolve => { releaseBoth = resolve; });
    let stagedCount = 0;
    const storage = hostedQrImageBucket({ async afterPut() {
      if (++stagedCount === 2) releaseBoth();
      await staged;
    } });
    const env = environment(storage.bucket);
    const anonymous: SeckillDefaultQrImageReadReceipt = { ...receipt, actor: { uid: 0, authVersion: '', expiresAt: 0 },
      request: { ...receipt.request, time: '10:00',status: '2',isSsl: false } };
    const results = await Promise.all([
      publishSeckillDefaultQrImage(container, env, receipt),
      publishSeckillDefaultQrImage(container, env, anonymous),
    ]);
    expect(results.map(row => row.reused).sort()).toEqual([false,true]);
    expect(results[0].attachmentId).toBe(results[1].attachmentId);
    expect(storage.puts).toHaveLength(2);
    expect(storage.deletions).toHaveLength(1);
    const rows = await winner(receipt);
    expect(rows).toHaveLength(1);
    const committed = rows[0];
    const first = committed.winner_uid === 0 ? anonymous : receipt;
    expect(committed).toMatchObject({ activity_id: receipt.activityId,base_product_id: receipt.baseProductId,
      winner_uid: first.actor.uid,winner_time: first.request.time,winner_status: first.request.status,ssl: first.request.isSsl,
      site_origin: origin,attachment_id: results[0].attachmentId });
    const target = new URL(committed.destination);
    expect(target.protocol).toBe(first.request.isSsl ? 'https:' : 'http:');
    expect(target.pathname).toBe('/pages/activity/goods_seckill_details/index');
    expect(target.searchParams.get('spid')).toBe(String(first.actor.uid));
    expect(target.searchParams.get('time')).toBe(first.request.time);
    expect(storage.deletions[0]).not.toBe(committed.object_key);
    expect([...storage.objects.keys()]).toEqual([committed.object_key]);
    const object = storage.objects.get(committed.object_key)!;
    expect(createHash('sha256').update(object.bytes).digest('hex')).toBe(committed.sha256);
    expect(object.bytes.length).toBe(committed.byte_length);
    expect([...object.bytes.subarray(0,8)]).toEqual([137,80,78,71,13,10,26,10]);
    const canonical = '/api/assets/' + committed.attachment_id;
    expect(await db`SELECT att_id,module_type,att_dir,satt_dir,name FROM public.system_attachment
      WHERE name LIKE ${'attachments/seckill-qr/'+receipt.activityId+'/%'}`).toEqual([{
      att_id:committed.attachment_id,module_type:7,att_dir:canonical,satt_dir:canonical,name:committed.object_key }]);
    const signed = new URL(results[0].code_base, origin);
    expect(signed.pathname).toBe(canonical);
    const served = await new AttachmentService(container,env).getSignedAsset(String(committed.attachment_id),
      signed.searchParams.get('expires'),signed.searchParams.get('signature'));
    expect(served.response.headers.get('content-type')).toBe('image/png');
    expect(new Uint8Array(await served.response.arrayBuffer())).toEqual(object.bytes);
    expect(await publishSeckillDefaultQrImage(container,env,anonymous)).toMatchObject({
      attachmentId:committed.attachment_id,reused:true });
    expect(storage.puts).toHaveLength(2);
  });

  it('rolls back incomplete metadata on actual database refusal and removes only the staged object', async () => {
    const receipt = await fixture(), storage = hostedQrImageBucket(), env = environment(storage.bucket);
    await db`ALTER TABLE public.seckill_default_qr_image_v1
      ADD CONSTRAINT qr_fixture_image_refusal CHECK (false) NOT VALID`;
    try {
      await expect(publishSeckillDefaultQrImage(container,env,receipt)).rejects.toMatchObject({ cause:{ code:'23514' } });
    } finally {
      await db`ALTER TABLE public.seckill_default_qr_image_v1 DROP CONSTRAINT qr_fixture_image_refusal`;
    }
    expect(await winner(receipt)).toEqual([]);
    expect(await db`SELECT att_id FROM public.system_attachment
      WHERE name LIKE ${'attachments/seckill-qr/'+receipt.activityId+'/%'}`).toEqual([]);
    expect(storage.objects.size).toBe(0);
    expect(storage.deletions).toEqual(storage.puts);
    expect(await publishSeckillDefaultQrImage(container,env,receipt)).toMatchObject({reused:false});
    expect(await winner(receipt)).toHaveLength(1);
  });

  it('does not publish a new link if the account changes during object verification', async () => {
    const receipt = await fixture(), storage = hostedQrImageBucket(), env = environment(storage.bucket);
    const first = await publishSeckillDefaultQrImage(container,env,receipt);
    const staleStorage = { ...storage.bucket,
      async get(key: string) {
        await db`UPDATE public."user" SET pwd='changed' WHERE uid=${receipt.actor.uid}`;
        return storage.bucket.get(key);
      },
    } as R2Bucket;
    await expect(publishSeckillDefaultQrImage(container,environment(staleStorage),receipt)).rejects.toThrow();
    expect(await winner(receipt)).toMatchObject([{ attachment_id:first.attachmentId }]);
    expect(storage.puts).toHaveLength(1);
    expect(storage.deletions).toEqual([]);
  });
});
