import {beforeEach,describe,it,expect,vi} from 'vitest';
import {fixtureWelcomeScope,fixtureWelcomeLock} from './welcome-config-lock.fixture';
import {PgDialect} from 'drizzle-orm/pg-core';
import {writeWelcome,readWelcome} from '../../src/services/work/EnterpriseWechatWelcomeCrudGateway';
const m=vi.hoisted(()=>({events:[] as string[],command:null as Record<string,unknown>|null,override:null as unknown,readOverride:null as unknown,deny:0,calls:0,currentCorp:'corpA',sqlError:false,barrierAction:(()=>{}) as ()=>void}));
vi.mock('@/lib/di',()=>({withTx:async(_c:unknown,fn:(tx:unknown)=>Promise<unknown>)=>{m.events.push('begin');try{const value=await fn({execute:async(q:unknown)=>{const v=new PgDialect().sqlToQuery(q as never);if(v.sql==="SET LOCAL lock_timeout='1s'"){m.events.push('profile');return [];}const locked=fixtureWelcomeLock(v.sql,m.currentCorp,m.events);if(locked)return locked;if(m.sqlError)throw Error('sql_failed');if(v.sql.includes('wcb_welcome_read_v220')){m.events.push('read');expect(v.params).toEqual([27,'corpA']);return [{evidence:m.readOverride??{version:1,kind:'welcome',welcomeId:27,revision:3,ownerDigest:'a'.repeat(64),data:{type:1,content:'saved',attachments:[{msgtype:'unknown',original:12}],userids:['u','u'],sort:7},authorization:'HOLD'}}];}expect(v.sql).toBe('SELECT public.wcb_welcome_write_v227($1::text,$2::text,$3::text) AS evidence');expect(typeof v.params[1]).toBe('string');expect(v.params[2]).toMatch(/^[0-9a-f]{64}$/);m.events.push('write');m.command=JSON.parse(v.params[0] as string);const c=m.command!;return [{evidence:m.override??{version:1,kind:'written',operation:c.operation,requestId:c.requestId,welcomeId:c.operation==='create'?27:c.welcomeId,revision:c.operation==='create'?1:(c.expectedRevision as number)+1,ownerDigest:'a'.repeat(64),authorization:'HOLD'}}];}});m.events.push('commit');return value;}catch(e){m.events.push('rollback');throw e;}}}));
vi.mock('@/services/admin/AdminAuthorityWriteService',()=>({assertAdminAuthoritySession:()=>{m.events.push('session');},acquireAdminAuthorityWriteBarrier:async()=>{m.events.push('barrier');m.barrierAction();},loadAdminAuthorityLiveActor:async(_tx:unknown,a:{id:number},cap:string)=>{m.events.push('live:'+cap);if(++m.calls===m.deny)throw Error('permission');return{id:a.id};}}));
vi.mock('@/migrations/adminAuthorityOperation',()=>({acquireAdminAuthorityMenuLock:async()=>{m.events.push('menu');}}));
const id='aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const context={get:(key:'adminId'|'socketAuthVersion'|'socketTokenExp')=>({adminId:7,socketAuthVersion:'a'.repeat(32),socketTokenExp:9999999999}[key])};
const engine={compile:()=>({filterString:(x:string)=>x})};
let scope:Awaited<ReturnType<typeof fixtureWelcomeScope>>;
const body=()=>({type:1,content:'hello',attachments:Array.from({length:13},(_,i)=>({msgtype:'future',index:i})),userids:['u','u'],sort:4,corpId:'evil',actorId:999});
function command(operation:'create'|'update'|'delete'='create'){const b=body(),welcomeId=operation==='create'?0:27,expectedRevision=operation==='create'?0:3;const wireText=JSON.stringify({version:1,method:operation==='create'?'POST':operation==='update'?'PUT':'DELETE',path:operation==='create'?'/work/welcome':'/work/welcome/27',context:'"'+'a'.repeat(64)+'"',ifMatch:operation==='create'?null:'"3"',body:operation==='delete'?null:JSON.stringify(b)});return {operation,requestId:id,welcomeId,expectedRevision,wireText,...(operation==='delete'?{}:{body:b})};}
function write(c:unknown=command()){return writeWelcome(context,{} as never,scope,c,engine);}
beforeEach(async()=>{scope=await fixtureWelcomeScope('corpA');m.currentCorp='corpA';m.events=[];m.command=null;m.override=null;m.readOverride=null;m.deny=0;m.calls=0;m.sqlError=false;m.barrierAction=()=>{};});
describe('welcome CRUD gateway with synthetic DB and auth, not native SQL',()=>{
 it.each(['create','update','delete'] as const)('submits complete %s through fixed SQL and checks live authority twice',async op=>{const r=await write(command(op));expect(r.authorization).toBe('HOLD');expect(m.events).toEqual(['session','begin','barrier','profile','menu','live:enterprise_wechat.manage','config-lock','config-catalog','config-read','write','live:enterprise_wechat.manage','session','commit']);expect(m.command?.corpId).toBe('corpA');expect(m.command?.actorId).toBe(7);if(op==='delete')expect(m.command?.data).toBeNull();else{const data=m.command?.data as {attachments:unknown[];userids:string[]};expect(data.attachments).toHaveLength(13);expect(data.userids).toEqual(['u','u']);expect(data).not.toHaveProperty('corpId');}});
 it.each(['create','update','delete'] as const)('rejects stale configuration before the %s RPC',async op=>{
  m.currentCorp='stale';
  await expect(write(command(op))).rejects.toThrow('welcome_config_observation_invalid');
  expect(m.events.slice(-4)).toEqual(['config-lock','config-catalog','config-read','rollback']);
  expect(m.command).toBeNull();
 });
 it('evaluates the filter only after live authority and the locked configuration match',async()=>{
  const compile=vi.fn(()=>{expect(m.events.at(-1)).toBe('config-read');throw Error('filter-denied');});
  const submit=()=>writeWelcome(context,{} as never,scope,command(),{compile});
  m.deny=1;
  await expect(submit()).rejects.toThrow('permission');
  m.deny=0;m.currentCorp='changed';
  await expect(submit()).rejects.toThrow('welcome_config_observation_invalid');
  expect(compile).not.toHaveBeenCalled();
  m.currentCorp='corpA';
  await expect(submit()).rejects.toThrow('filter-denied');
  expect(compile).toHaveBeenCalledTimes(1);
  expect(m.events).not.toContain('write');expect(m.events.at(-1)).toBe('rollback');
 });
 it('rejects a detail lookup after the corp changes',async()=>{
  m.currentCorp='stale';
  await expect(readWelcome(context,{} as never,scope,27)).rejects.toThrow('welcome_config_observation_invalid');
  expect(m.events).not.toContain('read');
 });
 it('snapshots all input before waiting for locks',async()=>{const c=command('update');m.barrierAction=()=>{c.welcomeId=99;c.expectedRevision=99;c.body!.content='changed';c.body!.userids.push('late');};await write(c);expect(m.command?.welcomeId).toBe(27);expect(m.command?.expectedRevision).toBe(3);expect(m.command?.data).toMatchObject({content:'hello',userids:['u','u']});});
 it('rejects invalid revisions, mismatched verbs, caller capabilities or accessors before DB',async()=>{let called=false;const getter=Object.defineProperty({...command()},'body',{enumerable:true,get(){called=true;return body();}});for(const c of [{...command('update'),expectedRevision:0},{...command(),welcomeId:1},{...command('delete'),body:body()},{...command(),actorId:1},{...command(),requestId:'bad'},getter])await expect(write(c)).rejects.toThrow();expect(called).toBe(false);expect(m.events).not.toContain('begin');});
 it('does not execute on initial permission failure and rolls back final revocation',async()=>{m.deny=1;await expect(write()).rejects.toThrow('permission');expect(m.events).not.toContain('write');m.events=[];m.calls=0;m.deny=2;await expect(write()).rejects.toThrow('permission');expect(m.events).toContain('write');expect(m.events.at(-1)).toBe('rollback');});
 it('propagates a DB failure without retry or forged success',async()=>{m.sqlError=true;await expect(write()).rejects.toThrow('sql_failed');expect(m.events.filter(x=>x==='write')).toHaveLength(0);expect(m.events.at(-1)).toBe('rollback');});
 it('rejects wrong revision, identity or extra authorization in receipts',async()=>{const expected={version:1,kind:'written',operation:'update',requestId:id,welcomeId:27,revision:4,ownerDigest:'a'.repeat(64),authorization:'HOLD'};for(const patch of [{revision:3},{welcomeId:28},{requestId:'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb'},{authorization:'SEND'},{actorId:7}]){m.override={...expected,...patch};await expect(write(command('update'))).rejects.toThrow('welcome_crud_invalid');expect(m.events.at(-1)).toBe('rollback');}});
 it('returns a historical replay receipt as HOLD, without reading or renewing content authority',async()=>{m.override={version:1,kind:'replayed',operation:'update',requestId:id,welcomeId:27,revision:4,ownerDigest:'a'.repeat(64),authorization:'HOLD'};expect((await write(command('update'))).kind).toBe('replayed');expect(m.events).not.toContain('read');});
 it.each([null,{named:{msgtype:'future',value:1}},'legacy',false])('preserves valid historical attachment JSON %s and null content without silently replacing it',async attachments=>{m.readOverride={version:1,kind:'welcome',welcomeId:27,revision:3,ownerDigest:'a'.repeat(64),data:{type:2,content:null,attachments,userids:['a','z','z'],sort:7},authorization:'HOLD'};const r=await readWelcome(context,{} as never,scope,27);expect(r.data.attachments).toEqual(attachments);expect(r.data.content).toBeNull();});
 it('rejects a non-JSON driver accessor before executing it',async()=>{let called=false;const userids=['u'];Object.defineProperty(userids,'0',{enumerable:true,get(){called=true;return 'u';}});m.readOverride={version:1,kind:'welcome',welcomeId:27,revision:3,ownerDigest:'a'.repeat(64),data:{type:1,content:'saved',attachments:[],userids,sort:7},authorization:'HOLD'};await expect(readWelcome(context,{} as never,scope,27)).rejects.toThrow('welcome_crud_invalid');expect(called).toBe(false);});
 it('reads complete stored source/revision without reapplying current PHP filtering',async()=>{const r=await readWelcome(context,{} as never,scope,27);expect(r.data).toEqual({type:1,content:'saved',attachments:[{msgtype:'unknown',original:12}],userids:['u','u'],sort:7});expect(r.revision).toBe(3);expect(m.events.filter(x=>x.startsWith('live:'))).toEqual(['live:enterprise_wechat.view','live:enterprise_wechat.view']);});
});
