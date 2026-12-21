import type { Env } from '@/env';
import { parseLevelActivationJson } from '@/services/admin/AdminLevelActivationInput';
import { ApiException, ServiceUnavailableException } from '@/utils/errors';

const root = 'https://sms.crmeb.net/api/v2/';
const failure = () => new ApiException('无法核对寄件服务状态', 502);
const record = (value: unknown): value is Record<string, unknown> =>
  !!value && typeof value === 'object' && !Array.isArray(value);

// Use a fresh application session for the review and its one possible write.
// Do not follow redirects, retain tokens, expose provider messages or retry.
async function exchange(path: 'user/login' | 'shipment/index' | 'shipment/cancel_order',
  token: string, fields: Record<string,string>) {
  const controller = new AbortController(), timer = setTimeout(() => controller.abort(), 8000);
  try {
    const url = new URL(path, root), form = new FormData();
    for (const [key,value] of Object.entries(fields)) form.set(key,value);
    const get = path === 'shipment/index';
    if (get) url.search = new URLSearchParams(fields).toString();
    const response = await fetch(url, {
      method:get ? 'GET' : 'POST', redirect:'manual', signal:controller.signal,
      headers:token ? { Authorization:'Bearer-' + token } : {}, body:get ? undefined : form,
    });
    const cap = get ? 1024*1024 : 32768;
    if (!response.ok || response.redirected || !response.body || Number(response.headers.get('content-length')) > cap) {
      void response.body?.cancel().catch(() => undefined);
      throw failure();
    }
    const reader = response.body.getReader(), decoder = new TextDecoder('utf8',{fatal:true,ignoreBOM:false});
    let size = 0, text = '';
    try {
      for (;;) {
        const chunk = await reader.read();
        if (chunk.done) break;
        size += chunk.value.length;
        if (size > cap) throw failure();
        text += decoder.decode(chunk.value,{stream:true});
      }
    } catch {
      void reader.cancel().catch(() => undefined);
      throw failure();
    } finally { reader.releaseLock(); }
    const envelope = parseLevelActivationJson(text + decoder.decode());
    if (!record(envelope) || (envelope.status!==200 && !(path==='shipment/cancel_order' && envelope.status===400)))
      throw failure();
    return envelope;
  } catch { throw failure(); }
  finally { clearTimeout(timer); }
}

export type ShipmentReference = { task:string; external:number; tracking:string };
export async function openShipmentCancellation(env:Env) {
  const access_key = env.CRMEB_ONEPASS_ACCESS_KEY, secret_key = env.CRMEB_ONEPASS_SECRET_KEY;
  if (!access_key || !secret_key || [access_key,secret_key].some(s=>s.length>512 || /\s/u.test(s)))
    throw new ServiceUnavailableException('商家寄件未配置');
  const {data} = await exchange('user/login','',{access_key,secret_key});
  if (!record(data) || typeof data.access_token !== 'string' || !/^[\x21-\x7e]{1,2000}$/u.test(data.access_token)) throw failure();
  const token = data.access_token;
  return {
    async lookup({task,external,tracking}:ShipmentReference) {
      // A task can be reassigned. A single matching tracking number does
      // not authorize cancelling another provider order or an earlier task.
      const {data} = await exchange('shipment/index',token,{kuaidi_num:tracking,page:'1',limit:'100'});
      if (!record(data) || !Array.isArray(data.list) || data.count !== data.list.length || data.count > 100) throw failure();
      const matches = data.list.filter(row=>{
        if (!record(row) || typeof row.task_id!=='string' || !Number.isSafeInteger(row.order_id)) throw failure();
        return row.task_id===task || row.order_id===external || (tracking && row.kuaidi_num===tracking);
      });
      const row = matches[0];
      if (matches.length!==1 || row.task_id!==task || row.order_id!==external || row.kuaidi_num!==tracking ||
        !Number.isSafeInteger(row.status) || typeof row.amount!=='string' ||
        !/^(0|[1-9]\d{0,9})(\.\d{1,2})?$/u.test(row.amount)) throw failure();
      return { status:row.status as number, amount:row.amount as string };
    },
    async cancel({task,external}:ShipmentReference, reason:string) {
      const reply=await exchange('shipment/cancel_order',token,{task_id:task,order_id:String(external),cancel_msg:reason});
      return reply.status===200 ? 'accepted' as const : 'rejected' as const;
    },
  };
}
