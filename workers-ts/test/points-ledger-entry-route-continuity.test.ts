import {createHash} from 'node:crypto';
import {existsSync,readFileSync} from 'node:fs';
import {resolve} from 'node:path';
import {describe,expect,it} from 'vitest';
import {REGISTERED_PAGE_ROUTES as clientRoutes,LEGACY_ROUTE_RULES as clientRules,resolveRegisteredPageRoute as clientResolve} from '../../view/uniapp-ts/src/config/navigation';
import {REGISTERED_PAGE_ROUTES as serverRoutes,LEGACY_ROUTE_RULES as serverRules,resolveRegisteredPageRoute as serverResolve} from '../src/services/content/FabRouteRegistry';
import {fabLink} from '../src/services/admin/AdminFabSettingsInput';
import {projectPointsLedgerEntryRoutes} from './helpers/pointsLedgerEntryRouteBinding';
const root=resolve(import.meta.dirname,'../..'),raw='/pages/users/user_integral_detail/index',modern='/pages/user/integralLogs';
const sha=(v:unknown)=>createHash('sha256').update(JSON.stringify(v)).digest('hex');
describe('actual owner-only points ledger raw bridge and unchanged managed destination',()=>{
 it('adds one exact old physical ledger page immediately before canonical and retains all172 previous ordered routes',()=>{
  const manifest=JSON.parse(readFileSync(resolve(root,'view/uniapp-ts/src/pages.json'),'utf8')),routes=manifest.pages.map((r:{path:string})=>'/'+r.path);
  expect(routes).toHaveLength(181);expect(sha(routes.filter((r:string)=>r!=='/pages/extension/news_list/index'))).toBe('eccc14374294f9e732deece10433ff48c96f4b2edc91eef29e7b96f74de18f20');expect(routes[routes.indexOf('/pages/extension/news_list/index')+1]).toBe('/pages/article/list');expect(sha(routes.filter((r:string)=>r!=='/pages/users/promoter_rank/index'&&r!=='/pages/users/commission_rank/index'&&r!=='/pages/users/user_return_list/index'&&r!=='/pages/extension/news_list/index'))).toBe('b7e0e33d3cb011ab503f151e16648e2303d5fe3ac595b2341052926b36777cb7');expect(routes[routes.indexOf('/pages/users/promoter_rank/index')+1]).toBe('/pages/user/promoterRank');expect(routes[routes.indexOf('/pages/users/commission_rank/index')+1]).toBe('/pages/user/commissionRank');expect(routes[routes.indexOf('/pages/users/user_return_list/index')+1]).toBe('/pages/order/refundList');expect(sha(routes.filter((r:string)=>r!=='/pages/users/user_spread_money/index'&&r!=='/pages/users/promoter-list/index'&&r!=='/pages/users/promoter-order/index'&&r!=='/pages/users/promoter_rank/index'&&r!=='/pages/users/commission_rank/index'&&r!=='/pages/users/user_return_list/index'&&r!=='/pages/extension/news_list/index'))).toBe('086c5537aae33ba8c1bf8f1d9232ce1fafbc59643185cc9bd61f2b0df0854723');expect(routes[routes.indexOf('/pages/users/user_spread_money/index')+1]).toBe('/pages/user/distributionLedgers');expect(routes[routes.indexOf('/pages/users/promoter-list/index')+1]).toBe('/pages/user/promoterPeople');expect(routes[routes.indexOf('/pages/users/promoter-order/index')+1]).toBe('/pages/user/promoterOrders');expect(sha(routes.filter((r:string)=>r!=='/pages/users/user_sgin_list/index'&&r!=='/pages/users/user_spread_money/index'&&r!=='/pages/users/promoter-list/index'&&r!=='/pages/users/promoter-order/index'&&r!=='/pages/users/promoter_rank/index'&&r!=='/pages/users/commission_rank/index'&&r!=='/pages/users/user_return_list/index'&&r!=='/pages/extension/news_list/index'))).toBe('a9ad924a15e7eeec157776e059d805113242764085b03e8ad5b10dd1512d0596');expect(routes[routes.indexOf('/pages/users/user_sgin_list/index')+1]).toBe('/pages/user/signRecords');expect(new Set(routes).size).toBe(181);expect(routes[routes.indexOf(raw)+1]).toBe(modern);
  expect(sha(routes.filter((r:string)=>r!==raw&&r!=='/pages/users/user_sgin_list/index'&&r!=='/pages/users/user_spread_money/index'&&r!=='/pages/users/promoter-list/index'&&r!=='/pages/users/promoter-order/index'&&r!=='/pages/users/promoter_rank/index'&&r!=='/pages/users/commission_rank/index'&&r!=='/pages/users/user_return_list/index'&&r!=='/pages/extension/news_list/index'))).toBe('2ed1ca39a5abc1c3ebaa22bdd5a74aa78747545b044a2215af1fae0f6b953ea9');
  expect(manifest.pages.filter((r:{path:string})=>r.path===raw.slice(1))).toEqual([{path:raw.slice(1),style:{navigationBarTitleText:'积分明细'}}]);
  expect(existsSync(resolve(root,'view/uniapp-ts/src'+raw+'.vue'))).toBe(true);
  expect([...clientRoutes]).toEqual([...serverRoutes]);expect([...clientRoutes].sort()).toEqual([...routes].sort());
  expect(projectPointsLedgerEntryRoutes(clientRoutes)).toEqual(projectPointsLedgerEntryRoutes(serverRoutes));
 });
 it('preserves every managed alias and query forwarding to the separate canonical owner ledger, not points centre, mall or sign',()=>{
  expect(clientRules).toEqual(serverRules);expect(Object.keys(clientRules)).toHaveLength(116);expect(sha(clientRules)).toBe('999eff98f3839e4998368616d86e0093f21de43486a0863e450ce922b0013827');
  expect(clientRules[raw]).toEqual({target:modern,coverage:'candidate_covered'});
  for(const resolver of [clientResolve,serverResolve]){expect(resolver(raw)).toBe(modern);expect(resolver(modern)).toBe(modern);expect(resolver(raw,'from=menu')).toBe(resolver(modern,'from=menu'));expect(resolver('/pages/users/user_integral/index')).toBe('/pages/user/points');expect(resolver('/pages/activity/points_mall/index')).toBe('/pages/user/integral');expect(resolver('/pages/user/sign')).toBe('/pages/user/sign');}
  expect(fabLink(raw)).toMatchObject({target:modern,kind:'page',partial:false});
 });
 it('rejects predecessor and incomplete or tampered complete route images',()=>{
  const prior=projectPointsLedgerEntryRoutes(clientRoutes);expect(prior.size).toBe(172);expect(prior.has(raw)).toBe(false);expect(prior.has(modern)).toBe(true);
  for(const bad of [prior,new Set([...clientRoutes,'/pages/nonexistent']),new Set([...clientRoutes].filter(r=>r!==modern))])expect(()=>projectPointsLedgerEntryRoutes(bad)).toThrow('complete current registered routes differ');
 });
});
