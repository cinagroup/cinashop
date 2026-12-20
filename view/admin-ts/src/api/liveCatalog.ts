import request, { getData } from '@/utils/request';
import { getToken } from '@/utils/auth';
import type { WechatLiveGood, WechatLiveRoom } from './wechatLive';

export type LiveItem = WechatLiveGood & { audit_id:number };
type Target = Pick<LiveItem,'id'|'goods_id'|'audit_id'>;
type Receipt = {request_id:string;operation:string;deleted?:boolean;goods:Target[];id?:number;room_id?:number};
const valid = (n:number,min=1)=>Number.isSafeInteger(n) && n>=min && n<=2147483647;
const invalid = ()=>Error('请核对直播间及商品，勿重复操作');

export function identified(row: WechatLiveGood & {audit_id?:number}): row is LiveItem {
  return valid(row.id) && valid(row.goods_id) && typeof row.audit_id==='number' && valid(row.audit_id,0)
    && [0,1,2,3].includes(row.audit_status);
}

export function prepareCatalogChange(rows:LiveItem[], room?:WechatLiveRoom) {
  if (!rows.length || rows.length>20 || rows.some(row=>!identified(row)) ||
    new Set(rows.map(row=>row.id)).size!==rows.length || new Set(rows.map(row=>row.goods_id)).size!==rows.length ||
    (room ? !valid(room.id) || !valid(room.room_id) || ![101,102].includes(room.live_status) ||
      rows.some(row=>row.audit_status!==2) : rows.length!==1)) throw invalid();
  const key = crypto.randomUUID(), token = getToken(), session = localStorage.getItem('admin_session');
  const goods = rows.map(({id,goods_id,audit_id})=>({id,goods_id,audit_id}));
  const id = rows[0].id, roomTarget = room && {id:room.id,room_id:room.room_id,goods};
  const confirmation = roomTarget
    ? ['live-import',roomTarget.id,roomTarget.room_id,...goods.map(x=>[x.id,x.goods_id,x.audit_id].join('/')),key].join(':')
    : ['live-delete',id,goods[0].goods_id,goods[0].audit_id,rows[0].audit_status,'all-rooms',key].join(':');
  const current=()=>!!token && !!session && token===getToken() && session===localStorage.getItem('admin_session');
  let used = false;
  return async (signal:AbortSignal)=>{
    if (used || signal.aborted || !current()) throw invalid();
    used = true;
    const options={headers:{'Idempotency-Key':key,'X-Admin-Confirmed':confirmation},signal};
    const result=await getData<Receipt>(roomTarget
      ? request.post('/live/room/add_goods',roomTarget,options)
      : request.delete(`/live/goods/del/${id}`,options));
    if (!current() || signal.aborted || result?.request_id!==key || !Array.isArray(result.goods) ||
      result.goods.length!==goods.length || goods.some((row,i)=>row.id!==result.goods[i]?.id ||
        row.goods_id!==result.goods[i]?.goods_id || row.audit_id!==result.goods[i]?.audit_id) ||
      (roomTarget ? result.operation!=='import' || result.id!==roomTarget.id || result.room_id!==roomTarget.room_id
        : result.operation!=='delete' || result.deleted!==true)) throw invalid();
  };
}

export type LiveDraft = {
  product_id:number; name:string; price_type:1|2|3; price:string; price2?:string;
  cover_img:string; preview:string; url:string; revision:string;
};

export async function generateLiveDrafts(ids:number[],signal:AbortSignal) {
  const token=getToken(), session=localStorage.getItem('admin_session');
  if (!token || !session || !ids.length || ids.length>20 || ids.some(id=>!valid(id)) || new Set(ids).size!==ids.length)
    throw Error('请输入 1 至 20 个不同的商城商品编号');
  const data=await getData<{list:LiveDraft[];count:number}>(request.post('/live/goods/create',{product_ids:ids},
    {headers:{'X-Admin-Confirmed':'live-draft:'+ids.join('/')},signal}));
  const money=(value:unknown)=>typeof value==='string' && /^(?:0|[1-9]\d{0,7})\.\d{2}$/.test(value) && Number(value)>0;
  if (signal.aborted || token!==getToken() || session!==localStorage.getItem('admin_session') ||
    data?.count!==ids.length || !Array.isArray(data.list) || data.list.length!==ids.length ||
    data.list.some((item,i)=>item?.product_id!==ids[i] || !item.name || !/^[a-f0-9]{64}$/.test(item.revision) ||
      item.url!=='pages/goods_details/index?id='+ids[i] || !/^\/api\/assets\/[1-9]\d*$/.test(item.cover_img) ||
      !item.preview?.startsWith(item.cover_img+'?') || !/^\?expires=\d+&signature=[a-zA-Z0-9_-]+$/.test(item.preview.slice(item.cover_img.length)) ||
      !money(item.price) || ![1,2,3].includes(item.price_type) ||
      (item.price_type===1 ? item.price2!==undefined : !money(item.price2) ||
        (item.price_type===2 ? Number(item.price)>=Number(item.price2) : Number(item.price)<=Number(item.price2)))))
    throw Error('直播商品信息已变化，请重新生成');
  return data.list;
}
