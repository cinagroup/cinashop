import { readFileSync } from "node:fs";
import { describe, expect, it, vi } from "vitest";
import { collectWalletActivityFrames, renderWalletActivityFramePairs, walletActivityFrameDto, walletFrameEnd, walletFrameScope,
  WALLET_FRAME_ACTIVE_LIMIT, WALLET_FRAME_SCOPE_LIMIT, type WalletFrameWinnerRow } from "@/services/product/WalletPublicActivityFrameData";
import { ValidateException } from "@/utils/errors";

const now=1_700_000_000;
const winner=(product_id:number,frame_id:number,patch:Partial<WalletFrameWinnerRow>={}):WalletFrameWinnerRow=>({
  product_id,frame_id,name:"真实活动边框",image:"/static/frame.png",start_time:now-60,stop_time:now+60,update_time:now-1,
  scope:1,scope_valid:true,...patch,
});
const input=(value:unknown)=>typeof value==="string"&&value.startsWith("/static/")?value:"";
describe("explicit public wallet activity frame version 4",()=>{
  it("proves current persisted ancestor/leaf brand membership and ordered canonical label IDs without guessing stale fields",()=>{
    expect(walletFrameScope({brandId:3,brandCom:"1,2,3",storeLabelId:"9,8,9"}))
      .toEqual({brandIds:[1,2,3],completeBrandPath:true,labelIds:[9,8]});
    expect(walletFrameScope({brandId:3,brandCom:"",storeLabelId:null}))
      .toEqual({brandIds:[3],completeBrandPath:false,labelIds:[]});
    for(const value of ["01,3","1, 3","1,1,3","1,2","1,2147483648,3","1,"+"9".repeat(64),
      Array.from({length:17},(_,i)=>i+1).join(",")])expect(walletFrameScope({brandId:3,brandCom:value,storeLabelId:"1,01"}))
      .toEqual({brandIds:[],completeBrandPath:false,labelIds:[]});
    expect(walletFrameScope({brandId:0,brandCom:"1",storeLabelId:Array.from({length:101},()=>1).join(",")}))
      .toEqual({brandIds:[],completeBrandPath:false,labelIds:[]});
    const full=Array.from({length:100},(_,i)=>i+1);
    expect(walletFrameScope({brandId:2147483647,brandCom:"2147483647",storeLabelId:full.join(",")}))
      .toEqual({brandIds:[2147483647],completeBrandPath:true,labelIds:full});
  });

  it("keeps both integer-second edges inclusive and returns the exact exclusive next-second expiry",()=>{
    expect(walletFrameEnd(now,now+60,now)).toBe((now+61)*1000);
    expect(walletFrameEnd(now-60,now,now)).toBe((now+1)*1000);
    expect(walletFrameEnd(now,now,now)).toBe((now+1)*1000);
    expect(walletFrameEnd(now,2147483647,now)).toBe(2147483648000);
    for(const pair of [[now+1,now+60],[now-60,now-1],[now,now-1],[0,now+60],[-1,now+60],
      [now,2147483648],[now,now+0.5],["1700000000",now+60]])expect(walletFrameEnd(pair[0],pair[1],now)).toBeNull();
    expect(walletFrameEnd(now-1,now+1,now+0.5)).toBeNull();
  });

  it("admits exact winner only, dedups repeated frame platform slots and withholds malformed/denied identity without lower fallback",()=>{
    const rows=[winner(1,10,{scope:2}),winner(2,10,{scope:2}),winner(3,11,{scope_valid:false}),
      winner(4,12,{name:" bad "}),winner(5,13,{image:"/kefuapi/assets/14"}),
      winner(6,14,{start_time:now+1}),winner(7,15,{scope:3,stop_time:now}),
      winner(8,16,{scope:6}),winner(9,0),winner(10,17,{image:"字".repeat(256)})];
    const checked=vi.fn(input),result=collectWalletActivityFrames([1,2,3,4,5,6,7,8,9,10],rows,now,checked);
    expect([...result.frames.keys()]).toEqual([1,2,7]);expect(result.frames.get(1)).toEqual(result.frames.get(2));
    expect(result.frames.get(7)?.ends_at).toBe(new Date((now+1)*1000).toISOString());
    expect(result.pictures).toEqual([{frameId:10,image:"/static/frame.png",type:0,relationId:0},
      {frameId:15,image:"/static/frame.png",type:0,relationId:0}]);
    expect(checked).not.toHaveBeenCalledWith("字".repeat(256));
    const duplicate=collectWalletActivityFrames([1,2],[winner(1,10),winner(1,9),winner(2,10)],now,input);
    expect([...duplicate.frames.keys()]).toEqual([2]);expect(duplicate.pictures.map(x=>x.frameId)).toEqual([10]);
    const conflict=collectWalletActivityFrames([1,2],[winner(1,10),winner(2,10,{name:"conflicting"})],now,input);
    expect(conflict.frames.size).toBe(0);expect(conflict.pictures).toEqual([]);
    expect(collectWalletActivityFrames([1],[winner(1,11,{scope_valid:false}),winner(1,9)],now,input).frames.size).toBe(0);
    expect(collectWalletActivityFrames([],[],now,input).pictures).toEqual([]);
    expect(()=>collectWalletActivityFrames(Array.from({length:11},(_,i)=>i+1),[],now,input)).toThrow(ValidateException);
  });

  it("optional frame signing failure cannot affect other media; no unsigned canonical, half-pair, expired or lower frame",async()=>{
    const source="/api/assets/19",signed=source+"?expires=2000000000&signature="+"a".repeat(43);
    const refs=[{frameId:10,source},{frameId:11,source:"/static/frame.png"},{frameId:12,source:""}];
    const pair=(s:string,p:string)=>((s.startsWith("/api/assets/")&&p.startsWith(s+"?expires="))||(s.startsWith("/static/")&&s===p))
      ?{image_source:s,image:p}:{image_source:"",image:""};
    const render=vi.fn(async(_sources:readonly string[])=>[signed,"/static/frame.png",""]);
    const pairs=await renderWalletActivityFramePairs(refs,render,pair);
    expect(render).toHaveBeenCalledTimes(1);expect(render).toHaveBeenCalledWith(refs.map(row=>row.source));
    const snapshots=collectWalletActivityFrames([1,2,3],[winner(1,10),winner(2,11),winner(3,12)],now,input).frames;
    const frame=snapshots.get(1)!;
    expect(walletActivityFrameDto(frame,pairs,frame.endsMs-1)).toEqual({id:10,name:frame.name,ends_at:frame.ends_at,image_source:source,image:signed});
    expect(walletActivityFrameDto(frame,pairs,frame.endsMs)).toBeNull();expect(walletActivityFrameDto(frame,pairs,NaN)).toBeNull();
    expect(walletActivityFrameDto(snapshots.get(3),pairs,now*1000)).toBeNull();
    expect(walletActivityFrameDto(undefined,pairs,now*1000)).toBeNull();
    expect(walletActivityFrameDto(frame,new Map([[10,{image_source:source,image:""}]]),now*1000)).toBeNull();
    const failed=vi.fn(async(_sources:readonly string[]):Promise<string[]>=>{throw Error("optional signing unavailable");});
    const fallback=await renderWalletActivityFramePairs(refs,failed,pair);
    expect(walletActivityFrameDto(frame,fallback,now*1000)).toBeNull();
    expect(walletActivityFrameDto(snapshots.get(2),fallback,now*1000)).toMatchObject({image_source:"/static/frame.png",image:"/static/frame.png"});
    expect(await renderWalletActivityFramePairs([],failed,pair)).toEqual(new Map());expect(failed).toHaveBeenCalledTimes(1);
    await expect(renderWalletActivityFramePairs([refs[0],refs[0]],render,pair)).rejects.toBeInstanceOf(ValidateException);
  });

  it("preserves exact v1-v3 routes and base/icon queries; one bounded legacy winner CTE then strict grouped scope, no lower reselection",()=>{
    const routes=readFileSync("src/routes/v2/index.ts","utf8");
    expect(routes).toContain('v2Routes.get("/user/wallet_recommendations", WalletRecommendationsController.read);');
    expect(routes).toContain('v2Routes.get("/user/wallet_recommendations/v2", WalletRecommendationsBadgesController.read);');
    expect(routes).toContain('v2Routes.get("/user/wallet_recommendations/v3", WalletRecommendationsLabelIconsController.read);');
    expect(routes).toContain('v2Routes.get("/user/wallet_recommendations/v4", WalletRecommendationsActivityFrameController.read);');
    const v3=readFileSync("src/services/product/WalletRecommendationsLabelIconsReadService.ts","utf8"),
      v4=readFileSync("src/services/product/WalletRecommendationsActivityFrameReadService.ts","utf8");
    const base=(s:string)=>s.slice(s.indexOf("  async read(query: URLSearchParams)"),s.indexOf("      const iconPictures =")+s.slice(s.indexOf("      const iconPictures =")).indexOf("\n"));
    expect(base(v4).replace(",\n        brandCom: storeProduct.brandCom })"," })")).toBe(base(v3));
    const metadata=(s:string)=>s.slice(s.indexOf("    async relations(rows)"),s.indexOf("\n  };\n}"));
    expect(metadata(v4)).toBe(metadata(v3));
    expect(WALLET_FRAME_ACTIVE_LIMIT).toBe(200);expect(WALLET_FRAME_SCOPE_LIMIT).toBe(10000);
    expect(v4).toContain("f.pid=0 AND f.type=1 AND f.store_id=0 AND f.promotions_type=5");
    expect(v4).toContain("f.status=1 AND f.is_del=0 AND f.start_time<=${now} AND f.stop_time>=${now}");
    expect(v4).toContain("ORDER BY f.update_time DESC,f.id DESC LIMIT ${WALLET_FRAME_ACTIVE_LIMIT + 1}");
    expect(v4).toContain("WHERE (SELECT COUNT(*) FROM active_frames)<=${WALLET_FRAME_ACTIVE_LIMIT}");
    expect(v4).toContain("ORDER BY t.product_id,f.update_time DESC,f.id DESC");
    expect(v4.indexOf("legacy_winners AS")).toBeLessThan(v4.indexOf("current_scope_rows AS"));
    expect(v4).toContain("a.type=1 AND a.product_partake_type=w.scope");
    expect(v4).toContain("GROUP BY frame_id,scope,scope_key");
    expect(v4).toContain("bool_and(valid)");expect(v4).toContain("s.key_count BETWEEN 1 AND ${WALLET_FRAME_SCOPE_LIMIT}");
    expect(v4.match(/HAVING bool_and\(r.status=1\)/g)).toHaveLength(2);
    expect(v4).toContain("g.scope_key=ANY(w.brand_ids)");expect(v4).toContain("g.scope_key=ANY(w.label_ids)");
    expect(v4).toContain("b.store_id=0 AND b.is_show=1 AND b.is_del=0");
    expect(v4).toContain("l.type=2 AND l.relation_id=w.owner_id");
    expect(v4).toContain("if (pictures.length > 1020)");expect(v4.match(/await publicProductPictures\(tx/g)).toHaveLength(1);
    expect(v4.indexOf("return { count, list, references, iconReferences, frameReferences, frames: activityFrames.frames }"))
      .toBeLessThan(v4.indexOf("await renderProductPictures(this.env.APP_KEY"));
    expect(v4).toContain("activity_frame: walletActivityFrameDto(snapshot.frames.get(row.id), framePairs)");
    for(const field of ["storeProduct.vipPrice","storeProduct.cost","storePromotions.discount","V2PromotionCompatibilityService",
      "userDao","tokenCache","fetch("])expect(v4).not.toContain(field);
  });
});
