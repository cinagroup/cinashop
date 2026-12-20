import { createHmac, timingSafeEqual } from 'node:crypto';
import bcrypt from 'bcryptjs';
import { and, eq, getTableColumns, or, sql } from 'drizzle-orm';
import type { Env } from '@/env';
import { withTx, type Container, type DbClient } from '@/lib/di';
import { ADMIN_LOGIN_POLICY } from '@/middleware/admin-login-security';
import { smsRecord, systemAdmin as admin } from '@/models/schema';
import { adminPuzzle } from '@/services/auth/LoginPuzzle';
import { secureSixDigitCode, sendAliyunTemplateSms } from '@/services/message/SmsVerificationService';
import { getRedis } from '@/utils/cache';
import { ValidateException } from '@/utils/errors';
import { recordLegacyMutation } from './AdminLegacyMutationLog';
import { adminLoginSmsRequired } from './AdminLoginSms';
import { auditIp, reserveAdminSms } from './AdminSmsBudget';

export type PhoneAction='login'|'reset';
type Binding=[number,string,string,PhoneAction|'both'];
type Proof={tag:string;expires:number};
const denied=()=>new ValidateException('短信验证失败或已失效，请重新申请');
const now=()=>Math.floor(Date.now()/1000);
const safePhone=/^1[3-9]\d{9}$/;

// Imported phone numbers alone are never proof of enrollment. Each binding is
// issued out of band for exactly one identity and purpose, independent of roles.
function bindings(env:Env & {ADMIN_PHONE_ACCESS?:string}):Binding[] {
  const raw=env.ADMIN_PHONE_ACCESS;
  if(!raw || raw==='off' || adminLoginSmsRequired(env) || !adminPuzzle.enabled(env) ||
    !env.APP_KEY?.trim() || !env.UPSTASH_REDIS_URL || !env.UPSTASH_REDIS_TOKEN ||
    !env.ALIYUN_SMS_ACCESS_KEY_ID || !env.ALIYUN_SMS_ACCESS_KEY_SECRET || !env.ALIYUN_SMS_SIGN_NAME ||
    !env.ALIYUN_SMS_VERIFICATION_TEMPLATE_CODE?.trim() || env.ALIYUN_SMS_VERIFICATION_TEMPLATE_CODE.length>50) return [];
  let list:unknown;
  try { list=JSON.parse(raw); } catch { return []; }
  if(!Array.isArray(list) || !list.length || list.some(row=>!Array.isArray(row) || row.length!==4 ||
      !Number.isSafeInteger(row[0]) || row[0]<1 || row[0]>2147483647 || typeof row[1]!=='string' ||
      !row[1].trim() || row[1].length>64 || typeof row[2]!=='string' || !safePhone.test(row[2]) ||
      !['login','reset','both'].includes(row[3])) ||
    [0,1,2].some(i=>new Set(list.map(row=>row[i])).size!==list.length)) return [];
  return list;
}

export function enabledPhoneActions(env:Env) {
  const list=bindings(env);
  return (['login','reset'] as const).filter(k=>list.some(row=>row[3]===k || row[3]==='both'));
}

export function validateResetPassword(value:string,confirmation:string) {
  if(value!==confirmation || [...value].length<ADMIN_LOGIN_POLICY.newPasswordMinLength ||
    new TextEncoder().encode(value).length>72 || !value.trim() || /[\p{Cc}\p{Cs}]/u.test(value))
    throw new ValidateException('新密码须至少12字符、最多72字节，且两次一致');
}

export class AdminPhoneAccess {
  private readonly ip:string;
  private readonly agent:string;
  constructor(private container:Container,private env:Env,request:Request,private action:PhoneAction,
    private phone:string,private key:string) {
    if(!safePhone.test(phone) || !enabledPhoneActions(env).includes(action) ||
      !/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/.test(key)) throw denied();
    this.ip=request.headers.get('CF-Connecting-IP') || 'unknown';
    this.agent=request.headers.get('user-agent') ?? '';
  }

  private digest(...values:unknown[]) {
    return createHmac('sha256',this.env.APP_KEY).update(JSON.stringify(['admin-phone:v1',this.action,
      this.key,this.phone,this.ip,this.agent,adminPuzzle.mode(this.env),...values])).digest('hex');
  }
  private cacheKey() { return 'admin-phone:'+this.digest('lookup'); }

  private async identity(db:DbClient) {
    const binding=bindings(this.env).find(row=>row[2]===this.phone && (row[3]===this.action || row[3]==='both'));
    if(!binding) throw denied();
    const [id,account]=binding;
    const rows=await db.select({...getTableColumns(admin),version:sql<string>`xmin::text`}).from(admin)
      .where(and(eq(admin.isDel,0),eq(admin.adminType,1),or(eq(admin.phone,this.phone),eq(admin.account,account))))
      .limit(2);
    const row=rows[0];
    if(rows.length!==1 || row.id!==id || row.phone!==this.phone || row.account!==account || row.status!==1 ||
      row.relationId!==0 || row.divisionId!==0 || !row.pwd) throw denied();
    return row;
  }

  // Run after the same generic acceptance response for every well-formed
  // number. Never wait on a provider while holding a database lock.
  async deliver() {
    const ip=await auditIp(this.ip), templateCode=this.env.ALIYUN_SMS_VERIFICATION_TEMPLATE_CODE!.trim();
    const {id,live}=await withTx(this.container,async tx=>{
      const who=await this.identity(tx);
      const time=await reserveAdminSms(tx,this.phone,ip,async()=>{
        await tx.select({id:admin.id}).from(admin).where(eq(admin.id,who.id)).for('share');
        if((await this.identity(tx)).version!==who.version) throw denied();
      });
      const [record]=await tx.insert(smsRecord).values({uid:'admin:'+who.id,phone:this.phone,addIp:ip,addTime:time,
        content:'admin_phone_'+this.action+' (redacted)',template:templateCode,resultcode:134})
        .returning({id:smsRecord.id});
      return {id:record.id,live:who};
    });
    const code=secureSixDigitCode(),expires=now()+300;
    const mark=async(resultcode:number)=>{
      const [saved]=await this.container.db.update(smsRecord).set({resultcode})
        .where(and(eq(smsRecord.id,id),eq(smsRecord.resultcode,134))).returning({result:smsRecord.resultcode});
      if(saved?.result!==resultcode) throw denied();
    };
    try {
      await sendAliyunTemplateSms(this.env,{phone:this.phone,templateCode,templateParams:{code},
        outId:'admin-phone-'+this.action+'-'+id});
    } catch { await mark(130);return; }
    await mark(100);
    const ex=expires-now();
    if(ex<=0 || (await this.identity(this.container.db)).version!==live.version) throw denied();
    const tag=this.digest('code',live,expires,code);
    if(await getRedis(this.env)?.set(this.cacheKey(),{expires,tag},{nx:true,ex})!=='OK') throw denied();
  }

  async confirm(code:string,password?:{new_pwd:string;conf_pwd:string}) {
    if((this.action==='reset')!==!!password) throw denied();
    if(password) validateResetPassword(password.new_pwd,password.conf_pwd);
    const proof=await getRedis(this.env)?.getdel<Proof>(this.cacheKey()).catch(()=>null);
    if(!proof || !Number.isSafeInteger(proof.expires) || proof.expires<=now() ||
      typeof proof.tag!=='string' || !/^[0-9a-f]{64}$/.test(proof.tag) || !/^\d{6}$/.test(code)) throw denied();
    const check=async(db:DbClient)=>{
      const row=await this.identity(db);
      const bytes=new TextEncoder();
      if(proof.expires<=now() || !timingSafeEqual(bytes.encode(proof.tag),
        bytes.encode(this.digest('code',row,proof.expires,code)))) throw denied();
      return row;
    };
    const before=await check(this.container.db);
    // Do the expensive work before taking the identity lock. Recheck the
    // consumed challenge against the locked version before either write.
    if(password && await bcrypt.compare(password.new_pwd,before.pwd)) throw new ValidateException('请设置不同的新密码');
    const pwd=password?await bcrypt.hash(password.new_pwd,ADMIN_LOGIN_POLICY.bcryptCost):undefined;
    return withTx(this.container,async tx=>{
      await tx.execute(sql`lock table ${admin} in share row exclusive mode nowait`);
      const current=await check(tx);
      const changes=pwd?{pwd}:{lastTime:now(),loginCount:current.loginCount+1};
      const [saved]=await tx.update(admin).set(changes).where(eq(admin.id,current.id)).returning({version:sql<string>`xmin::text`});
      await recordLegacyMutation(tx,{adminId:current.id,method:'POST',type:'admin_phone',page:'管理员短信验证',
        path:pwd?'/adminapi/reset_pwd':'/adminapi/mobile_login',action:pwd?'password_reset':'mobile_login'});
      const result=await this.identity(tx);
      const expected={...current,...changes,version:saved?.version};
      if(proof.expires<=now() || !saved || Object.entries(result).some(([k,v])=>v!==expected[k as keyof typeof expected]))
        throw denied();
      return result;
    });
  }
}
