import {projectSpendingRecordsEntryRoutes} from './helpers/spendingRecordsEntryRouteBinding';
import {projectLegalContentEntryRoutes} from './helpers/legalContentEntryRouteBinding';
import {projectAgreementIndexEntryRoutes} from './helpers/agreementIndexEntryRouteBinding';
import {projectAgentExplanationEntryRoutes} from './helpers/agentExplanationEntryRouteBinding';
import {projectMemberClauseEntryRoutes} from './helpers/memberClauseEntryRouteBinding';
import {createHash} from 'node:crypto';
import {existsSync,readFileSync} from 'node:fs';
import {resolve} from 'node:path';
import {describe,expect,it} from 'vitest';
import {REGISTERED_PAGE_ROUTES as clientRoutes,LEGACY_ROUTE_RULES as clientRules,resolveRegisteredPageRoute as clientResolve} from '../../view/uniapp-ts/src/config/navigation';
import {REGISTERED_PAGE_ROUTES as serverRoutes,LEGACY_ROUTE_RULES as serverRules,resolveRegisteredPageRoute as serverResolve} from '../src/services/content/FabRouteRegistry';
import {fabLink} from '../src/services/admin/AdminFabSettingsInput';
import {projectGrowthEntryRoutes} from './helpers/growthEntryRouteBinding';
const root=resolve(import.meta.dirname,'../..'),raw='/pages/users/user_vip_areer/index',modern='/pages/user/growthRecords';
const sha=(v:unknown)=>createHash('sha256').update(JSON.stringify(v)).digest('hex');
describe('actual physical growth record bridge and unchanged managed membership destination',()=>{
 it('adds one precise old physical page immediately before canonical and retains all165 prior ordered routes in both actual registries',()=>{
  const manifest=JSON.parse(readFileSync(resolve(root,'view/uniapp-ts/src/pages.json'),'utf8'));
  const routes=manifest.pages.map((r:{path:string})=>'/'+r.path);
  expect(routes).toHaveLength(177);expect(sha(routes.filter((r:string)=>r!=='/pages/users/user_spread_money/index'&&r!=='/pages/users/promoter-list/index'&&r!=='/pages/users/promoter-order/index'))).toBe('086c5537aae33ba8c1bf8f1d9232ce1fafbc59643185cc9bd61f2b0df0854723');expect(routes[routes.indexOf('/pages/users/user_spread_money/index')+1]).toBe('/pages/user/distributionLedgers');expect(routes[routes.indexOf('/pages/users/promoter-list/index')+1]).toBe('/pages/user/promoterPeople');expect(routes[routes.indexOf('/pages/users/promoter-order/index')+1]).toBe('/pages/user/promoterOrders');expect(sha(routes.filter((r:string)=>r!=='/pages/users/user_sgin_list/index'&&r!=='/pages/users/user_spread_money/index'&&r!=='/pages/users/promoter-list/index'&&r!=='/pages/users/promoter-order/index'))).toBe('a9ad924a15e7eeec157776e059d805113242764085b03e8ad5b10dd1512d0596');expect(routes[routes.indexOf('/pages/users/user_sgin_list/index')+1]).toBe('/pages/user/signRecords');expect(sha(routes.filter((r:string)=>r!=='/pages/users/user_integral_detail/index'&&r!=='/pages/users/user_sgin_list/index'&&r!=='/pages/users/user_spread_money/index'&&r!=='/pages/users/promoter-list/index'&&r!=='/pages/users/promoter-order/index'))).toBe('2ed1ca39a5abc1c3ebaa22bdd5a74aa78747545b044a2215af1fae0f6b953ea9');expect(routes[routes.indexOf('/pages/users/user_integral_detail/index')+1]).toBe('/pages/user/integralLogs');expect(sha(routes.filter((r:string)=>r!=='/pages/annex/vip_paid_rights/index'&&r!=='/pages/users/user_integral_detail/index'&&r!=='/pages/users/user_sgin_list/index'&&r!=='/pages/users/user_spread_money/index'&&r!=='/pages/users/promoter-list/index'&&r!=='/pages/users/promoter-order/index'))).toBe('b6a59e92ce1088a04dc812cea3d641087169bee64d957624a043dd2e93793a95');expect(routes[routes.indexOf('/pages/annex/vip_paid_rights/index')+1]).toBe('/pages/user/vipRights');expect(sha(routes.filter((p:string)=>p!=='/pages/annex/record_list/index'&&p!=='/pages/annex/vip_paid_rights/index'&&p!=='/pages/users/user_integral_detail/index'&&p!=='/pages/users/user_sgin_list/index'&&p!=='/pages/users/user_spread_money/index'&&p!=='/pages/users/promoter-list/index'&&p!=='/pages/users/promoter-order/index'))).toBe('1e02fdcac61d29be2d32f7b7818c42ea3e72185bac900c1de5d0742dcc3277d8');expect(sha(routes.filter((p:string)=>p!=='/pages/users/privacy/index'&&p!=='/pages/annex/record_list/index'&&p!=='/pages/annex/vip_paid_rights/index'&&p!=='/pages/users/user_integral_detail/index'&&p!=='/pages/users/user_sgin_list/index'&&p!=='/pages/users/user_spread_money/index'&&p!=='/pages/users/promoter-list/index'&&p!=='/pages/users/promoter-order/index'))).toBe('1bde66b4bb9a3da9fd3fc975b66cdc62ef208ad7db4607cf868b79eb7e5a46b2');expect(sha(routes.filter((p:string)=>p!=='/pages/users/user_agreement_list/index'&&p!=='/pages/users/privacy/index'&&p!=='/pages/annex/record_list/index'&&p!=='/pages/annex/vip_paid_rights/index'&&p!=='/pages/users/user_integral_detail/index'&&p!=='/pages/users/user_sgin_list/index'&&p!=='/pages/users/user_spread_money/index'&&p!=='/pages/users/promoter-list/index'&&p!=='/pages/users/promoter-order/index'))).toBe('61e8c701e6b6ce5949b84209d4db2d655b41dea04ee9f1dfb71af6825d537497');expect(sha(routes.filter((p:string)=>p!=='/pages/users/user_distribution_info/index'&&p!=='/pages/users/user_agreement_list/index'&&p!=='/pages/users/privacy/index'&&p!=='/pages/annex/record_list/index'&&p!=='/pages/annex/vip_paid_rights/index'&&p!=='/pages/users/user_integral_detail/index'&&p!=='/pages/users/user_sgin_list/index'&&p!=='/pages/users/user_spread_money/index'&&p!=='/pages/users/promoter-list/index'&&p!=='/pages/users/promoter-order/index'))).toBe('8f3d249e6f963d4b45619248d53711541eb297e97e177804e386d108be1d0306');expect(sha(routes.filter((p:string)=>p!=='/pages/annex/vip_clause/index'&&p!=='/pages/users/user_distribution_info/index'&&p!=='/pages/users/user_agreement_list/index'&&p!=='/pages/users/privacy/index'&&p!=='/pages/annex/record_list/index'&&p!=='/pages/annex/vip_paid_rights/index'&&p!=='/pages/users/user_integral_detail/index'&&p!=='/pages/users/user_sgin_list/index'&&p!=='/pages/users/user_spread_money/index'&&p!=='/pages/users/promoter-list/index'&&p!=='/pages/users/promoter-order/index'))).toBe('159acf87633bbd58fac68d3ae6dd03ea7e33a8c48190d96fd25d4ad9178039af');expect(new Set(routes).size).toBe(177);expect(routes[routes.indexOf(raw)+1]).toBe(modern);
  expect(sha(routes.filter((r:string)=>r!==raw&&r!=='/pages/annex/vip_clause/index'&&r!=='/pages/users/user_distribution_info/index'&&r!=='/pages/users/user_agreement_list/index'&&r!=='/pages/users/privacy/index'&&r!=='/pages/annex/record_list/index'&&r!=='/pages/annex/vip_paid_rights/index'&&r!=='/pages/users/user_integral_detail/index'&&r!=='/pages/users/user_sgin_list/index'&&r!=='/pages/users/user_spread_money/index'&&r!=='/pages/users/promoter-list/index'&&r!=='/pages/users/promoter-order/index'))).toBe('38537f16975c306c9e0ce71b68f97b7c6bc74fedd710f44996f9ff95e39a7ac3');
  expect(manifest.pages.filter((r:{path:string})=>r.path===raw.slice(1))).toEqual([{path:raw.slice(1),style:{navigationBarTitleText:'成长值记录'}}]);
  expect(existsSync(resolve(root,'view/uniapp-ts/src'+raw+'.vue'))).toBe(true);
  expect([...clientRoutes]).toEqual([...serverRoutes]);expect([...clientRoutes].sort()).toEqual([...routes].sort());
  expect(projectSpendingRecordsEntryRoutes(clientRoutes)).toEqual(projectSpendingRecordsEntryRoutes(serverRoutes));
  expect(projectLegalContentEntryRoutes(clientRoutes)).toEqual(projectLegalContentEntryRoutes(serverRoutes));
  expect(projectAgreementIndexEntryRoutes(clientRoutes)).toEqual(projectAgreementIndexEntryRoutes(serverRoutes));
  expect(projectAgentExplanationEntryRoutes(clientRoutes)).toEqual(projectAgentExplanationEntryRoutes(serverRoutes));
  expect(projectMemberClauseEntryRoutes(clientRoutes)).toEqual(projectMemberClauseEntryRoutes(serverRoutes));
  expect(projectGrowthEntryRoutes(clientRoutes)).toEqual(projectGrowthEntryRoutes(serverRoutes));
 });
 it('preserves the complete managed alias ledger and canonical target rather than exposing the raw bridge through managed routing',()=>{
  expect(clientRules).toEqual(serverRules);expect(Object.keys(clientRules)).toHaveLength(116);expect(sha(clientRules)).toBe('999eff98f3839e4998368616d86e0093f21de43486a0863e450ce922b0013827');
  expect(clientRules[raw]).toEqual({target:modern,coverage:'candidate_covered'});
  for(const resolver of [clientResolve,serverResolve]){
   expect(resolver(raw)).toBe(modern);expect(resolver(modern)).toBe(modern);
   expect(resolver(raw,'source=menu')).toBe(resolver(modern,'source=menu'));
  }
  expect(fabLink(raw)).toMatchObject({target:modern,kind:'page'});
 });
 it('rejects historical and corrupted complete registered sets',()=>{
  const prior=projectGrowthEntryRoutes(clientRoutes);expect(prior.size).toBe(165);expect(prior.has(raw)).toBe(false);expect(prior.has(modern)).toBe(true);
  for(const bad of [prior,new Set([...clientRoutes,'/pages/nonexistent']),new Set([...clientRoutes].filter(r=>r!==modern))]) expect(()=>projectGrowthEntryRoutes(bad)).toThrow('complete current registered routes differ');
 });
});
