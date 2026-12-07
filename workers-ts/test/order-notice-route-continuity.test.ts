import {projectSpendingRecordsEntryRoutes} from './helpers/spendingRecordsEntryRouteBinding';
import {projectLegalContentEntryRoutes} from './helpers/legalContentEntryRouteBinding';
import {projectAgreementIndexEntryRoutes} from './helpers/agreementIndexEntryRouteBinding';
import {projectAgentExplanationEntryRoutes} from './helpers/agentExplanationEntryRouteBinding';
import {projectMemberClauseEntryRoutes} from './helpers/memberClauseEntryRouteBinding';
import {projectGrowthEntryRoutes} from './helpers/growthEntryRouteBinding';
import {projectWalletBillRoutes} from './helpers/walletBillRouteBinding';
import {createHash} from 'node:crypto';
import {existsSync,readFileSync} from 'node:fs';
import {resolve} from 'node:path';
import {describe,expect,it} from 'vitest';
import {REGISTERED_PAGE_ROUTES as clientRoutes,LEGACY_ROUTE_RULES as clientRules,resolveRegisteredPageRoute as clientResolve} from '../../view/uniapp-ts/src/config/navigation';
import {REGISTERED_PAGE_ROUTES as serverRoutes,LEGACY_ROUTE_RULES as serverRules,resolveRegisteredPageRoute as serverResolve} from '../src/services/content/FabRouteRegistry';
import {fabLink} from '../src/services/admin/AdminFabSettingsInput';
import {projectOrderNoticeRoutes,projectOrderNoticeRules,projectD292OrderNoticeHistoricalDestination} from './helpers/orderNoticeRouteBinding';
const root=resolve(import.meta.dirname,'../..'),page='/pages/goods/order_details/index',modern='/pages/order/detail';
const sha=(v:unknown)=>createHash('sha256').update(JSON.stringify(v)).digest('hex');
describe('actual distinct old order notice identity and exact paired routes',()=>{
 it('registers one exact old notice page before canonical detail and retains all163 prior ordered physical pages and both actual registries',()=>{
  const manifest=JSON.parse(readFileSync(resolve(root,'view/uniapp-ts/src/pages.json'),'utf8'));
  const routes=manifest.pages.map((r:{path:string})=>'/'+r.path);
  expect(routes).toHaveLength(174);expect(sha(routes.filter((r:string)=>r!=='/pages/users/user_sgin_list/index'))).toBe('a9ad924a15e7eeec157776e059d805113242764085b03e8ad5b10dd1512d0596');expect(routes[routes.indexOf('/pages/users/user_sgin_list/index')+1]).toBe('/pages/user/signRecords');expect(sha(routes.filter((r:string)=>r!=='/pages/users/user_integral_detail/index'&&r!=='/pages/users/user_sgin_list/index'))).toBe('2ed1ca39a5abc1c3ebaa22bdd5a74aa78747545b044a2215af1fae0f6b953ea9');expect(routes[routes.indexOf('/pages/users/user_integral_detail/index')+1]).toBe('/pages/user/integralLogs');expect(sha(routes.filter((r:string)=>r!=='/pages/annex/vip_paid_rights/index'&&r!=='/pages/users/user_integral_detail/index'&&r!=='/pages/users/user_sgin_list/index'))).toBe('b6a59e92ce1088a04dc812cea3d641087169bee64d957624a043dd2e93793a95');expect(routes[routes.indexOf('/pages/annex/vip_paid_rights/index')+1]).toBe('/pages/user/vipRights');expect(sha(routes.filter((p:string)=>p!=='/pages/annex/record_list/index'&&p!=='/pages/annex/vip_paid_rights/index'&&p!=='/pages/users/user_integral_detail/index'&&p!=='/pages/users/user_sgin_list/index'))).toBe('1e02fdcac61d29be2d32f7b7818c42ea3e72185bac900c1de5d0742dcc3277d8');expect(sha(routes.filter((p:string)=>p!=='/pages/users/privacy/index'&&p!=='/pages/annex/record_list/index'&&p!=='/pages/annex/vip_paid_rights/index'&&p!=='/pages/users/user_integral_detail/index'&&p!=='/pages/users/user_sgin_list/index'))).toBe('1bde66b4bb9a3da9fd3fc975b66cdc62ef208ad7db4607cf868b79eb7e5a46b2');expect(sha(routes.filter((p:string)=>p!=='/pages/users/user_agreement_list/index'&&p!=='/pages/users/privacy/index'&&p!=='/pages/annex/record_list/index'&&p!=='/pages/annex/vip_paid_rights/index'&&p!=='/pages/users/user_integral_detail/index'&&p!=='/pages/users/user_sgin_list/index'))).toBe('61e8c701e6b6ce5949b84209d4db2d655b41dea04ee9f1dfb71af6825d537497');expect(sha(routes.filter((p:string)=>p!=='/pages/users/user_distribution_info/index'&&p!=='/pages/users/user_agreement_list/index'&&p!=='/pages/users/privacy/index'&&p!=='/pages/annex/record_list/index'&&p!=='/pages/annex/vip_paid_rights/index'&&p!=='/pages/users/user_integral_detail/index'&&p!=='/pages/users/user_sgin_list/index'))).toBe('8f3d249e6f963d4b45619248d53711541eb297e97e177804e386d108be1d0306');expect(sha(routes.filter((p:string)=>p!=='/pages/annex/vip_clause/index'&&p!=='/pages/users/user_distribution_info/index'&&p!=='/pages/users/user_agreement_list/index'&&p!=='/pages/users/privacy/index'&&p!=='/pages/annex/record_list/index'&&p!=='/pages/annex/vip_paid_rights/index'&&p!=='/pages/users/user_integral_detail/index'&&p!=='/pages/users/user_sgin_list/index'))).toBe('159acf87633bbd58fac68d3ae6dd03ea7e33a8c48190d96fd25d4ad9178039af');expect(sha(routes.filter((p:string)=>p!=='/pages/users/user_vip_areer/index'&&p!=='/pages/annex/vip_clause/index'&&p!=='/pages/users/user_distribution_info/index'&&p!=='/pages/users/user_agreement_list/index'&&p!=='/pages/users/privacy/index'&&p!=='/pages/annex/record_list/index'&&p!=='/pages/annex/vip_paid_rights/index'&&p!=='/pages/users/user_integral_detail/index'&&p!=='/pages/users/user_sgin_list/index'))).toBe('38537f16975c306c9e0ce71b68f97b7c6bc74fedd710f44996f9ff95e39a7ac3');expect(new Set(routes).size).toBe(174);expect(routes[routes.indexOf(page)+1]).toBe(modern);
  expect(sha(routes.filter((p:string)=>p!=='/pages/users/user_bill/index'&&p!=='/pages/users/user_vip_areer/index'&&p!=='/pages/annex/vip_clause/index'&&p!=='/pages/users/user_distribution_info/index'&&p!=='/pages/users/user_agreement_list/index'&&p!=='/pages/users/privacy/index'&&p!=='/pages/annex/record_list/index'&&p!=='/pages/annex/vip_paid_rights/index'&&p!=='/pages/users/user_integral_detail/index'&&p!=='/pages/users/user_sgin_list/index'))).toBe('a5c821886e97d0b76d57eeaf98c63d789102fc6153795b85a1c1ff41567dcd71');
  expect(sha(routes.filter((p:string)=>p!==page&&p!=='/pages/users/user_bill/index'&&p!=='/pages/users/user_vip_areer/index'&&p!=='/pages/annex/vip_clause/index'&&p!=='/pages/users/user_distribution_info/index'&&p!=='/pages/users/user_agreement_list/index'&&p!=='/pages/users/privacy/index'&&p!=='/pages/annex/record_list/index'&&p!=='/pages/annex/vip_paid_rights/index'&&p!=='/pages/users/user_integral_detail/index'&&p!=='/pages/users/user_sgin_list/index'))).toBe('0dc885d1029ff537b280d88ccea5ba4fe5bf26351688549e35b1c5f56c6f712b');
  expect(manifest.pages.filter((v:{path:string})=>v.path===page.slice(1))).toEqual([{path:page.slice(1),style:{navigationBarTitleText:'订单通知'}}]);
  expect(existsSync(resolve(root,'view/uniapp-ts/src'+page+'.vue'))).toBe(true);
  expect([...clientRoutes]).toEqual([...serverRoutes]);expect([...clientRoutes].sort()).toEqual([...routes].sort());expect(clientRules).toEqual(serverRules);
  expect(projectSpendingRecordsEntryRoutes(clientRoutes).size).toBe(170);expect(projectLegalContentEntryRoutes(clientRoutes).size).toBe(169);expect(projectAgreementIndexEntryRoutes(clientRoutes).size).toBe(168);expect(projectAgentExplanationEntryRoutes(clientRoutes).size).toBe(167);expect(projectMemberClauseEntryRoutes(clientRoutes).size).toBe(166);expect(projectGrowthEntryRoutes(clientRoutes).size).toBe(165);expect(projectWalletBillRoutes(clientRoutes).size).toBe(164);expect(projectOrderNoticeRoutes(clientRoutes).size).toBe(163);expect(projectOrderNoticeRoutes(serverRoutes)).toEqual(projectOrderNoticeRoutes(clientRoutes));
  expect(projectOrderNoticeRules(clientRules)[page]).toEqual({target:modern,coverage:'candidate_covered',queryAliases:{order_id:'orderId'}});
 });
 it('retains the literal old business reference for current owner resolution and does not directly open an ordinary or membership order receipt',()=>{
  expect(clientRules[page]).toEqual({target:page,coverage:'partial_replacement'});
  for(const ref of ['notice_1','ABC-1','001','hy_membership18','Z'.repeat(32)]){
   const q='order_id='+ref,target=page+'?'+q;
   expect(clientResolve(page,q)).toBe(target);expect(serverResolve(page,q)).toBe(target);
   expect(fabLink(target)).toMatchObject({target,kind:'page',partial:true});
  }
  for(const resolver of [clientResolve,serverResolve]){
   expect(resolver(modern,'orderId=notice_1')).toBe(modern+'?orderId=notice_1');
   expect(resolver('/pages/user/spendingRecords')).toBe('/pages/user/spendingRecords');
   expect(resolver('/pages/goods/order_after_details/index','order_id=refund_1&isReturen=1')).toBe('/pages/goods/order_after_details/index?order_id=refund_1&isReturen=1');
  }
  expect(projectD292OrderNoticeHistoricalDestination(clientRules,'order_id=abc&from=share')).toBe(modern+'?orderId=abc&from=share');
 });
 it('rejects unregistered query shapes, encodings, duplication, mixed identity and excessive literal length in both actual registries',()=>{
  for(const q of ['', 'order_id=', 'orderId=1','order_id=%31','order_id=1&id=1','order_id=1&uid=7','order_id=1&from=share','order_id=1&order_id=2','order_id=1\n','order_id='+ 'x'.repeat(33),'order_id=a.b','order_id=a+b','order_id=a/b']){
   expect(clientResolve(page,q),q).toBe('');expect(serverResolve(page,q),q).toBe('');expect(()=>fabLink(page+(q?'?'+q:''))).toThrow();
  }
 });
 it('historical projection rejects complete predecessor, changed, missing, reordered and unknown input images',()=>{
  const prior=projectOrderNoticeRoutes(clientRoutes),rules=projectOrderNoticeRules(clientRules);
  expect(prior.has(page)).toBe(false);expect(prior.has(modern)).toBe(true);expect(rules[page]?.target).toBe(modern);
  for(const invalid of [prior,new Set([...clientRoutes,'/pages/unknown']),new Set([...clientRoutes].filter(p=>p!==modern))])expect(()=>projectOrderNoticeRoutes(invalid)).toThrow('complete current registered routes differ');
  for(const invalid of [rules,{...clientRules,[page]:{target:page,coverage:'candidate_covered'}},Object.fromEntries(Object.entries(clientRules).reverse())])expect(()=>projectOrderNoticeRules(invalid)).toThrow('complete current route aliases differ');
 });
});
