import { expect,it,vi } from "vitest";
import { AdminPermissionService } from "../src/services/admin/AdminPermissionService";
import { AdminSeckillTimeService } from "../src/services/admin/AdminSeckillTimeService";
import { openAdminDefinitionReadFixture } from "./admin-definition-read-hosted-fixture";

type Row={id:number;title:string;start_time:string;end_time:string;pic:string;pic_preview:string;describe:string;status:number;valid:boolean;revision:string};
type Page={list:Row[];count:number;page:number;limit:number};

it("reads exact historical slot list and positive-ID current slot detail through existing seckill_time authority without author operations",async()=>{
  const f=await openAdminDefinitionReadFixture(),{db,base,prefix}=f;
  const old="/adminapi/marketing/seckill",modern="/adminapi/activity/seckill-times";
  const ids:number[]=[],mutate=vi.spyOn(AdminSeckillTimeService.prototype,"mutate"),network=vi.spyOn(globalThis,"fetch").mockRejectedValue(Error("No external I/O in slot definition reads"));
  const insert=async(offset:number,title:string,start:string,end:string,status:number,pic:string)=>{
    const id=base+60+offset;
    await db`INSERT INTO public.store_seckill_time(id,title,start_time,end_time,status,pic,"describe",add_time)
      VALUES (${id},${prefix+"-"+title},${start},${end},${status},${pic},'synthetic slot',1700000000)`;ids.push(id);return id;
  };
  try{
    const legacyList=await f.menu(1,old+"/time"),legacyDetail=await f.menu(2,"marketing/seckill/time/create/<id>"),
      legacyWrite=await f.menu(3,"marketing/seckill/time/<id>","POST"),canonical=await f.menu(4,"activity/seckill-times");
    const viewer=await f.identity(1,"seckill_time.view","viewer"),manager=await f.identity(2,"seckill_time.manage","manager"),
      opaque=await f.identity(3,[legacyList,legacyDetail,legacyWrite].join(","),"oldmenu"),prior=await f.identity(4,String(canonical),"newmenu"),
      unrelated=await f.identity(5,"seckill_activity.manage","parent"),disabled=await f.identity(6,"seckill_time.view","disabled",0);
    const late=await insert(1,"late","1000","11:00",1,"/static/slot.png"),
      early=await insert(2,"early","08:00","0900",0,"/static/early.png"),bad=await insert(3,"bad","invalid","09:30",1,"");
    const snapshot=async()=>({auth:await f.snapshot(),rows:await db`SELECT row_to_json(t) AS row FROM public.store_seckill_time t WHERE id=ANY(${db.array(ids)}::int[]) ORDER BY id`});
    const before=await snapshot(),authority=new AdminPermissionService(f.container);
    expect(await authority.resolveRulePermissionKeys([legacyList,legacyDetail,legacyWrite].map(String))).toEqual([]);
    expect([...await authority.resolveAdminPermissionKeys({level:1,roles:String(opaque.roleId)})]).toEqual([]);
    expect(await authority.resolveRulePermissionKeys(String(canonical))).toEqual(["seckill_time.view"]);
    const query="?page=1&limit=20&title="+encodeURIComponent(prefix);
    for(const token of [viewer.token,manager.token,prior.token]){
      const page=await f.same<Page>(old+"/time"+query,modern+query,token);
      expect(Object.keys(page).sort()).toEqual(["count","limit","list","page"]);
      expect(page).toMatchObject({count:3,page:1,limit:20,list:[{id:early,start_time:"08:00",end_time:"09:00",status:0,valid:true},
        {id:late,start_time:"10:00",end_time:"11:00",status:1,valid:true},{id:bad,status:1,valid:false,pic:"",pic_preview:""}]});
      for(const row of page.list){expect(Object.keys(row).sort()).toEqual(["describe","end_time","id","pic","pic_preview","revision","start_time","status","title","valid"]);expect(row.revision).toMatch(/^[a-f0-9]{64}$/u);}
      expect((await f.same<Page>(old+"/time"+query+"&status=1",modern+query+"&status=1",token)).list.map(row=>row.id)).toEqual([late,bad]);
      expect((await f.same<Page>(old+"/time?title="+encodeURIComponent(prefix+"%_"),modern+"?title="+encodeURIComponent(prefix+"%_"),token)).count).toBe(0);
      for(const row of page.list)expect(await f.same<Row>(old+"/time/create/"+row.id,modern+"/"+row.id,token)).toEqual(row);
    }
    for(const token of [undefined,opaque.token,unrelated.token,disabled.token,(await f.wrongType(viewer.id)).token]){
      for(const path of [old+"/time"+query,old+"/time/create/"+late]){
        const denied=await f.request(path,token);expect(denied.body.status).not.toBe(200);expect(denied.body.data).toBeNull();expect(denied.cache).toContain("no-store");
      }
    }
    for(const path of [old+"/time?page=01",old+"/time?page=1&page=2",old+"/time?limit=101",old+"/time?status=2",old+"/time?uid=1",
      old+"/time/create/0",old+"/time/create/01",old+"/time/create/%31",old+"/time/create/"+late+"?uid=1"]){
      const invalid=await f.request(path,viewer.token);expect(invalid.body.status,path).toBe(400);expect(invalid.body.data).toBeNull();expect(invalid.cache).toContain("no-store");
    }
    for(const [path,method] of [[old+"/time/"+late,"POST"],[old+"/time/"+late,"DELETE"],[old+"/time/set_status/"+late+"/1","PUT"]]){
      expect((await f.request(path,viewer.token,method)).body).toMatchObject({status:400011,data:null});
      expect((await f.request(path,manager.token,method)).body).toMatchObject({status:400,data:null});
    }
    await f.head(old+"/time/create/"+late,viewer.token);
    expect(await snapshot()).toEqual(before);expect(mutate).not.toHaveBeenCalled();expect(network).not.toHaveBeenCalled();
  }finally{
    if(ids.length)await db`DELETE FROM public.store_seckill_time WHERE id=ANY(${db.array(ids)}::int[])`;
    mutate.mockRestore();network.mockRestore();await f.close();
  }
},45_000);
