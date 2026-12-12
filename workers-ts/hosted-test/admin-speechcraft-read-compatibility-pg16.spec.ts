import { expect,it,vi } from "vitest";
import { ApiErrorCode } from "../src/utils/errors";
import { AdminPermissionService } from "../src/services/admin/AdminPermissionService";
import { CustomerServiceCatalogService } from "../src/services/message/CustomerServiceCatalogService";
import { openAdminDefinitionReadFixture } from "./admin-definition-read-hosted-fixture";

type Phrase={id:number;kefu_id:number;cate_id:number;title:string;message:string;sort:number;add_time:number};
type Page={list:Phrase[];count:number;page:number;limit:number};
type Cat={id:number;name:string;sort:number};

it("reads platform speechcraft definitions and bounded same-scope category rows through exact historic aliases, never private Kefu or author operations",async()=>{
  const f=await openAdminDefinitionReadFixture(),{db,base,prefix}=f;
  const legacy="/adminapi/app/wechat/speechcraft",category=legacy+"cate",modern="/adminapi/wechat/speechcraft";
  const phraseIds:number[]=[],categoryIds:number[]=[];
  const spies=[vi.spyOn(CustomerServiceCatalogService.prototype,"saveSpeechcraft"),vi.spyOn(CustomerServiceCatalogService.prototype,"deleteSpeechcraft"),
    vi.spyOn(CustomerServiceCatalogService.prototype,"saveSpeechcraftCategory"),vi.spyOn(CustomerServiceCatalogService.prototype,"deleteSpeechcraftCategory"),
    vi.spyOn(CustomerServiceCatalogService.prototype,"feedbackList"),vi.spyOn(CustomerServiceCatalogService.prototype,"feedbackDetail"),
    vi.spyOn(globalThis,"fetch").mockRejectedValue(Error("No external I/O in platform speechcraft reads"))];
  async function insertCategory(offset:number,name:string,owner:number,type:number,group:number,sort:number,show:number){
    const id=base+60+offset;
    await db`INSERT INTO public.category(id,name,owner_id,type,"group",sort,is_show) VALUES (${id},${prefix+"-"+name},${owner},${type},${group},${sort},${show})`;
    categoryIds.push(id);return id;
  }
  async function insertPhrase(offset:number,name:string,owner:number,cat:number,sort:number,message:string){
    const id=base+80+offset;
    await db`INSERT INTO public.store_service_speechcraft(id,kefu_id,cate_id,title,message,sort,add_time)
      VALUES (${id},${owner},${cat},${prefix+"-"+name},${message},${sort},1700000000)`;
    phraseIds.push(id);return id;
  }
  try{
    const oldList=await f.menu(1,legacy),oldEdit=await f.menu(2,"app/wechat/speechcraft/<id>/edit"),
      oldCategory=await f.menu(3,"app/wechat/speechcraftcate/<id>"),oldWrite=await f.menu(4,"app/wechat/speechcraft/<id>","PUT"),
      canonical=await f.menu(5,"wechat/speechcraft");
    const viewer=await f.identity(1,"speechcraft.view","viewer"),manager=await f.identity(2,"speechcraft.manage","manager"),
      opaque=await f.identity(3,[oldList,oldEdit,oldCategory,oldWrite].join(","),"oldmenu"),prior=await f.identity(4,String(canonical),"newmenu"),
      unrelated=await f.identity(5,"wechat_content.manage","content"),qrOnly=await f.identity(6,"wechat_qrcode.manage","qr"),
      disabled=await f.identity(7,"speechcraft.view","disabled",0);
    const c1=await insertCategory(1,"platform",0,0,1,5,1),c2=await insertCategory(2,"hidden",0,0,1,7,0),
      privateCat=await insertCategory(3,"private",base+94,0,1,100,1),
      otherGroup=await insertCategory(4,"elsewhere-group",0,0,2,100,1),
      otherType=await insertCategory(5,"elsewhere-type",0,2,1,100,1);
    const a=await insertPhrase(1,"a",0,c1,5,"Synthetic standard greeting"),b=await insertPhrase(2,"b",0,c2,7,"Synthetic standard instructions"),
      privatePhrase=await insertPhrase(3,"private",base+94,privateCat,99,"Synthetic private fixture");
    const snapshot=async()=>({auth:await f.snapshot(),
      categories:await db`SELECT row_to_json(t) AS row FROM public.category t WHERE id=ANY(${db.array(categoryIds)}::int[]) ORDER BY id`,
      phrases:await db`SELECT row_to_json(t) AS row FROM public.store_service_speechcraft t WHERE id=ANY(${db.array(phraseIds)}::int[]) ORDER BY id`});
    const before=await snapshot(),authority=new AdminPermissionService(f.container);
    expect(await authority.resolveRulePermissionKeys([oldList,oldEdit,oldCategory,oldWrite].map(String))).toEqual([]);
    expect([...await authority.resolveAdminPermissionKeys({level:1,roles:String(opaque.roleId)})]).toEqual([]);
    expect(await authority.resolveRulePermissionKeys(String(canonical))).toEqual(["speechcraft.view"]);
    const q="?page=1&limit=20&title="+encodeURIComponent(prefix);
    for(const token of [viewer.token,manager.token,prior.token]){
      const page=await f.same<Page>(legacy+q,modern+q,token);
      expect(Object.keys(page).sort()).toEqual(["count","limit","list","page"]);
      expect(page).toMatchObject({count:2,page:1,limit:20,list:[{id:b,kefu_id:0,cate_id:c2,sort:7},{id:a,kefu_id:0,cate_id:c1,sort:5}]});
      for(const row of page.list)expect(Object.keys(row).sort()).toEqual(["add_time","cate_id","id","kefu_id","message","sort","title"]);
      expect((await f.same<Page>(legacy+q+"&cate_id="+c1,modern+q+"&cate_id="+c1,token)).list.map(row=>row.id)).toEqual([a]);
      const exact=q+"&message="+encodeURIComponent("Synthetic standard greeting");
      expect((await f.same<Page>(legacy+exact,modern+exact,token)).list.map(row=>row.id)).toEqual([a]);
      expect((await f.same<Page>(legacy+"?title="+encodeURIComponent(prefix+"%_"),modern+"?title="+encodeURIComponent(prefix+"%_"),token)).count).toBe(0);
      const phrase=await f.same<Phrase>(legacy+"/"+a,modern+"/"+a,token);
      expect(phrase).toEqual(page.list[1]);expect(await f.same<Phrase>(legacy+"/"+a+"/edit",modern+"/"+a,token)).toEqual(phrase);
      const currentCats=await f.same<Cat[]>(category,modern+"/categories",token);
      const own=currentCats.filter(row=>categoryIds.includes(row.id));
      expect(own).toEqual([{id:c2,name:prefix+"-hidden",sort:7},{id:c1,name:prefix+"-platform",sort:5}]);
      for(const row of own){
        const detail=await f.request<Cat>(category+"/"+row.id,token);
        expect(detail.http).toBe(200);expect(detail.body.status).toBe(200);expect(detail.cache).toBe("private, no-store");expect(detail.body.data).toEqual(row);
        expect(Object.keys(detail.body.data!).sort()).toEqual(["id","name","sort"]);
      }
    }
    for(const suffix of ["/"+privatePhrase,"/"+privatePhrase+"/edit"]){
      const denied=await f.request(legacy+suffix,viewer.token);expect(denied.body.status).toBe(404);expect(denied.body.data).toBeNull();
    }
    for(const id of [privateCat,otherType,otherGroup]){
      const denied=await f.request(category+"/"+id,viewer.token);expect(denied.body.status).toBe(404);expect(denied.body.data).toBeNull();expect(denied.cache).toBe("private, no-store");
    }
    for(const token of [undefined,opaque.token,unrelated.token,qrOnly.token,disabled.token,(await f.wrongType(viewer.id)).token]){
      for(const path of [legacy+q,legacy+"/"+a,legacy+"/"+a+"/edit",category,category+"/"+c1]){
        const denied=await f.request(path,token);expect(denied.body.status).not.toBe(200);expect(denied.body.data).toBeNull();expect(denied.cache).toContain("no-store");
      }
    }
    for(const path of [legacy+"?page=01",legacy+"?page=1&page=2",legacy+"?limit=101",legacy+"?cate_id=01",legacy+"?kefu_id=1",
      legacy+"/0",legacy+"/01",legacy+"/%31",legacy+"/"+a+"/edit?uid=1",category+"?owner=0",
      category+"/0",category+"/%31",category+"/"+c1+"?group=2"]){
      const invalid=await f.request(path,viewer.token);expect(invalid.body.status,path).toBe(400);expect(invalid.body.data).toBeNull();expect(invalid.cache).toContain("no-store");
    }
    const forms=[[legacy+"/create",legacy,"POST"],[category+"/create",category,"POST"],[category+"/"+c1+"/edit",category+"/"+c1,"PUT"]];
    for(const [path,action,method] of forms){
      const response=await f.request<{rules:Array<{field:string;value:unknown;options?:Array<{value:number;label:string}>}>}>(path,manager.token);
      expect(response.cache).toBe("private, no-store");
      expect(response.body).toMatchObject({status:200,data:{action:action.slice("/adminapi/".length),method}});
      const rules=response.body.data!.rules;
      if(action===legacy){
        expect(rules.map(rule=>rule.field)).toEqual(["cate_id","title","message","sort"]);
        expect(rules[0].options!.filter(option=>categoryIds.includes(option.value))).toEqual([
          {value:c2,label:prefix+"-hidden"},{value:c1,label:prefix+"-platform"},
        ]);
      }else{
        expect(rules.map(({field,value})=>[field,value])).toEqual([["name",method==="PUT"?prefix+"-platform":""],["sort",method==="PUT"?5:0]]);
      }
      await f.head(path,manager.token);
    }
    for(const id of [privateCat,otherType,otherGroup])
      expect((await f.request(category+"/"+id+"/edit",manager.token)).body).toMatchObject({status:404,data:null});
    for(const [path,method] of [[legacy,"POST"],[legacy+"/"+a,"PUT"],[legacy+"/"+a,"DELETE"],[category,"POST"],
      ...forms.map(([path])=>[path,"GET"]),
      [category+"/"+c1,"PUT"],[category+"/"+c1,"DELETE"]]){
      for(const token of [viewer.token,opaque.token,prior.token,unrelated.token,qrOnly.token]){
        const denied=await f.request(path,token,method);
        expect(denied.body,path).toMatchObject({status:ApiErrorCode.ERR_AUTH,data:null});
        expect(denied.cache).toBe("private, no-store");
      }
      // An otherwise authorized caller still cannot override the platform scope.
      const invalid=await f.request(path+"?kefu_id=0",manager.token,method);
      expect(invalid.body,path).toMatchObject({status:400,data:null});
      expect(invalid.cache).toBe("private, no-store");
    }
    for(const [path,method] of [[legacy,"DELETE"],[legacy+"/"+a,"POST"],[category,"PUT"],[category+"/"+c1,"POST"],[category+"/"+c1+"/edit","POST"]])
      expect((await f.request(path,manager.token,method)).body.status,path).toBe(501);
    await f.head(legacy+"/"+a+"/edit",viewer.token);await f.head(category+"/"+c1,viewer.token);
    expect(await snapshot()).toEqual(before);for(const spy of spies)expect(spy).not.toHaveBeenCalled();
  }finally{
    if(phraseIds.length)await db`DELETE FROM public.store_service_speechcraft WHERE id=ANY(${db.array(phraseIds)}::int[])`;
    if(categoryIds.length)await db`DELETE FROM public.category WHERE id=ANY(${db.array(categoryIds)}::int[])`;
    for(const spy of spies)spy.mockRestore();await f.close();
  }
},45_000);
