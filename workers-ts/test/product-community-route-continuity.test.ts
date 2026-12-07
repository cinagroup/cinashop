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
import {describe,expect,it} from 'vitest';
import {REGISTERED_PAGE_ROUTES as clientRoutes,LEGACY_ROUTE_RULES as clientRules,resolveRegisteredPageRoute as clientResolve} from '../../view/uniapp-ts/src/config/navigation';
import {REGISTERED_PAGE_ROUTES as serverRoutes,LEGACY_ROUTE_RULES as serverRules,resolveRegisteredPageRoute as serverResolve} from '../src/services/content/FabRouteRegistry';
import {fabLink} from '../src/services/admin/AdminFabSettingsInput';
import {projectProductCommunityRules} from './helpers/productCommunityRouteBinding';
import {projectAccountSettingsRoutes} from './helpers/accountSettingsRouteBinding';
const root=resolve(import.meta.dirname,'../..'),old='/pages/goods/goodsDiscover/index',page='/pages/goods/productCommunity',global='/pages/discover/index';
describe('actual product community scoped legacy and canonical navigation',()=>{
  it('retains 161 registered pages and 116 aliases with exact server/client paired target',()=>{
    const manifest=JSON.parse(readFileSync(resolve(root,'view/uniapp-ts/src/pages.json'),'utf8'));
    expect(manifest.pages).toHaveLength(181);expect(projectSpendingRecordsEntryRoutes(clientRoutes).size).toBe(170);expect(projectLegalContentEntryRoutes(clientRoutes).size).toBe(169);expect(projectAgreementIndexEntryRoutes(clientRoutes).size).toBe(168);expect(projectAgentExplanationEntryRoutes(clientRoutes).size).toBe(167);expect(projectMemberClauseEntryRoutes(clientRoutes).size).toBe(166);expect(projectGrowthEntryRoutes(clientRoutes).size).toBe(165);expect(projectWalletBillRoutes(clientRoutes).size).toBe(164);expect(projectOrderNoticeRoutes(clientRoutes).size).toBe(163);expect(projectRefundReferenceRoutes(clientRoutes).size).toBe(162);expect(projectAccountSettingsRoutes(clientRoutes).size).toBe(161);expect(manifest.pages.filter((r:{path:string})=>r.path===page.slice(1))).toHaveLength(1);
    expect(existsSync(resolve(root,'view/uniapp-ts/src'+page+'.vue'))).toBe(true);
    expect([...clientRoutes]).toEqual([...serverRoutes]);expect([...clientRoutes].sort()).toEqual(manifest.pages.map((r:{path:string})=>'/'+r.path).sort());
    expect(clientRules).toEqual(serverRules);expect(Object.keys(clientRules)).toHaveLength(116);
    expect(clientRules[old]).toEqual({target:page,coverage:'partial_replacement'});expect(clientRoutes.has(global)).toBe(true);
  });
  it.each([1,7,2147483647])('maps only exact old id and canonical productId %i, not global discover',id=>{
    const target=page+'?productId='+id;
    for(const resolver of [clientResolve,serverResolve]){
      expect(resolver(old,'id='+id)).toBe(target);expect(resolver(page,'productId='+id)).toBe(target);
      expect(resolver(global)).toBe(global);
    }
    expect(fabLink(old+'?id='+id)).toMatchObject({target,partial:true});
    expect(fabLink(page+'?productId='+id)).toMatchObject({target});
  });
  it('rejects missing, alternate, duplicate, foreign, encoded, malformed and out-of-range product identities',()=>{
    const suffixes=['','0','01','2147483648','99999999999','-1','+1','1.0','1e2','%31','1&other=2','1&uid=4','1&id=1','1&productId=1','1\n','1\r','1 ',' 1'];
    for(const [path,key,wrong] of [[old,'id','productId'],[page,'productId','id']]){
      for(const resolver of [clientResolve,serverResolve]){
        expect(resolver(path)).toBe('');expect(resolver(path,wrong+'=7')).toBe('');expect(resolver(path,'%69d=7')).toBe('');
        for(const s of suffixes)expect(resolver(path,key+'='+s),path+' '+s).toBe('');
      }
      for(const q of ['','?'+wrong+'=7','?'+key+'=0','?'+key+'=7&'+key+'=7','?'+key+'=7&uid=4'])expect(()=>fabLink(path+q)).toThrow();
    }
  });
  it('independently restores only exact full predecessor alias object and rejects prior or corrupted images',()=>{
    const before=projectProductCommunityRules(clientRules);expect(before[old]).toEqual({target:global,coverage:'partial_replacement'});
    expect(projectProductCommunityRules(serverRules)).toEqual(before);
    for(const invalid of [before,{...clientRules,[old]:{target:page,coverage:'candidate_covered'}},{...clientRules,other:{target:global,coverage:'partial_replacement'}}])
      expect(()=>projectProductCommunityRules(invalid)).toThrow('complete current route aliases differ');
  });
});
