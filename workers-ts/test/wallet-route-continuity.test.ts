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
import {projectWalletRoutes,projectWalletRules} from './helpers/walletRouteBinding';
const root=resolve(import.meta.dirname,'../..'),route='/pages/user/wallet',alias='/pages/users/user_money/index',bill='/pages/users/user_bill/index',ledger='/pages/user/balanceLogs';
describe('actual wallet overview/bill navigation and exact predecessor (historical only)',()=>{
  it('registers distinct actual pages and preserves closed directional legacy and canonical entry',()=>{
    const manifest=JSON.parse(readFileSync(resolve(root,'view/uniapp-ts/src/pages.json'),'utf8'));
    expect(manifest.pages).toHaveLength(177);expect(projectSpendingRecordsEntryRoutes(clientRoutes).size).toBe(170);expect(projectLegalContentEntryRoutes(clientRoutes).size).toBe(169);expect(projectAgreementIndexEntryRoutes(clientRoutes).size).toBe(168);expect(projectAgentExplanationEntryRoutes(clientRoutes).size).toBe(167);expect(projectMemberClauseEntryRoutes(clientRoutes).size).toBe(166);expect(projectGrowthEntryRoutes(clientRoutes).size).toBe(165);expect(projectWalletBillRoutes(clientRoutes).size).toBe(164);expect(projectOrderNoticeRoutes(clientRoutes).size).toBe(163);expect(projectRefundReferenceRoutes(clientRoutes).size).toBe(162);
    expect(manifest.pages.filter((row:{path:string})=>row.path===route.slice(1))).toEqual([{path:route.slice(1),style:{navigationBarTitleText:'我的账户'}}]);
    for(const path of [route,ledger])expect(existsSync(resolve(root,'view/uniapp-ts/src'+path+'.vue'))).toBe(true);
    expect([...clientRoutes]).toEqual([...serverRoutes]);expect(clientRules).toEqual(serverRules);
    expect([...clientRoutes].sort()).toEqual(manifest.pages.map((row:{path:string})=>'/'+row.path).sort());
    expect(clientRules[alias]).toEqual({target:route,coverage:'partial_replacement'});
    expect(clientRules[bill]).toEqual({target:ledger,coverage:'candidate_covered'});
    for(const resolver of [clientResolve,serverResolve]){
      expect(resolver(route)).toBe(route);expect(resolver(alias)).toBe(route);
      expect(resolver('/pages/user/spendingRecords')).toBe('/pages/user/spendingRecords');
      expect(resolver('/pages/user/recharge')).toBe('/pages/user/recharge');
      for(const path of [ledger,bill]){
        expect(resolver(path)).toBe(ledger);
        for(const type of [0,1,2])expect(resolver(path,'type='+type)).toBe(ledger+'?type='+type);
        for(const bad of ['type=','type=01','type=3','type=1&type=2','type=1&type=1','type=1&from=menu','uid=1','type=1\n','type=%31','Type=1'])
          expect(resolver(path,bad)).toBe('');
      }
    }
    const publicReader=readFileSync(resolve(root,'workers-ts/src/services/content/UserCenterPublicReadService.ts'),'utf8');
    expect(publicReader).toContain("(path==='/pages/user/wallet'||path==='/pages/user/balanceLogs'||path==='/pages/user/recharge')&&!capabilities.balance");
  });
  it('requires exact full live route and rule images before restoring only D281',()=>{
    const prior=projectWalletRoutes(clientRoutes),rules=projectWalletRules(clientRules);
    expect(prior.size).toBe(160);expect(prior.has(route)).toBe(false);expect(prior.has(ledger)).toBe(true);
    expect(Object.keys(rules)).toHaveLength(116);expect(rules[alias]).toEqual({target:ledger,coverage:'partial_replacement'});
    expect(rules[bill]).toEqual(clientRules[bill]);
    for(const invalid of [prior,new Set([...clientRoutes,'/pages/unknown']),new Set([...clientRoutes].filter(v=>v!==ledger))])
      expect(()=>projectWalletRoutes(invalid)).toThrow('complete current registered routes differ');
    for(const invalid of [rules,{...clientRules,[alias]:{target:route,coverage:'candidate_covered'}},{...clientRules,[bill]:{target:route,coverage:'candidate_covered'}}])
      expect(()=>projectWalletRules(invalid)).toThrow('complete current route aliases differ');
  });
});
