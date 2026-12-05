import { readFileSync } from "node:fs";
import { describe, expect, it, vi } from "vitest";
import { resolveWalletPublicLabelPalettes, walletConfiguredLabelPalette, walletLabelContrast, walletLabelPaletteDto, walletOpaqueLabelColor,
  type WalletLabelPaletteLookup, type WalletLabelPaletteSnapshotLabel } from "@/services/product/WalletPublicLabelPaletteData";
import { collectWalletLabelIconPictures, resolveWalletPublicLabelIcons, type WalletLabelIconPair } from "@/services/product/WalletPublicLabelIconData";
import type { WalletBadgeProduct } from "@/services/product/WalletPublicBadgeData";

const rgb=(r:number,g:number,b:number)=>({r,g,b});
const product=(id:number,brandId=0,storeLabelId:string|null=null,type=0,relationId=0):WalletBadgeProduct=>({id,brandId,storeLabelId,type,relationId});
const relation=(productId:number,type:number,relationId:number,active=true)=>({productId,type,relationId,active});
const brand=(id:number)=>({id,name:"品牌"+id,storeId:0,isShow:1,isDel:0});
const label=(id:number,patch:Partial<Awaited<ReturnType<WalletLabelPaletteLookup["labels"]>>[number]>={})=>({
  id,name:"标签"+id,type:0,relationId:0,styleType:1,status:1,isShow:1,icon:"/static/label.png",
  color:"#123",bgColor:"#fff",borderColor:"",...patch,
});
function lookup(data:{relations?:Awaited<ReturnType<WalletLabelPaletteLookup["relations"]>>;brands?:Awaited<ReturnType<WalletLabelPaletteLookup["brands"]>>;labels?:Awaited<ReturnType<WalletLabelPaletteLookup["labels"]>>}={}){
  return {relations:vi.fn<WalletLabelPaletteLookup["relations"]>(async()=>data.relations??[]),
    brands:vi.fn<WalletLabelPaletteLookup["brands"]>(async()=>data.brands??[]),
    labels:vi.fn<WalletLabelPaletteLookup["labels"]>(async()=>data.labels??[])};
}
describe("explicit public wallet text palette version 5",()=>{
  it("parses only the bounded actual author opaque subset into exact integer RGB, never raw CSS or alpha",()=>{
    for(const [source,expected] of [
      ["#abc",rgb(170,187,204)],["#AbCf",rgb(170,187,204)],["#00ff7F",rgb(0,255,127)],["#00fF7FfF",rgb(0,255,127)],
      ["rgb(0,255,127)",rgb(0,255,127)],["RGB( 001 , 002 , 003 )",rgb(1,2,3)],
      ["rgba(0, 255, 127, 1)",rgb(0,255,127)],["RGBA(12,34,56,1)",rgb(12,34,56)],
    ] as const)expect(walletOpaqueLabelColor(source),source).toEqual(expected);
    for(const source of [undefined,null,0,{},""," "," #abc","#abc ","#abcd","#abc0","#12345600","#123456fe","#ab","#12345",
      "#123456789","rgb(256,0,0)","rgb(-1,0,0)","rgb(100%,0,0)","rgb(1.2,0,0)","rgb(1e2,0,0)","rgb(1,2,3,1)",
      "rgba(1,2,3)","rgba(1,2,3,0)","rgba(1,2,3,.5)","rgba(1,2,3,1.0)","rgb(1,2,3)\n","rgb(1,\t2,3)",
      "rgb(1,\u00a02,3)","rgb(1,\u202e2,3)","rgb(1,2,3);color:red","rgb("+ " ".repeat(33)+"1,2,3)",
      "transparent","red","hsl(0,0%,0%)","var(--x)","url(https://example.com/image.png)","color(display-p3 1 0 0)",
      "#12\ud800","rgb(１,2,3)"])expect(walletOpaqueLabelColor(source),String(source)).toBeNull();
  });

  it("requires both opaque text/background contrast ≥4.5 unrounded, distinguishes exact empty border from invalid nonempty border",()=>{
    expect(walletLabelContrast(rgb(0,0,0),rgb(255,255,255))).toBe(21);
    expect(walletLabelContrast(rgb(118,118,118),rgb(255,255,255))).toBeGreaterThan(4.5);
    expect(walletLabelContrast(rgb(119,119,119),rgb(255,255,255))).toBeLessThan(4.5);
    expect(walletConfiguredLabelPalette("#767676","#fff","")).toEqual({text:rgb(118,118,118),background:rgb(255,255,255),border:null});
    expect(walletConfiguredLabelPalette("#fff","#000","#abcF")).toEqual({text:rgb(255,255,255),background:rgb(0,0,0),border:rgb(170,187,204)});
    expect(walletConfiguredLabelPalette("rgba(255,255,255,1)","rgb(0,0,0)","rgb(1,2,3)"))
      .toEqual({text:rgb(255,255,255),background:rgb(0,0,0),border:rgb(1,2,3)});
    expect(walletConfiguredLabelPalette("#777777","#fff","")).toBeNull();
    expect(walletConfiguredLabelPalette("#fff","#e93323","")).toBeNull();
    for(const border of [undefined,null,"transparent"," "," #fff","#1234","rgba(1,2,3,.5)","url(x)"])
      expect(walletConfiguredLabelPalette("#000","#fff",border)).toBeNull();
    for(const raw of ["","transparent","rgba(1,2,3,.5)","#123456aa","red"]) {
      expect(walletConfiguredLabelPalette(raw,"#fff","")).toBeNull();
      expect(walletConfiguredLabelPalette("#000",raw,"")).toBeNull();
    }
  });

  it("uses the exact already-admitted label resolver and one existing label batch, parses only true style1 current owner, never style2 or hidden/raw metadata",async()=>{
    const rows=[product(1,10,"21,20,21,22,23,24,25,26,27,28,29"),
      product(2,10,"20,22,23,21,24",2,200),product(3,10,"20,22,23",2,201),
      product(4,0,"20,22",1,300),product(5,0,"20,01"),product(6,0,"20")];
    const relations=[...[1,2,3].map(id=>relation(id,2,10)),...[21,20,22,23,24,25,26,27,28].map(id=>relation(1,3,id)),
      relation(1,3,21),relation(1,3,28,false),relation(1,4,29),
      ...[20,22,23,21,24].map(id=>relation(2,3,id)),...[20,22,23].map(id=>relation(3,3,id)),
      ...[20,22].map(id=>relation(4,3,id)),relation(5,3,20),relation(6,4,20)];
    let repeatedReads=0;
    const repeated={...label(20),get color(){repeatedReads++;return "#123";}};
    const neverRead=()=>{throw Error("Unadmitted/style2 raw palette read");};
    const labels=[repeated,label(21,{color:"#777777"}),label(22,{type:2,relationId:200,color:"#fff",bgColor:"#000",borderColor:"#123"}),
      {...label(23,{type:2,relationId:201}),get color(){return "#000";}},
      {...label(24,{styleType:2,icon:"/static/image.png"}),get color(){return neverRead();}},
      {...label(25,{isShow:0}),get color(){return neverRead();}},
      {...label(26,{status:0}),get color(){return neverRead();}},
      {...label(27,{name:" invalid "}),get color(){return neverRead();}},
      {...label(28),get color(){return neverRead();}},label(29)];
    const data={relations,brands:[brand(10)],labels};
    const db=lookup(data),palettes=await resolveWalletPublicLabelPalettes(rows,db);
    const old=await resolveWalletPublicLabelIcons(rows,lookup(data));
    expect(palettes.map(row=>({brand:row.brand,labels:row.labels.map(({palette:_palette,...rest})=>rest)}))).toEqual(old);
    const good={text:rgb(17,34,51),background:rgb(255,255,255),border:null};
    expect(palettes[0].labels.map(x=>[x.id,x.palette])).toEqual([[21,null],[20,good],[24,null]]);
    expect(palettes[1].labels.map(x=>[x.id,x.palette])).toEqual([[20,good],[22,{text:rgb(255,255,255),background:rgb(0,0,0),border:rgb(17,34,51)}],[21,null],[24,null]]);
    expect(palettes[2].labels.map(x=>[x.id,x.palette])).toEqual([[20,good],[23,{text:rgb(0,0,0),background:rgb(255,255,255),border:null}]]);
    expect(palettes[3].labels.map(x=>[x.id,x.palette])).toEqual([[20,good]]);
    expect(palettes.slice(4).map(x=>x.labels)).toEqual([[],[]]);
    expect(repeatedReads).toBe(1);
    expect(db.relations).toHaveBeenCalledTimes(1);expect(db.brands).toHaveBeenCalledTimes(1);expect(db.labels).toHaveBeenCalledTimes(1);
    expect(db.labels.mock.calls[0][1]).toEqual([200,201]);
    const filter=(value:unknown)=>typeof value==="string"?value:"";
    expect(collectWalletLabelIconPictures(palettes,filter)).toEqual(collectWalletLabelIconPictures(old,filter));
  });

  it("projects exact label DTO palette only after admission, style2 fallback always preset and no catalog query on empty/invalid group",async()=>{
    const db=lookup();
    expect(await resolveWalletPublicLabelPalettes([],db)).toEqual([]);
    expect(await resolveWalletPublicLabelPalettes([product(1,0,"01")],db)).toEqual([{brand:null,labels:[]}]);
    expect(db.relations).not.toHaveBeenCalled();expect(db.brands).not.toHaveBeenCalled();expect(db.labels).not.toHaveBeenCalled();
    const palette={text:rgb(0,0,0),background:rgb(255,255,255),border:null};
    const text:WalletLabelPaletteSnapshotLabel={id:1,name:"文字",style_type:1,palette};
    const image:WalletLabelPaletteSnapshotLabel={id:2,name:"图片",style_type:2,rawIcon:"private internal",type:0,relationId:0,palette};
    const pairs=new Map<number,WalletLabelIconPair>([[2,{icon_source:"/static/image.png",icon:"/static/image.png"}]]);
    expect(walletLabelPaletteDto(text,pairs)).toEqual({id:1,name:"文字",style_type:1,icon_source:"",icon:"",palette});
    expect(walletLabelPaletteDto(image,pairs)).toEqual({id:2,name:"图片",style_type:2,icon_source:"/static/image.png",icon:"/static/image.png",palette:null});
    expect(walletLabelPaletteDto(image,new Map())).toEqual({id:2,name:"图片",style_type:2,icon_source:"",icon:"",palette:null});
    expect(Object.keys(walletLabelPaletteDto(text,pairs)).sort()).toEqual(["icon","icon_source","id","name","palette","style_type"]);
  });

  it("freezes v1-v4 routes and exact v4 base/frame SQL/icon logic; version5 adds only three persisted fields to one label query and palette DTO",()=>{
    const routes=readFileSync("src/routes/v2/index.ts","utf8");
    expect(routes).toContain('v2Routes.get("/user/wallet_recommendations", WalletRecommendationsController.read);');
    expect(routes).toContain('v2Routes.get("/user/wallet_recommendations/v2", WalletRecommendationsBadgesController.read);');
    expect(routes).toContain('v2Routes.get("/user/wallet_recommendations/v3", WalletRecommendationsLabelIconsController.read);');
    expect(routes).toContain('v2Routes.get("/user/wallet_recommendations/v4", WalletRecommendationsActivityFrameController.read);');
    expect(routes).toContain('v2Routes.get("/user/wallet_recommendations/v5", WalletRecommendationsLabelPaletteController.read);');
    const v4=readFileSync("src/services/product/WalletRecommendationsActivityFrameReadService.ts","utf8"),
      v5=readFileSync("src/services/product/WalletRecommendationsLabelPaletteReadService.ts","utf8");
    const read=(s:string)=>s.slice(s.indexOf("  async read(query: URLSearchParams)"));
    const inverse=read(v5).replace("resolveWalletPublicLabelPalettes(rows, walletLabelPaletteLookup(tx))","resolveWalletPublicLabelIcons(rows, walletLabelIconLookup(tx))")
      .replace("version: 5 as const","version: 4 as const").replace("walletLabelPaletteDto(label, iconPairs)","walletLabelIconDto(label, iconPairs)");
    expect(inverse).toBe(read(v4));
    const lookupSource=(s:string)=>s.slice(s.indexOf("    async relations(rows)"),s.indexOf("\n  };\n}"));
    expect(lookupSource(v5).replace(",\n        color: storeProductLabel.color, bgColor: storeProductLabel.bgColor, borderColor: storeProductLabel.borderColor",""))
      .toBe(lookupSource(v4));
    const frameSql=(s:string)=>s.slice(s.indexOf("async function walletActivityFrameWinners"),s.indexOf("\n/** Explicit version"));
    expect(frameSql(v5)).toBe(frameSql(v4));
    expect(v5.match(/await publicProductPictures\(tx/g)).toHaveLength(1);
    for(const field of ["storeProduct.vipPrice","storeProduct.cost","storePromotions.discount","userDao","tokenCache","fetch("])
      expect(v5).not.toContain(field);
  });
});
