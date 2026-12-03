import {observeWelcomeAssembly} from '../../src/services/work/WelcomeTrustedAssembly';

export function fixtureWelcomeScope(corpId:string) {
 const raw = {
  wechat_work_corpid: {exists:true,value:corpId},
  param_filter_data: {exists:false,value:''},
  param_filter_type: {exists:false,value:''},
 };
 return observeWelcomeAssembly({systemConfigDao:{getValuesWithPresence:async()=>raw}} as never);
}

export function fixtureWelcomeLock(sql:string, corpId:string, events?:string[]) {
 if (sql === 'LOCK TABLE ONLY public.system_config IN SHARE MODE NOWAIT') {
  events?.push('config-lock');
  return [];
 }
 if (sql.includes("current_setting('transaction_isolation')")) {
  events?.push('config-catalog');
  return [{safe:true}];
 }
 if (sql.includes('FROM ONLY public.system_config')) {
  events?.push('config-read');
  return [{name:'wechat_work_corpid',store:0,value:corpId}];
 }
}
