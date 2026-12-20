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

type CurrentGood={id:number; goods_id:number; audit_id:number; audit_status:number;
  product_id:number; name:string; price_type:number; price:string; price2:string};
export type PublishableDraft=LiveDraft & {current:CurrentGood|null};

export function publishingDraft(row:LiveDraft):PublishableDraft {
  const {current}=row as PublishableDraft;
  if (current!==null && (!current || current.product_id!==row.product_id || !valid(current.id) ||
      !valid(current.goods_id,0) || !valid(current.audit_id,0) || ![0,1,2,3].includes(current.audit_status) ||
      typeof current.name!=='string' || ![1,2,3].includes(current.price_type) ||
      ![current.price,current.price2].every(n=>typeof n==='string' && /^\d{1,8}\.\d{2}$/.test(n))))
    throw Error('现有直播商品信息无效，请重新核对');
  return {...row,current};
}

export function publishAction(row:PublishableDraft) {
  const old=row.current;
  if (!old) return '添加并提审';
  if (!old.goods_id || !old.audit_id) return '';
  if (old.audit_status===0) return '更新未审核商品';
  if (old.audit_status===2 && (old.price_type!==row.price_type || old.price!==row.price ||
     old.price2!==(row.price2??'0.00'))) return '仅更新价格';
  return '';
}

export function preparePublish(row:PublishableDraft) {
  const {product_id,revision,current}=publishingDraft(row);
  const target=current && {id:current.id,goods_id:current.goods_id,audit_id:current.audit_id,audit_status:current.audit_status};
  const scope=target?[target.id,target.goods_id,target.audit_id,target.audit_status].join('/'):'submit';
  const key=crypto.randomUUID(), token=getToken(), session=localStorage.getItem('admin_session');
  const expected=JSON.stringify(row);
  const headers={'Idempotency-Key':key,'X-Admin-Confirmed':['live-save',product_id,scope,revision,key].join(':')};
  const active=()=>!!token && token===getToken() && !!session && session===localStorage.getItem('admin_session');
  let used=false;
  return async(signal:AbortSignal)=>{
    if (used || !active() || signal.aborted || !publishAction(row) || expected!==JSON.stringify(row)) throw invalid();
    used=true;
    const data=await getData<Target & {request_id:string;product_id:number;audit_status:number}>(
      request.post('/live/goods/add',{product_id,revision,target},{headers,signal,timeout:60000}));
    if (!active() || signal.aborted || data?.request_id!==key || data.product_id!==product_id || !valid(data.id) ||
      !valid(data.goods_id) || !valid(data.audit_id) || (target ? data.id!==target.id || data.goods_id!==target.goods_id ||
        data.audit_id!==target.audit_id || data.audit_status!==target.audit_status : data.audit_status!==1)) throw invalid();
    return data;
  };
}

type Schedule = {name:string;anchor_id:number;anchor_name:string;anchor_wechat:string;start_time:number;
  end_time:number;cover_id:number;share_id:number;feeds_id:number};
export function prepareRoom(input:Schedule) {
  const {name,anchor_id,anchor_name,anchor_wechat,start_time,end_time,cover_id,share_id,feeds_id}=input;
  const body={name,anchor_id,anchor_name,anchor_wechat,start_time,end_time,cover_id,share_id,feeds_id};
  const key=crypto.randomUUID(), token=getToken(), session=localStorage.getItem('admin_session');
  const active=()=>!!token && token===getToken() && !!session && session===localStorage.getItem('admin_session');
  let used=false;
  return async(signal:AbortSignal)=>{
    if(used || !active() || signal.aborted) throw invalid();
    used=true;
    const bytes=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(JSON.stringify(body)));
    const digest=Array.from(new Uint8Array(bytes),n=>n.toString(16).padStart(2,'0')).join('');
    const headers={'Idempotency-Key':key,'X-Admin-Confirmed':['live-room',digest,key].join(':')};
    if(!active() || signal.aborted) throw invalid();
    const data=await getData<{id:number;room_id:number;request_id:string}>(
      request.post('/live/room/add',body,{headers,signal,timeout:120000}));
    if(!active() || signal.aborted || data?.request_id!==key || !valid(data.id) || !valid(data.room_id)) throw invalid();
    return data;
  };
}
