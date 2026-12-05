import { readFileSync } from "node:fs";
import { describe, expect, it, vi } from "vitest";
import { resolveWalletPublicBadges, walletBadgeLabelIds, walletBadgeName, type WalletBadgeLookup, type WalletBadgeProduct } from "@/services/product/WalletPublicBadgeData";
import { ValidateException } from "@/utils/errors";

const product = (id: number, brandId = 0, storeLabelId: string | null = null, type = 0, relationId = 0): WalletBadgeProduct =>
  ({ id, brandId, storeLabelId, type, relationId });
const brand = (id: number, name = "Brand " + id, patch: Partial<{storeId:number;isShow:number;isDel:number}> = {}) =>
  ({ id, name, storeId:0, isShow:1, isDel:0, ...patch });
const label = (id: number, name = "标签" + id, patch: Partial<{type:number;relationId:number;styleType:number;status:number;isShow:number}> = {}) =>
  ({ id, name, type:0, relationId:0, styleType:1, status:1, isShow:1, ...patch });
const relation = (productId: number, type: number, relationId: number, active = true) => ({ productId, type, relationId, active });
const none = { brand:null, labels:[] };
function lookup(data: {relations?:Awaited<ReturnType<WalletBadgeLookup["relations"]>>;brands?:Awaited<ReturnType<WalletBadgeLookup["brands"]>>;labels?:Awaited<ReturnType<WalletBadgeLookup["labels"]>>} = {}) {
  return {
    relations:vi.fn<WalletBadgeLookup["relations"]>(async () => data.relations ?? []),
    brands:vi.fn<WalletBadgeLookup["brands"]>(async () => data.brands ?? []),
    labels:vi.fn<WalletBadgeLookup["labels"]>(async () => data.labels ?? []),
  };
}

describe("wallet public text badge version 2", () => {
  it("bounds canonical persisted CSV before splitting, deduplicates in exact configured order, withholds malformed optional group", () => {
    expect(walletBadgeLabelIds("3,1,3,2147483647,2")).toEqual([3,1,2147483647,2]);
    const hundred = Array.from({length:100},(_,i)=>2147483548+i);
    expect(walletBadgeLabelIds(hundred.join(","))).toEqual(hundred);
    for (const value of [null,"",0,["1"],"01","1,","1, 2"," 1","1\n","1,2e1","1,+2","1,0","1,-2","2147483648",
      Array.from({length:101},()=>1).join(","),"9".repeat(1100)]) expect(walletBadgeLabelIds(value),String(value)).toEqual([]);
  });

  it("admits only exact untrimmed UTF-8 display text within codepoint limits, no controls/bidi/hidden format", () => {
    expect(walletBadgeName("真实品牌",100)).toBe("真实品牌");
    expect(walletBadgeName("字".repeat(100),100)).toBe("字".repeat(100));
    expect(walletBadgeName("😀".repeat(255),255)).toBe("😀".repeat(255));
    expect(walletBadgeName("👩‍💻✌️",100)).toBe("👩‍💻✌️"); // explicit ZWJ + variation selector
    expect(walletBadgeName("<b>纯文本</b>",100)).toBe("<b>纯文本</b>"); // text, never HTML
    for (const value of [""," "," name","name ","line\nfeed","a\u0000b","a\u0085b","a\u202eb","a\u2067b","a\u200bb",
      "a\u00adb","a\ud800b","\u200d","\ufe0f","\u0301","\u200d \ufe0f","字".repeat(101),3,null]) expect(walletBadgeName(value,100),String(value)).toBeNull();
    expect(walletBadgeName("😀".repeat(256),255)).toBeNull();
  });

  it("one relation batch plus one per admitted catalogue; exact persisted pair, owner and state, no product filtering/reordering", async () => {
    const rows = [
      product(1,10,"23,20,23,21,22,24,25,26,27,28,29,30,31"),
      product(2,11,"20,21,22,23",2,200),
      product(3,12,"20,21,23",1,300),
      product(4,13,"21,22,23",2,201),
      product(5,14,"1,01"),
      product(6,10,"20"), // same metadata IDs but no current own link
      product(7),
      product(8,10,"20"), // opposite-state duplicate pair withheld
    ];
    const relations = [
      relation(1,2,10),relation(1,2,10), relation(2,2,11),relation(3,2,12),relation(4,2,13),relation(5,2,14),
      ...[23,20,21,22,24,25,26,27,28,29,30].map(id=>relation(1,3,id)),
      relation(1,3,23),relation(1,4,31),relation(1,3,24,false),
      ...[20,21,22,23].map(id=>relation(2,3,id)),
      ...[20,21,23].map(id=>relation(3,3,id)),
      ...[21,22,23].map(id=>relation(4,3,id)),
      relation(2,3,1),relation(6,4,20),relation(99,2,10),relation(99,3,20),
      relation(8,2,10),relation(8,2,10,false),relation(8,3,20),relation(8,3,20,false),
    ];
    const db=lookup({relations,brands:[
      brand(10),brand(11,"hidden",{isShow:0}),brand(12,"deleted",{isDel:1}),brand(13,"foreign",{storeId:300}),brand(14," invalid"),
    ],labels:[
      label(20),label(21,"Own A",{type:2,relationId:200}),label(22,"Own B",{type:2,relationId:201}),label(23),
      label(24),label(25,"image",{styleType:2}),label(26,"disabled",{status:0}),label(27,"hidden",{isShow:0}),
      label(28,"wrong platform",{relationId:200}),label(29,"trailing "),label(31),
    ]});
    const result=await resolveWalletPublicBadges(rows,db);
    expect(result).toEqual([
      {brand:{id:10,name:"Brand 10"},labels:[{id:23,name:"标签23"},{id:20,name:"标签20"}]},
      {brand:null,labels:[{id:20,name:"标签20"},{id:21,name:"Own A"},{id:23,name:"标签23"}]},
      {brand:null,labels:[{id:20,name:"标签20"},{id:23,name:"标签23"}]},
      {brand:null,labels:[{id:22,name:"Own B"},{id:23,name:"标签23"}]},
      none,none,none,none,
    ]);
    expect(db.relations).toHaveBeenCalledTimes(1);
    expect(db.relations.mock.calls[0][0].map(row=>row.id)).toEqual([1,2,3,4,5,6,8]);
    expect(db.brands).toHaveBeenCalledTimes(1);
    expect(db.brands).toHaveBeenCalledWith([10,11,12,13,14]);
    expect(db.labels).toHaveBeenCalledTimes(1);
    expect(db.labels).toHaveBeenCalledWith([23,20,21,22,25,26,27,28,29,30],[200,201]);
    expect(result).toHaveLength(rows.length);
    // Portable full base card comparison: only the two additive badge fields
    // are removed; title/price/media/target/identity remain identical in order.
    const base = {version:1,page:1,limit:10,count:8,list:rows.map(row=>({id:row.id,title:"商品 "+row.id,price:"1.23",
      image_source:"/static/p.png",image:"/static/p.png",recommendation_target:{version:1,product_id:row.id,kind:"product",id:row.id,ends_at:null}}))};
    const v2={...base,version:2,list:base.list.map((row,index)=>({...row,...result[index]}))};
    expect({...v2,version:1,list:v2.list.map(({brand:_brand,labels:_labels,...row})=>row)}).toEqual(base);
  });

  it("does no metadata queries for empty/noncanonical metadata; only reads necessary related catalogue once", async () => {
    const db=lookup();
    expect(await resolveWalletPublicBadges([],db)).toEqual([]);
    expect(await resolveWalletPublicBadges([product(1,0,"01"),product(2,-1,null)],db)).toEqual([none,none]);
    expect(db.relations).not.toHaveBeenCalled();expect(db.brands).not.toHaveBeenCalled();expect(db.labels).not.toHaveBeenCalled();
    const brandOnly=lookup({relations:[relation(1,2,9)],brands:[brand(9)]});
    expect(await resolveWalletPublicBadges([product(1,9)],brandOnly)).toEqual([{brand:{id:9,name:"Brand 9"},labels:[]}]);
    expect(brandOnly.relations).toHaveBeenCalledTimes(1);expect(brandOnly.brands).toHaveBeenCalledTimes(1);expect(brandOnly.labels).not.toHaveBeenCalled();
    const labelsOnly=lookup({relations:[relation(1,3,7)],labels:[label(7)]});
    expect(await resolveWalletPublicBadges([product(1,0,"7")],labelsOnly)).toEqual([{brand:null,labels:[{id:7,name:"标签7"}]}]);
    expect(labelsOnly.relations).toHaveBeenCalledTimes(1);expect(labelsOnly.brands).not.toHaveBeenCalled();expect(labelsOnly.labels).toHaveBeenCalledTimes(1);
    await expect(resolveWalletPublicBadges(Array.from({length:11},(_,i)=>product(i+1)),db)).rejects.toBeInstanceOf(ValidateException);
    await expect(resolveWalletPublicBadges([product(1),product(1)],db)).rejects.toBeInstanceOf(ValidateException);
  });

  it("v1 registered route stays exact; inverting only explicit metadata additions recovers the complete old base read", () => {
    const routes=readFileSync("src/routes/v2/index.ts","utf8");
    expect(routes).toContain('v2Routes.get("/user/wallet_recommendations", WalletRecommendationsController.read);');
    expect(routes).toContain('v2Routes.get("/user/wallet_recommendations/v2", WalletRecommendationsBadgesController.read);');
    const old=readFileSync("src/services/product/WalletRecommendationsReadService.ts","utf8");
    const fresh=readFileSync("src/services/product/WalletRecommendationsBadgesReadService.ts","utf8");
    const inverse=fresh.slice(fresh.indexOf("  async read(query: URLSearchParams)"))
      .replace(",\n        brandId: storeProduct.brandId, storeLabelId: sql<string | null>`left(${storeProduct.storeLabelId}, ${WALLET_BADGE_LABEL_CSV_MAX + 1})` })"," })")
      .replace("      const badges = await resolveWalletPublicBadges(rows, walletBadgeLookup(tx));\n","")
      .replace("        ...badges[index],\n","").replace("version: 2 as const","version: 1 as const");
    expect(inverse).toBe(old.slice(old.indexOf("  async read(query: URLSearchParams)")));
    expect(fresh).toContain("bool_and(${storeProductRelation.status}=1)");
    expect(fresh).toContain(".groupBy(storeProductRelation.productId, storeProductRelation.type, storeProductRelation.relationId).limit(cap)");
    expect(fresh).toContain("eq(storeBrand.storeId, 0)");expect(fresh).toContain("eq(storeProductLabel.styleType, 1)");
    for (const field of ["storeProductLabel.icon","storeProductLabel.color","storeProductLabel.bgColor","storeProductLabel.borderColor",
      "storeProduct.vipPrice","storeProduct.cost","userDao","tokenCache","fetch("]) expect(fresh).not.toContain(field);
  });
});
