import request, { getData } from '@/utils/request';
import { getToken } from '@/utils/auth';

export type Rule = { field:string; title:string; legacy:boolean; marks:string[]; value:0|1|null; can_enable:boolean };
export type ReminderForm = { action:string; method:string; revision:string; rules:Rule[] };
export type ReminderEdit = { revision:string; key:string; updates:Record<string,0|1> };
type Saved = { request_id:string; revision:string; committed:true; replayed:boolean; cache_status:'pending'|'cleared' };

function options(owner: string, signal: AbortSignal, edit?: ReminderEdit) {
  return { signal, headers:{'Cache-Control':'no-store',...(edit && {
    'Content-Type':'application/json','Idempotency-Key':edit.key,'If-Match':'"'+edit.revision+'"',
    'X-Admin-Confirmed':'sms-reminders-save' })},
    transformRequest:[(_:unknown, headers:Record<string,unknown>) => {
      if (signal.aborted || !owner || owner !== getToken() || headers['Authori-zation'] !== 'Bearer '+owner)
        throw Error('登录已变化');
      return JSON.stringify(edit?.updates);
    }] };
}
export async function reminderForm(owner:string,signal:AbortSignal) {
  const form = await getData<ReminderForm>(request.get('/serve/sms_config/edit_basics',options(owner,signal)));
  if (signal.aborted || owner!==getToken() || !form || form.action!=='serve/sms_config/save_basics' ||
      form.method!=='POST' || !/^[a-f0-9]{64}$/u.test(form.revision) || !Array.isArray(form.rules) ||
      !form.rules.length || form.rules.length>9 || new Set(form.rules.map(r=>r.field)).size!==form.rules.length ||
      form.rules.some(r=>!(/^[a-z_]+_switch$/u.test(r.field)) || ![0,1,null].includes(r.value) ||
        !Array.isArray(r.marks) || typeof r.can_enable!=='boolean' || typeof r.title!=='string')) throw Error('提醒表单无效');
  return form;
}
export async function saveReminders(owner:string,signal:AbortSignal,edit:ReminderEdit) {
  const saved = await getData<Saved>(request.post('/serve/sms_config/save_basics',undefined,options(owner,signal,edit)));
  if (signal.aborted || owner!==getToken() || !saved || saved.request_id!==edit.key || saved.committed!==true ||
      !/^[a-f0-9]{64}$/u.test(saved.revision) || !['pending','cleared'].includes(saved.cache_status))
    throw Error('无法确认短信提醒保存结果');
  return saved;
}
