import { readFileSync } from "node:fs";
import { describe, expect, it, vi } from "vitest";
import { collectWalletLabelIconPictures, renderWalletLabelIconPairs, resolveWalletPublicLabelIcons, walletLabelIconDto,
  type WalletLabelIconLookup, type WalletLabelIconSnapshot, type WalletLabelIconSnapshotLabel } from "@/services/product/WalletPublicLabelIconData";
import { resolveWalletPublicBadges, type WalletBadgeProduct } from "@/services/product/WalletPublicBadgeData";
import { ValidateException } from "@/utils/errors";

const product=(id:number,brandId=0,storeLabelId:string|null=null,type=0,relationId=0):WalletBadgeProduct=>({id,brandId,storeLabelId,type,relationId});
const relation=(productId:number,type:number,relationId:number,active=true)=>({productId,type,relationId,active});
const brand=(id:number,name="Brand "+id)=>({id,name,storeId:0,isShow:1,isDel:0});
const label=(id:number,name="标签"+id,patch:Partial<{type:number;relationId:number;styleType:number;status:number;isShow:number;icon:string}>={})=>
  ({id,name,type:0,relationId:0,styleType:1,status:1,isShow:1,icon:"/static/ignored.png",...patch});
function lookup(data:{relations?:Awaited<ReturnType<WalletLabelIconLookup["relations"]>>;brands?:Awaited<ReturnType<WalletLabelIconLookup["brands"]>>;labels?:Awaited<ReturnType<WalletLabelIconLookup["labels"]>>}={}){
  return {relations:vi.fn<WalletLabelIconLookup["relations"]>(async()=>data.relations??[]),
    brands:vi.fn<WalletLabelIconLookup["brands"]>(async()=>data.brands??[]),
    labels:vi.fn<WalletLabelIconLookup["labels"]>(async()=>data.labels??[])};
}
const text=(id:number,name="标签"+id):WalletLabelIconSnapshotLabel=>({id,name,style_type:1});
const icon=(id:number,rawIcon="/static/icon.png",type=0,relationId=0,name="标签"+id):WalletLabelIconSnapshotLabel=>({id,name,style_type:2,rawIcon,type,relationId});
const blank={icon_source:"",icon:""};

describe("explicit public wallet image-label version 3",()=>{
  it("preserves exact version 2 brand and text subset; admits only own active actual style2 labels in CSV order with at most three batches",async()=>{
    const rows=[
      product(1,10,"21,20,21,22,23,24,25,26,27,28,29,30"),
      product(2,10,"21,22,23,20,24",2,200),
      product(3,10,"21,22,23,20",2,201),
      product(4,0,"21,22,20",1,300),
      product(5,10,"21,01"),product(6,10,"21"),product(7,0,null),
    ];
    const relations=[...[1,2,3,4,5,6].map(id=>relation(id,2,10)),
      ...[21,20,22,23,24,25,26,27,28,29].map(id=>relation(1,3,id)),relation(1,3,21),
      relation(1,3,29,false),relation(1,4,30),
      ...[21,22,23,20,24].map(id=>relation(2,3,id)),
      ...[21,22,23,20].map(id=>relation(3,3,id)),
      ...[21,22,20].map(id=>relation(4,3,id)),relation(5,3,21),relation(6,4,21)];
    const labels=[label(20),label(21,"平台图片",{styleType:2,icon:"/api/assets/111"}),
      label(22,"供应商甲图片",{styleType:2,type:2,relationId:200,icon:"/api/assets/222"}),
      label(23,"供应商乙图片",{styleType:2,type:2,relationId:201,icon:"/api/assets/333"}),
      label(24,"missing icon",{styleType:2,icon:""}),label(25,"hidden",{styleType:2,isShow:0}),
      label(26,"disabled",{styleType:2,status:0}),label(27,"wrong style",{styleType:3}),
      label(28,"\u200d",{styleType:2}),label(29,"conflict",{styleType:2}),label(30,"wrong type",{styleType:2})];
    const data={relations,brands:[brand(10)],labels};
    const db=lookup(data), result=await resolveWalletPublicLabelIcons(rows,db);
    expect(result.map(row=>({brand:row.brand,labels:row.labels.filter(label=>label.style_type===1).map(({id,name})=>({id,name}))})))
      .toEqual(await resolveWalletPublicBadges(rows,lookup(data)));
    expect(result[0].labels).toEqual([icon(21,"/api/assets/111",0,0,"平台图片"),text(20),icon(24,"",0,0,"missing icon")]);
    expect(result[1].labels).toEqual([icon(21,"/api/assets/111",0,0,"平台图片"),icon(22,"/api/assets/222",2,200,"供应商甲图片"),
      text(20),icon(24,"",0,0,"missing icon")]);
    expect(result[2].labels).toEqual([icon(21,"/api/assets/111",0,0,"平台图片"),icon(23,"/api/assets/333",2,201,"供应商乙图片"),text(20)]);
    expect(result[3].labels).toEqual([icon(21,"/api/assets/111",0,0,"平台图片"),text(20)]);
    expect(result.slice(4).map(row=>row.labels)).toEqual([[],[],[]]);
    expect(db.relations).toHaveBeenCalledTimes(1);expect(db.brands).toHaveBeenCalledTimes(1);expect(db.labels).toHaveBeenCalledTimes(1);
    expect(db.labels.mock.calls[0][1]).toEqual([200,201]);
    const input=vi.fn((value:unknown)=>typeof value==="string"?value:"");
    expect(collectWalletLabelIconPictures(result,input)).toEqual([
      {labelId:21,image:"/api/assets/111",type:0,relationId:0},{labelId:24,image:"",type:0,relationId:0},
      {labelId:22,image:"/api/assets/222",type:2,relationId:200},{labelId:23,image:"/api/assets/333",type:2,relationId:201},
    ]);
    // Same platform label on platform, Supplier and store remains exactly one
    // PLATFORM-owner media slot. The card's supplier ID never replaces it.
    expect(input).not.toHaveBeenCalledWith("/static/ignored.png");
    expect(result).toHaveLength(rows.length);
  });

  it("bounds and deduplicates icon candidates, accepts actual label owner only, never processes style1 or oversized raw icons",()=>{
    const input=vi.fn((value:unknown)=>typeof value==="string"?value:"");
    const rows:WalletLabelIconSnapshot[]=[{brand:null,labels:[text(1),icon(2,"a".repeat(255)),icon(3,"a".repeat(256)),
      icon(4,"/api/assets/14",2,20),icon(5,"/api/assets/15",1,0),icon(6,"/api/assets/16",0,20)]},
      {brand:null,labels:[icon(2,"a".repeat(255)),icon(4,"/api/assets/99",2,20)]}];
    expect(collectWalletLabelIconPictures(rows,input)).toEqual([
      {labelId:2,image:"a".repeat(255),type:0,relationId:0},{labelId:3,image:"",type:0,relationId:0},
      {labelId:4,image:"",type:2,relationId:20},
    ]);
    expect(input).not.toHaveBeenCalledWith("a".repeat(256));expect(input).not.toHaveBeenCalledWith("/api/assets/15");
    expect(input).not.toHaveBeenCalledWith("/api/assets/16");
    const full=Array.from({length:10},(_,row)=>({brand:null,labels:Array.from({length:100},(_,i)=>icon(row*100+i+1))}));
    expect(collectWalletLabelIconPictures(full,input)).toHaveLength(1000);
    expect(()=>collectWalletLabelIconPictures([{brand:null,labels:Array.from({length:101},(_,i)=>icon(i+1))}],input)).toThrow(ValidateException);
    expect(()=>collectWalletLabelIconPictures([...full,full[0]],input)).toThrow(ValidateException);
  });

  it("makes optional icon signing independent of product media, never returns an unsigned canon or a half pair; exact output keys only",async()=>{
    const sources=[{labelId:1,source:"/api/assets/9"},{labelId:2,source:"/static/label.png"},{labelId:3,source:"/api/assets/10"},{labelId:4,source:""}];
    const signed="/api/assets/9?expires=2000000000&signature="+"a".repeat(43);
    const pair=(source:string,preview:string)=>{
      if ((source.startsWith("/api/assets/") && preview.startsWith(source+"?expires="))
        || source.startsWith("/static/")&&source===preview) return {image_source:source,image:preview};
      return {image_source:"",image:""};
    };
    const render=vi.fn(async(_refs:readonly string[])=>[signed,"/static/label.png","/api/assets/11?expires=2000000000&signature="+"a".repeat(43),""]);
    const pairs=await renderWalletLabelIconPairs(sources,render,pair);
    expect(render).toHaveBeenCalledTimes(1);expect(render).toHaveBeenCalledWith(sources.map(row=>row.source));
    expect(walletLabelIconDto(icon(1),pairs)).toEqual({id:1,name:"标签1",style_type:2,icon_source:"/api/assets/9",icon:signed});
    expect(walletLabelIconDto(icon(2),pairs)).toEqual({id:2,name:"标签2",style_type:2,icon_source:"/static/label.png",icon:"/static/label.png"});
    expect(walletLabelIconDto(icon(3),pairs)).toEqual({id:3,name:"标签3",style_type:2,...blank});
    expect(walletLabelIconDto(text(1),pairs)).toEqual({id:1,name:"标签1",style_type:1,...blank});
    expect(walletLabelIconDto(icon(4),new Map([[4,{icon_source:"/static/label.png",icon:""}]]))).toEqual({id:4,name:"标签4",style_type:2,...blank});
    const failed=vi.fn(async(_refs:readonly string[]):Promise<string[]>=>{throw Error("optional signing unavailable");});
    const fallback=await renderWalletLabelIconPairs(sources,failed,pair);
    expect(walletLabelIconDto(icon(1),fallback)).toEqual({id:1,name:"标签1",style_type:2,...blank});
    expect(walletLabelIconDto(icon(2),fallback)).toEqual({id:2,name:"标签2",style_type:2,icon_source:"/static/label.png",icon:"/static/label.png"});
    expect(Object.keys(walletLabelIconDto(icon(2),fallback)).sort()).toEqual(["icon","icon_source","id","name","style_type"]);
    expect(await renderWalletLabelIconPairs([],failed,pair)).toEqual(new Map());expect(failed).toHaveBeenCalledTimes(1);
    await expect(renderWalletLabelIconPairs([sources[0],sources[0]],render,pair)).rejects.toBeInstanceOf(ValidateException);
  });

  it("no work for empty page and malformed optional group, no metadata read or signing for style1-only",async()=>{
    const db=lookup(),input=vi.fn((_value:unknown)=>"");
    expect(await resolveWalletPublicLabelIcons([],db)).toEqual([]);
    expect(await resolveWalletPublicLabelIcons([product(1,0,"1,01"),product(2,0,Array.from({length:101},()=>1).join(","))],db))
      .toEqual([{brand:null,labels:[]},{brand:null,labels:[]}]);
    expect(db.relations).not.toHaveBeenCalled();expect(db.brands).not.toHaveBeenCalled();expect(db.labels).not.toHaveBeenCalled();
    const textOnly=lookup({relations:[relation(1,3,7)],labels:[label(7)]});
    const result=await resolveWalletPublicLabelIcons([product(1,0,"7")],textOnly);
    expect(collectWalletLabelIconPictures(result,input)).toEqual([]);expect(input).not.toHaveBeenCalled();
    expect(textOnly.relations).toHaveBeenCalledTimes(1);expect(textOnly.brands).not.toHaveBeenCalled();expect(textOnly.labels).toHaveBeenCalledTimes(1);
  });

  it("keeps exact old v1/v2 URLs and base snapshot/query, one combined media batch and post-snapshot projection without raw icon fields",()=>{
    const routes=readFileSync("src/routes/v2/index.ts","utf8");
    expect(routes).toContain('v2Routes.get("/user/wallet_recommendations", WalletRecommendationsController.read);');
    expect(routes).toContain('v2Routes.get("/user/wallet_recommendations/v2", WalletRecommendationsBadgesController.read);');
    expect(routes).toContain('v2Routes.get("/user/wallet_recommendations/v3", WalletRecommendationsLabelIconsController.read);');
    const v2=readFileSync("src/services/product/WalletRecommendationsBadgesReadService.ts","utf8"),
      v3=readFileSync("src/services/product/WalletRecommendationsLabelIconsReadService.ts","utf8");
    const base=(s:string)=>s.slice(s.indexOf("  async read(query: URLSearchParams)"),s.indexOf("      const resolved =")+s.slice(s.indexOf("      const resolved =")).indexOf("\n"));
    expect(base(v3)).toBe(base(v2));
    const lookupBody=(s:string)=>s.slice(s.indexOf("    async relations(rows)"),s.indexOf("    async labels(ids, suppliers)"));
    expect(lookupBody(v3)).toBe(lookupBody(v2));
    expect(v3).toContain("inArray(storeProductLabel.styleType, [1, 2])");
    expect(v3).toContain("collectWalletLabelIconPictures(badges, walletRecommendationPictureInput)");
    expect(v3.match(/await publicProductPictures\(tx/g)).toHaveLength(1);
    expect(v3).toContain("if (pictures.length > 1010)");
    expect(v3).toContain("...iconPictures.map(({ image, type, relationId }) => ({ image, type, relationId }))");
    expect(v3.indexOf("return { count, list, references, iconReferences }")).toBeLessThan(v3.indexOf("await renderProductPictures(this.env.APP_KEY"));
    expect(v3).toContain("list: snapshot.list.map(({ labels, ...row }, index)");
    expect(v3).toContain("labels: labels.map(label => walletLabelIconDto(label, iconPairs))");
    for(const field of ["storeProductLabel.color","storeProductLabel.bgColor","storeProductLabel.borderColor",
      "storeProduct.vipPrice","storeProduct.cost","userDao","tokenCache","fetch("])expect(v3).not.toContain(field);
  });
});
