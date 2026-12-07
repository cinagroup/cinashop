import {createHash} from 'node:crypto';
import {existsSync,readFileSync} from 'node:fs';
import {resolve} from 'node:path';
import {describe,expect,it} from 'vitest';
import {REGISTERED_PAGE_ROUTES as clientRoutes,LEGACY_ROUTE_RULES as clientRules,resolveRegisteredPageRoute as clientResolve} from '../../view/uniapp-ts/src/config/navigation';
import {REGISTERED_PAGE_ROUTES as serverRoutes,LEGACY_ROUTE_RULES as serverRules,resolveRegisteredPageRoute as serverResolve} from '../src/services/content/FabRouteRegistry';
import {fabLink} from '../src/services/admin/AdminFabSettingsInput';
import {projectRankingRefundRecordsEntryRoutes} from './helpers/rankingRefundRecordsEntryRouteBinding';
const root=resolve(import.meta.dirname,'../..');
const pairs=[{raw:'/pages/users/promoter_rank/index',modern:'/pages/user/promoterRank',title:'推广人排行'},{raw:'/pages/users/commission_rank/index',modern:'/pages/user/commissionRank',title:'佣金排行'},{raw:'/pages/users/user_return_list/index',modern:'/pages/order/refundList',title:'退款记录'}] as const;
const rawSet=new Set<string>(pairs.map(x=>x.raw));const sha=(v:unknown)=>createHash('sha256').update(JSON.stringify(v)).digest('hex');
describe('actual three independent ranking and owner refund records raw bridges and unchanged managed destinations',()=>{
 it('adds exactly three old physical pages immediately before their distinct canonical destinations and retains all177 previous ordered routes',()=>{
  const manifest=JSON.parse(readFileSync(resolve(root,'view/uniapp-ts/src/pages.json'),'utf8')),routes=manifest.pages.map((r:{path:string})=>'/'+r.path);
  expect(routes).toHaveLength(181);expect(sha(routes.filter((r:string)=>r!=='/pages/extension/news_list/index'))).toBe('eccc14374294f9e732deece10433ff48c96f4b2edc91eef29e7b96f74de18f20');expect(routes[routes.indexOf('/pages/extension/news_list/index')+1]).toBe('/pages/article/list');expect(new Set(routes).size).toBe(181);expect(sha(routes.filter((r:string)=>!rawSet.has(r)&&r!=='/pages/extension/news_list/index'))).toBe('b7e0e33d3cb011ab503f151e16648e2303d5fe3ac595b2341052926b36777cb7');
  for(const {raw,modern,title} of pairs){expect(routes[routes.indexOf(raw)+1]).toBe(modern);expect(manifest.pages.filter((r:{path:string})=>r.path===raw.slice(1))).toEqual([{path:raw.slice(1),style:{navigationBarTitleText:title}}]);expect(existsSync(resolve(root,'view/uniapp-ts/src'+raw+'.vue'))).toBe(true);}
  expect([...clientRoutes]).toEqual([...serverRoutes]);expect([...clientRoutes].sort()).toEqual([...routes].sort());expect(projectRankingRefundRecordsEntryRoutes(clientRoutes)).toEqual(projectRankingRefundRecordsEntryRoutes(serverRoutes));
 });
 it.each(pairs)('retains independent existing managed $raw → $modern alias without connecting ranking or refund scopes',({raw,modern})=>{
  expect(clientRules).toEqual(serverRules);expect(Object.keys(clientRules)).toHaveLength(116);expect(sha(clientRules)).toBe('999eff98f3839e4998368616d86e0093f21de43486a0863e450ce922b0013827');expect(clientRules[raw]).toEqual({target:modern,coverage:'candidate_covered'});
  for(const resolver of [clientResolve,serverResolve]){expect(resolver(raw)).toBe(modern);expect(resolver(modern)).toBe(modern);expect(resolver(raw,'from=menu')).toBe(resolver(modern,'from=menu'));for(const other of pairs.filter(p=>p.raw!==raw))expect(resolver(other.raw)).toBe(other.modern);}
  expect(fabLink(raw)).toMatchObject({target:modern,kind:'page',partial:false});
 });
 it('rejects predecessor, incomplete including any missing batch entry, and tampered complete route images',()=>{
  const prior=projectRankingRefundRecordsEntryRoutes(clientRoutes);expect(prior.size).toBe(177);for(const {raw,modern} of pairs){expect(prior.has(raw)).toBe(false);expect(prior.has(modern)).toBe(true);}
  for(const bad of [prior,new Set([...clientRoutes,'/pages/nonexistent']),...pairs.map(({raw})=>new Set([...clientRoutes].filter(r=>r!==raw))),...pairs.map(({modern})=>new Set([...clientRoutes].filter(r=>r!==modern)))])expect(()=>projectRankingRefundRecordsEntryRoutes(bad)).toThrow('complete current registered routes differ');
 });
});
