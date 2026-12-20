import { createHash } from 'node:crypto';
import { and, asc, eq, inArray, sql } from 'drizzle-orm';
import type { Container, DbClient } from '@/lib/di';
import { liveGoods, storeProduct as product, storeProductAttrValue as sku, systemAttachment } from '@/models/schema';
import { publicProductPictures, renderProductPictures } from '@/services/activity/ProductAssetPolicy';
import { ORDINARY_PRODUCT_SKU_LIMIT } from '@/services/product/OrdinaryProductReadData';
import { parseCanonicalAttachmentId } from '@/services/system/AttachmentService';
import { ApiErrorCode, AuthException, HttpApiException } from '@/utils/errors';
import { adminAuthorityWriteError, loadAdminAuthorityReadActor, type AdminAuthorityActor } from './AdminAuthorityWriteService';
import { assertAdminLegacyProductReadDeadline } from './AdminLegacyProductReadAuthority';
import { adminReadSnapshot } from './AdminReadSnapshot';

const conflict = () => new HttpApiException('请核对平台商品、可售规格及商品主图',409,409);

function title(input: string) {
  const original = input.normalize('NFC').trim();
  if (!original || /[\p{Cc}\p{Cf}\p{Cs}]/u.test(original)) throw conflict();
  let name = '', remaining = 28;
  for (const character of original) {
    remaining -= character.codePointAt(0)! < 128 ? 1 : 2;
    if (remaining < 0) break;
    name += character;
  }
  return name.trimEnd();
}

type Offer = { price:string; original:string; stock:number };

function priceFields(offers: Offer[]) {
  const available = offers.filter(item=>item.stock > 0);
  if (!available.length) throw conflict();
  const cents = (value:string) => {
    if (!/^(?:0|[1-9]\d{0,7})\.\d{2}$/.test(value)) throw conflict();
    return Number(value.replace('.',''));
  };
  const amounts = available.map(item=>cents(item.price));
  const min = Math.min(...amounts), max = Math.max(...amounts);
  if (!min) throw conflict();
  const price = available[amounts.indexOf(min)].price;
  if (min !== max) return { price_type:2, price, price2:available[amounts.indexOf(max)].price };
  const original = available[0].original;
  if (available.every(item=>item.original===original) && cents(original)>min)
    return { price_type:3, price:original, price2:price };
  return { price_type:1, price };
}

// Use only catalogue fields. Neither internal costs nor customer-specific offers belong in a live draft.
export async function buildLiveGoodsDrafts(db: DbClient, ids: number[]) {
  const rows = await db.select({id:product.id, name:product.storeName, image:product.image, spec:product.specType,
    stock:product.stock, kind:product.productType})
    .from(product).where(and(inArray(product.id,ids),eq(product.pid,0),eq(product.type,0),eq(product.relationId,0),
      eq(product.merId,0),eq(product.isDel,0),eq(product.isShow,1),eq(product.isVerify,1),
      eq(product.isVipProduct,0),eq(product.isPresaleProduct,0),inArray(product.productType,[0,1,2,3,4]),
      sql`(${product.autoOffTime}=0 OR ${product.autoOffTime}>extract(epoch from clock_timestamp()))`));
  if (rows.length!==ids.length) throw conflict();
  const products = ids.map(id=>rows.find(row=>row.id===id)!);
  const variants = await db.select({productId:sku.productId, kind:sku.productType, key:sku.unique, name:sku.suk,
    price:sku.price, original:sku.otPrice, stock:sku.stock})
    .from(sku).where(and(inArray(sku.productId,ids),eq(sku.type,0),eq(sku.isRetired,0)))
    .orderBy(asc(sku.id)).limit(5001);
  if (variants.length>5000) throw conflict();
  const images = await publicProductPictures(db,products.map(({image})=>({image,type:0,relationId:0})));
  const coverIds = images.map(image=>{
    const id=parseCanonicalAttachmentId(image);
    if (!id) throw conflict();
    return id;
  });
  const covers = await db.select({id:systemAttachment.attId, version:sql<string>`xmin::text`})
    .from(systemAttachment).where(inArray(systemAttachment.attId,coverIds));
  return products.map((row,index)=>{
    const cover = covers.find(item=>item.id===coverIds[index]);
    const offers = variants.filter(item=>item.productId===row.id);
    if (!cover || ![0,1].includes(row.spec) || row.stock<1 || !offers.length ||
      offers.length>ORDINARY_PRODUCT_SKU_LIMIT || (row.spec===0 && offers.length!==1) ||
      offers.some(item=>item.kind!==row.kind || !item.key.trim() || /[\s\u0000-\u001f\u007f]/u.test(item.key.trimEnd()) ||
        !item.name.trim() || /[\u0000-\u001f\u007f]/u.test(item.name) || item.stock<0) ||
      new Set(offers.map(item=>item.key.trimEnd())).size!==offers.length ||
      new Set(offers.map(item=>item.name)).size!==offers.length) throw conflict();
    const draft = {product_id:row.id,name:title(row.name),cover_img:images[index],
      url:'pages/goods_details/index?id='+row.id,...priceFields(offers)};
    const revision=createHash('sha256').update(JSON.stringify([draft,cover.version])).digest('hex');
    return {...draft,revision};
  });
}

export async function liveDraftTargets(db:DbClient, ids:number[]) {
  const drafts=await buildLiveGoodsDrafts(db,ids);
  const rows=await db.select({id:liveGoods.id,product_id:liveGoods.productId,goods_id:liveGoods.goodsId,
    audit_id:liveGoods.auditId,audit_status:liveGoods.auditStatus,price_type:liveGoods.priceType,
    price:liveGoods.price,price2:liveGoods.price2,name:liveGoods.name,version:sql<string>`xmin::text`})
    .from(liveGoods).where(and(eq(liveGoods.isDel,0),inArray(liveGoods.productId,ids))).limit(ids.length+1);
  if (rows.length>ids.length || new Set(rows.map(row=>row.product_id)).size!==rows.length) throw conflict();
  return drafts.map(draft=>{
    const target=rows.find(row=>row.product_id===draft.product_id);
    if (!target) return {...draft,current:null};
    const {version,...current}=target;
    return {...draft,current,revision:createHash('sha256').update(JSON.stringify([draft.revision,current,version])).digest('hex')};
  });
}

export async function generateLiveGoods(container: Container, actor: AdminAuthorityActor, appKey:string, ids:number[]) {
  return adminReadSnapshot(container,async ({db})=>{
    const key='live_goods_author.manage';
    const live=await loadAdminAuthorityReadActor(db,actor,key);
    if (live.divisionId!==0 || (live.level!==0 && (!live.keys.has(key) || !live.keys.has('live_broadcast.manage') ||
      (!live.keys.has('product.view') && !live.keys.has('product.manage')))))
      throw new AuthException('无权生成直播商品',ApiErrorCode.ERR_AUTH);
    const drafts=await liveDraftTargets(db,ids);
    const previews=await renderProductPictures(appKey,drafts.map(row=>row.cover_img));
    await assertAdminLegacyProductReadDeadline(db,actor);
    return {list:drafts.map((row,i)=>({...row,preview:previews[i]})),count:drafts.length};
  }).catch(adminAuthorityWriteError);
}
