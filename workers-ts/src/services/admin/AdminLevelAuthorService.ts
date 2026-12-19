import {asc,eq,getTableColumns,sql} from 'drizzle-orm';
import {createHash} from 'node:crypto';
import type {Env} from '@/env';
import {withTx,type Container,type DbClient} from '@/lib/di';
import {systemUserLevel,userLevel,user} from '@/models/schema';
import {ApiErrorCode,AuthException,HttpApiException,NotFoundException,ServiceUnavailableException,ValidateException} from '@/utils/errors';
import {acquireAdminAuthorityWriteBarrier,loadAdminAuthorityLiveActor,type AdminAuthorityActor} from './AdminAuthorityWriteService';
import {authorizeAdminLegacyProductRead,assertAdminLegacyProductReadDeadline} from './AdminLegacyProductReadAuthority';
import {loadAdminProfileActor} from './AdminProfileService';
import {assertAdminLevelOperationReady} from '@/migrations/adminLevelOperation';
import {assertLevelImageChanges,publicLevelImageReferences,renderLevelImageReferences} from '@/services/user/LevelAssetPolicy';
import {LEVEL_FIELDS,newLevelValues,levelReceipt,levelUuid,type LevelAction,type LevelOperation,type LevelReceipt,type LevelValues,type LevelRow} from '../../../../view/common/levelAuthor';
import {levelActionHash,levelInput,levelId,levelQuery,levelRequest} from './AdminLevelAuthorInput';
const columns={...getTableColumns(systemUserLevel),rowVersion:sql<string>`xmin::text`};
type Stored=typeof systemUserLevel.$inferSelect&{rowVersion:string};
const conflict=(s:string)=>new HttpApiException(s,409,409);
const same=(a:unknown,b:unknown)=>JSON.stringify(a)===JSON.stringify(b);
const hash=(v:unknown)=>createHash('sha256').update(JSON.stringify(v)).digest('hex');
function databaseError(e:unknown):never{let c=e;for(let i=0;i<8&&c&&typeof c==='object';i++){const code='code'in c?String(c.code):'';if(['55P03','40P01','40001','23505'].includes(code))throw conflict('等级目录、用户或素材正在更新，请查回执后重试');if(['42501','42P01','42883','57014'].includes(code))throw new ServiceUnavailableException('等级安全写入能力未就绪或操作超时');c='cause'in c?c.cause:undefined;}throw e;}
export class AdminLevelAuthorService {
 constructor(private readonly container:Container,private readonly env:Env){}
 private transaction<T>(a:AdminAuthorityActor,write:boolean,owner:boolean,work:(tx:DbClient)=>Promise<T>):Promise<T>{return withTx(this.container,async tx=>{
  if(write){await acquireAdminAuthorityWriteBarrier(tx);if(owner)await loadAdminProfileActor(tx,a);else await loadAdminAuthorityLiveActor(tx,a,'level.manage');await tx.execute(sql`LOCK TABLE ONLY public.system_user_level IN ACCESS EXCLUSIVE MODE NOWAIT`);await assertAdminLevelOperationReady(tx);await tx.execute(sql`SELECT pg_advisory_xact_lock(731629,1)`);}
  else{await tx.execute(sql`SET TRANSACTION ISOLATION LEVEL REPEATABLE READ, READ ONLY`);await tx.execute(sql`SET LOCAL statement_timeout='5s'`);await tx.execute(sql`SET LOCAL lock_timeout='2s'`);await tx.execute(sql`SET LOCAL idle_in_transaction_session_timeout='5s'`);if(owner)await loadAdminProfileActor(tx,a);else await authorizeAdminLegacyProductRead(tx,a,'level.view');}
  const result=await work(tx);await assertAdminLegacyProductReadDeadline(tx,a);if(write&&!owner)await loadAdminAuthorityLiveActor(tx,a,'level.manage');return result;
 }).catch(databaseError);}
 private async source(tx:DbClient){const rows=await tx.select(columns).from(systemUserLevel).where(eq(systemUserLevel.isDel,0)).orderBy(asc(systemUserLevel.grade),asc(systemUserLevel.id)).limit(5001);if(rows.length>5000||rows.reduce((n,r)=>n+new TextEncoder().encode(JSON.stringify(r)).length,0)>8*1024*1024)throw new ServiceUnavailableException('等级完整目录超过5000项或8MiB，不能截断');return {rows,revision:hash({domain:'level-catalog-v1',rows:[...rows].sort((a,b)=>a.id-b.id)})};}
 private async project(tx:DbClient,rows:Stored[]):Promise<LevelRow[]>{const refs=await tx.execute(sql`SELECT level,count(*)::text AS count FROM public.user WHERE level>0 GROUP BY level LIMIT 5001`);if(refs.length>5000)throw new ServiceUnavailableException('用户等级引用超过5000种，不能截断');const counts=new Map<number,number>();for(const r of refs){const n=Number(r.count);if(!Number.isSafeInteger(n)||n<0)throw new ServiceUnavailableException('等级引用统计异常');counts.set(Number(r.level),n);}const pictures=await renderLevelImageReferences(this.env.APP_KEY,await publicLevelImageReferences(tx,rows));return rows.map((r,i)=>{const {rowVersion:_,...values}=r;return {...values,icon_preview:pictures[i].icon,image_preview:pictures[i].image,in_use:counts.get(r.id)??0};});}
 catalog(q:URLSearchParams,a:AdminAuthorityActor){levelQuery(q);return this.transaction(a,false,false,async tx=>{const s=await this.source(tx);return {list:await this.project(tx,s.rows),count:s.rows.length,revision:s.revision,write_ready:await assertAdminLevelOperationReady(tx).then(()=>true).catch(()=>false)};});}
 list(q:URLSearchParams,a:AdminAuthorityActor,paged=false){const p=levelQuery(q,paged?['page','limit','title','is_show']:[]);return this.transaction(a,false,false,async tx=>{const s=await this.source(tx);if(!paged)return this.project(tx,s.rows);const page=levelId(p.page??'1'),limit=levelId(p.limit??'20');if(page>5000||limit>100||p.title!==undefined&&([...p.title].length>80||/[\u0000-\u001f\u007f]/u.test(p.title))||p.is_show!==undefined&&!['','0','1'].includes(p.is_show))throw new ValidateException('等级筛选或分页无效');const pattern=new RegExp((p.title??'').replace(/[.*+?^${}()|[\]\\]/g,'\\$&').replaceAll('%','.*').replaceAll('_','.'),'iu');const rows=s.rows.filter(r=>(p.is_show===undefined||p.is_show===''||r.isShow===Number(p.is_show))&&(!p.title||pattern.test(r.name)));return {list:await this.project(tx,rows.slice((page-1)*limit,page*limit)),count:rows.length};});}
 detail(id:unknown,q:URLSearchParams,a:AdminAuthorityActor){levelQuery(q);const n=levelId(id,true);return this.transaction(a,false,false,async tx=>{const s=await this.source(tx),r=s.rows.find(r=>r.id===n);if(n&&!r)throw new NotFoundException('等级不存在或已删除');return {item:r?(await this.project(tx,[r]))[0]:null,revision:s.revision};});}
 private receiptRow(r:Record<string,unknown>,action?:LevelAction):LevelReceipt{const a=action??{operation_id:String(r.operation_id),actor_id:Number(r.actor_id),operation:r.operation as LevelOperation,target_id:Number(r.target_id),revision:String(r.revision),payload_hash:String(r.payload_hash),payload:{}};return levelInput(()=>levelReceipt({operation_id:r.operation_id,actor_id:r.actor_id,operation:r.operation,target_id:r.target_id,revision:r.revision,payload_hash:r.payload_hash,state:r.state,result:r.result},a));}
 private async prior(tx:DbClient,a:LevelAction){const rows=await tx.execute(sql`SELECT * FROM public.admin_level_operation WHERE operation_id=${a.operation_id}::uuid`);if(!rows.length)return null;const r=rows[0];if(r.actor_id!==a.actor_id||r.operation!==a.operation||r.target_id!==a.target_id||r.payload_hash!==a.payload_hash||r.revision!==a.revision)throw conflict('原等级请求标识已用于不同操作');return this.receiptRow(r,a);}
 private async receiptInsert(tx:DbClient,a:LevelAction,state:LevelReceipt['state'],result:LevelReceipt['result']){const rows=await tx.execute(sql`INSERT INTO public.admin_level_operation(operation_id,actor_id,operation,target_id,payload_hash,revision,state,result,created_at) VALUES (${a.operation_id}::uuid,${a.actor_id},${a.operation},${a.target_id},${a.payload_hash},${a.revision},${state},${JSON.stringify(result)}::jsonb,${Math.floor(Date.now()/1000)}) RETURNING *`);if(rows.length!==1)throw Error('等级操作回执缺失');return this.receiptRow(rows[0],a);}
 receipt(id:unknown,q:URLSearchParams,a:AdminAuthorityActor){levelQuery(q);const uuid=levelInput(()=>levelUuid(id));return this.transaction(a,false,true,async tx=>{const rows=await tx.execute(sql`SELECT * FROM public.admin_level_operation WHERE operation_id=${uuid}::uuid AND actor_id=${a.id}`);if(rows.length!==1)throw new NotFoundException('尚未找到原等级操作回执，结果仍未知');return this.receiptRow(rows[0]);});}
 resolve(value:unknown,actor:AdminAuthorityActor){const a=levelRequest(value,actor.id);return this.transaction(actor,true,true,async tx=>await this.prior(tx,a)??await this.receiptInsert(tx,a,'not_applied',{id:a.target_id,created:0,updated:0,count:0,revision:a.revision}));}
 private validate(v:LevelValues,old:Stored|undefined,rows:Stored[]){
  const changed=(key:keyof LevelValues)=>!old||!same(v[key],newLevelValues(old as unknown as LevelRow)[key]);
  for(const [key,max,label]of [['name',255,'等级名称'],['explain',4096,'等级说明']] as const)if(changed(key)&&(typeof v[key]!=='string'||!v[key]!.trim()||v[key]!==v[key]!.trim()||[...v[key]!].length>max||/[\u0000-\u001f\u007f]/u.test(v[key]!)))throw new ValidateException(`${label}须为非空有效文本`);
  for(const key of ['grade','exp_num'] as const)if(changed(key)&&(!Number.isSafeInteger(v[key])||v[key]<1))throw new ValidateException('新增或变更的等级和经验须为正整数；历史0只能原样保留');
  if(changed('color')&&!/^#[a-f0-9]{6}$/i.test(v.color))throw new ValidateException('请选择六位十六进制字体颜色');
  if(changed('is_show')&&![0,1].includes(v.is_show))throw new ValidateException('请选择显示或隐藏');
  const discountSame=!!old&&(v.discount===old.discount||/^-?\d+(?:\.\d+)?$/.test(v.discount)&&Number.isFinite(Number(v.discount))&&Number(v.discount)===Number(old.discount));
  if(!discountSame&&(!/^(?:0|[1-9]\d{0,2})(?:\.\d{1,2})?$/.test(v.discount)||Number(v.discount)>100))throw new ValidateException('新折扣须为0到100、最多两位小数，不支持科学计数');
  for(const key of ['icon','image'] as const)if(changed(key)&&!v[key])throw new ValidateException('图标和背景须选择图片素材');
  if(!old||changed('name')||changed('grade')||changed('exp_num')){
   const other=rows.filter(r=>r.id!==old?.id);if(other.some(r=>r.name===v.name||r.grade===v.grade))throw new ValidateException('等级名称或级别已存在');if(other.some(r=>r.expNum===v.exp_num))throw new ValidateException('等级经验已存在');
   const lower=other.filter(r=>r.grade<v.grade).sort((a,b)=>b.grade-a.grade),higher=other.filter(r=>r.grade>v.grade).sort((a,b)=>a.grade-b.grade);if(lower.length&&lower.filter(r=>r.grade===lower[0].grade).some(r=>r.expNum>=v.exp_num)||higher.length&&higher.filter(r=>r.grade===higher[0].grade).some(r=>r.expNum<=v.exp_num))throw new ValidateException('经验须严格高于上一等级、低于下一等级');
  }
  return {name:v.name,grade:v.grade,discount:discountSame?old!.discount:Number(v.discount).toFixed(2),expNum:v.exp_num,icon:v.icon,image:v.image,color:v.color,isShow:v.is_show,explain:v.explain};
 }
 mutate(value:unknown,actor:AdminAuthorityActor,fieldGrant?:'level_field.manage'){const a=levelRequest(value,actor.id);return this.transaction(actor,true,false,async tx=>{
  const authorizeField = async () => {
   if (!fieldGrant) return;
   const live = await loadAdminAuthorityLiveActor(tx, actor, fieldGrant);
   if (live.divisionId !== 0 || (live.level !== 0 && !live.keys.has(fieldGrant)))
    throw new AuthException('无权快速编辑普通等级', ApiErrorCode.ERR_AUTH);
  };
  await authorizeField();
  const previous=await this.prior(tx,a);if(previous){if(previous.state!=='committed')throw conflict('原等级操作已封存，不能再提交');return previous;}
  if(a.operation==='delete')await tx.execute(sql`LOCK TABLE ONLY public.user, ONLY public.user_level IN SHARE ROW EXCLUSIVE MODE NOWAIT`);
  const before=await this.source(tx);if(a.revision!==before.revision)throw conflict('等级目录已变化，请先查回执或封存原请求');const old=before.rows.find(r=>r.id===a.target_id);if(a.target_id&&!old)throw new NotFoundException('等级不存在或已删除');if(old&&old.merId!==0)throw new ValidateException('非平台历史等级只能查看，不能跨范围修改');let id=a.target_id,created=0,updated=0;
  const expected=new Map(before.rows.map(r=>{const{rowVersion:_,...v}=r;return [r.id,v];}));
  if(a.operation==='create'||a.operation==='update'){const v=a.payload as unknown as LevelValues,data=this.validate(v,old,before.rows);await assertLevelImageChanges(tx,old?{icon:old.icon,image:old.image}:null,{icon:data.icon,image:data.image});
   if(a.operation==='create'){if(before.rows.length>=5000)throw conflict('等级目录已达5000项');const inserted={...data,merId:0,money:'0.00',validDate:0,isForever:1,isPay:0,isDel:0,addTime:Math.floor(Date.now()/1000)};const[saved]=await tx.insert(systemUserLevel).values(inserted).returning();if(!saved||!Number.isSafeInteger(saved.id)||saved.id<1||expected.has(saved.id)||Object.entries(inserted).some(([key,value])=>!same(saved[key as keyof typeof saved],value)))throw Error('等级新增字段回读不一致');id=saved.id;expected.set(id,saved);created=1;}else{const{rowVersion:_,...prior}=old!;await tx.update(systemUserLevel).set(data).where(eq(systemUserLevel.id,id));expected.set(id,{...prior,...data});updated=1;}
  }else if(a.operation==='show'){await tx.update(systemUserLevel).set({isShow:a.payload.is_show as number}).where(eq(systemUserLevel.id,id));expected.get(id)!.isShow=a.payload.is_show as number;updated=1;}
  else{
   const [reference]=await tx.select({uid:user.uid}).from(user).where(eq(user.level,id)).limit(1);if(reference)throw new ValidateException('存在用户正在使用该等级，无法删除');
   const history=await tx.select().from(userLevel).where(eq(userLevel.levelId,id)).orderBy(asc(userLevel.id)).limit(20001);if(history.length>20000)throw new ServiceUnavailableException('等级历史超过20000条，不能截断处理');
   await tx.update(systemUserLevel).set({isDel:1}).where(eq(systemUserLevel.id,id));if(history.length)await tx.update(userLevel).set({isDel:1}).where(eq(userLevel.levelId,id));const afterHistory=await tx.select().from(userLevel).where(eq(userLevel.levelId,id)).orderBy(asc(userLevel.id));if(!same(afterHistory,history.map(r=>({...r,isDel:1}))))throw Error('等级历史软删除回读不一致');const[tombstone]=await tx.select(columns).from(systemUserLevel).where(eq(systemUserLevel.id,id));const strip=(r:Stored)=>{const{rowVersion:_,...v}=r;return v;};if(!tombstone||!same(strip(tombstone),{...strip(old!),isDel:1}))throw Error('等级定义删除留档回读不一致');expected.delete(id);updated=1;
  }
  const after=await this.source(tx),actual=after.rows.map(r=>{const{rowVersion:_,...v}=r;return v;}).sort((a,b)=>a.id-b.id);if(!same(actual,[...expected.values()].sort((a,b)=>a.id-b.id)))throw Error('等级完整写后回读不一致');const receipt=await this.receiptInsert(tx,a,'committed',{id,created,updated,count:after.rows.length,revision:after.revision});
  await authorizeField();
  return receipt;
 });}
 // Construct a complete update from the current row, but keep the caller's
 // reviewed revision. The existing UUID receipt check precedes the revision
 // comparison, so a lost reply can be recovered without rewriting the row.
 async editField(id: number, actor: AdminAuthorityActor, operationId: string, revision: string, input: Record<string, unknown>) {
  const { field, value } = input;
  if (Object.keys(input).length !== 2 || typeof field !== 'string' || !LEVEL_FIELDS.some(name => name === field)
    || (typeof value !== 'string' && typeof value !== 'number') || value === '')
   throw new ValidateException('请指定一个可编辑的等级字段和有效值');
  const { item } = await this.detail(id, new URLSearchParams(), actor);
  if (!item) throw new NotFoundException('等级不存在或已删除');
  const payload: Record<string, unknown> = { ...newLevelValues(item) };
  if (['grade', 'exp_num', 'is_show'].includes(field) && typeof value === 'string' && /^(?:0|[1-9]\d*)$/.test(value))
   payload[field] = Number(value);
  else payload[field] = field === 'discount' && typeof value === 'number' ? String(value) : value;
  const action: LevelAction = { operation_id: operationId, actor_id: actor.id, operation: 'update', target_id: id,
   revision, payload, payload_hash: '' };
  action.payload_hash = levelInput(() => levelActionHash(action));
  return this.mutate(action, actor, 'level_field.manage');
 }
 async legacy(operation:LevelOperation,idValue:unknown,input:Record<string,unknown>,actor:AdminAuthorityActor){const id=operation==='create'?0:levelId(idValue),snapshot=await this.catalog(new URLSearchParams(),actor),row=snapshot.list.find(r=>r.id===id);if(id&&!row)throw new NotFoundException('等级不存在或已删除');const allowed=[...LEVEL_FIELDS,'id','mer_id','money','valid_date','is_forever','is_pay'];if(Object.keys(input).some(k=>!allowed.includes(k)))throw new ValidateException('旧等级请求包含未知字段');if(input.id!==undefined&&levelId(input.id,true)!==id)throw new ValidateException('等级ID不一致');
  const hidden={mer_id:row?.merId??0,money:row?.money??'0.00',valid_date:row?.validDate??0,is_forever:row?.isForever??1,is_pay:row?.isPay??0};for(const[k,v]of Object.entries(hidden))if(input[k]!==undefined&&String(input[k])!==String(v)&&!(k==='money'&&Number(input[k])===Number(v)))throw new ValidateException('未显示的历史收费或有效期元数据不可修改');
  let payload:Record<string,unknown>={};if(operation==='create'||operation==='update'){payload={...newLevelValues(row),...Object.fromEntries(LEVEL_FIELDS.filter(k=>Object.hasOwn(input,k)).map(k=>[k,input[k]]))};for(const k of ['grade','exp_num','is_show'])if(typeof payload[k]==='string'&&/^-?(?:0|[1-9]\d*)$/.test(String(payload[k])))payload[k]=Number(payload[k]);if(typeof payload.discount==='number')payload.discount=String(payload.discount);}
  else if(operation==='show'){if(Object.keys(input).some(k=>k!=='is_show'))throw new ValidateException('等级显隐正文无效');payload={is_show:levelId(input.is_show,true)};}else if(Object.keys(input).length)throw new ValidateException('删除请求正文须为空');
  const a:LevelAction={operation_id:crypto.randomUUID(),actor_id:actor.id,operation,target_id:id,revision:snapshot.revision,payload,payload_hash:''};a.payload_hash=levelActionHash(a);return this.mutate(a,actor);
 }
}
