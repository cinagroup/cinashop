import { ValidateException } from "@/utils/errors";
import { walletBadgeLabelIds, walletBadgeName } from "./WalletPublicBadgeData";

const MAX_ID=2_147_483_647;
const idOk=(value:unknown):value is number=>typeof value==="number" && Number.isSafeInteger(value) && value>0 && value<=MAX_ID;
export const WALLET_FRAME_ACTIVE_LIMIT=200, WALLET_FRAME_SCOPE_LIMIT=10000;
export type WalletFrameTarget={id:number;type:number;relationId:number;brandId:number;brandCom:string;storeLabelId:string|null};
export interface WalletFrameScope {
  brandIds:number[]; completeBrandPath:boolean; labelIds:number[];
}

/** Current persisted membership proof. Keep the actual canonical ancestor
 * path (not just the displayed leaf); historical empty path proves only its
 * exact positive leaf. Invalid/inconsistent optional fields prove nothing. */
export function walletFrameScope(row:Pick<WalletFrameTarget,"brandId"|"brandCom"|"storeLabelId">):WalletFrameScope{
  let brandIds:number[]=[];let completeBrandPath=false;
  if(idOk(row.brandId)&&row.brandCom==="")brandIds=[row.brandId];
  else if(idOk(row.brandId)&&typeof row.brandCom==="string"&&row.brandCom.length<=64){
    const ids=walletBadgeLabelIds(row.brandCom);
    if(ids.length>0&&ids.length<=16&&ids.length===row.brandCom.split(",").length&&ids.at(-1)===row.brandId){
      brandIds=ids;completeBrandPath=true;
    }
  }
  return {brandIds,completeBrandPath,labelIds:walletBadgeLabelIds(row.storeLabelId)};
}

export type WalletFrameWinnerRow={
  product_id:number;frame_id:number;name:string;image:string;start_time:number;stop_time:number;
  update_time:number;scope:number;scope_valid:boolean;
};
export interface WalletFrameSnapshot {id:number;name:string;ends_at:string;endsMs:number}
export interface WalletFramePicture {frameId:number;image:string;type:0;relationId:0}
export interface WalletFrameMedia {image_source:string;image:string}
export interface WalletFrameDto extends WalletFrameMedia {id:number;name:string;ends_at:string}

/** Legacy integer seconds include both edges. Response expiry is the next
 * second, so a client never interprets the inclusive final second as over. */
export function walletFrameEnd(start:unknown,stop:unknown,now:number):number|null{
  if(!idOk(start)||!idOk(stop)||!idOk(now)||stop<start||now<start||now>stop)return null;
  return (stop+1)*1000;
}

/** SQL supplies at most the single actual legacy winner per current page
 * product. Validate that exact row only. Malformed scope, identity, name,
 * time or media never falls through to a lower guessed frame. */
export function collectWalletActivityFrames(targetIds:readonly number[],winners:readonly WalletFrameWinnerRow[],
  now:number,pictureInput:(value:unknown)=>string){
  if(targetIds.length>10||new Set(targetIds).size!==targetIds.length||targetIds.some(id=>!idOk(id))||winners.length>10){
    throw new ValidateException("推荐商品边框数量或身份无效");
  }
  const targets=new Set(targetIds),seenProducts=new Set<number>(),frames=new Map<number,WalletFrameSnapshot>();
  const pictures=new Map<number,WalletFramePicture>(),identities=new Map<number,string>(),conflicts=new Set<number>();
  for(const row of winners){
    if(!targets.has(row.product_id))continue;
    if(seenProducts.has(row.product_id)){frames.delete(row.product_id);continue;}
    seenProducts.add(row.product_id);
    const endsMs=walletFrameEnd(row.start_time,row.stop_time,now),name=walletBadgeName(row.name,255);
    if(!idOk(row.frame_id)||row.scope_valid!==true||![1,2,3,4,5].includes(row.scope)||!Number.isSafeInteger(row.update_time)
      ||row.update_time<0||row.update_time>MAX_ID||endsMs===null||name===null||typeof row.image!=="string"||[...row.image].length>255)continue;
    const image=pictureInput(row.image);
    if(!image)continue;
    const identity=JSON.stringify([name,endsMs,row.start_time,row.update_time,row.scope,image]);
    if(identities.has(row.frame_id)&&identities.get(row.frame_id)!==identity){conflicts.add(row.frame_id);continue;}
    identities.set(row.frame_id,identity);
    frames.set(row.product_id,{id:row.frame_id,name,ends_at:new Date(endsMs).toISOString(),endsMs});
    // A platform promotion's media scope is never borrowed from a product.
    if(!pictures.has(row.frame_id))pictures.set(row.frame_id,{frameId:row.frame_id,image,type:0,relationId:0});
  }
  for(const [productId,frame] of frames)if(conflicts.has(frame.id))frames.delete(productId);
  const admitted=new Set([...frames.values()].map(row=>row.id));
  return {frames,pictures:[...pictures.values()].filter(row=>admitted.has(row.frameId))};
}

/** Optional frame signing is independent of base product and admitted label
 * media. Canonical asset never falls back to an unsigned path on failure. */
export async function renderWalletActivityFramePairs(
  refs:readonly {frameId:number;source:string}[],
  render:(sources:readonly string[])=>Promise<string[]>,
  pair:(source:string,preview:string)=>WalletFrameMedia,
):Promise<Map<number,WalletFrameMedia>>{
  if(refs.length>10||refs.some(row=>!idOk(row.frameId))||new Set(refs.map(row=>row.frameId)).size!==refs.length){
    throw new ValidateException("推荐商品边框容量或身份无效");
  }
  if(!refs.length)return new Map();
  const sources=refs.map(row=>row.source);
  let previews:string[];
  try{previews=await render(sources);}
  catch{previews=sources.map(source=>source.startsWith("/api/assets/")?"":source);}
  return new Map(refs.map((row,index)=>[row.frameId,pair(row.source,previews[index]??"")]));
}

export function walletActivityFrameDto(frame:WalletFrameSnapshot|undefined,pairs:ReadonlyMap<number,WalletFrameMedia>,now=Date.now()):WalletFrameDto|null{
  if(!frame||!Number.isFinite(now)||now>=frame.endsMs)return null;
  const media=pairs.get(frame.id);
  if(!media?.image_source||!media.image)return null;
  return {id:frame.id,name:frame.name,ends_at:frame.ends_at,image_source:media.image_source,image:media.image};
}
