import { readFileSync } from "node:fs";
import { describe, expect, it, vi } from "vitest";
import { ValidateException } from "@/utils/errors";
import { communityOverviewAssetId, communityOverviewTitle, communityOverviewUserAssetAllowed, communityPublicId,
  productCommunityOverviewRequest, renderCommunityOverviewPairs, type CommunityUserAsset } from "@/services/product/ProductCommunityOverviewData";

describe("explicit bounded product-community overview", () => {
  const request = (id: unknown, query = "page=1&limit=10") => productCommunityOverviewRequest(id, new URLSearchParams(query));
  it("requires canonical positive int32 product, singular ten-card paging and old bounded offset", () => {
    expect(request("1")).toEqual({ product_id: 1, page: 1, limit: 10 });
    expect(request("2147483647", "limit=10&page=1001")).toEqual({ product_id: 2147483647, page: 1001, limit: 10 });
    for (const id of [null, undefined, 1, "", "0", "01", "-1", "+1", "1.0", "1e2", "%31", "1\n", "2147483648"])
      expect(() => request(id), String(id)).toThrow(ValidateException);
    for (const query of ["", "page=1", "limit=10", "page=0&limit=10", "page=01&limit=10", "page=1002&limit=10",
      "page=1.0&limit=10", "page=+1&limit=10", "page=1%0A&limit=10", "page=1&limit=010", "page=1&limit=11",
      "page=1&page=2&limit=10", "page=1&limit=10&limit=10", "Page=1&limit=10", "page=1&limit=10&productId=2",
      "page=1&limit=10&uid=1", "page=1&limit=10&sort=asc", "page=1&limit=10&version=2"])
      expect(() => request("1", query), query).toThrow(ValidateException);
    for (const id of [0,-1,1.5,2147483648,NaN,"1",null]) expect(communityPublicId(id)).toBe(false);
  });

  it("admits only bounded visible titles without guessing hidden or unsafe text", () => {
    expect(communityOverviewTitle(" 实际商品 😀 ",256)).toBe("实际商品 😀");
    expect(communityOverviewTitle("👩‍💻",255)).toBe("👩‍💻");
    expect(communityOverviewTitle("字".repeat(256),256)).toBe("字".repeat(256));
    expect(communityOverviewTitle("😀".repeat(255),255)).toBe("😀".repeat(255));
    for (const title of [null,3,"","  ","字".repeat(256),"a\u0000b","a\nb","a\u0085b","a\u202eb","a\u200bb","a\ud800b","\u200d\u0301\ufe0f"])
      expect(communityOverviewTitle(title,255), String(title)).toBe("");
  });

  it("binds canonical user's own persisted raster attachment, not product owner or other upload", () => {
    const reference = "/api/assets/19", uid=42;
    const asset: CommunityUserAsset = { id:19,type:3,relationId:uid,module:3,file:1,imageType:8,
      name:"attachments/user/42/actual.png",dir:reference,mime:"image/png" };
    expect(communityOverviewAssetId(reference)).toBe(19);
    expect(communityOverviewAssetId("/api/assets/2147483647")).toBe(2147483647);
    for(const value of ["/api/assets/0","/api/assets/019","/api/assets/2147483648","/api/assets/19\n","/api/assets/19?old=1",
      "/static/a.png","/kefuapi/assets/19"])expect(communityOverviewAssetId(value)).toBeNull();
    expect(communityOverviewUserAssetAllowed(reference,uid,asset)).toBe(true);
    expect(communityOverviewUserAssetAllowed(reference,uid,{...asset,name:"attachments/user/42/picture.JPG",mime:"IMAGE/JPG"})).toBe(true);
    expect(communityOverviewUserAssetAllowed(reference,uid,{...asset,mime:""})).toBe(true);
    for(const changed of [{id:20},{type:1},{type:4},{relationId:43},{module:1},{file:2},{imageType:1},
      {name:"attachments/user/43/actual.png"},{name:"attachments/user/42/../actual.png"},{name:"attachments/user/42/a\\b.png"},
      {name:"attachments/user/42/actual.svg"},{dir:"/api/assets/20"},{dir:reference+"?old=1"},{mime:"image/jpeg"}])
      expect(communityOverviewUserAssetAllowed(reference,uid,{...asset,...changed}),JSON.stringify(changed)).toBe(false);
    expect(communityOverviewUserAssetAllowed(reference,43,asset)).toBe(false);
    expect(communityOverviewUserAssetAllowed(reference,0,asset)).toBe(false);
    expect(communityOverviewUserAssetAllowed(reference,uid,undefined)).toBe(false);
  });

  it("pairs only admitted sources after snapshot, preserving public image when signing unavailable", async () => {
    const source="/api/assets/19", publicSource="/static/post.png", sig="a".repeat(43), now=Math.floor(Date.now()/1000);
    const signed=source+"?expires="+(now+30)+"&signature="+sig, blank={image_source:"",image:""};
    // The shared actual wallet pair policy has its independent existing
    // portable tests. Here observe exact inputs at the pairing boundary.
    const pair=vi.fn((s:string,p:string,_now:number)=>s===source&&p===signed||s===publicSource&&p===publicSource
      ?{image_source:s,image:p}:blank);
    const refs=[source,publicSource,""];
    expect(await renderCommunityOverviewPairs(refs,async()=>[signed,publicSource,""],pair))
      .toEqual([{image_source:source,image:signed},{image_source:publicSource,image:publicSource},blank]);
    expect(pair.mock.calls.map(row=>row.slice(0,2))).toEqual([[source,signed],[publicSource,publicSource],["",""]]);
    pair.mockClear();
    expect(await renderCommunityOverviewPairs(refs,async()=>{throw Error("no signer");},pair))
      .toEqual([blank,{image_source:publicSource,image:publicSource},blank]);
    expect(pair.mock.calls.map(row=>row.slice(0,2))).toEqual([[source,""],[publicSource,publicSource],["",""]]);
    expect(await renderCommunityOverviewPairs(refs,async()=>[source,"/static/wrong.png"],pair)).toEqual([blank,blank,blank]);
    await expect(renderCommunityOverviewPairs(Array(12).fill(publicSource),async()=>[],pair)).rejects.toThrow(ValidateException);
  });

  it("registers only an additive anonymous route with narrow owner-visible counted snapshot", () => {
    const v2=readFileSync("src/routes/v2/index.ts","utf8"),v1=readFileSync("src/routes/v1/index.ts","utf8");
    expect(v2).toContain('v2Routes.get("/product/:id/community_overview", ProductCommunityOverviewController.read);');
    expect(v1).toContain('v1Routes.get("/product/:id/community", authMiddleware({ force: false }), ProductController.productCommunity);');
    const old=readFileSync("src/services/product/ProductDetailDesignData.ts","utf8");expect(old).toContain("value.showCommunity?await readProductCommunity(tx,product.id,1,value.communityNum)");
    const service=readFileSync("src/services/product/ProductCommunityOverviewReadService.ts","utf8");
    for (const required of ["REPEATABLE READ, READ ONLY","publicOrdinaryProductIdentitySql()","eq(storeProduct.pid, 0)","eq(storeProduct.isVipProduct, 0)",
      "cr.type='community_product'","eq(community.status, 1)","eq(community.isVerify, 1)","eq(community.isDel, 0)",
      "inArray(community.contentType, [1, 2])","cu.status=1 AND cu.is_del=0","cs.is_show=1 AND cs.is_del=0 AND cs.is_store=1",
      ".orderBy(desc(community.star), desc(community.addTime), desc(community.id))","publicProductPictures(tx,","communityOverviewUserAssetAllowed(",
      "renderCommunityOverviewPairs(snapshot.references"]) expect(service).toContain(required);
    for (const forbidden of [".select()","community.content,","community.likeNum","community.videoUrl","storeProduct.price","storeProduct.vipPrice",
      "userDao","tokenCache","fetch(",".insert(",".update(",".delete("]) expect(service).not.toContain(forbidden);
    const controller=readFileSync("src/controllers/api/v1/ProductCommunityOverviewController.ts","utf8");
    expect(controller).toContain('c.header("Cache-Control", "no-store")');expect(controller).toContain('c.header("Referrer-Policy", "no-referrer")');
    expect(controller).not.toContain('c.get("uid")');expect(controller).not.toContain("authMiddleware");
  });
});
