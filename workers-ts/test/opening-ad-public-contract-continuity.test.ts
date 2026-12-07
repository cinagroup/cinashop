import {projectSpendingRecordsEntryRoutes} from './helpers/spendingRecordsEntryRouteBinding';
import {projectLegalContentEntryRoutes} from './helpers/legalContentEntryRouteBinding';
import {projectAgreementIndexEntryRoutes} from './helpers/agreementIndexEntryRouteBinding';
import {projectAgentExplanationEntryRoutes} from './helpers/agentExplanationEntryRouteBinding';
import {projectMemberClauseEntryRoutes} from './helpers/memberClauseEntryRouteBinding';
import {projectGrowthEntryRoutes} from './helpers/growthEntryRouteBinding';
import {projectWalletBillRoutes} from './helpers/walletBillRouteBinding';
import {projectOrderNoticeRoutes} from './helpers/orderNoticeRouteBinding';
import {projectRefundReferenceRoutes} from './helpers/refundReferenceRouteBinding';
import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {resolve} from 'node:path';
import {describe,expect,it} from 'vitest';
import {projectProductCommunityCompilerBudgetHistoricalInput} from './helpers/productCommunityCompilerBudgetHistoricalInput';
import {normalizeOpenAdv} from '../src/services/system/LegacyContentService';
import {REGISTERED_PAGE_ROUTES as serverRoutes,LEGACY_ROUTE_RULES as serverRules,resolveRegisteredPageRoute as serverResolve} from '../src/services/content/FabRouteRegistry';
import {REGISTERED_PAGE_ROUTES as clientRoutes,LEGACY_ROUTE_RULES as clientRules,resolveRegisteredPageRoute as clientResolve} from '../../view/uniapp-ts/src/config/navigation';
const root=resolve(import.meta.dirname,'../..');
const source=(file:string)=>projectProductCommunityCompilerBudgetHistoricalInput(file,readFileSync(resolve(root,file),'utf8'));
const sha=(value:string)=>createHash('sha256').update(value).digest('hex');
describe('opening ad unchanged producer, anonymous transport and registered home boundary',()=>{
  it('retains the complete actual public producer, route, author and anonymous client sources',()=>{
    const pins={
      'workers-ts/src/services/system/LegacyContentService.ts':'1074b9624825787a21d01be508c84baa1ce296bc4f8d396422d91e69db1d7fb9',
      'workers-ts/src/controllers/api/v1/PublicController.ts':'18e99dc0abe75256e46aa9b14c436259bf25906a84833c84a9058b6c7f1b1a3f',
      'workers-ts/src/routes/v1/index.ts':'32eb1e8edb2e831c02007634cbaee070bf4cc6eb04cd4c7c15f895daacc4e390',
      'view/admin-ts/src/pages/config/RuntimeContent.vue':'3815367f1ab3f53b3c677330bbdbb958555f332671b9d292a4d951f128cdde9c',
      'view/uniapp-ts/src/api/legacyContent.ts':'0a5483ee4bb1189ba72e6e3a84a15c7445a7dc88875e9115b1915c6d2330d8af',
      'workers-ts/src/services/content/FabRouteRegistry.ts':'fbdce073153f43527d220579319b84081bb7d2297bd9aa52043e07668ab83a93',
      'view/uniapp-ts/src/config/navigation.ts':'3b7eadd9c9b68f1eb306a88a40e2c0d0f87bee2943cba30503650cb4f675ed59',
      'view/uniapp-ts/src/pages.json':'fe3539768cad975eeba977172e52e5a6c2dbea735f75775891be37d19651171f'
    };
    for(const [file,digest] of Object.entries(pins))expect(sha(source(file)),file).toBe(digest);
    expect(source('workers-ts/src/routes/v1/index.ts')).toContain('v1Routes.get("/get_open_adv", PublicController.getOpenAdv);');
    expect(source('view/uniapp-ts/src/api/legacyContent.ts')).toContain('http.get<OpenAdvConfig>("/get_open_adv", {}, { noAuth: true });');
    expect(clientRoutes.size).toBe(174);expect(projectSpendingRecordsEntryRoutes(clientRoutes).size).toBe(170);expect(projectLegalContentEntryRoutes(clientRoutes).size).toBe(169);expect(projectAgreementIndexEntryRoutes(clientRoutes).size).toBe(168);expect(projectAgentExplanationEntryRoutes(clientRoutes).size).toBe(167);expect(projectMemberClauseEntryRoutes(clientRoutes).size).toBe(166);expect(projectGrowthEntryRoutes(clientRoutes).size).toBe(165);expect(projectWalletBillRoutes(clientRoutes).size).toBe(164);expect(projectOrderNoticeRoutes(clientRoutes).size).toBe(163);expect(projectRefundReferenceRoutes(clientRoutes).size).toBe(162);expect([...clientRoutes]).toEqual([...serverRoutes]);expect(clientRules).toEqual(serverRules);
    const guide='/pages/guide/index',home='/pages/index/index';
    expect(clientRules[guide]).toEqual({target:home,coverage:'partial_replacement'});
    expect(clientResolve(guide)).toBe(home);expect(serverResolve(guide)).toBe(home);
  });
  it('actual compatibility normalizer provides all first five positional rows, zero/duplicate IDs and fractional timing without reordering',()=>{
    const configured=[5,1,4,2,3,6].map((sort,index)=>({id:0,gid:0,sort,status:index===1?0:1,
      img:'https://cdn.example.com/card-'+index+'.png',link:'/pages/activity/index',comment:'card '+index,add_time:''}));
    const result=normalizeOpenAdv({status:1,time:2.5,interval_time:12.5,type:'pic',value:configured,video_link:''});
    expect(result).toEqual({status:1,time:2.5,interval_time:12.5,type:'pic',value:configured.slice(0,5),video_link:''});
    expect(result.value.filter(row=>row.status===1).map(row=>row.sort)).toEqual([5,4,2,3]);
    expect(normalizeOpenAdv({status:1,time:1.25,interval_time:0,type:'video',value:[],video_link:'https://cdn.example.com/presentation.mp4'})).toEqual(
      {status:1,time:1.25,interval_time:0,type:'video',value:[],video_link:'https://cdn.example.com/presentation.mp4'});
  });
});
