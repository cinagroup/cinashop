import {projectSpendingRecordsEntryRoutes} from './helpers/spendingRecordsEntryRouteBinding';
import {projectLegalContentEntryRoutes} from './helpers/legalContentEntryRouteBinding';
import {projectAgreementIndexEntryRoutes} from './helpers/agreementIndexEntryRouteBinding';
import {projectAgentExplanationEntryRoutes} from './helpers/agentExplanationEntryRouteBinding';
import {projectMemberClauseEntryRoutes} from './helpers/memberClauseEntryRouteBinding';
import {projectGrowthEntryRoutes} from './helpers/growthEntryRouteBinding';
import {createHash} from 'node:crypto';
import {existsSync,readFileSync} from 'node:fs';
import {resolve} from 'node:path';
import {describe,expect,it} from 'vitest';
import {REGISTERED_PAGE_ROUTES as clientRoutes,LEGACY_ROUTE_RULES as clientRules,resolveRegisteredPageRoute as clientResolve} from '../../view/uniapp-ts/src/config/navigation';
import {REGISTERED_PAGE_ROUTES as serverRoutes,LEGACY_ROUTE_RULES as serverRules,resolveRegisteredPageRoute as serverResolve} from '../src/services/content/FabRouteRegistry';
import {fabLink} from '../src/services/admin/AdminFabSettingsInput';
import {projectWalletBillRoutes} from './helpers/walletBillRouteBinding';
const root=resolve(import.meta.dirname,'../..'),raw='/pages/users/user_bill/index',modern='/pages/user/balanceLogs';
const sha=(v:unknown)=>createHash('sha256').update(JSON.stringify(v)).digest('hex');
describe('actual physical wallet-bill notice bridge and unchanged managed canonical direction',()=>{
 it('adds one exact raw page before the existing canonical ledger, retains all164 ordered predecessors and both actual registries',()=>{
  const manifest=JSON.parse(readFileSync(resolve(root,'view/uniapp-ts/src/pages.json'),'utf8'));
  const routes=manifest.pages.map((r:{path:string})=>'/'+r.path);
  expect(routes).toHaveLength(174);expect(sha(routes.filter((r:string)=>r!=='/pages/users/user_sgin_list/index'))).toBe('a9ad924a15e7eeec157776e059d805113242764085b03e8ad5b10dd1512d0596');expect(routes[routes.indexOf('/pages/users/user_sgin_list/index')+1]).toBe('/pages/user/signRecords');expect(sha(routes.filter((r:string)=>r!=='/pages/users/user_integral_detail/index'&&r!=='/pages/users/user_sgin_list/index'))).toBe('2ed1ca39a5abc1c3ebaa22bdd5a74aa78747545b044a2215af1fae0f6b953ea9');expect(routes[routes.indexOf('/pages/users/user_integral_detail/index')+1]).toBe('/pages/user/integralLogs');expect(sha(routes.filter((r:string)=>r!=='/pages/annex/vip_paid_rights/index'&&r!=='/pages/users/user_integral_detail/index'&&r!=='/pages/users/user_sgin_list/index'))).toBe('b6a59e92ce1088a04dc812cea3d641087169bee64d957624a043dd2e93793a95');expect(routes[routes.indexOf('/pages/annex/vip_paid_rights/index')+1]).toBe('/pages/user/vipRights');expect(sha(routes.filter((p:string)=>p!=='/pages/annex/record_list/index'&&p!=='/pages/annex/vip_paid_rights/index'&&p!=='/pages/users/user_integral_detail/index'&&p!=='/pages/users/user_sgin_list/index'))).toBe('1e02fdcac61d29be2d32f7b7818c42ea3e72185bac900c1de5d0742dcc3277d8');expect(sha(routes.filter((p:string)=>p!=='/pages/users/privacy/index'&&p!=='/pages/annex/record_list/index'&&p!=='/pages/annex/vip_paid_rights/index'&&p!=='/pages/users/user_integral_detail/index'&&p!=='/pages/users/user_sgin_list/index'))).toBe('1bde66b4bb9a3da9fd3fc975b66cdc62ef208ad7db4607cf868b79eb7e5a46b2');expect(sha(routes.filter((p:string)=>p!=='/pages/users/user_agreement_list/index'&&p!=='/pages/users/privacy/index'&&p!=='/pages/annex/record_list/index'&&p!=='/pages/annex/vip_paid_rights/index'&&p!=='/pages/users/user_integral_detail/index'&&p!=='/pages/users/user_sgin_list/index'))).toBe('61e8c701e6b6ce5949b84209d4db2d655b41dea04ee9f1dfb71af6825d537497');expect(sha(routes.filter((p:string)=>p!=='/pages/users/user_distribution_info/index'&&p!=='/pages/users/user_agreement_list/index'&&p!=='/pages/users/privacy/index'&&p!=='/pages/annex/record_list/index'&&p!=='/pages/annex/vip_paid_rights/index'&&p!=='/pages/users/user_integral_detail/index'&&p!=='/pages/users/user_sgin_list/index'))).toBe('8f3d249e6f963d4b45619248d53711541eb297e97e177804e386d108be1d0306');expect(sha(routes.filter((p:string)=>p!=='/pages/annex/vip_clause/index'&&p!=='/pages/users/user_distribution_info/index'&&p!=='/pages/users/user_agreement_list/index'&&p!=='/pages/users/privacy/index'&&p!=='/pages/annex/record_list/index'&&p!=='/pages/annex/vip_paid_rights/index'&&p!=='/pages/users/user_integral_detail/index'&&p!=='/pages/users/user_sgin_list/index'))).toBe('159acf87633bbd58fac68d3ae6dd03ea7e33a8c48190d96fd25d4ad9178039af');expect(sha(routes.filter((p:string)=>p!=='/pages/users/user_vip_areer/index'&&p!=='/pages/annex/vip_clause/index'&&p!=='/pages/users/user_distribution_info/index'&&p!=='/pages/users/user_agreement_list/index'&&p!=='/pages/users/privacy/index'&&p!=='/pages/annex/record_list/index'&&p!=='/pages/annex/vip_paid_rights/index'&&p!=='/pages/users/user_integral_detail/index'&&p!=='/pages/users/user_sgin_list/index'))).toBe('38537f16975c306c9e0ce71b68f97b7c6bc74fedd710f44996f9ff95e39a7ac3');expect(new Set(routes).size).toBe(174);expect(routes[routes.indexOf(raw)+1]).toBe(modern);
  expect(sha(routes.filter((r:string)=>r!==raw&&r!=='/pages/users/user_vip_areer/index'&&r!=='/pages/annex/vip_clause/index'&&r!=='/pages/users/user_distribution_info/index'&&r!=='/pages/users/user_agreement_list/index'&&r!=='/pages/users/privacy/index'&&r!=='/pages/annex/record_list/index'&&r!=='/pages/annex/vip_paid_rights/index'&&r!=='/pages/users/user_integral_detail/index'&&r!=='/pages/users/user_sgin_list/index'))).toBe('a5c821886e97d0b76d57eeaf98c63d789102fc6153795b85a1c1ff41567dcd71');
  expect(manifest.pages.filter((r:{path:string})=>r.path===raw.slice(1))).toEqual([{path:raw.slice(1),style:{navigationBarTitleText:'余额明细'}}]);
  expect(existsSync(resolve(root,'view/uniapp-ts/src'+raw+'.vue'))).toBe(true);
  expect([...clientRoutes]).toEqual([...serverRoutes]);expect([...clientRoutes].sort()).toEqual([...routes].sort());
  expect(projectSpendingRecordsEntryRoutes(clientRoutes)).toEqual(projectSpendingRecordsEntryRoutes(serverRoutes));
  expect(projectLegalContentEntryRoutes(clientRoutes)).toEqual(projectLegalContentEntryRoutes(serverRoutes));
  expect(projectAgreementIndexEntryRoutes(clientRoutes)).toEqual(projectAgreementIndexEntryRoutes(serverRoutes));
  expect(projectAgentExplanationEntryRoutes(clientRoutes)).toEqual(projectAgentExplanationEntryRoutes(serverRoutes));
  expect(projectMemberClauseEntryRoutes(clientRoutes)).toEqual(projectMemberClauseEntryRoutes(serverRoutes));
  expect(projectGrowthEntryRoutes(clientRoutes)).toEqual(projectGrowthEntryRoutes(serverRoutes));
  expect(projectWalletBillRoutes(clientRoutes)).toEqual(projectWalletBillRoutes(serverRoutes));
 });
 it('keeps every managed alias byte-for-byte and targets the existing canonical capability path, never the raw bridge',()=>{
  expect(clientRules).toEqual(serverRules);expect(Object.keys(clientRules)).toHaveLength(116);expect(sha(clientRules)).toBe('999eff98f3839e4998368616d86e0093f21de43486a0863e450ce922b0013827');
  expect(clientRules[raw]).toEqual({target:modern,coverage:'candidate_covered'});
  for(const resolver of [clientResolve,serverResolve])for(const path of [raw,modern]){
   expect(resolver(path)).toBe(modern);
   for(const type of ['0','1','2'])expect(resolver(path,'type='+type)).toBe(modern+'?type='+type);
   for(const bad of ['type=01','type=3','type=','type=2&type=2','type=2&uid=7','type=%32','type=2\n','type[]=2'])expect(resolver(path,bad)).toBe('');
  }
  expect(fabLink(raw+'?type=2')).toMatchObject({target:modern+'?type=2',kind:'page'});
 });
 it('historical projection rejects predecessor and incomplete or tampered current registered sets',()=>{
  const prior=projectWalletBillRoutes(clientRoutes);expect(prior.size).toBe(164);expect(prior.has(raw)).toBe(false);expect(prior.has(modern)).toBe(true);
  for(const bad of [prior,new Set([...clientRoutes,'/pages/nonexistent']),new Set([...clientRoutes].filter(r=>r!==modern))])
   expect(()=>projectWalletBillRoutes(bad)).toThrow('complete current registered routes differ');
 });
});
