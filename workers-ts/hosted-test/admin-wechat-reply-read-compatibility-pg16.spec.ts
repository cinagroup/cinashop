import { expect,it,vi } from "vitest";
import { AdminPermissionService } from "../src/services/admin/AdminPermissionService";
import { WechatContentService } from "../src/services/wechat/WechatContentService";
import { openAdminDefinitionReadFixture } from "./admin-definition-read-hosted-fixture";

type Reply={id:number;type:string;data:Record<string,unknown>;status:number;hide:number;key:string;keys:string[];typeName:string};
type Page={list:Reply[];count:number};

it("reads only existing configured generic WeChat reply and keyword definitions through exact historic aliases without customer, QR, provider or author operations",async()=>{
  const f=await openAdminDefinitionReadFixture(),{db,base,prefix}=f;
  const old="/adminapi/app/wechat",modern="/adminapi/wechat";
  const replyIds:number[]=[],keyIds:number[]=[];
  const spies=[vi.spyOn(WechatContentService.prototype,"saveReply"),vi.spyOn(WechatContentService.prototype,"deleteReply"),
    vi.spyOn(WechatContentService.prototype,"setReplyStatus"),vi.spyOn(WechatContentService.prototype,"newsList"),
    vi.spyOn(WechatContentService.prototype,"newsDetail"),vi.spyOn(WechatContentService.prototype,"messageList"),
    vi.spyOn(WechatContentService.prototype,"mediaList"),vi.spyOn(globalThis,"fetch").mockRejectedValue(Error("No external I/O in stored response definitions"))];
  async function reply(offset:number,type:string,data:Record<string,unknown>,status:number,hide:number){
    const id=base+60+offset;
    await db`INSERT INTO public.wechat_reply(id,type,data,status,hide) VALUES (${id},${type},${JSON.stringify(data)},${status},${hide})`;
    replyIds.push(id);return id;
  }
  async function link(offset:number,replyId:number,keyword:string){
    const id=base+80+offset;expect(keyword.length).toBeLessThanOrEqual(64);
    await db`INSERT INTO public.wechat_key(id,reply_id,keys) VALUES (${id},${replyId},${keyword})`;keyIds.push(id);
  }
  try{
    const legacyReply=await f.menu(1,old+"/reply"),legacyList=await f.menu(2,"app/wechat/keyword"),
      legacyDetail=await f.menu(3,"app/wechat/keyword/<id>"),legacyWrite=await f.menu(4,"app/wechat/keyword/<id>","POST"),
      canonical=await f.menu(5,"wechat/keyword");
    const viewer=await f.identity(1,"wechat_content.view","viewer"),manager=await f.identity(2,"wechat_content.manage","manager"),
      opaque=await f.identity(3,[legacyReply,legacyList,legacyDetail,legacyWrite].join(","),"oldmenu"),
      prior=await f.identity(4,String(canonical),"newmenu"),menuOnly=await f.identity(5,"wechat_menu.manage","menu"),
      unrelated=await f.identity(6,"seckill_activity.manage","activity"),disabled=await f.identity(7,"wechat_content.view","disabled",0);
    const a=await reply(1,"text",{content:"Synthetic general greeting"},1,0),
      b=await reply(2,"voice",{src:"/static/fixture.mp3",media_id:"fixture-media"},0,0),
      hidden=await reply(3,"text",{content:"Synthetic hidden definition"},1,1),
      reserved=await reply(4,"text",{content:"Synthetic default response"},1,0);
    await link(1,a,prefix+"-a");await link(2,a,prefix+"-b");await link(3,b,prefix+"-voice");await link(4,hidden,prefix+"-hidden");
    // Reserved definitions are an independent existing reader. The ordinary
    // list excludes them even when a historical extra keyword is present.
    const existingDefault=await db`SELECT id FROM public.wechat_key WHERE keys='default' ORDER BY id LIMIT 1`;
    await link(5,reserved,"default");await link(6,reserved,prefix+"-reserved");
    const snapshot=async()=>({auth:await f.snapshot(),
      replies:await db`SELECT row_to_json(t) AS row FROM public.wechat_reply t WHERE id=ANY(${db.array(replyIds)}::int[]) ORDER BY id`,
      keys:await db`SELECT row_to_json(t) AS row FROM public.wechat_key t WHERE id=ANY(${db.array(keyIds)}::int[]) ORDER BY id`});
    const before=await snapshot(),authority=new AdminPermissionService(f.container);
    expect(await authority.resolveRulePermissionKeys([legacyReply,legacyList,legacyDetail,legacyWrite].map(String))).toEqual([]);
    expect([...await authority.resolveAdminPermissionKeys({level:1,roles:String(opaque.roleId)})]).toEqual([]);
    expect(await authority.resolveRulePermissionKeys(String(canonical))).toEqual(["wechat_content.view"]);
    const query="?page=1&limit=20&key="+encodeURIComponent(prefix);
    for(const token of [viewer.token,manager.token,prior.token]){
      const page=await f.same<Page>(old+"/keyword"+query,modern+"/keyword"+query,token);
      expect(Object.keys(page).sort()).toEqual(["count","list"]);
      expect(page).toMatchObject({count:2,list:[{id:b,type:"voice",status:0,hide:0,data:{src:"/static/fixture.mp3",media_id:"fixture-media"}},
        {id:a,type:"text",status:1,hide:0,data:{content:"Synthetic general greeting"},keys:[prefix+"-a",prefix+"-b"]}]});
      for(const row of page.list)expect(Object.keys(row).sort()).toEqual(["data","hide","id","key","keys","status","type","typeName"]);
      expect((await f.same<Page>(old+"/keyword"+query+"&type=text",modern+"/keyword"+query+"&type=text",token)).list.map(row=>row.id)).toEqual([a]);
      const detail=await f.same<{info:Reply}>(old+"/keyword/"+a,modern+"/keyword/"+a,token);
      expect(Object.keys(detail)).toEqual(["info"]);expect(detail.info).toEqual(page.list[1]);
      expect((await f.same<{info:Reply}>(old+"/keyword/"+hidden,modern+"/keyword/"+hidden,token)).info).toMatchObject({id:hidden,hide:1});
      const definition=await f.same<{info:Reply|null;ambiguous:boolean}>(old+"/reply?key=default",modern+"/reply?key=default",token);
      if(!existingDefault.length)expect(definition).toMatchObject({ambiguous:false,info:{id:reserved,key:"default",keys:["default"],
        data:{content:"Synthetic default response"}}});
      await f.same(old+"/reply?key=subscribe",modern+"/reply?key=subscribe",token);
    }
    for(const token of [undefined,opaque.token,menuOnly.token,unrelated.token,disabled.token,(await f.wrongType(viewer.id)).token]){
      for(const path of [old+"/reply?key=default",old+"/keyword"+query,old+"/keyword/"+a]){
        const denied=await f.request(path,token);expect(denied.body.status).not.toBe(200);expect(denied.body.data).toBeNull();expect(denied.cache).toContain("no-store");
      }
    }
    for(const path of [old+"/reply",old+"/reply?key=other",old+"/reply?key=default&key=subscribe",old+"/reply?key=default&uid=1",
      old+"/keyword?page=01",old+"/keyword?page=1&page=2",old+"/keyword?limit=101",old+"/keyword?type=video",old+"/keyword?uid=1",
      old+"/keyword/0",old+"/keyword/01",old+"/keyword/%31",old+"/keyword/"+a+"?uid=1"]){
      const invalid=await f.request(path,viewer.token);expect(invalid.body.status,path).toBe(400);expect(invalid.body.data).toBeNull();expect(invalid.cache).toContain("no-store");
    }
    for(const [path,method] of [[old+"/keyword/"+a,"POST"],[old+"/keyword/"+a,"DELETE"],[old+"/keyword/set_status/"+a+"/1","PUT"],
      [old+"/news","GET"],[old+"/news/1","GET"]]){
      for(const token of [method==="GET"?menuOnly.token:viewer.token,opaque.token]){
        const denied=await f.request(path,token,method);
        expect(denied.body,path).toMatchObject({status:400011,data:null});expect(denied.cache).toContain("private, no-store");
      }
    }
    for (const token of [viewer.token,manager.token]) {
      const code=await f.request(old+"/code_reply/"+a,token);
      expect(code.body).toMatchObject({status:200,data:{id:a,status:"pending",url:""}});
      expect(code.cache).toContain("private, no-store");
    }
    expect((await f.request(old+"/code_reply/"+a,menuOnly.token)).body.status).toBe(400011);
    expect(await f.request(old+"/syncSubscribe",manager.token,"GET")).toMatchObject({
      cache:"private, no-store",body:{status:400,data:null},
    });
    for(const [path,method] of [[old+"/code_reply/"+a,"POST"],[old+"/message","GET"]])
      expect((await f.request(path,manager.token,method)).body.status,path).toBe(501);
    await f.head(old+"/keyword/"+a,viewer.token);
    expect(await snapshot()).toEqual(before);for(const spy of spies)expect(spy).not.toHaveBeenCalled();
  }finally{
    if(keyIds.length)await db`DELETE FROM public.wechat_key WHERE id=ANY(${db.array(keyIds)}::int[])`;
    if(replyIds.length)await db`DELETE FROM public.wechat_reply WHERE id=ANY(${db.array(replyIds)}::int[])`;
    for(const spy of spies)spy.mockRestore();await f.close();
  }
},45_000);
