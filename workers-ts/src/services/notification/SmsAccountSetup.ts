import { readOnePassEnvelope } from '@/services/waybill/OnePassUsage';
import { ApiException, HttpApiException } from '@/utils/errors';
import { readLegacySmsCatalog } from './LegacySmsCatalog';
import { readOnePassSms } from './OnePassSmsDirectory';
import { binding, changed, type ConnectionEnv } from './SmsConnection';

export type PublicTemplate = { id:number; templateid:string; title:string; content:string; type:string; status:number; is_have:number };
const failed = () => new ApiException('无法核实短信公共模板',502);

// The legacy login also enrolled public templates. Read a stable, complete
// selection before allowing an operator to approve any individual adoption.
export async function smsSetupCatalog(env:ConnectionEnv, authorize:()=>Promise<void>) {
  const {hasModern,hasLegacy} = binding(env);
  if (hasModern) {
    const login = await readOnePassSms(env,{kind:'login'},authorize);
    if (!('is_login' in login) || !login.is_login) throw failed();
    await authorize();
  }
  const rows:PublicTemplate[] = [];
  if (!hasLegacy) return rows;
  const ids = new Set<number>(), codes = new Set<string>();
  let count:number|undefined;
  for (let page=1; ;page++) {
    const part = await readLegacySmsCatalog(env,{kind:'publicTemplates',page,limit:100,owned:''});
    await authorize();
    if (part.count>1000 || (count!==undefined && count!==part.count)) throw failed();
    count = part.count;
    for (const item of part.data) {
      if (typeof item.templateid !== 'string' || ids.has(item.id) || codes.has(item.templateid)) throw failed();
      ids.add(item.id);
      codes.add(item.templateid);
      rows.push(item);
    }
    if (rows.length===count) return rows.sort((a,b)=>a.id-b.id);
    if (!part.data.length || rows.length>count) throw failed();
  }
}

export function confirmTemplates(rows:PublicTemplate[], selected:number[]) {
  const targets = new Set(selected);
  if (targets.size!==selected.length || rows.some(item=>item.is_have===0 && !targets.has(item.id)) ||
    rows.filter(item=>targets.has(item.id)).length!==targets.size) throw changed();
  // Exclude ownership transitions only for the exact IDs already approved.
  // Changes to wording, status, identity, or any other membership invalidate the plan.
  return rows.map(row=>targets.has(row.id) ? {...row,is_have:0} : row);
}

export async function usePublicTemplate(env:ConnectionEnv, item:PublicTemplate) {
  const {account} = binding(env);
  if (!env.CRMEB_LEGACY_SMS_WIRE_TOKEN || item.is_have!==0 || item.status!==1)
    throw new HttpApiException('模板不可领取，请核对账号与状态',409,409);
  const body = new FormData();
  body.set('account',account);
  body.set('token',env.CRMEB_LEGACY_SMS_WIRE_TOKEN);
  body.set('id',String(item.id));
  body.set('tempId',item.templateid);
  const abort = new AbortController(), timer = setTimeout(()=>abort.abort(),8000);
  try {
    const response = await fetch('https://sms.crmeb.net/api/sms/use',{
      method:'POST',body,cache:'no-store',redirect:'manual',signal:abort.signal,
    });
    const result = await readOnePassEnvelope(response,16384);
    const payload = result.data, parts = [result];
    if (payload!=null && payload!==true && !(Array.isArray(payload) && !payload.length)) {
      if (typeof payload!=='object' || Array.isArray(payload)) throw failed();
      parts.push(payload as Record<string,unknown>);
    }
    for (const obj of parts) {
      if (('account' in obj && obj.account!==account) || ('sms_account' in obj && obj.sms_account!==account) ||
        ('id' in obj && String(obj.id)!==String(item.id)) || ('tempId' in obj && obj.tempId!==item.templateid) ||
        ('templateid' in obj && obj.templateid!==item.templateid) || ('success' in obj && obj.success!==true) ||
        'error' in obj || abort.signal.aborted) throw failed();
    }
  } catch { throw new ApiException('未核实模板领取结果，请核对原请求',502); }
  finally {clearTimeout(timer);}
}
