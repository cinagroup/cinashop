import { expect,it,vi } from "vitest";
import { AdminPermissionService } from "../src/services/admin/AdminPermissionService";
import { AdminSeckillActivityService } from "../src/services/admin/AdminSeckillActivityService";
import { openAdminDefinitionReadFixture } from "./admin-definition-read-hosted-fixture";

type Row={id:number;name:string;start_day:string;end_day:string;time_ids:number[];time_list:{id:number}[];product_count:number;status:number;phase:string;revision:string};
type Page={list:Row[];count:number;page:number;limit:number};
type Detail=Row&{products:{child_id:number;product_id:number;skus:{id:number;price:string;cost:string;ot_price:string;quota:number;stock:number;base_stock:number}[]}[]};

it("keeps parent definitions and slot options separate from the child directory and dedicated paid order statistics",async()=>{
  const f=await openAdminDefinitionReadFixture(),{db,base,prefix}=f;
  const old="/adminapi/marketing/seckill",modern="/adminapi/activity/seckill-activities";
  const parentIds:number[]=[],slotIds:number[]=[],sourceIds:number[]=[],childIds:number[]=[],skuIds:number[]=[],orderIds:number[]=[];
  const spies=[vi.spyOn(AdminSeckillActivityService.prototype,"mutate"),vi.spyOn(AdminSeckillActivityService.prototype,"options"),
    vi.spyOn(AdminSeckillActivityService.prototype,"candidates"),vi.spyOn(AdminSeckillActivityService.prototype,"source"),
    vi.spyOn(globalThis,"fetch").mockRejectedValue(Error("No external I/O in seckill definition reads"))];
  const day=Math.floor(Date.parse("2024-06-15T00:00:00+08:00")/1000);
  const insertParent=async(offset:number,name:string,type:number,status:number,isDel:number,slot:number)=>{
    const id=base+60+offset;
    await db`INSERT INTO public.store_activity(id,type,name,image,start_day,end_day,start_time,end_time,time_id,num,once_num,status,is_del,add_time)
      VALUES (${id},${type},${prefix+"-"+name},'/static/activity.png',${day},${day},${day},${day},${String(slot)},5,2,${status},${isDel},1700000000)`;parentIds.push(id);return id;
  };
  try{
    const legacyList=await f.menu(1,old),legacyDetail=await f.menu(2,"marketing/seckill/<id>"),oldWrite=await f.menu(3,"marketing/seckill/<id>","POST"),
      canonical=await f.menu(4,"activity/seckill-activities");
    const legacyMenus=[legacyList,legacyDetail,oldWrite,await f.menu(5,old+"/time_list"),await f.menu(6,old+"/product"),
      await f.menu(7,old+"/statistics/head/<id>"),await f.menu(8,old+"/statistics/people/<id>"),await f.menu(9,old+"/statistics/order/<id>")];
    const viewer=await f.identity(1,"seckill_activity.view","viewer"),manager=await f.identity(2,"seckill_activity.manage","manager"),
      opaque=await f.identity(3,legacyMenus.join(","),"oldmenu"),prior=await f.identity(4,String(canonical),"newmenu"),
      unrelated=await f.identity(5,"seckill_time.manage","slot"),disabled=await f.identity(6,"seckill_activity.view","disabled",0),
      products=await f.identity(7,"activity.view","products"),stats=await f.identity(8,"seckill_statistics.view","stats");
    const slot=base+80;
    await db`INSERT INTO public.store_seckill_time(id,title,start_time,end_time,status,pic,"describe")
      VALUES (${slot},${prefix+"-slot"},'08:00','09:00',1,'/static/slot.png','synthetic slot')`;slotIds.push(slot);
    const active=await insertParent(1,"active",1,1,0,slot),hidden=await insertParent(2,"hidden",1,0,0,slot),
      other=await insertParent(3,"other-type",2,1,0,slot),deleted=await insertParent(4,"deleted",1,1,1,slot);
    const source=base+81,child=base+82,baseSku=base+83,activitySku=base+84;
    await db`INSERT INTO public.store_product(id,store_name,type,pid,relation_id,product_type,is_verify,is_show,is_del,stock,price,cost,image)
      VALUES (${source},${prefix+"-product"},0,0,0,0,1,1,0,20,'18.00','5.25','/static/source.png')`;sourceIds.push(source);
    await db`INSERT INTO public.store_seckill(id,activity_id,product_id,type,relation_id,product_type,store_name,image,time_id,num,once_num,quota,quota_show,stock,sales,status,is_show,is_del,price,cost)
      VALUES (${child},${active},${source},0,0,0,${prefix+"-product"},'/static/activity-product.png',${String(slot)},5,2,6,8,6,2,1,1,0,'12.00','5.25')`;childIds.push(child);
    const seed=prefix.replace(/-/g,"").slice(4,11),baseUnique="b"+seed,childUnique="a"+seed;
    await db`INSERT INTO public.store_product_attr_value(id,product_id,type,"unique",suk,stock,sales,price,cost,ot_price,image,quota,quota_show)
      VALUES (${baseSku},${source},0,${baseUnique},'single',20,0,'18.00','5.25','20.00','/static/source-sku.png',0,0),
      (${activitySku},${child},1,${childUnique},'single',6,2,'12.00','5.25','20.00','/static/activity-sku.png',6,8)`;skuIds.push(baseSku,activitySku);
    const uid=base+98,root=base+85;
    await db`INSERT INTO public.store_order(id,type,activity_id,uid,real_name,order_id,"unique",pid,paid,pay_price,total_num,status,add_time,pay_time)
      VALUES (${root},1,${child},${uid},'fixture',${"SK"+root},${"SK"+root},-1,1,'12.00',1,3,1700000000,1700000010),
      (${root+1},1,${child},${uid},'split',${"SK"+(root+1)},${"SK"+(root+1)},${root},1,'12.00',1,3,1700000000,1700000010),
      (${root+2},1,${child},${uid+1},'unpaid',${"SK"+(root+2)},${"SK"+(root+2)},0,0,'15.00',1,0,1700000001,0)`;
    orderIds.push(root,root+1,root+2);
    const snapshot=async()=>({auth:await f.snapshot(),
      orders:await db`SELECT row_to_json(t) AS row FROM public.store_order t WHERE id=ANY(${db.array(orderIds)}::int[]) ORDER BY id`,
      parents:await db`SELECT row_to_json(t) AS row FROM public.store_activity t WHERE id=ANY(${db.array(parentIds)}::int[]) ORDER BY id`,
      slots:await db`SELECT row_to_json(t) AS row FROM public.store_seckill_time t WHERE id=ANY(${db.array(slotIds)}::int[]) ORDER BY id`,
      sources:await db`SELECT row_to_json(t) AS row FROM public.store_product t WHERE id=ANY(${db.array(sourceIds)}::int[]) ORDER BY id`,
      children:await db`SELECT row_to_json(t) AS row FROM public.store_seckill t WHERE id=ANY(${db.array(childIds)}::int[]) ORDER BY id`,
      skus:await db`SELECT row_to_json(t) AS row FROM public.store_product_attr_value t WHERE id=ANY(${db.array(skuIds)}::int[]) ORDER BY id`,
      relations:await db`SELECT row_to_json(t) AS row FROM public.store_activity_relation t WHERE activity_id=ANY(${db.array(parentIds)}::int[]) ORDER BY id`});
    const before=await snapshot(),authority=new AdminPermissionService(f.container);
    expect(await authority.resolveRulePermissionKeys(legacyMenus.map(String))).toEqual([]);
    expect([...await authority.resolveAdminPermissionKeys({level:1,roles:String(opaque.roleId)})]).toEqual([]);
    expect(await authority.resolveRulePermissionKeys(String(canonical))).toEqual(["seckill_activity.view"]);
    const query="?page=1&limit=15&keyword="+encodeURIComponent(prefix);
    for(const token of [viewer.token,manager.token,prior.token]){
      const page=await f.same<Page>(old+query,modern+query,token);
      expect(Object.keys(page).sort()).toEqual(["count","limit","list","page"]);
      expect(page).toMatchObject({count:2,page:1,limit:15,list:[{id:hidden,status:0,phase:"ended",product_count:0,time_ids:[slot]},
        {id:active,status:1,phase:"ended",product_count:1,time_ids:[slot],time_list:[{id:slot}]}]});
      for(const row of page.list)expect(row.revision).toMatch(/^[a-f0-9]{64}$/u);
      expect((await f.same<Page>(old+query+"&status=1&phase=ended",modern+query+"&status=1&phase=ended",token)).list.map(row=>row.id)).toEqual([active]);
      expect((await f.same<Page>(old+"?keyword="+encodeURIComponent(prefix+"%_"),modern+"?keyword="+encodeURIComponent(prefix+"%_"),token)).count).toBe(0);
      const detail=await f.same<Detail>(old+"/"+active,modern+"/"+active,token);
      expect(detail).toMatchObject({id:active,revision:page.list[1].revision,product_count:1,products:[{child_id:child,product_id:source,
        skus:[{id:activitySku,base_unique:baseUnique,unique:childUnique,price:"12.00",cost:"5.25",ot_price:"20.00",
          quota:6,quota_total:8,remaining:6,stock:6,base_stock:20,enabled:true,retired:false}]}]});
      expect((await f.same<Detail>(old+"/"+hidden,modern+"/"+hidden,token)).products).toEqual([]);
      const times=await f.request<{id:number}[]>(old+"/time_list",token);
      expect(times.body.status).toBe(200);expect(times.cache).toBe("private, no-store");
      expect(times.body.data?.find(row=>row.id===slot)).toEqual({id:slot,title:prefix+"-slot",start_time:"08:00",end_time:"09:00",status:1,valid:true});
    }
    expect(await f.same(old+"/product"+query,"/adminapi/activity/seckill"+query,products.token)).toMatchObject({
      count:1,page:1,limit:15,list:[{id:child,activityId:active,productId:source,quota:6,quotaShow:8}]});
    for(const [part,expected] of [
      ["head",{id:child,order_count:2,pay_count:1,all_price:"12.00",pay_rate:"6/8"}],
      ["people",{count:1,list:[{uid,real_name:"fixture",order_num:1,goods_num:1,total_price:"12.00"}]}],
      ["order",{count:1,list:[{id:root,uid,order_id:"SK"+root,pay_price:"12.00",status:"已完成"}]}],
    ] as const){
      const result=await f.request(old+"/statistics/"+part+"/"+child,stats.token);
      const current=await f.request("/adminapi/activity/seckill-statistics/"+child+"/"+(part==="order"?"orders":part),stats.token);
      expect(result.body).toEqual(current.body);expect(result.cache).toContain("private, no-store");
      expect(result.body).toMatchObject({status:200,data:expected});
    }
    for(const id of [other,deleted]){
      const missing=await f.request(old+"/"+id,viewer.token),canonicalMissing=await f.request(modern+"/"+id,viewer.token);
      expect(missing.body).toEqual(canonicalMissing.body);expect(missing.body.status).toBe(404);expect(missing.cache).toBe("private, no-store");
    }
    for(const token of [undefined,opaque.token,unrelated.token,disabled.token,(await f.wrongType(viewer.id)).token]){
      for(const path of [old+query,old+"/"+active,old+"/time_list",old+"/product",old+"/statistics/head/"+child,old+"/statistics/people/"+child,old+"/statistics/order/"+child]){
        const denied=await f.request(path,token);expect(denied.body.status).not.toBe(200);expect(denied.body.data).toBeNull();expect(denied.cache).toContain("no-store");
      }
    }
    for(const path of [old+"?page=01",old+"?page=1&page=2",old+"?limit=101",old+"?phase=bad",old+"?uid=1",old+"/0",old+"/01",
      old+"/%31",old+"/"+active+"?uid=1",old+"/time_list?uid=1"]){
      const invalid=await f.request(path,viewer.token);expect(invalid.body.status,path).toBe(400);expect(invalid.body.data).toBeNull();expect(invalid.cache).toContain("no-store");
    }
    for(const path of [old+"/product",old+"/statistics/head/"+child,old+"/statistics/people/"+child,old+"/statistics/order/"+child]){
      const denied=await f.request(path,manager.token);
      expect(denied.body).toMatchObject({status:400011,data:null});expect(denied.cache).toContain("no-store");
    }
    for(const [path,method] of [[old+"/"+active,"POST"],[old+"/"+active,"DELETE"],[old+"/set_status/"+active+"/1","PUT"]]){
      expect((await f.request(path,viewer.token,method)).body).toMatchObject({status:400011,data:null});
      expect((await f.request(path,manager.token,method)).body).toMatchObject({status:400,data:null});
    }
    for(const [path,method] of [[old+"/statistics/head/"+active,"POST"],[old+"/statistics/people/"+active,"POST"],[old+"/statistics/order/"+active,"POST"]])
      expect((await f.request(path,manager.token,method)).body.status,path).toBe(501);
    await f.head(old+"/"+active,viewer.token);
    expect(await snapshot()).toEqual(before);for(const spy of spies)expect(spy).not.toHaveBeenCalled();
  }finally{
    if(orderIds.length)await db`DELETE FROM public.store_order WHERE id=ANY(${db.array(orderIds)}::int[])`;
    if(skuIds.length)await db`DELETE FROM public.store_product_attr_value WHERE id=ANY(${db.array(skuIds)}::int[])`;
    if(childIds.length)await db`DELETE FROM public.store_seckill WHERE id=ANY(${db.array(childIds)}::int[])`;
    if(sourceIds.length)await db`DELETE FROM public.store_product WHERE id=ANY(${db.array(sourceIds)}::int[])`;
    if(parentIds.length)await db`DELETE FROM public.store_activity WHERE id=ANY(${db.array(parentIds)}::int[])`;
    if(slotIds.length)await db`DELETE FROM public.store_seckill_time WHERE id=ANY(${db.array(slotIds)}::int[])`;
    for(const spy of spies)spy.mockRestore();await f.close();
  }
},45_000);
