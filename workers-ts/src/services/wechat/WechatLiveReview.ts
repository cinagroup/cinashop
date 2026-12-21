import { parseLevelActivationJson } from '@/services/admin/AdminLevelActivationInput';

export type LiveReview = {
  operation: 'audit' | 'resestAudit'; id: number; goodsId: number; auditId: number; requestId: string;
};

const invalid = () => Error('微信直播审核回执无效');

// Keep mutations separate from the automatic invalid-token retry in the read-only directory.
async function exchange(token: string, path: string, body: Record<string, unknown> | FormData | undefined, expiresAt: number) {
  const maxBytes = path === '/wxa/business/getliveinfo' ? 512 * 1024 : 32768;
  const wait = Math.min(8000, expiresAt * 1000 - Date.now());
  if (wait <= 0) throw invalid();
  const url = new URL(path, 'https://api.weixin.qq.com');
  url.searchParams.set('access_token', token);
  if (body instanceof FormData) url.searchParams.set('type','image');
  const controller = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;
  async function send() {
    const response = await fetch(url, { method: body ? 'POST' : 'GET', redirect: 'error', signal: controller.signal,
      ...(!body ? {} : body instanceof FormData ? {body} :
        {headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body)}) });
    const length = response.headers.get('content-length');
    if (!response.body || response.redirected || response.status !== 200 ||
        (length !== null && (!/^\d+$/.test(length) || Number(length) > maxBytes))) {
      void response.body?.cancel().catch(() => undefined);
      throw invalid();
    }
    const reader = response.body.getReader(), decoder = new TextDecoder('utf8', { fatal: true, ignoreBOM: true });
    let size = 0, text = '';
    try {
      for (;;) {
        const next = await reader.read();
        if (next.done) break;
        size += next.value.byteLength;
        if (size > maxBytes || controller.signal.aborted) throw invalid();
        text += decoder.decode(next.value, { stream:true });
      }
      const data = parseLevelActivationJson(text + decoder.decode());
      if (!data || typeof data !== 'object' || Array.isArray(data) ||
        ('errcode' in data ? data.errcode !== 0 : !(body instanceof FormData))) throw invalid();
      return data as Record<string, unknown>;
    } finally {
      void reader.cancel().catch(() => undefined);
      reader.releaseLock();
    }
  }
  try {
    return await Promise.race([send(), new Promise<never>((_,reject) => {
      timer = setTimeout(() => reject(invalid()), wait);
    })]);
  } finally {
    clearTimeout(timer);
    controller.abort();
  }
}

function post(token:string,path:string,body:Record<string,unknown>|FormData,expiresAt:number) {
  return exchange(token,path,body,expiresAt);
}

export async function verifyLiveAnchor(token:string,expiresAt:number,wechat:string) {
  const query=new URLSearchParams({role:'2',offset:'0',limit:'20',keyword:wechat});
  const data=await exchange(token,'/wxaapi/broadcast/role/getrolelist?'+query,undefined,expiresAt);
  if(!Array.isArray(data.list) || data.list.length>20 ||
    data.list.filter(row=>row?.username===wechat).length!==1) throw invalid();
}

export async function sendLiveRoom(token:string,expiresAt:number,room:{
  name:string; anchorWechat:string; anchorName:string; startTime:number; endTime:number;
  coverImg:string; shareImg:string; feedsImg:string;
}) {
  const data=await post(token,'/wxaapi/broadcast/room/create',{...room,type:0,isFeedsPublic:0,
    closeLike:0,closeGoods:0,closeComment:0,closeReplay:1,closeShare:0,closeKf:1},expiresAt);
  const id=data.roomId;
  if(typeof id!=='number' || !Number.isSafeInteger(id) || id<1 || id>2147483647 ||
    Object.keys(data).some(k=>!['errcode','errmsg','roomId','qrcode_url'].includes(k)) ||
    ('errmsg' in data && typeof data.errmsg!=='string') || ('qrcode_url' in data && data.qrcode_url!=='')) throw invalid();
  return id;
}

type Good = { goodsId: number; auditStatus: number; auditId: number; name: string; url: string;
  offer?: { priceType:number; price:string; price2:string; thirdPartTag:number } };
type Room = { roomId: number; name: string; startTime: number; endTime: number; liveStatus: number };

function matchGood(row: Record<string,unknown>, goods: Good, appId: string) {
  const offer = goods.offer;
  if (offer && (!row || (row.price_type ?? row.priceType)!==offer.priceType ||
      ('priceType' in row && row.priceType!==offer.priceType) || row.price!==Number(offer.price) ||
      (row.price2===undefined && offer.priceType===1 ? 0 : row.price2)!==Number(offer.price2) ||
      row.third_party_tag!==offer.thirdPartTag)) throw invalid();
  const sameApp = (value:unknown)=>value===undefined || value==='' || value===appId;
  if (!row || row.goods_id !== goods.goodsId || row.audit_status !== goods.auditStatus ||
    row.name !== goods.name || row.url !== goods.url ||
    !sameApp(row.thirdPartyAppid) || !sameApp(row.third_party_appid) ||
    ('audit_id' in row && row.audit_id !== goods.auditId) || ('auditId' in row && row.auditId !== goods.auditId)) throw invalid();
}

export async function confirmRemoteGoods(token: string, appId: string, expiresAt: number, goods: Good | Good[]) {
  const rows = Array.isArray(goods) ? goods : [goods];
  const targets = new Map(rows.map(row=>[row.goodsId,row]));
  if (!rows.length || rows.length > 20 || targets.size !== rows.length) throw invalid();
  const data = await post(token, '/wxa/business/getgoodswarehouse', { goods_ids: [...targets.keys()] }, expiresAt);
  if (!Array.isArray(data.goods) || data.goods.length !== rows.length || 'goods_list' in data) throw invalid();
  for (const row of data.goods) {
    const expected = targets.get(row?.goods_id);
    if (!expected || !targets.delete(expected.goodsId)) throw invalid();
    matchGood(row,expected,appId);
  }
}

export async function confirmRemoteRoom(token: string, expiresAt: number, room: Room, ids: number[]) {
  // getliveinfo accepts room_id only for replay queries. Use bounded pages of the live catalogue.
  const limit = 20, deadline = Math.min(expiresAt,Date.now()/1000+15);
  const seen = new Set<number>();
  for (let start=0; start<200; start+=limit) {
    const data = await post(token,'/wxa/business/getliveinfo',{start,limit},deadline);
    if (!Array.isArray(data.room_info) || data.room_info.length > limit) throw invalid();
    for (const row of data.room_info) {
      if (!Number.isSafeInteger(row?.roomid) || row.roomid < 1 || seen.has(row.roomid)) throw invalid();
      seen.add(row.roomid);
    }
    const row = data.room_info.find(value=>value.roomid === room.roomId);
    if (row) {
      if (row.name !== room.name || row.start_time !== room.startTime || row.end_time !== room.endTime ||
        row.live_status !== room.liveStatus || row.close_goods !== 0 || !Array.isArray(row.goods) ||
        row.goods.some((g: {goods_id:number})=>!Number.isSafeInteger(g?.goods_id) || g.goods_id < 1 || ids.includes(g.goods_id)))
        throw invalid();
      return;
    }
    if (data.room_info.length < limit) break;
  }
  throw invalid();
}

export async function sendLiveCatalogChange(token: string, expiresAt: number, ids: number[], roomId?: number) {
  if (roomId === undefined && ids.length !== 1) throw invalid();
  const data = roomId === undefined
    ? await post(token,'/wxaapi/broadcast/goods/delete',{goodsId:ids[0]},expiresAt)
    : await post(token,'/wxaapi/broadcast/room/addgoods',{ids,roomId},expiresAt);
  if (Object.keys(data).some(key=>key !== 'errcode' && key !== 'errmsg') ||
    ('errmsg' in data && typeof data.errmsg !== 'string')) throw invalid();
}

export async function sendLiveReview(token: string, expiresAt: number, request: LiveReview) {
  const { goodsId, auditId, operation } = request;
  const withdraw = operation === 'resestAudit';
  const data = withdraw
    ? await post(token, '/wxaapi/broadcast/goods/resetaudit', { goodsId, auditId }, expiresAt)
    : await post(token, '/wxaapi/broadcast/goods/audit', { goodsId }, expiresAt);
  if ('audit_id' in data || ('goodsId' in data && data.goodsId !== goodsId) ||
    ('goods_id' in data && data.goods_id !== goodsId)) throw invalid();
  if (withdraw) {
    if ('auditId' in data && data.auditId !== auditId) throw invalid();
    return auditId;
  }
  const next = data.auditId;
  if (typeof next !== 'number' || !Number.isSafeInteger(next) || next < 1 || next > 2147483647 || next === auditId)
    throw invalid();
  return next;
}

export async function uploadLiveImage(token:string, expiresAt:number, file:Blob) {
  const form = new FormData();
  form.append('media',file,'cover.jpg');
  const data = await post(token,'/cgi-bin/media/upload',form,expiresAt);
  const created = Number(data.created_at);
  if (Object.keys(data).some(key=>!['errcode','errmsg','type','media_id','created_at'].includes(key)) ||
      ('errmsg' in data && typeof data.errmsg!=='string') ||
      (typeof data.created_at!=='number' && typeof data.created_at!=='string') ||
      data.type!=='image' || typeof data.media_id!=='string' || !/^[a-zA-Z0-9_-]{1,512}$/.test(data.media_id) ||
      !Number.isSafeInteger(created) || String(created)!==String(data.created_at) ||
      Math.abs(created-Date.now()/1000)>300) throw invalid();
  return data.media_id;
}

type Offer = {name:string; url:string; price_type:number; price:string; price2?:string};

export async function sendLiveGoods(token:string, expiresAt:number, offer:Offer, media:string|undefined,
  current?:{goodsId:number;auditId:number;auditStatus:number}) {
  const pricing = {priceType:offer.price_type,price:Number(offer.price),
    ...(offer.price_type===1?{}:{price2:Number(offer.price2)})};
  if (!!media !== (current?.auditStatus!==2) || (current && ![0,2].includes(current.auditStatus))) throw invalid();
  const goodsInfo = {...(current?{goodsId:current.goodsId}:{}),...pricing,
    ...(media?{coverImgUrl:media,name:offer.name,url:offer.url,thirdPartyAppid:''}:{})};
  const answer=await post(token,current?'/wxaapi/broadcast/goods/update':'/wxaapi/broadcast/goods/add',
    {goodsInfo},expiresAt);
  const allowed=current?['errcode','errmsg']:['errcode','errmsg','goodsId','auditId'];
  if (Object.keys(answer).some(key=>!allowed.includes(key)) ||
    ('errmsg' in answer && typeof answer.errmsg!=='string')) throw invalid();
  if (current) return current;
  const id=(value:unknown)=>{
    if(typeof value!=='number' || !Number.isSafeInteger(value) || value<1 || value>2147483647) throw invalid();
    return value;
  };
  return {goodsId:id(answer.goodsId),auditId:id(answer.auditId),auditStatus:1};
}
