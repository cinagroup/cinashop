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
import {projectMemberSpendingRoutes,projectMemberSpendingRules} from './helpers/memberSpendingRouteBinding';
const root=resolve(import.meta.dirname,'../..'),route='/pages/user/spendingRecords',alias='/pages/annex/record_list/index',level='/pages/annex/vip_grade/index';
describe('member spending actual page and paired routing, exact predecessor (historical only)',()=>{
  it('registers a single new page on the paired registries, distinct from member level',()=>{
    const manifest=JSON.parse(readFileSync(resolve(root,'view/uniapp-ts/src/pages.json'),'utf8'));
    expect(manifest.pages).toHaveLength(173);expect(projectSpendingRecordsEntryRoutes(clientRoutes).size).toBe(170);expect(projectLegalContentEntryRoutes(clientRoutes).size).toBe(169);expect(projectAgreementIndexEntryRoutes(clientRoutes).size).toBe(168);expect(projectAgentExplanationEntryRoutes(clientRoutes).size).toBe(167);expect(projectMemberClauseEntryRoutes(clientRoutes).size).toBe(166);expect(projectGrowthEntryRoutes(clientRoutes).size).toBe(165);expect(projectWalletBillRoutes(clientRoutes).size).toBe(164);expect(projectOrderNoticeRoutes(clientRoutes).size).toBe(163);expect(projectRefundReferenceRoutes(clientRoutes).size).toBe(162);
    expect(manifest.pages.filter((row:{path:string})=>row.path===route.slice(1))).toEqual([{path:route.slice(1),style:{navigationBarTitleText:'消费记录'}}]);
    expect(existsSync(resolve(root,'view/uniapp-ts/src'+route+'.vue'))).toBe(true);
    expect([...clientRoutes]).toEqual([...serverRoutes]);expect(clientRules).toEqual(serverRules);
    expect([...clientRoutes].sort()).toEqual(manifest.pages.map((row:{path:string})=>'/'+row.path).sort());
    for(const resolver of [clientResolve,serverResolve]){
      expect(resolver(route)).toBe(route);expect(resolver(alias)).toBe(route);
      expect(resolver(level)).toBe('/pages/user/level');
    }
  });
  it('requires exact full live images and restores only the D280 route and alias sets',()=>{
    const prior=projectMemberSpendingRoutes(clientRoutes),rules=projectMemberSpendingRules(clientRules);
    expect(prior.size).toBe(159);expect(prior.has(route)).toBe(false);
    expect(Object.keys(rules)).toHaveLength(115);expect(Object.hasOwn(rules,alias)).toBe(false);
    expect(rules[level]).toEqual(clientRules[level]);
    for(const invalid of [prior,new Set([...clientRoutes,'/pages/unknown']),new Set([...clientRoutes].filter(v=>v!=='/pages/user/level'))])
      expect(()=>projectMemberSpendingRoutes(invalid)).toThrow('complete current registered routes differ');
    for(const invalid of [rules,{...clientRules,[alias]:{target:'/pages/unknown',coverage:'candidate_covered'}},{...clientRules,[level]:{target:route,coverage:'candidate_covered'}}])
      expect(()=>projectMemberSpendingRules(invalid)).toThrow('complete current route aliases differ');
  });
});
