import {projectSpendingRecordsEntryRoutes} from './helpers/spendingRecordsEntryRouteBinding';
import {projectLegalContentEntryRoutes} from './helpers/legalContentEntryRouteBinding';
import {projectAgreementIndexEntryRoutes} from './helpers/agreementIndexEntryRouteBinding';
import {projectAgentExplanationEntryRoutes} from './helpers/agentExplanationEntryRouteBinding';
import {projectMemberClauseEntryRoutes} from './helpers/memberClauseEntryRouteBinding';
import {projectGrowthEntryRoutes} from './helpers/growthEntryRouteBinding';
import {projectWalletBillRoutes} from './helpers/walletBillRouteBinding';
import {projectOrderNoticeRoutes} from './helpers/orderNoticeRouteBinding';
import {projectRefundReferenceRoutes} from './helpers/refundReferenceRouteBinding';
import {existsSync,readFileSync} from 'node:fs';
import {resolve} from 'node:path';
import {describe,expect,it} from 'vitest';
import {REGISTERED_PAGE_ROUTES as clientRoutes,LEGACY_ROUTE_RULES as clientRules,resolveRegisteredPageRoute as clientResolve} from '../../view/uniapp-ts/src/config/navigation';
import {REGISTERED_PAGE_ROUTES as serverRoutes,LEGACY_ROUTE_RULES as serverRules,resolveRegisteredPageRoute as serverResolve} from '../src/services/content/FabRouteRegistry';
import {fabLink} from '../src/services/admin/AdminFabSettingsInput';
import {projectAccountSettingsRoutes,projectAccountSettingsRules} from './helpers/accountSettingsRouteBinding';
const root=resolve(import.meta.dirname,'../..'),legacy='/pages/users/user_set/index',page='/pages/user/settings',profile='/pages/user/profile',legacyProfile='/pages/users/user_info/index';
describe('actual distinct account settings legacy and canonical routes',()=>{
  it('registers only one new actual settings page, retains the prior161 and all116 aliases',()=>{
    const manifest=JSON.parse(readFileSync(resolve(root,'view/uniapp-ts/src/pages.json'),'utf8'));
    expect(manifest.pages).toHaveLength(180);expect(projectSpendingRecordsEntryRoutes(clientRoutes).size).toBe(170);expect(projectLegalContentEntryRoutes(clientRoutes).size).toBe(169);expect(projectAgreementIndexEntryRoutes(clientRoutes).size).toBe(168);expect(projectAgentExplanationEntryRoutes(clientRoutes).size).toBe(167);expect(projectMemberClauseEntryRoutes(clientRoutes).size).toBe(166);expect(projectGrowthEntryRoutes(clientRoutes).size).toBe(165);expect(projectWalletBillRoutes(clientRoutes).size).toBe(164);expect(projectOrderNoticeRoutes(clientRoutes).size).toBe(163);expect(projectRefundReferenceRoutes(clientRoutes).size).toBe(162);expect(manifest.pages[0].path).toBe('pages/index/index');
    expect(manifest.pages.filter((row:{path:string})=>row.path===page.slice(1))).toEqual([{path:page.slice(1),style:{navigationBarTitleText:'账户设置'}}]);
    expect(existsSync(resolve(root,'view/uniapp-ts/src'+page+'.vue'))).toBe(true);
    expect([...clientRoutes]).toEqual([...serverRoutes]);expect([...clientRoutes].sort()).toEqual(manifest.pages.map((r:{path:string})=>'/'+r.path).sort());
    expect(clientRules).toEqual(serverRules);expect(Object.keys(clientRules)).toHaveLength(116);
    expect(projectAccountSettingsRoutes(clientRoutes).size).toBe(161);expect(projectAccountSettingsRoutes(serverRoutes)).toEqual(projectAccountSettingsRoutes(clientRoutes));
  });
  it('maps exact no-query legacy settings to settings and leaves profile and all four registered actions distinct',()=>{
    expect(clientRules[legacy]).toEqual({target:page,coverage:'partial_replacement'});expect(clientRules[legacyProfile]).toEqual({target:profile,coverage:'candidate_covered'});
    for(const resolver of [clientResolve,serverResolve]){
      expect(resolver(legacy)).toBe(page);expect(resolver(page)).toBe(page);expect(resolver(legacyProfile)).toBe(profile);expect(resolver(profile)).toBe(profile);
      for(const target of [profile,'/pages/user/address','/pages/user/invoice','/pages/user/agreements'])expect(resolver(target)).toBe(target);
    }
    expect(fabLink(legacy)).toMatchObject({target:page,partial:true});expect(fabLink(page)).toMatchObject({target:page,partial:false});
    expect(fabLink(legacyProfile)).toMatchObject({target:profile,partial:false});
  });
  it('rejects every nonempty settings query in both registries and managed FAB authoring',()=>{
    for(const path of [legacy,page]){
      for(const q of ['uid=7','user_id=7','token=x','from=profile','redirect=/pages/user/profile','id=7&id=8','%75id=7',' ','\n','?','&','x']){
        expect(clientResolve(path,q)).toBe('');expect(serverResolve(path,q)).toBe('');
      }
      for(const q of ['uid=7','redirect=/pages/user/profile','id=7&id=8','%75id=7','x'])expect(()=>fabLink(path+'?'+q)).toThrow();
    }
  });
  it('restores only exact predecessor route and alias images, rejecting predecessor and corrupted live objects',()=>{
    const prior=projectAccountSettingsRoutes(clientRoutes),rules=projectAccountSettingsRules(clientRules);
    expect(prior.has(page)).toBe(false);expect(prior.has(profile)).toBe(true);
    expect(rules[legacy]).toEqual({target:profile,coverage:'partial_replacement'});expect(rules[legacyProfile]).toEqual(clientRules[legacyProfile]);
    expect(projectAccountSettingsRules(serverRules)).toEqual(rules);
    for(const invalid of [prior,new Set([...clientRoutes,'/pages/unknown']),new Set([...clientRoutes].filter(r=>r!==profile))])
      expect(()=>projectAccountSettingsRoutes(invalid)).toThrow('complete current registered routes differ');
    for(const invalid of [rules,{...clientRules,[legacy]:{target:page,coverage:'candidate_covered'}},{...clientRules,[legacyProfile]:{target:page,coverage:'partial_replacement'}}])
      expect(()=>projectAccountSettingsRules(invalid)).toThrow('complete current route aliases differ');
  });
});
