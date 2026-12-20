import { createHash } from 'node:crypto';
import { and, asc, inArray, like } from 'drizzle-orm';
import type { DbClient } from '@/lib/di';
import { systemLog as log } from '@/models/schema';
import { recordLegacyMutation } from './AdminLegacyMutationLog';
import { intent, ack, outstanding, pending } from './AdminLiveDispatch';

export const liveHash=(data:unknown)=>createHash('sha256').update(JSON.stringify(data)).digest('hex');

// A receipt is useful only when its original intent, account, actor, full
// request and final acknowledgement agree. Mutations never retry from intent.
export function liveJournal<Result extends object>(options:{
  request:unknown; adminId:number; requestId:string; prefixes:string[]; outcome:string; page:string;
  conflict:()=>Error; encode:(result:Result)=>number[]; decode:(parts:number[])=>Result;
}) {
  const {request,adminId,requestId,prefixes,outcome,page,conflict,encode,decode}=options;
  const path=prefixes[0]+requestId;
  const digest=(appId:string)=>liveHash([appId,request,adminId]);
  const receipt=(key:string,value:Result)=>[...encode(value),liveHash([key,value])].join(':');
  const state=async(db:DbClient,appId:string)=>{
    const rows=await db.select({path:log.path,admin:log.adminId,method:log.method,type:log.type,action:log.action})
      .from(log).where(and(inArray(log.type,[intent,ack,outcome]),like(log.path,'%/'+requestId)))
      .orderBy(asc(log.id)).limit(4);
    if(!rows.length){
      if((await outstanding(db,prefixes)).length) throw pending();
      return 'new' as const;
    }
    const key=digest(appId);
    if(rows.some(row=>row.path!==path || row.admin!==adminId || row.method!=='POST') ||
       rows[0].type!==intent || rows[0].action!==key) throw conflict();
    if(rows.length===1) {
      const open=await outstanding(db,prefixes);
      if(open.length!==1 || open[0]!==path) throw pending();
      return 'pending' as const;
    }
    if(rows.length!==3 || rows[1].type!==outcome || rows[2].type!==ack || rows[2].action!==key) throw pending();
    const value=decode(rows[1].action.split(':').slice(0,-1).map(Number));
    if(rows[1].action!==receipt(key,value)) throw pending();
    return value;
  };
  const record=async(db:DbClient,appId:string,result?:Result)=>{
    const entry={path,adminId,method:'POST',page};
    const key=digest(appId);
    if(result) await recordLegacyMutation(db,{...entry,type:outcome,action:receipt(key,result)});
    await recordLegacyMutation(db,{...entry,type:result?ack:intent,action:key});
    if(JSON.stringify(await state(db,appId))!==JSON.stringify(result??'pending')) throw conflict();
  };
  return {state,record};
}
