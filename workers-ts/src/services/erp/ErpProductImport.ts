import { and,eq,inArray,or,sql } from 'drizzle-orm';
import type { Env } from '@/env';
import type { Container,DbClient } from '@/lib/di';
import { erpOperation } from '@/models/erp';
import { storeProduct,storeProductAttrValue,storeProductCategory,systemAttachment,systemLog,storeOrderOutbox } from '@/models/schema';
import { publicProductPictures } from '@/services/activity/ProductAssetPolicy';
import { withAdminAuthorityWriteTx,loadAdminAuthorityLiveActor,type AdminAuthorityActor,type AdminAuthorityLiveActor } from '@/services/admin/AdminAuthorityWriteService';
import { AdminLegacyProductSaveService } from '@/services/admin/AdminLegacyProductSaveService';
import { productSaveCanonical,readProductSaveState } from '@/services/admin/AdminLegacyProductSaveState';
import { parseProductSaveEffectsPayload } from '@/services/product/ProductSaveEffects';
import { ForbiddenException,ValidateException } from '@/utils/errors';
import { assertErpStateReady,erpConflict,erpCredentialAad,erpBinding,erpDeadlines,lockErpConfig,lockErpScope,readErpConfig,readErpConnection } from './ErpConnectionPolicy';
import { readErpAuthorization } from './ErpAuthorization';
import { ErpSecretCodec } from './ErpSecretCodec';
import { erpEqualHash,erpSha256,erpCanonical } from './ErpProtocol';
import { ErpProviderClient } from './ErpProviderPolicy';
import { queryErpStyles,erpDraft,type ErpProductCatalog } from './ErpProductCatalog';

const grant='product_erp_import.manage';
const now=()=>Math.floor(Date.now()/1000);
type Receipt=typeof erpOperation.$inferSelect;
type Input={source:'sheet'|'sync';connection:string;request_id:string;styles:string[];cate_id:number;cover_id:number};
function authorize(live:AdminAuthorityLiveActor) {
  if(live.divisionId || (live.level!==0 && (live.legacyRuleIds.length ||
      [grant,'product.view','product.manage','attachment.view','erp.connection.manage'].some(key=>!live.keys.has(key)))))
    throw new ForbiddenException('仅限具备商品、素材及 ERP 导入权限的平台管理员');
}
async function context(tx:DbClient,env:Env,input:Input,live:AdminAuthorityLiveActor){
  authorize(live);
  await erpDeadlines(tx);
  await assertErpStateReady(tx);
  await lockErpConfig(tx);
  await lockErpScope(tx);
  const config=await readErpConfig(tx,env);
  const connection=await readErpConnection(tx,input.connection,config);
  const scope=erpBinding(connection,config.defaultShopId,0,0);
  if(connection.bindings.length!==1)throw new ForbiddenException('只允许平台专用连接导入普通商品');
  const {credential,state}=await readErpAuthorization(tx,connection);
  const [category]=await tx.select().from(storeProductCategory).where(eq(storeProductCategory.id,input.cate_id)).for('share',{noWait:true});
  const [cover]=await tx.select().from(systemAttachment).where(eq(systemAttachment.attId,input.cover_id)).for('share',{noWait:true});
  const image='/api/assets/'+input.cover_id;
  if(!category || category.type!==0 || category.relationId!==0 || category.isShow!==1 || !cover ||
    (await publicProductPictures(tx,[{image,type:0,relationId:0}]))[0]!==image)
    throw new ValidateException('请指定可用的平台分类与平台图片');
  const digest=await new ErpSecretCodec(env).digest(productSaveCanonical(['erp-product-context-v1',
    {...live,keys:[...live.keys].sort()},config.revision,connection,credential,state,category,cover]));
  return {config,connection,credential,state,scope,digest};
}

async function checkCodes(tx:DbClient,input:Input,catalog?:ErpProductCatalog,ids:number[]=[]){
  const products=await tx.select({id:storeProduct.id,code:storeProduct.code}).from(storeProduct)
    .where(or(inArray(storeProduct.code,input.styles),inArray(storeProduct.spu,input.styles))).limit(ids.length+1);
  const collision=()=>erpConflict('ERP 款式或 SKU 编码已被占用，请核对商品');
  if(products.length!==ids.length || products.some(p=>ids[input.styles.indexOf(p.code)]!==p.id))throw collision();
  if(!catalog)return;
  const expected=new Map(catalog.flatMap((p,i)=>p.variants.map(v=>[v.code,ids[i]] as const)));
  const skus=await tx.select({id:storeProductAttrValue.productId,code:storeProductAttrValue.code}).from(storeProductAttrValue)
    .where(and(eq(storeProductAttrValue.type,0),inArray(storeProductAttrValue.code,[...expected.keys()]))).limit(expected.size+1);
  for(const sku of skus){
    if(expected.get(sku.code)!==sku.id)throw collision();
    expected.delete(sku.code);
  }
  if(ids.length && expected.size)throw collision();
}

// A later product or the receipt may fire triggers affecting earlier items.
async function readWritten(tx:DbClient,id:number,outboxId:number) {
  const [main]=await tx.select().from(storeProduct).where(eq(storeProduct.id,id));
  const [event]=await tx.select().from(storeOrderOutbox).where(eq(storeOrderOutbox.id,outboxId));
  if(!main || !event || main.isShow!==0 || main.stock!==0)throw erpConflict();
  const payload=parseProductSaveEffectsPayload(event.payload);
  const [audit]=await tx.select().from(systemLog).where(eq(systemLog.id,payload.auditId));
  if(!audit || payload.productId!==id)throw erpConflict();
  return erpSha256(productSaveCanonical({main,event,audit,state:await readProductSaveState(tx,id)}));
}

export async function importErpProducts(container:Container,env:Env,actor:AdminAuthorityActor,input:Input,revision:string|null){
  const codec=new ErpSecretCodec(env);
  // A callback URL rotation alone does not transfer ownership. Bind replay
  // to the original shop assignment and consumed grant, independent of later
  // edits to the product, category, cover, or callback capability.
  const seal=(row:Receipt,current:Awaited<ReturnType<typeof context>>)=>codec.digest(productSaveCanonical([
    'erp-product-receipt-v2',actor,input,revision,current.connection.scopeRevision,current.scope,
    current.credential,current.state,{...row,requestHash:''},
  ]));
  async function admit(tx:DbClient,live:AdminAuthorityLiveActor){
    const current=await context(tx,env,input,live);
    const [row]=await tx.select().from(erpOperation).where(eq(erpOperation.id,input.request_id)).for('share',{noWait:true});
    if(row){
      const ids=row.businessResult?.productIds;
      if(!revision || row.connectionId!==input.connection || row.kind!=='product-sync' || row.state!=='business_committed' ||
         !Array.isArray(ids) || ids.length!==input.styles.length || !erpEqualHash(row.requestHash,await seal(row,current)))
        throw erpConflict('导入请求已被使用或回执不一致');
      return {replay:{preview:false,request_id:row.id,product_ids:ids,replayed:true}} as const;
    }
    await checkCodes(tx,input);
    return {current} as const;
  }
  const start=await withAdminAuthorityWriteTx(container,actor,grant,admit);
  if(start.replay)return start.replay;
  const {config,connection,credential,digest}=start.current;
  const accessToken=await codec.open(credential.accessTokenSealed,erpCredentialAad(connection,credential.version,'access'));
  const received=now();
  const catalog=await queryErpStyles(new ErpProviderClient(),{appKey:config.appKey,appSecret:config.appSecret,accessToken},input.styles,config.defaultShopId);
  const observed=now();
  const version=await codec.digest(productSaveCanonical(['erp-product-preview-v1',actor,input,digest,catalog]));
  return withAdminAuthorityWriteTx(container,actor,grant,async(tx,live)=>{
    const fresh=await admit(tx,live);
    if(fresh.replay)return fresh.replay;
    if(!erpEqualHash(fresh.current.digest,digest) || (revision!==null && !erpEqualHash(revision,version)) ||
        now()<received || now()-received>30)throw erpConflict('ERP 资料或权限发生变化，请重新预览');
    await checkCodes(tx,input,catalog);
    if(revision===null)return {preview:true,request_id:input.request_id,revision:version,list:catalog};
    const writer=new AdminLegacyProductSaveService(container,undefined,env.APP_KEY);
    const written=[];
    for(const item of catalog){
      const {id,outboxId}=await writer.saveErpDraftInTransaction(tx,erpDraft(item,input.cate_id,input.cover_id),actor);
      if(!outboxId)throw erpConflict();
      written.push({id,outboxId,hash:await readWritten(tx,id,outboxId)});
    }
    const ids=written.map(w=>w.id), completed=now();
    const facts={styles:input.styles,source:input.source,catalogHash:erpSha256(productSaveCanonical(catalog)),actorId:actor.id};
    const row:Receipt={id:input.request_id,kind:'product-sync',connectionId:connection.id,businessKey:input.request_id,
      providerEventId:null,requestHash:'',sourceTs:received,receivedAt:received,connectionRevision:connection.revision,
      capabilityVersion:connection.capabilityVersion,scopeRevision:connection.scopeRevision,credentialVersion:credential.version,
      state:'business_committed',scope:fresh.current.scope,leaseHash:null,leaseExpiresAt:null,attemptCount:1,
      observationHash:erpSha256(erpCanonical(facts)),observedAt:observed,providerFacts:facts,businessResult:{productIds:ids},
      paymentAdmissionId:null,errorCode:null,createdAt:received,updatedAt:completed,completedAt:completed};
    row.requestHash=await seal(row,fresh.current);
    await tx.insert(erpOperation).values(row);
    await tx.execute(sql`SET CONSTRAINTS ALL IMMEDIATE`);
    const [saved]=await tx.select().from(erpOperation).where(eq(erpOperation.id,row.id));
    if(productSaveCanonical(saved)!==productSaveCanonical(row))throw erpConflict('ERP 导入回执回读不一致');
    await checkCodes(tx,input,catalog,ids);
    for(const item of written)if(item.hash!==await readWritten(tx,item.id,item.outboxId))throw erpConflict('ERP 商品回读不一致');
    const final=await context(tx,env,input,await loadAdminAuthorityLiveActor(tx,actor,grant));
    if(!erpEqualHash(final.digest,digest) || now()-received>30)throw erpConflict();
    return {preview:false,request_id:row.id,product_ids:ids,replayed:false};
  });
}
