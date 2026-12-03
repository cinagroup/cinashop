import { createUserCenterRequests } from '@/api/userCenter';
import { API_BASE } from '@/utils/request';
import { normalizeCouponOffer, normalizeProductDetailCouponClaim, type ProductDetailCoupon } from '../../../common/pcProductDetailContent';
import { categoryRecommendationImage } from '../../../common/categoryCatalog';
import { articleRichTextNodes, type ArticleRichTextNode } from '../../../common/articleRichText';

export const CENTER_FILTERS = [{id:'all',name:'全部'},{id:'-1',name:'快过期'},{id:'0',name:'通用券'},{id:'1',name:'品类券'},{id:'2',name:'商品券'},{id:'3',name:'品牌券'}] as const;
export type CenterFilter = typeof CENTER_FILTERS[number]['id'];
export const CENTER_SORTS = ['default','latest-asc','latest-desc','value-asc','value-desc'] as const;
export type CenterSort = typeof CENTER_SORTS[number];
export const CENTER_LIMIT = 20;
export interface CenterItem extends ProductDetailCoupon {
  sample: { id:number; title:string; image:string } | null;
  ruleNodes: ArticleRichTextNode[];
  hasRule: boolean;
}
export interface CenterPage { uid:number; filter:CenterFilter; sort:CenterSort; page:number; limit:number; total:number; items:CenterItem[] }
export interface CenterReceipt { uid:number; couponId:number; receivedCount:number; latestCouponUserId:number|null }
const invalid = ():never => { throw Error('领券中心资料不完整，请重新读取'); };
function object(value:unknown):Record<string,unknown> { if (!value || typeof value !== 'object' || Array.isArray(value)) return invalid(); return value as Record<string,unknown>; }
function integer(value:unknown,min=0,max=2147483647) { if(typeof value!=='number'||!Number.isSafeInteger(value)||value<min||value>max)return invalid();return value; }
function text(value:unknown,max:number) { if(typeof value!=='string'||[...value].length>max||/[\u0000-\u001f\u007f]/u.test(value))return invalid();return value; }
function sampleImage(value:unknown) {
  const image=categoryRecommendationImage(text(value,8192));
  return API_BASE&&/^\/api\/assets\/[1-9]\d*\?/u.test(image)?API_BASE+image:image;
}
function ruleNodes(rule:string) {
  const list = articleRichTextNodes(rule), pending = [...list];
  while(pending.length) {
    const node=pending.pop()!; if(node.type!=='node')continue;
    if(node.name==='img'&&API_BASE&&node.attrs.src&&/^\/api\/assets\/[1-9]\d*(?:\?|#|$)/u.test(node.attrs.src))node.attrs.src=API_BASE+node.attrs.src;
    pending.push(...node.children);
  }
  return list;
}
export function decodeCenterPage(value:unknown,expected:Omit<CenterPage,'items'|'total'>):CenterPage {
  const row=object(value);
  if(row.version!==1||row.uid!==expected.uid||row.filter!==expected.filter||row.sort!==expected.sort||row.page!==expected.page||row.limit!==expected.limit)return invalid();
  const total=integer(row.total,0,10000);
  if(!Array.isArray(row.items)||row.items.length!==Math.max(0,Math.min(expected.limit,total-(expected.page-1)*expected.limit)))return invalid();
  const items=row.items.map((raw:unknown):CenterItem=>{
    const item=object(raw), offer=normalizeCouponOffer(item);
    if(offer.validity.kind==='fixed'&&offer.validity.endTime===null||offer.claimable&&(offer.receivedCount!==0||expected.uid===0)||expected.uid===0&&offer.receivedCount!==0)return invalid();
    for(const stamp of [offer.validity.startTime,offer.validity.endTime])if(stamp!==null&&!Number.isFinite(new Date((stamp+28800)*1000).getTime()))return invalid();
    if(expected.filter!=='all'&&expected.filter!=='-1'&&Number(expected.filter)!==offer.scopeType)return invalid();
    const sample=item.sample===null?null:object(item.sample);
    if(typeof item.rule!=='string'||item.rule.length>64000)return invalid();
    const nodes=ruleNodes(item.rule);
    return {...offer, sample:sample?{id:integer(sample.id,1),title:text(sample.title,255),image:sampleImage(sample.image)}:null,ruleNodes:nodes,hasRule:nodes.length>0};
  });
  if(new Set(items.map(item=>item.id)).size!==items.length)return invalid();
  return {...expected,total,items};
}
export function decodeCenterReceipt(value:unknown,expected:{uid:number;couponId:number}):CenterReceipt {
  const row=object(value);
  if(row.version!==1||row.uid!==expected.uid||row.couponId!==expected.couponId)return invalid();
  const receivedCount=integer(row.receivedCount),latestCouponUserId=row.latestCouponUserId===null?null:integer(row.latestCouponUserId,1);
  if(!receivedCount&&latestCouponUserId!==null)return invalid();
  return {...expected,receivedCount,latestCouponUserId};
}
export function createCouponCenterRequests(current:()=>boolean) {
  const r=createUserCenterRequests(current);
  return {...r,
    list:async(filter:CenterFilter,sort:CenterSort,page:number)=>decodeCenterPage(await r.request('v2/coupons/center','GET',{type:filter,sort,page,limit:CENTER_LIMIT}),{uid:r.owner.token?r.owner.uid:0,filter,sort,page,limit:CENTER_LIMIT}),
    receipt:async(couponId:number)=>decodeCenterReceipt(await r.request(`v2/coupons/center/${couponId}/receipt`,'GET',{},true),{uid:r.owner.uid,couponId}),
    claim:async(couponId:number)=>normalizeProductDetailCouponClaim(await r.request('coupon/receive','POST',{id:couponId},true)),
  };
}
export type CouponCenterRequests=ReturnType<typeof createCouponCenterRequests>;
export const benefitText=(row:CenterItem)=>row.benefitType===1?`¥${row.benefitValue}`:`${Number(row.benefitValue)/10} 折`;
const shanghaiDate=(time:number)=>new Date((time+28800)*1000).toISOString().slice(0,10);
export function validityText(row:CenterItem) { const v=row.validity; return v.kind==='relative'?`领取后 ${v.days} 天内可用`:`${v.startTime===null?'':shanghaiDate(v.startTime)+' 至 '}${v.endTime===null?'':shanghaiDate(v.endTime)}`; }
