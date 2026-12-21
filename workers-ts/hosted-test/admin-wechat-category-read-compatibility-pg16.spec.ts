import { expect,it,vi } from "vitest";
import { ApiErrorCode } from "../src/utils/errors";
import { AdminPermissionService } from "../src/services/admin/AdminPermissionService";
import { WechatQrcodeAdminService } from "../src/services/wechat/WechatQrcodeAdminService";
import { OfficialAccountQrcodeService } from "../src/services/wechat/OfficialAccountQrcodeService";
import { openAdminDefinitionReadFixture } from "./admin-definition-read-hosted-fixture";

type Category={id:number;cateName:string;addTime:number;isDel:number;cate_name:string;add_time:number};
type Page={data:Category[];count:number};
type Detail={info:{id:number;cate_name:string}};

it("reads only stored local channel category names through exact historic routes with existing authority, no code issuance, customer or provider operations",async()=>{
  const f=await openAdminDefinitionReadFixture(),{db,base,prefix}=f;
  const legacy="/adminapi/app/wechat_qrcode",modern="/adminapi/wechat_qrcode";
  const ids:number[]=[];
  const spies=[vi.spyOn(WechatQrcodeAdminService.prototype,"saveCategory"),vi.spyOn(WechatQrcodeAdminService.prototype,"deleteCategory"),
    vi.spyOn(WechatQrcodeAdminService.prototype,"channelList"),vi.spyOn(WechatQrcodeAdminService.prototype,"channelDetail"),
    vi.spyOn(WechatQrcodeAdminService.prototype,"saveChannel"),vi.spyOn(WechatQrcodeAdminService.prototype,"deleteChannel"),
    vi.spyOn(WechatQrcodeAdminService.prototype,"setChannelStatus"),vi.spyOn(WechatQrcodeAdminService.prototype,"provisionChannel"),
    vi.spyOn(WechatQrcodeAdminService.prototype,"userList"),vi.spyOn(WechatQrcodeAdminService.prototype,"statistics"),
    vi.spyOn(OfficialAccountQrcodeService.prototype,"requestPermanent"),
    vi.spyOn(globalThis,"fetch").mockRejectedValue(Error("No external I/O in local category reads"))];
  async function insert(offset:number,title:string,deleted:number){
    const id=base+60+offset;
    await db`INSERT INTO public.wechat_qrcode_cate(id,cate_name,is_del,add_time) VALUES (${id},${prefix+"-"+title},${deleted},1700000000)`;
    ids.push(id);return id;
  }
  try{
    const oldList=await f.menu(1,legacy+"/cate/list"),oldDetail=await f.menu(2,"app/wechat_qrcode/cate/create/<id>"),
      oldWrite=await f.menu(3,"app/wechat_qrcode/cate/save","POST"),canonical=await f.menu(4,"wechat_qrcode/cate/list");
    const viewer=await f.identity(1,"wechat_qrcode.view","viewer"),manager=await f.identity(2,"wechat_qrcode.manage","manager"),
      opaque=await f.identity(3,[oldList,oldDetail,oldWrite].join(","),"oldmenu"),prior=await f.identity(4,String(canonical),"newmenu"),
      unrelated=await f.identity(5,"wechat_content.manage","content"),speechOnly=await f.identity(6,"speechcraft.manage","speech"),
      disabled=await f.identity(7,"wechat_qrcode.view","disabled",0);
    const a=await insert(1,"first",0),b=await insert(2,"second",0),retired=await insert(3,"deleted",1);
    const snapshot=async()=>({auth:await f.snapshot(),
      categories:await db`SELECT row_to_json(t) AS row FROM public.wechat_qrcode_cate t WHERE id=ANY(${db.array(ids)}::int[]) ORDER BY id`});
    const before=await snapshot(),authority=new AdminPermissionService(f.container);
    expect(await authority.resolveRulePermissionKeys([oldList,oldDetail,oldWrite].map(String))).toEqual([]);
    expect([...await authority.resolveAdminPermissionKeys({level:1,roles:String(opaque.roleId)})]).toEqual([]);
    expect(await authority.resolveRulePermissionKeys(String(canonical))).toEqual(["wechat_qrcode.view"]);
    for(const token of [viewer.token,manager.token,prior.token]){
      const page=await f.same<Page>(legacy+"/cate/list",modern+"/cate/list",token);
      expect(Object.keys(page).sort()).toEqual(["count","data"]);expect(page.count).toBe(page.data.length);
      const own=page.data.filter(row=>ids.includes(row.id));expect(own).toEqual([
        {id:a,cateName:prefix+"-first",addTime:1700000000,isDel:0,cate_name:prefix+"-first",add_time:1700000000},
        {id:b,cateName:prefix+"-second",addTime:1700000000,isDel:0,cate_name:prefix+"-second",add_time:1700000000},
      ]);
      for(const row of own){
        const detail=await f.same<Detail>(legacy+"/cate/create/"+row.id,modern+"/cate/create/"+row.id,token);
        expect(Object.keys(detail)).toEqual(["info"]);expect(detail.info).toEqual({id:row.id,cate_name:row.cate_name});
      }
      const absent=await f.request(legacy+"/cate/create/"+retired,token),current=await f.request(modern+"/cate/create/"+retired,token);
      expect(absent.body).toEqual(current.body);expect(absent.body.status).toBe(404);expect(absent.cache).toBe("private, no-store");
      const modernZero=await f.request<Detail>(modern+"/cate/create/0",token);
      expect(modernZero.body).toMatchObject({status:200,data:{info:{id:0,cate_name:""}}});
    }
    for(const token of [undefined,opaque.token,unrelated.token,speechOnly.token,disabled.token,(await f.wrongType(viewer.id)).token]){
      for(const path of [legacy+"/cate/list",legacy+"/cate/create/"+a]){
        const denied=await f.request(path,token);expect(denied.body.status).not.toBe(200);expect(denied.body.data).toBeNull();expect(denied.cache).toContain("no-store");
      }
    }
    for(const path of [legacy+"/cate/list?page=1",legacy+"/cate/list?uid=1",legacy+"/cate/create/0",legacy+"/cate/create/01",
      legacy+"/cate/create/%31",legacy+"/cate/create/"+a+"?owner=1"]){
      const invalid=await f.request(path,viewer.token);expect(invalid.body.status,path).toBe(400);expect(invalid.body.data).toBeNull();expect(invalid.cache).toContain("no-store");
    }
    for(const [suffix,method] of [["/cate/save","POST"],["/cate/del/"+a,"DELETE"],["/list","GET"],
      ["/save/"+a,"POST"],["/info/"+a,"GET"],["/set_status/"+a+"/1","PUT"],["/del/"+a,"DELETE"],
      ["/user_list/"+a,"GET"],["/statistic/"+a,"GET"]]){
      const deniedTokens=[opaque.token,unrelated.token,speechOnly.token];
      if(method!=="GET"||suffix==="/info/"+a)deniedTokens.push(viewer.token,prior.token);
      // Saving the channel text also requires wechat_channel_text.manage.
      if(suffix==="/save/"+a)deniedTokens.push(manager.token);
      for(const token of deniedTokens){
        const denied=await f.request(legacy+suffix,token,method);
        expect(denied.body,suffix).toMatchObject({status:ApiErrorCode.ERR_AUTH,data:null});
        expect(denied.cache).toBe("private, no-store");
      }
    }
    // The fixture creates only categories. The editing endpoint needs a channel.
    const missing=await f.request(legacy+"/info/"+a,manager.token);
    expect(missing.body).toMatchObject({status:404,data:null});
    expect(missing.cache).toBe("private, no-store");
    for(const [suffix,method] of [["/cate/save","PUT"],["/cate/del/"+a,"POST"],["/list","PUT"],
      ["/user_list/"+a,"PUT"],["/statistic/"+a,"POST"],["/save/"+a,"PUT"]])
      expect((await f.request(legacy+suffix,manager.token,method)).body.status,suffix).toBe(501);
    await f.head(legacy+"/cate/create/"+a,viewer.token);
    expect(await snapshot()).toEqual(before);for(const spy of spies)expect(spy).not.toHaveBeenCalled();
  }finally{
    if(ids.length)await db`DELETE FROM public.wechat_qrcode_cate WHERE id=ANY(${db.array(ids)}::int[])`;
    for(const spy of spies)spy.mockRestore();await f.close();
  }
},45_000);
