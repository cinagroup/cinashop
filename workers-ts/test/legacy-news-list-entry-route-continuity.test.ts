import {createHash} from 'node:crypto';
import {existsSync,readFileSync} from 'node:fs';
import {resolve} from 'node:path';
import {describe,expect,it} from 'vitest';
import {REGISTERED_PAGE_ROUTES as clientRoutes,LEGACY_ROUTE_RULES as clientRules,resolveRegisteredPageRoute as clientResolve} from '../../view/uniapp-ts/src/config/navigation';
import {REGISTERED_PAGE_ROUTES as serverRoutes,LEGACY_ROUTE_RULES as serverRules,resolveRegisteredPageRoute as serverResolve} from '../src/services/content/FabRouteRegistry';
import {fabLink} from '../src/services/admin/AdminFabSettingsInput';
import {projectLegacyNewsListEntryRoutes} from './helpers/legacyNewsListEntryRouteBinding';
const root=resolve(import.meta.dirname,'../..');
const raw='/pages/extension/news_list/index',modern='/pages/article/list',title='品牌资讯';
const sha=(v:unknown)=>createHash('sha256').update(JSON.stringify(v)).digest('hex');
describe('actual independent historical public news list raw bridge and unchanged managed article destinations',()=>{
 it('adds exactly one old physical public news page immediately before existing article list and retains exact ordered predecessor180',()=>{
  const manifest=JSON.parse(readFileSync(resolve(root,'view/uniapp-ts/src/pages.json'),'utf8')),routes=manifest.pages.map((r:{path:string})=>'/'+r.path);
  expect(routes).toHaveLength(181);expect(new Set(routes).size).toBe(181);expect(sha(routes)).toBe('719549d06e1c9a39fd1f3634c82a9e2b464566235b636c1272ba3715259db7f8');expect(sha(routes.filter((r:string)=>r!==raw))).toBe('eccc14374294f9e732deece10433ff48c96f4b2edc91eef29e7b96f74de18f20');
  expect(routes[routes.indexOf(raw)+1]).toBe(modern);expect(manifest.pages.filter((r:{path:string})=>r.path===raw.slice(1))).toEqual([{path:raw.slice(1),style:{navigationBarTitleText:title}}]);expect(existsSync(resolve(root,'view/uniapp-ts/src'+raw+'.vue'))).toBe(true);
  expect([...clientRoutes]).toEqual([...serverRoutes]);expect(sha([...clientRoutes])).toBe('9f4c5683398d0ffeca2e40a7e071ccea1283678ee9c36b28c27b8862cb46dbe0');expect(sha([...clientRoutes].filter(r=>r!==raw))).toBe('2fd2b0720b12c5e17bd24b8fc5671bff49dd7660597656cef854dd272a5ddbb7');expect([...clientRoutes].sort()).toEqual([...routes].sort());expect(projectLegacyNewsListEntryRoutes(clientRoutes)).toEqual(projectLegacyNewsListEntryRoutes(serverRoutes));
 });
 it('retains managed old news listing and separate news detail aliases without adding selector behavior or changing canonical pages',()=>{
  const detail='/pages/extension/news_details/index',detailTarget='/pages/article/detail';expect(clientRules).toEqual(serverRules);expect(Object.keys(clientRules)).toHaveLength(116);expect(sha(clientRules)).toBe('999eff98f3839e4998368616d86e0093f21de43486a0863e450ce922b0013827');expect(clientRules[raw]).toEqual({target:modern,coverage:'candidate_covered'});expect(clientRules[detail]).toEqual({target:detailTarget,coverage:'candidate_covered'});expect(clientRoutes.has(detail)).toBe(false);
  for(const resolver of [clientResolve,serverResolve]){expect(resolver(raw)).toBe(modern);expect(resolver(modern)).toBe(modern);expect(resolver(raw,'from=menu')).toBe(resolver(modern,'from=menu'));expect(resolver(detail,'id=17')).toBe(resolver(detailTarget,'id=17'));}
  expect(fabLink(raw)).toMatchObject({target:modern,kind:'page',partial:false});
 });
 it('rejects predecessor or incomplete, extra and tampered current registry images',()=>{
  const prior=projectLegacyNewsListEntryRoutes(clientRoutes);expect(prior.size).toBe(180);expect(prior.has(raw)).toBe(false);expect(prior.has(modern)).toBe(true);
  for(const bad of [prior,new Set([...clientRoutes,'/pages/nonexistent']),new Set([...clientRoutes].filter(r=>r!==modern)),new Set([...clientRoutes].filter(r=>r!==raw).concat('/pages/nonexistent'))])expect(()=>projectLegacyNewsListEntryRoutes(bad)).toThrow('complete current registered routes differ');
 });
});
