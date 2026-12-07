import {projectSpendingRecordsEntryRoutes} from './helpers/spendingRecordsEntryRouteBinding';
import {projectLegalContentEntryRoutes} from './helpers/legalContentEntryRouteBinding';
import {projectAgreementIndexEntryRoutes} from './helpers/agreementIndexEntryRouteBinding';
import {projectAgentExplanationEntryRoutes} from './helpers/agentExplanationEntryRouteBinding';
import {projectMemberClauseEntryRoutes} from './helpers/memberClauseEntryRouteBinding';
import {projectGrowthEntryRoutes} from './helpers/growthEntryRouteBinding';
import {projectWalletBillRoutes} from './helpers/walletBillRouteBinding';
import {projectOrderNoticeRoutes} from './helpers/orderNoticeRouteBinding';
import {createHash} from 'node:crypto';
import {existsSync,readFileSync} from 'node:fs';
import {resolve} from 'node:path';
import {describe,expect,it} from 'vitest';
import {REGISTERED_PAGE_ROUTES as clientRoutes,LEGACY_ROUTE_RULES as clientRules,resolveRegisteredPageRoute as clientResolve} from '../../view/uniapp-ts/src/config/navigation';
import {REGISTERED_PAGE_ROUTES as serverRoutes,LEGACY_ROUTE_RULES as serverRules,resolveRegisteredPageRoute as serverResolve} from '../src/services/content/FabRouteRegistry';
import {fabLink} from '../src/services/admin/AdminFabSettingsInput';
import {projectRefundReferenceRoutes,projectRefundReferenceRules} from './helpers/refundReferenceRouteBinding';
const root=resolve(import.meta.dirname,'../..'),page='/pages/goods/order_after_details/index',modern='/pages/order/refundDetail';
const sha=(v:unknown)=>createHash('sha256').update(JSON.stringify(v)).digest('hex');
describe('actual legacy refund notice reference route and strict paired aliases',()=>{
  it('registers one precise old notification page before existing modern refund detail, retains all162 ordered predecessors and exact mirrored registries',()=>{
    const manifest=JSON.parse(readFileSync(resolve(root,'view/uniapp-ts/src/pages.json'),'utf8'));
    const routes=manifest.pages.map((r:{path:string})=>'/'+r.path);
    expect(routes).toHaveLength(174);expect(sha(routes.filter((r:string)=>r!=='/pages/users/user_sgin_list/index'))).toBe('a9ad924a15e7eeec157776e059d805113242764085b03e8ad5b10dd1512d0596');expect(routes[routes.indexOf('/pages/users/user_sgin_list/index')+1]).toBe('/pages/user/signRecords');expect(sha(routes.filter((r:string)=>r!=='/pages/users/user_integral_detail/index'&&r!=='/pages/users/user_sgin_list/index'))).toBe('2ed1ca39a5abc1c3ebaa22bdd5a74aa78747545b044a2215af1fae0f6b953ea9');expect(routes[routes.indexOf('/pages/users/user_integral_detail/index')+1]).toBe('/pages/user/integralLogs');expect(sha(routes.filter((r:string)=>r!=='/pages/annex/vip_paid_rights/index'&&r!=='/pages/users/user_integral_detail/index'&&r!=='/pages/users/user_sgin_list/index'))).toBe('b6a59e92ce1088a04dc812cea3d641087169bee64d957624a043dd2e93793a95');expect(routes[routes.indexOf('/pages/annex/vip_paid_rights/index')+1]).toBe('/pages/user/vipRights');expect(sha(routes.filter((p:string)=>p!=='/pages/annex/record_list/index'&&p!=='/pages/annex/vip_paid_rights/index'&&p!=='/pages/users/user_integral_detail/index'&&p!=='/pages/users/user_sgin_list/index'))).toBe('1e02fdcac61d29be2d32f7b7818c42ea3e72185bac900c1de5d0742dcc3277d8');expect(sha(routes.filter((p:string)=>p!=='/pages/users/privacy/index'&&p!=='/pages/annex/record_list/index'&&p!=='/pages/annex/vip_paid_rights/index'&&p!=='/pages/users/user_integral_detail/index'&&p!=='/pages/users/user_sgin_list/index'))).toBe('1bde66b4bb9a3da9fd3fc975b66cdc62ef208ad7db4607cf868b79eb7e5a46b2');expect(sha(routes.filter((p:string)=>p!=='/pages/users/user_agreement_list/index'&&p!=='/pages/users/privacy/index'&&p!=='/pages/annex/record_list/index'&&p!=='/pages/annex/vip_paid_rights/index'&&p!=='/pages/users/user_integral_detail/index'&&p!=='/pages/users/user_sgin_list/index'))).toBe('61e8c701e6b6ce5949b84209d4db2d655b41dea04ee9f1dfb71af6825d537497');expect(sha(routes.filter((p:string)=>p!=='/pages/users/user_distribution_info/index'&&p!=='/pages/users/user_agreement_list/index'&&p!=='/pages/users/privacy/index'&&p!=='/pages/annex/record_list/index'&&p!=='/pages/annex/vip_paid_rights/index'&&p!=='/pages/users/user_integral_detail/index'&&p!=='/pages/users/user_sgin_list/index'))).toBe('8f3d249e6f963d4b45619248d53711541eb297e97e177804e386d108be1d0306');expect(sha(routes.filter((p:string)=>p!=='/pages/annex/vip_clause/index'&&p!=='/pages/users/user_distribution_info/index'&&p!=='/pages/users/user_agreement_list/index'&&p!=='/pages/users/privacy/index'&&p!=='/pages/annex/record_list/index'&&p!=='/pages/annex/vip_paid_rights/index'&&p!=='/pages/users/user_integral_detail/index'&&p!=='/pages/users/user_sgin_list/index'))).toBe('159acf87633bbd58fac68d3ae6dd03ea7e33a8c48190d96fd25d4ad9178039af');expect(sha(routes.filter((p:string)=>p!=='/pages/users/user_vip_areer/index'&&p!=='/pages/annex/vip_clause/index'&&p!=='/pages/users/user_distribution_info/index'&&p!=='/pages/users/user_agreement_list/index'&&p!=='/pages/users/privacy/index'&&p!=='/pages/annex/record_list/index'&&p!=='/pages/annex/vip_paid_rights/index'&&p!=='/pages/users/user_integral_detail/index'&&p!=='/pages/users/user_sgin_list/index'))).toBe('38537f16975c306c9e0ce71b68f97b7c6bc74fedd710f44996f9ff95e39a7ac3');expect(new Set(routes).size).toBe(174);expect(projectSpendingRecordsEntryRoutes(clientRoutes).size).toBe(170);expect(projectLegalContentEntryRoutes(clientRoutes).size).toBe(169);expect(projectAgreementIndexEntryRoutes(clientRoutes).size).toBe(168);expect(projectAgentExplanationEntryRoutes(clientRoutes).size).toBe(167);expect(projectMemberClauseEntryRoutes(clientRoutes).size).toBe(166);expect(projectGrowthEntryRoutes(clientRoutes).size).toBe(165);expect(projectWalletBillRoutes(clientRoutes).size).toBe(164);expect(projectOrderNoticeRoutes(clientRoutes).size).toBe(163);
    expect(routes[routes.indexOf(page)+1]).toBe(modern);
    expect(sha(routes.filter((p:string)=>p!=='/pages/users/user_bill/index'&&p!=='/pages/users/user_vip_areer/index'&&p!=='/pages/annex/vip_clause/index'&&p!=='/pages/users/user_distribution_info/index'&&p!=='/pages/users/user_agreement_list/index'&&p!=='/pages/users/privacy/index'&&p!=='/pages/annex/record_list/index'&&p!=='/pages/annex/vip_paid_rights/index'&&p!=='/pages/users/user_integral_detail/index'&&p!=='/pages/users/user_sgin_list/index'))).toBe('a5c821886e97d0b76d57eeaf98c63d789102fc6153795b85a1c1ff41567dcd71');
    expect(sha(routes.filter((p:string)=>p!==page&&p!=='/pages/goods/order_details/index'&&p!=='/pages/users/user_bill/index'&&p!=='/pages/users/user_vip_areer/index'&&p!=='/pages/annex/vip_clause/index'&&p!=='/pages/users/user_distribution_info/index'&&p!=='/pages/users/user_agreement_list/index'&&p!=='/pages/users/privacy/index'&&p!=='/pages/annex/record_list/index'&&p!=='/pages/annex/vip_paid_rights/index'&&p!=='/pages/users/user_integral_detail/index'&&p!=='/pages/users/user_sgin_list/index'))).toBe('a472d6ff3299e89f3c332463e19f8373d7835463124d268ccb830a74b35a3d13');
    expect(manifest.pages.filter((v:{path:string})=>v.path===page.slice(1))).toEqual([{path:page.slice(1),style:{navigationBarTitleText:'退款详情'}}]);
    expect(existsSync(resolve(root,'view/uniapp-ts/src'+page+'.vue'))).toBe(true);
    expect([...clientRoutes]).toEqual([...serverRoutes]);expect([...clientRoutes].sort()).toEqual([...routes].sort());
    expect(clientRules).toEqual(serverRules);expect(Object.keys(clientRules)).toHaveLength(116);
    expect(projectRefundReferenceRoutes(clientRoutes).size).toBe(162);expect(projectRefundReferenceRoutes(serverRoutes)).toEqual(projectRefundReferenceRoutes(clientRoutes));
    expect(projectRefundReferenceRules(clientRules)[page]).toEqual({target:modern,coverage:'partial_replacement'});
  });
  it('admits only exact raw notice pairs and retains the old business reference without ever mapping it directly to a numeric detail',()=>{
    expect(clientRules[page]).toEqual({target:page,coverage:'partial_replacement'});
    for(const ref of ['refund71','refund_1-2','001','Z'.repeat(50)]){
      const q='order_id='+ref+'&isReturen=1',target=page+'?'+q;
      expect(clientResolve(page,q)).toBe(target);expect(serverResolve(page,q)).toBe(target);
      expect(fabLink(target)).toMatchObject({target,kind:'page',partial:true});
    }
    for(const resolver of [clientResolve,serverResolve]){
      expect(resolver(modern,'id=71')).toBe(modern+'?id=71');
      expect(resolver('/pages/order/refundList')).toBe('/pages/order/refundList');
    }
  });
  it('rejects unpaired, reordered, duplicated, escaped, overlong and unknown notification queries in both actual registries and managed FAB',()=>{
    for(const q of ['', 'order_id=71', 'isReturen=1&order_id=71','order_id=&isReturen=1','order_id=%37%31&isReturen=1','order_id=71&isReturen=0','order_id=71&isReturn=1','order_id=71&isReturen=1&uid=7','order_id=71&order_id=72&isReturen=1','order_id=71&isReturen=1\n','order_id='+ 'x'.repeat(51)+'&isReturen=1','order_id=abc.def&isReturen=1','refund_id=71&isReturen=1']){
      expect(clientResolve(page,q),q).toBe('');expect(serverResolve(page,q),q).toBe('');
      expect(()=>fabLink(page+(q?'?'+q:''))).toThrow();
    }
  });
  it('historical projection rejects exact predecessor, missing, tampered and unknown complete images',()=>{
    const prior=projectRefundReferenceRoutes(clientRoutes),rules=projectRefundReferenceRules(clientRules);
    expect(prior.has(page)).toBe(false);expect(prior.has(modern)).toBe(true);expect(rules[page]).toEqual({target:modern,coverage:'partial_replacement'});
    for(const invalid of [prior,new Set([...clientRoutes,'/pages/unknown']),new Set([...clientRoutes].filter(p=>p!==modern))])expect(()=>projectRefundReferenceRoutes(invalid)).toThrow('complete current registered routes differ');
    for(const invalid of [rules,{...clientRules,[page]:{target:page,coverage:'candidate_covered'}},{...clientRules,[page]:{target:modern,coverage:'partial_replacement'}}])expect(()=>projectRefundReferenceRules(invalid)).toThrow('complete current route aliases differ');
  });
});
