import {projectSpendingRecordsEntryRoutes} from './helpers/spendingRecordsEntryRouteBinding';
import {projectLegalContentEntryRoutes} from './helpers/legalContentEntryRouteBinding';
import {projectAgreementIndexEntryRoutes} from './helpers/agreementIndexEntryRouteBinding';
import {projectAgentExplanationEntryRoutes} from './helpers/agentExplanationEntryRouteBinding';
import {projectMemberClauseEntryRoutes} from './helpers/memberClauseEntryRouteBinding';
import {projectGrowthEntryRoutes} from './helpers/growthEntryRouteBinding';
import {projectWalletBillRoutes} from './helpers/walletBillRouteBinding';
import {projectOrderNoticeRoutes} from './helpers/orderNoticeRouteBinding';
import {projectRefundReferenceRoutes} from './helpers/refundReferenceRouteBinding';
import {readFileSync,existsSync} from 'node:fs';
import {resolve} from 'node:path';
import {describe,it,expect} from 'vitest';
import {REGISTERED_PAGE_ROUTES as clientRoutes,LEGACY_ROUTE_RULES as clientRules,resolveRegisteredPageRoute as clientResolve} from '../../view/uniapp-ts/src/config/navigation';
import {REGISTERED_PAGE_ROUTES as serverRoutes,LEGACY_ROUTE_RULES as serverRules,resolveRegisteredPageRoute as serverResolve} from '../src/services/content/FabRouteRegistry';
import {projectInviteDashboardRoutes,projectInviteDashboardRules} from './helpers/inviteDashboardRouteBinding';
import {projectMemberSpendingRoutes,projectMemberSpendingRules} from './helpers/memberSpendingRouteBinding';
const root=resolve(import.meta.dirname,'../..'),file=(path:string)=>readFileSync(resolve(root,path),'utf8');
const route='/pages/user/inviteFriend',alias='/pages/extension/invite_friend/index',poster='/pages/users/user_spread_code/index';
describe('actual invite dashboard registration, paired navigation and exact historical route projection',()=>{
  it('registers the one actual new page on both registries and separates poster from outcomes',()=>{
    const manifest=JSON.parse(file('view/uniapp-ts/src/pages.json'));
    expect(manifest.pages).toHaveLength(180);expect(projectSpendingRecordsEntryRoutes(clientRoutes).size).toBe(170);expect(projectLegalContentEntryRoutes(clientRoutes).size).toBe(169);expect(projectAgreementIndexEntryRoutes(clientRoutes).size).toBe(168);expect(projectAgentExplanationEntryRoutes(clientRoutes).size).toBe(167);expect(projectMemberClauseEntryRoutes(clientRoutes).size).toBe(166);expect(projectGrowthEntryRoutes(clientRoutes).size).toBe(165);expect(projectWalletBillRoutes(clientRoutes).size).toBe(164);expect(projectOrderNoticeRoutes(clientRoutes).size).toBe(163);expect(projectRefundReferenceRoutes(clientRoutes).size).toBe(162);expect(projectMemberSpendingRoutes(clientRoutes).size).toBe(159);expect(Object.keys(projectMemberSpendingRules(clientRules))).toHaveLength(115);expect(manifest.pages.filter((row:{path:string})=>row.path===route.slice(1))).toEqual([{path:route.slice(1),style:{navigationBarTitleText:'邀请好友'}}]);
    expect(existsSync(resolve(root,'view/uniapp-ts/src'+route+'.vue'))).toBe(true);
    expect([...clientRoutes]).toEqual([...serverRoutes]);expect(clientRules).toEqual(serverRules);
    expect([...clientRoutes].sort()).toEqual(manifest.pages.map((row:{path:string})=>'/'+row.path).sort());
    for(const resolver of [clientResolve,serverResolve]){
      expect(resolver(route)).toBe(route);expect(resolver(alias)).toBe(route);
      expect(resolver(poster)).toBe('/pages/user/spread');
    }
    expect(file('workers-ts/src/services/content/UserCenterPublicReadService.ts')).toContain("(path==='/pages/user/finance'||path==='/pages/user/spread'||path==='/pages/user/inviteFriend')&&!capabilities.promotion");
  });
  it('requires exact current runtime sets and aliases before restoring D279',()=>{
    const prior=projectInviteDashboardRoutes(clientRoutes),rules=projectInviteDashboardRules(clientRules);
    expect(prior.size).toBe(158);expect(prior.has(route)).toBe(false);
    expect(rules[alias]).toEqual({target:'/pages/user/spread',coverage:'candidate_covered'});
    expect(rules[poster]).toEqual(clientRules[poster]);
    for(const invalid of [prior,new Set([...clientRoutes,'/pages/unknown']),new Set([...clientRoutes].filter(v=>v!=='/pages/user/spread'))])
      expect(()=>projectInviteDashboardRoutes(invalid)).toThrow('complete current registered routes differ');
    for(const invalid of [rules,{...clientRules,[alias]:{target:'/pages/unknown',coverage:'candidate_covered'}},{...clientRules,[poster]:{target:route,coverage:'candidate_covered'}}])
      expect(()=>projectInviteDashboardRules(invalid)).toThrow('complete current route aliases differ');
  });
});
