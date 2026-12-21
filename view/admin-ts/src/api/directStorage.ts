import request, {getData} from '@/utils/request';

export type DirectReview={request_id:string;previous:number;expires_at:number;revision:string};
type Result=DirectReview & {type:number;preview:boolean;binding:string;cache_status?:string;replayed?:boolean};
const invalid=()=>Error('直传配置回执不完整，请刷新核对');
export async function selectDirectStorage(signal:AbortSignal,review?:DirectReview) {
  const key=review?.request_id??crypto.randomUUID();
  const state=review?review.previous+':'+review.expires_at:'preview';
  if (signal.aborted || (review && review.expires_at<=Date.now()/1000)) throw invalid();
  const headers={'Idempotency-Key':key,'X-Admin-Confirmed':'storage-type:1:'+state+':'+key,
    ...(review?{'If-Match':'"'+review.revision+'"','X-Storage-Review':state}:{})};
  const data=await getData<Result>(request.get('/setting/config/storage/save_type/1',{headers,signal}));
  if (signal.aborted || data?.request_id!==key || data.binding!=='ASSETS_BUCKET' || data.type!==1
    || ![2,3,4,5,6,7].includes(data.previous)) throw invalid();
  if (!review) {
    if (data.preview!==true || !Number.isSafeInteger(data.expires_at) || data.expires_at<=Date.now()/1000
      || typeof data.revision!=='string' || !/^[0-9a-f]{64}$/u.test(data.revision)) throw invalid();
    return {review:{request_id:key,expires_at:data.expires_at,previous:data.previous,revision:data.revision}};
  }
  if (data.preview!==false || data.previous!==review.previous || typeof data.replayed!=='boolean'
    || (data.cache_status!=='pending' && data.cache_status!=='cleared')) throw invalid();
  return {cleared:data.cache_status==='cleared'};
}
