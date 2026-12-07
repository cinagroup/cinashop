import {createHash} from 'node:crypto';
import {existsSync,readFileSync} from 'node:fs';
import {resolve} from 'node:path';
import {describe,expect,it} from 'vitest';
import {REGISTERED_PAGE_ROUTES as clientRoutes,LEGACY_ROUTE_RULES as clientRules,resolveRegisteredPageRoute as clientResolve} from '../../view/uniapp-ts/src/config/navigation';
import {REGISTERED_PAGE_ROUTES as serverRoutes,LEGACY_ROUTE_RULES as serverRules,resolveRegisteredPageRoute as serverResolve} from '../src/services/content/FabRouteRegistry';
import {fabLink} from '../src/services/admin/AdminFabSettingsInput';
import {projectPaidMembershipRightsEntryRoutes} from './helpers/paidMembershipRightsEntryRouteBinding';
const root=resolve(import.meta.dirname,'../..'),raw='/pages/annex/vip_paid_rights/index',modern='/pages/user/vipRights';
const sha=(v:unknown)=>createHash('sha256').update(JSON.stringify(v)).digest('hex');
describe('actual owner-only paid-membership rights raw bridge and unchanged managed destination',()=>{
 it('adds one exact old physical page immediately before canonical and retains all171 previous ordered routes',()=>{
  const manifest=JSON.parse(readFileSync(resolve(root,'view/uniapp-ts/src/pages.json'),'utf8')),routes=manifest.pages.map((r:{path:string})=>'/'+r.path);
  expect(routes).toHaveLength(180);expect(sha(routes.filter((r:string)=>r!=='/pages/users/promoter_rank/index'&&r!=='/pages/users/commission_rank/index'&&r!=='/pages/users/user_return_list/index'))).toBe('b7e0e33d3cb011ab503f151e16648e2303d5fe3ac595b2341052926b36777cb7');expect(routes[routes.indexOf('/pages/users/promoter_rank/index')+1]).toBe('/pages/user/promoterRank');expect(routes[routes.indexOf('/pages/users/commission_rank/index')+1]).toBe('/pages/user/commissionRank');expect(routes[routes.indexOf('/pages/users/user_return_list/index')+1]).toBe('/pages/order/refundList');expect(sha(routes.filter((r:string)=>r!=='/pages/users/user_spread_money/index'&&r!=='/pages/users/promoter-list/index'&&r!=='/pages/users/promoter-order/index'&&r!=='/pages/users/promoter_rank/index'&&r!=='/pages/users/commission_rank/index'&&r!=='/pages/users/user_return_list/index'))).toBe('086c5537aae33ba8c1bf8f1d9232ce1fafbc59643185cc9bd61f2b0df0854723');expect(routes[routes.indexOf('/pages/users/user_spread_money/index')+1]).toBe('/pages/user/distributionLedgers');expect(routes[routes.indexOf('/pages/users/promoter-list/index')+1]).toBe('/pages/user/promoterPeople');expect(routes[routes.indexOf('/pages/users/promoter-order/index')+1]).toBe('/pages/user/promoterOrders');expect(sha(routes.filter((r:string)=>r!=='/pages/users/user_sgin_list/index'&&r!=='/pages/users/user_spread_money/index'&&r!=='/pages/users/promoter-list/index'&&r!=='/pages/users/promoter-order/index'&&r!=='/pages/users/promoter_rank/index'&&r!=='/pages/users/commission_rank/index'&&r!=='/pages/users/user_return_list/index'))).toBe('a9ad924a15e7eeec157776e059d805113242764085b03e8ad5b10dd1512d0596');expect(routes[routes.indexOf('/pages/users/user_sgin_list/index')+1]).toBe('/pages/user/signRecords');expect(sha(routes.filter((r:string)=>r!=='/pages/users/user_integral_detail/index'&&r!=='/pages/users/user_sgin_list/index'&&r!=='/pages/users/user_spread_money/index'&&r!=='/pages/users/promoter-list/index'&&r!=='/pages/users/promoter-order/index'&&r!=='/pages/users/promoter_rank/index'&&r!=='/pages/users/commission_rank/index'&&r!=='/pages/users/user_return_list/index'))).toBe('2ed1ca39a5abc1c3ebaa22bdd5a74aa78747545b044a2215af1fae0f6b953ea9');expect(routes[routes.indexOf('/pages/users/user_integral_detail/index')+1]).toBe('/pages/user/integralLogs');expect(new Set(routes).size).toBe(180);expect(routes[routes.indexOf(raw)+1]).toBe(modern);
  expect(sha(routes.filter((r:string)=>r!==raw&&r!=='/pages/users/user_integral_detail/index'&&r!=='/pages/users/user_sgin_list/index'&&r!=='/pages/users/user_spread_money/index'&&r!=='/pages/users/promoter-list/index'&&r!=='/pages/users/promoter-order/index'&&r!=='/pages/users/promoter_rank/index'&&r!=='/pages/users/commission_rank/index'&&r!=='/pages/users/user_return_list/index'))).toBe('b6a59e92ce1088a04dc812cea3d641087169bee64d957624a043dd2e93793a95');
  expect(manifest.pages.filter((r:{path:string})=>r.path===raw.slice(1))).toEqual([{path:raw.slice(1),style:{navigationBarTitleText:'会员权益'}}]);
  expect(existsSync(resolve(root,'view/uniapp-ts/src'+raw+'.vue'))).toBe(true);
  expect([...clientRoutes]).toEqual([...serverRoutes]);expect([...clientRoutes].sort()).toEqual([...routes].sort());
  expect(projectPaidMembershipRightsEntryRoutes(clientRoutes)).toEqual(projectPaidMembershipRightsEntryRoutes(serverRoutes));
 });
 it('preserves every managed alias and managed query forwarding to the canonical owner-only rights page',()=>{
  expect(clientRules).toEqual(serverRules);expect(Object.keys(clientRules)).toHaveLength(116);expect(sha(clientRules)).toBe('999eff98f3839e4998368616d86e0093f21de43486a0863e450ce922b0013827');
  expect(clientRules[raw]).toEqual({target:modern,coverage:'candidate_covered'});
  for(const resolver of [clientResolve,serverResolve]){expect(resolver(raw)).toBe(modern);expect(resolver(modern)).toBe(modern);expect(resolver(raw,'id=3')).toBe(modern+'?id=3');expect(resolver(raw,'from=menu')).toBe(resolver(modern,'from=menu'));}
  expect(fabLink(raw)).toMatchObject({target:modern,kind:'page',partial:false});
 });
 it('rejects predecessor and incomplete or tampered complete route images',()=>{
  const prior=projectPaidMembershipRightsEntryRoutes(clientRoutes);expect(prior.size).toBe(171);expect(prior.has(raw)).toBe(false);expect(prior.has(modern)).toBe(true);
  for(const bad of [prior,new Set([...clientRoutes,'/pages/nonexistent']),new Set([...clientRoutes].filter(r=>r!==modern))])expect(()=>projectPaidMembershipRightsEntryRoutes(bad)).toThrow('complete current registered routes differ');
 });
});
