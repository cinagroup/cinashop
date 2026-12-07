import {createHash} from 'node:crypto';
import {existsSync,readFileSync} from 'node:fs';
import {resolve} from 'node:path';
import {describe,expect,it} from 'vitest';
import {REGISTERED_PAGE_ROUTES as clientRoutes,LEGACY_ROUTE_RULES as clientRules,resolveRegisteredPageRoute as clientResolve} from '../../view/uniapp-ts/src/config/navigation';
import {REGISTERED_PAGE_ROUTES as serverRoutes,LEGACY_ROUTE_RULES as serverRules,resolveRegisteredPageRoute as serverResolve} from '../src/services/content/FabRouteRegistry';
import {fabLink} from '../src/services/admin/AdminFabSettingsInput';
import {projectBoundedDistributionReportEntryRoutes} from './helpers/boundedDistributionReportEntryRouteBinding';
const root=resolve(import.meta.dirname,'../..');
const pairs=[{raw:'/pages/users/user_spread_money/index',modern:'/pages/user/distributionLedgers',title:'佣金记录',query:['type=1','type=2','type=4','from=menu']},{raw:'/pages/users/promoter-list/index',modern:'/pages/user/promoterPeople',title:'我的推广',query:['from=menu']},{raw:'/pages/users/promoter-order/index',modern:'/pages/user/promoterOrders',title:'分销订单',query:['from=menu']}] as const;
const rawSet=new Set<string>(pairs.map(x=>x.raw));const sha=(v:unknown)=>createHash('sha256').update(JSON.stringify(v)).digest('hex');
describe('actual three independent bounded distribution report raw bridges and unchanged managed destinations',()=>{
 it('adds exactly three old physical report pages immediately before their distinct canonical destinations and retains all174 previous ordered routes',()=>{
  const manifest=JSON.parse(readFileSync(resolve(root,'view/uniapp-ts/src/pages.json'),'utf8')),routes=manifest.pages.map((r:{path:string})=>'/'+r.path);
  expect(routes).toHaveLength(181);expect(sha(routes.filter((r:string)=>r!=='/pages/extension/news_list/index'))).toBe('eccc14374294f9e732deece10433ff48c96f4b2edc91eef29e7b96f74de18f20');expect(routes[routes.indexOf('/pages/extension/news_list/index')+1]).toBe('/pages/article/list');expect(sha(routes.filter((r:string)=>r!=='/pages/users/promoter_rank/index'&&r!=='/pages/users/commission_rank/index'&&r!=='/pages/users/user_return_list/index'&&r!=='/pages/extension/news_list/index'))).toBe('b7e0e33d3cb011ab503f151e16648e2303d5fe3ac595b2341052926b36777cb7');expect(routes[routes.indexOf('/pages/users/promoter_rank/index')+1]).toBe('/pages/user/promoterRank');expect(routes[routes.indexOf('/pages/users/commission_rank/index')+1]).toBe('/pages/user/commissionRank');expect(routes[routes.indexOf('/pages/users/user_return_list/index')+1]).toBe('/pages/order/refundList');expect(new Set(routes).size).toBe(181);expect(sha(routes.filter((r:string)=>!rawSet.has(r)&&r!=='/pages/users/promoter_rank/index'&&r!=='/pages/users/commission_rank/index'&&r!=='/pages/users/user_return_list/index'&&r!=='/pages/extension/news_list/index'))).toBe('086c5537aae33ba8c1bf8f1d9232ce1fafbc59643185cc9bd61f2b0df0854723');
  for(const {raw,modern,title} of pairs){expect(routes[routes.indexOf(raw)+1]).toBe(modern);expect(manifest.pages.filter((r:{path:string})=>r.path===raw.slice(1))).toEqual([{path:raw.slice(1),style:{navigationBarTitleText:title}}]);expect(existsSync(resolve(root,'view/uniapp-ts/src'+raw+'.vue'))).toBe(true);}
  expect([...clientRoutes]).toEqual([...serverRoutes]);expect([...clientRoutes].sort()).toEqual([...routes].sort());expect(projectBoundedDistributionReportEntryRoutes(clientRoutes)).toEqual(projectBoundedDistributionReportEntryRoutes(serverRoutes));
 });
 it.each(pairs)('retains independent existing managed $raw → $modern alias and query behavior without connecting report scopes',({raw,modern,query})=>{
  expect(clientRules).toEqual(serverRules);expect(Object.keys(clientRules)).toHaveLength(116);expect(sha(clientRules)).toBe('999eff98f3839e4998368616d86e0093f21de43486a0863e450ce922b0013827');expect(clientRules[raw]).toEqual({target:modern,coverage:'candidate_covered'});
  for(const resolver of [clientResolve,serverResolve]){expect(resolver(raw)).toBe(modern);expect(resolver(modern)).toBe(modern);for(const q of query)expect(resolver(raw,q)).toBe(resolver(modern,q));for(const other of pairs.filter(p=>p.raw!==raw))expect(resolver(other.raw)).toBe(other.modern);}
  expect(fabLink(raw)).toMatchObject({target:modern,kind:'page',partial:false});
 });
 it('rejects predecessor, incomplete including any missing batch entry, and tampered complete route images',()=>{
  const prior=projectBoundedDistributionReportEntryRoutes(clientRoutes);expect(prior.size).toBe(174);for(const {raw,modern} of pairs){expect(prior.has(raw)).toBe(false);expect(prior.has(modern)).toBe(true);}
  for(const bad of [prior,new Set([...clientRoutes,'/pages/nonexistent']),...pairs.map(({raw})=>new Set([...clientRoutes].filter(r=>r!==raw))),...pairs.map(({modern})=>new Set([...clientRoutes].filter(r=>r!==modern)))])expect(()=>projectBoundedDistributionReportEntryRoutes(bad)).toThrow('complete current registered routes differ');
 });
});
