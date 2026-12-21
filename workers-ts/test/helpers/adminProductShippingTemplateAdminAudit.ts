import { createRequire } from 'node:module';
import type { buildAdminFrontendApiAuditReport } from '../../scripts/admin-frontend-api-audit';
import { decodeMembershipAuditBytes, verifyMembershipImage } from './membershipAuditReaderSourceBinding';

type Report = ReturnType<typeof buildAdminFrontendApiAuditReport>;
type Route = Report['backend']['registeredRoutes'][number];
type Image = Parameters<typeof verifyMembershipImage>[1];
const require = createRequire(import.meta.url);
type ReportProof = {
  current: Image;
  predecessor: Image;
  routeFile: string;
  currentBackendSha256: string;
  predecessorBackendSha256: string;
  currentRouteCount: number;
  predecessorRouteCount: number;
  retainedRouteLineShifts: Array<[start: number, end: number, delta: number]>;
} & ({ insertions: Array<{ index: number; route: Route }> } | { addedRoute: { index: number; route: Route } } | { addedRoutes: { index: number; routes: Route[] } });
const {
  readAssemblyProof, projectReadAssemblyPredecessor, readConsumerRouteProof, projectAdminLegacyOperationsPredecessor, readAdminLegacyOperationsReportProof,
  projectAdminCombinationStatisticsPredecessor, readAdminCombinationStatisticsReportProof,
  projectAdminProductShippingTemplatePredecessor, readAdminProductShippingTemplateReportProof,
  projectAdminPromoterListPredecessor, readAdminPromoterListReportProof,
} = require('./adminProductShippingTemplateHistoricalInput.cjs') as {
  projectAdminProductShippingTemplatePredecessor(file: string, source: string): string;
  projectAdminLegacyOperationsPredecessor(file: string, source: string): string;
  projectReadAssemblyPredecessor(file: string, source: string): string;
  readAssemblyProof(): {
    sources: { file: string; current: Image; predecessor: Image }[];
    report: { current: Image; predecessor: Image };
  };
  readAdminLegacyOperationsReportProof(): ReportProof;
  readConsumerRouteProof(): { file: string; current: Image; predecessor: Image };
  projectAdminCombinationStatisticsPredecessor(file: string, source: string): string;
  readAdminCombinationStatisticsReportProof(): ReportProof;
  projectAdminPromoterListPredecessor(file: string, source: string): string;
  readAdminProductShippingTemplateReportProof(): ReportProof;
  readAdminPromoterListReportProof(): ReportProof;
};

const freight = readAdminProductShippingTemplateReportProof();
const promoter = readAdminPromoterListReportProof();
const combination = readAdminCombinationStatisticsReportProof();
const operations = readAdminLegacyOperationsReportProof();
export { projectReadAssemblyPredecessor, projectAdminLegacyOperationsPredecessor, projectAdminCombinationStatisticsPredecessor, projectAdminProductShippingTemplatePredecessor, projectAdminPromoterListPredecessor };

function restoreExactAddition(current: Buffer, proof: ReportProof): Buffer {
  verifyMembershipImage(current, proof.current);
  const report = JSON.parse(decodeMembershipAuditBytes(current)) as Report;
  const backend = report.backend;
  const routes = backend.registeredRoutes;
  const additions = 'insertions' in proof ? proof.insertions : 'addedRoutes' in proof
    ? proof.addedRoutes.routes.map((route, offset) => ({ index: proof.addedRoutes.index + offset, route }))
    : [proof.addedRoute];
  if (backend.file !== proof.routeFile || backend.sha256 !== proof.currentBackendSha256
    || routes.length !== proof.currentRouteCount || additions.length === 0) {
    throw Error('Exact Admin audit route differs');
  }
  let previous = routes.length;
  for (const { index, route } of [...additions].reverse()) {
    if (!Number.isSafeInteger(index) || index < 0 || index >= previous
      || JSON.stringify(routes[index]) !== JSON.stringify(route)) throw Error('Exact Admin audit route differs');
    routes.splice(index, 1);
    previous = index;
  }
  let cursor = 0;
  for (const [start, end, delta] of proof.retainedRouteLineShifts) {
    if (start !== cursor || end <= start || end > routes.length) throw Error('Exact Admin route shift differs');
    for (let i = start; i < end; i++) routes[i]!.line -= delta;
    cursor = end;
  }
  if (cursor !== routes.length || routes.length !== proof.predecessorRouteCount) {
    throw Error('Exact Admin predecessor route count differs');
  }
  backend.sha256 = proof.predecessorBackendSha256;
  const predecessor = Buffer.from(JSON.stringify(report, null, 2) + '\n');
  verifyMembershipImage(predecessor, proof.predecessor);
  return predecessor;
}

// The switch POST changes only the consumer root. Verify the entire previous
// report before applying the independent coupon/image and Admin projections.
export function restoreConsumerRouteReport(input: Buffer): Buffer {
  // The D337 read mounts only change the two root module digests in the
  // static Admin report. Reject any other change before older projections.
  const reads = readAssemblyProof();
  verifyMembershipImage(input, reads.report.current);
  const mounted = JSON.parse(decodeMembershipAuditBytes(input)) as Report;
  for (const source of reads.sources.slice(0, 2)) {
    const row = mounted.backend.rootRouteSources.find(r => r.file === source.file);
    if (row?.sha256 !== source.current.sha256) throw Error('PHP compatibility read mount differs');
    row.sha256 = source.predecessor.sha256;
  }
  input = Buffer.from(JSON.stringify(mounted, null, 2) + '\n');
  verifyMembershipImage(input, reads.report.predecessor);
  verifyMembershipImage(input, {"bytes": 985770, "sha256": "9202579cf05cc755f2e7007b486a07935cd634cc5ad1dfe2fb991e6f04e8a3cf", "gitBlobSha1": "5324bc0a1adcae145483025bb9885e823b7a108f"});
  const smsReport = JSON.parse(decodeMembershipAuditBytes(input)) as Report;
  const mount = smsReport.backend.rootRouteSources[1];
  if (mount?.file !== 'workers-ts/src/routes/index.ts' || mount.sha256 !== '4b66708619e3276bcf9bdd3f26792ce7f35873515ca4b96378aeed1dfafff212')
    throw Error('SMS notification mount differs');
  mount.sha256 = '4fb655f94e4a4ab20156987d06844bae55e45ff4e71bb063372834325a1f1c93';
  input = Buffer.from(JSON.stringify(smsReport, null, 2) + '\n');
  verifyMembershipImage(input, {
    bytes: 985770, sha256: 'f460487ea13e33f6a4e8127e48b05c66b77676091a2f5cfe529b97ab1235fa3f',
    gitBlobSha1: '8f726a2e16d72effcd78c32eaf943a0c0883c6f9',
  });
  const storeEntry = JSON.parse(decodeMembershipAuditBytes(input)) as Report;
  const storeRoot = storeEntry.backend.rootRouteSources[2];
  if (storeRoot?.file !== 'workers-ts/src/routes/v1/index.ts' || storeRoot.sha256 !== 'bb08aacc68c6cfac13906b8ed0cf7d0c5051f9c868493bba2a6468f928316036')
    throw Error('Primary store login report differs');
  storeRoot.sha256 = '64a273a5376bbd54a74d8462212ec0975b5a19d983c957b48f0757d0ac1e4afd';
  const previousReport = Buffer.from(JSON.stringify(storeEntry, null, 2) + '\n');
  verifyMembershipImage(previousReport, {
    bytes: 985770, sha256: '4378edd86b52173acdf016cca136bc342ff9561e4be35ef3e89386a3db8866d2',
    gitBlobSha1: '258181d492fe2bc39e2172a130ce0340cf71202f',
  });
  const cancellation = JSON.parse(decodeMembershipAuditBytes(previousReport)) as Report;
  const root = cancellation.backend.rootRouteSources[2];
  if (root?.file !== 'workers-ts/src/routes/v1/index.ts' || root.sha256 !== '64a273a5376bbd54a74d8462212ec0975b5a19d983c957b48f0757d0ac1e4afd')
    throw Error('Consumer cancellation report differs');
  root.sha256 = '01f6d7ca7b602fe4799537bb50f52d6654eddc450aa1571187ab9e4c1346f0ad';
  const live = Buffer.from(JSON.stringify(cancellation, null, 2) + '\n');
  verifyMembershipImage(live, {
    bytes: 985770, sha256: 'c24ad443b5b670c86d6fcc5af5f5e49108dc60f3cd0dd88d7a44995f14a365a2',
    gitBlobSha1: '4ccb72ea49af2804be18ed0cbe463c641571167a',
  });
  const physical = JSON.parse(decodeMembershipAuditBytes(live)) as Report;
  const consumerRoot = physical.backend.rootRouteSources[2];
  if (consumerRoot?.file !== 'workers-ts/src/routes/v1/index.ts'
    || consumerRoot.sha256 !== '01f6d7ca7b602fe4799537bb50f52d6654eddc450aa1571187ab9e4c1346f0ad')
    throw Error('Consumer switch report differs');
  consumerRoot.sha256 = '7f983606d429f5fea27f9c65fb27d2f8539557417aaea34e764d9abb7c6e0d47';
  const current = Buffer.from(JSON.stringify(physical, null, 2) + '\n');
  verifyMembershipImage(current, {
    bytes: 985770, sha256: 'e7dd90cc1d28c08701165fb6ada766bcca5eb49afb98e75ac0cc2d6e4b9040e5',
    gitBlobSha1: 'ec8f43595fd15a84f9f0f779f6866f9adb9035da',
  });
  const report = JSON.parse(decodeMembershipAuditBytes(current)) as Report;
  const wechatMemberCardSaveClient='view/admin-ts/src/api/wechatMemberCardSave.ts';
  const wechatMemberCardSaveCalls=[
    {"method":"POST","path":"/app/wechat/card","source":wechatMemberCardSaveClient,"line":23,"registered":true,"matchedRoute":"/app/wechat/card","matchedHandler":"AdminWechatCardSave.save","availability":"executable"},
  ];
  const wechatMemberCardSaveSources=report.frontendSources.filter(row=>row.file===wechatMemberCardSaveClient);
  if(wechatMemberCardSaveSources.length!==1 || wechatMemberCardSaveSources[0].sha256!=='75dda0c36f57d8a3f71b5d2d378e10fc6f17c1b0b8753393f6649bcc706c3afb'
    || JSON.stringify(report.calls.filter(row=>row.source===wechatMemberCardSaveClient))!==JSON.stringify(wechatMemberCardSaveCalls))
    throw Error('WeChat member card save calls differ');
  report.calls=report.calls.filter(row=>row.source!==wechatMemberCardSaveClient);
  report.frontendSources=report.frontendSources.filter(row=>row.file!==wechatMemberCardSaveClient);
  for(const key of ['callSites','pathVariants','registered','executable'] as const)report.counts[key]-=1;
  const legacySmsPayClient='view/admin-ts/src/api/legacySmsPay.ts';
  const legacySmsPayCalls=[
    {"method":"POST","path":"/notify/sms/pay_code","source":legacySmsPayClient,"line":22,"registered":true,"matchedRoute":"/notify/sms/pay_code","matchedHandler":"AdminLegacySmsPay.issue","availability":"executable"},
  ];
  const legacySmsPaySources=report.frontendSources.filter(row=>row.file===legacySmsPayClient);
  if(legacySmsPaySources.length!==1 || legacySmsPaySources[0].sha256!=='68f3fecf884515b5a509c9ec2c142f6878d598c601306a610fd7ddec01e0d23a'
    || JSON.stringify(report.calls.filter(row=>row.source===legacySmsPayClient))!==JSON.stringify(legacySmsPayCalls))
    throw Error('legacy SMS payment calls differ');
  report.calls=report.calls.filter(row=>row.source!==legacySmsPayClient);
  report.frontendSources=report.frontendSources.filter(row=>row.file!==legacySmsPayClient);
  for(const key of ['callSites','pathVariants','registered','executable'] as const)report.counts[key]-=1;
  const platformCashierClient='view/admin-ts/src/api/platformCashier.ts';
  const platformCashierCalls=[
    {"method":"GET","path":"/supplier/order/scan_list","source":platformCashierClient,"line":32,"registered":true,"matchedRoute":"/supplier/order/scan_list","matchedHandler":"AdminOfflineOrder.platformList","availability":"executable"},
    {"method":"GET","path":"/supplier/order/offline_scan","source":platformCashierClient,"line":44,"registered":true,"matchedRoute":"/supplier/order/offline_scan","matchedHandler":"AdminOfflineOrder.platformScan","availability":"executable"},
  ];
  const platformCashierSources=report.frontendSources.filter(row=>row.file===platformCashierClient);
  if(platformCashierSources.length!==1 || platformCashierSources[0].sha256!=='6843f519059db1e9344ba6086c330c9c0519162ab891dd027ee2f0b54e16f260'
    || JSON.stringify(report.calls.filter(row=>row.source===platformCashierClient))!==JSON.stringify(platformCashierCalls))
    throw Error('platform cashier calls differ');
  report.calls=report.calls.filter(row=>row.source!==platformCashierClient);
  report.frontendSources=report.frontendSources.filter(row=>row.file!==platformCashierClient);
  for(const key of ['callSites','pathVariants','registered','executable'] as const)report.counts[key]-=2;
  const onePassMealCodeClient='view/admin-ts/src/api/onePassMealCode.ts';
  const onePassMealCodeCalls=[
    {"method":"POST","path":"/serve/pay_meal","source":onePassMealCodeClient,"line":25,"registered":true,"matchedRoute":"/serve/pay_meal","matchedHandler":"AdminOnePassMealCode.issue","availability":"executable"},
  ];
  const onePassMealCodeSources=report.frontendSources.filter(row=>row.file===onePassMealCodeClient);
  if(onePassMealCodeSources.length!==1 || onePassMealCodeSources[0].sha256!=='ec3a6cfd944d89fd19dd64ea57857450a5da87c9b40c029f3281b48c0fdd2a89'
    || JSON.stringify(report.calls.filter(row=>row.source===onePassMealCodeClient))!==JSON.stringify(onePassMealCodeCalls))
    throw Error('OnePass meal code calls differ');
  report.calls=report.calls.filter(row=>row.source!==onePassMealCodeClient);
  report.frontendSources=report.frontendSources.filter(row=>row.file!==onePassMealCodeClient);
  for(const key of ['callSites','pathVariants','registered','executable'] as const)report.counts[key]-=1;
  const productErpImportClient='view/admin-ts/src/api/productErpImport.ts';
  const productErpImportCalls=[
    {"method":"POST","path":"/product/import_erp_product","source":productErpImportClient,"line":20,"registered":true,"matchedRoute":"/product/import_erp_product","matchedHandler":"AdminErpProductImport.importSheet","availability":"executable"},
  ];
  const productErpImportSources=report.frontendSources.filter(row=>row.file===productErpImportClient);
  if(productErpImportSources.length!==1 || productErpImportSources[0].sha256!=='4f7ee90605c4d4e4fe5850f86f24d4e9bee855c276722897341b7b1276286815'
    || JSON.stringify(report.calls.filter(row=>row.source===productErpImportClient))!==JSON.stringify(productErpImportCalls))
    throw Error('ERP import calls differ');
  report.calls=report.calls.filter(row=>row.source!==productErpImportClient);
  report.frontendSources=report.frontendSources.filter(row=>row.file!==productErpImportClient);
  for(const key of ['callSites','pathVariants','registered','executable'] as const)report.counts[key]-=1;
  const productRecycleClearClient='view/admin-ts/src/api/productRecycleClear.ts';
  const productRecycleClearCalls=[
    {"method":"GET","path":"/system/clear/recycle","source":productRecycleClearClient,"line":20,"registered":true,"matchedRoute":"/system/clear/:type","matchedHandler":"AdminRecycleClear.clear","availability":"executable"},
  ];
  const productRecycleClearSources=report.frontendSources.filter(row=>row.file===productRecycleClearClient);
  if(productRecycleClearSources.length!==1 || productRecycleClearSources[0].sha256!=='165de81b9251e751af53bb973947fc26c995a6159f617404143df0bcad9fe2ec'
    || JSON.stringify(report.calls.filter(row=>row.source===productRecycleClearClient))!==JSON.stringify(productRecycleClearCalls))
    throw Error('recycle bin calls differ');
  report.calls=report.calls.filter(row=>row.source!==productRecycleClearClient);
  report.frontendSources=report.frontendSources.filter(row=>row.file!==productRecycleClearClient);
  for(const key of ['callSites','pathVariants','registered','executable'] as const)report.counts[key]-=1;
  const smsRemindersClient='view/admin-ts/src/api/smsReminders.ts';
  const smsRemindersCalls=[
    {"method":"GET","path":"/serve/sms_config/edit_basics","source":smsRemindersClient,"line":20,"registered":true,"matchedRoute":"/serve/sms_config/edit_basics","matchedHandler":"AdminSmsReminder.form","availability":"executable"},
    {"method":"POST","path":"/serve/sms_config/save_basics","source":smsRemindersClient,"line":29,"registered":true,"matchedRoute":"/serve/sms_config/save_basics","matchedHandler":"AdminSmsReminder.save","availability":"executable"},
  ];
  const smsRemindersSources=report.frontendSources.filter(row=>row.file===smsRemindersClient);
  if(smsRemindersSources.length!==1 || smsRemindersSources[0].sha256!=='b17f1449657cf00870a61a93394e84d5c8b963ae9b5e844390efe7bce13628c3'
    || JSON.stringify(report.calls.filter(row=>row.source===smsRemindersClient))!==JSON.stringify(smsRemindersCalls))
    throw Error('SMS reminder calls differ');
  report.calls=report.calls.filter(row=>row.source!==smsRemindersClient);
  report.frontendSources=report.frontendSources.filter(row=>row.file!==smsRemindersClient);
  for(const key of ['callSites','pathVariants','registered','executable'] as const)report.counts[key]-=2;
  const levelTasksClient='view/admin-ts/src/api/levelTasks.ts';
  const levelTasksCalls=[
    {"method":"GET","path":"/user/user_level/task/:param","source":levelTasksClient,"line":41,"registered":true,"matchedRoute":"/user/user_level/task/:level_id","matchedHandler":"AdminLevelTask.list","availability":"executable"},
    {"method":"GET","path":"/user/user_level/create_task","source":levelTasksClient,"line":44,"registered":true,"matchedRoute":"/user/user_level/create_task","matchedHandler":"AdminLevelTask.form","availability":"executable"},
    {"method":"POST","path":"/user/user_level/save_task","source":levelTasksClient,"line":52,"registered":true,"matchedRoute":"/user/user_level/save_task","matchedHandler":"AdminLevelTask.save","availability":"executable"},
    {"method":"PUT","path":"/user/user_level/set_task/:param","source":levelTasksClient,"line":55,"registered":true,"matchedRoute":"/user/user_level/set_task/:id","matchedHandler":"AdminLevelTask.field","availability":"executable"},
    {"method":"PUT","path":"/user/user_level/set_task_show/:param/:param","source":levelTasksClient,"line":58,"registered":true,"matchedRoute":"/user/user_level/set_task_show/:id/:is_show","matchedHandler":"AdminLevelTask.show","availability":"executable"},
    {"method":"PUT","path":"/user/user_level/set_task_must/:param/:param","source":levelTasksClient,"line":61,"registered":true,"matchedRoute":"/user/user_level/set_task_must/:id/:is_must","matchedHandler":"AdminLevelTask.must","availability":"executable"},
    {"method":"DELETE","path":"/user/user_level/delete_task/:param","source":levelTasksClient,"line":64,"registered":true,"matchedRoute":"/user/user_level/delete_task/:id","matchedHandler":"AdminLevelTask.remove","availability":"executable"},
  ];
  const levelTasksSources=report.frontendSources.filter(row=>row.file===levelTasksClient);
  if(levelTasksSources.length!==1 || levelTasksSources[0].sha256!=='0b1aec147bc4dc78ae86565058b98b9e91c54458444089711756c3ed067c0687'
    || JSON.stringify(report.calls.filter(row=>row.source===levelTasksClient))!==JSON.stringify(levelTasksCalls))
    throw Error('ordinary level task calls differ');
  report.calls=report.calls.filter(row=>row.source!==levelTasksClient);
  report.frontendSources=report.frontendSources.filter(row=>row.file!==levelTasksClient);
  for(const key of ['callSites','pathVariants','registered','executable'] as const)report.counts[key]-=7;
  const withdrawalCorrectionClient='view/admin-ts/src/api/withdrawalCorrection.ts';
  const withdrawalCorrectionCalls=[
    {method:'GET',path:'/finance/extract/:param/edit',source:withdrawalCorrectionClient,line:19,registered:true,matchedRoute:'/finance/extract/:id/edit',
      matchedHandler:'AdminWithdrawalCorrection.form',availability:'executable'},
    {method:'PUT',path:'/finance/extract/:param',source:withdrawalCorrectionClient,line:35,registered:true,matchedRoute:'/finance/extract/:id',
      matchedHandler:'AdminWithdrawalCorrection.update',availability:'executable'},
  ];
  const withdrawalCorrectionSources=report.frontendSources.filter(row=>row.file===withdrawalCorrectionClient);
  if(withdrawalCorrectionSources.length!==1 || withdrawalCorrectionSources[0].sha256!=='ad04c5ee9204c4eefd7b59ffa276b6cc9308e697c3a19fc54a3e54f1fd71985d'
    || JSON.stringify(report.calls.filter(row=>row.source===withdrawalCorrectionClient))!==JSON.stringify(withdrawalCorrectionCalls))
    throw Error('withdrawal correction calls differ');
  report.calls=report.calls.filter(row=>row.source!==withdrawalCorrectionClient);
  report.frontendSources=report.frontendSources.filter(row=>row.file!==withdrawalCorrectionClient);
  for(const key of ['callSites','pathVariants','registered','executable'] as const)report.counts[key]-=2;
  const wechatNewsPushClient='view/admin-ts/src/api/wechatNewsPush.ts';
  const wechatNewsPushCalls=[
    {method:'POST',path:'/app/wechat/push',source:wechatNewsPushClient,line:21,registered:true,matchedRoute:'/app/wechat/push',
      matchedHandler:'AdminWechatPush.push',availability:'executable'},
  ];
  const wechatNewsPushSources=report.frontendSources.filter(row=>row.file===wechatNewsPushClient);
  if(wechatNewsPushSources.length!==1 || wechatNewsPushSources[0].sha256!=='6e3031c5da272b27f5c10955020d211c6c2d1e54d925f29a9ab0571db9a2c3fd'
    || JSON.stringify(report.calls.filter(row=>row.source===wechatNewsPushClient))!==JSON.stringify(wechatNewsPushCalls))
    throw Error('WeChat news push calls differ');
  report.calls=report.calls.filter(row=>row.source!==wechatNewsPushClient);
  report.frontendSources=report.frontendSources.filter(row=>row.file!==wechatNewsPushClient);
  for(const key of ['callSites','pathVariants','registered','executable'] as const)report.counts[key]-=1;
  const legacyPlatformChangeClient='view/admin-ts/src/api/legacyPlatformChange.ts';
  const legacyPlatformChangeCalls=[
    {method:'POST',path:'/serve/update_phone',source:legacyPlatformChangeClient,line:18,registered:true,matchedRoute:'/serve/update_phone',
      matchedHandler:'AdminPlatformChange.phone',availability:'executable'},
    {method:'POST',path:'/serve/modify',source:legacyPlatformChangeClient,line:19,registered:true,matchedRoute:'/serve/modify',
      matchedHandler:'AdminPlatformChange.password',availability:'executable'},
  ];
  const legacyPlatformChangeSources=report.frontendSources.filter(row=>row.file===legacyPlatformChangeClient);
  if(legacyPlatformChangeSources.length!==1 || legacyPlatformChangeSources[0].sha256!=='7d89525af330e45d446b121f0bfe5e3d00cc4644401dc4ca147f4ffbc1b191e5'
    || JSON.stringify(report.calls.filter(row=>row.source===legacyPlatformChangeClient))!==JSON.stringify(legacyPlatformChangeCalls))
    throw Error('platform change calls differ');
  report.calls=report.calls.filter(row=>row.source!==legacyPlatformChangeClient);
  report.frontendSources=report.frontendSources.filter(row=>row.file!==legacyPlatformChangeClient);
  for(const key of ['callSites','pathVariants','registered','executable'] as const)report.counts[key]-=2;
  const legacyPlatformRegistrationClient='view/admin-ts/src/api/legacyPlatformRegistration.ts';
  const legacyPlatformRegistrationCalls=[
    {method:'POST',path:'/serve/register',source:legacyPlatformRegistrationClient,line:20,registered:true,matchedRoute:'/serve/register',
      matchedHandler:'AdminSmsRegistration.platform',availability:'executable'},
  ];
  const legacyPlatformRegistrationSources=report.frontendSources.filter(row=>row.file===legacyPlatformRegistrationClient);
  if(legacyPlatformRegistrationSources.length!==1 || legacyPlatformRegistrationSources[0].sha256!=='0ad79197aa0a9699ac876c1683960dcb0d562a1fe06c20e8e30955faa103d583'
    || JSON.stringify(report.calls.filter(row=>row.source===legacyPlatformRegistrationClient))!==JSON.stringify(legacyPlatformRegistrationCalls))
    throw Error('platform registration calls differ');
  report.calls=report.calls.filter(row=>row.source!==legacyPlatformRegistrationClient);
  report.frontendSources=report.frontendSources.filter(row=>row.file!==legacyPlatformRegistrationClient);
  for(const key of ['callSites','pathVariants','registered','executable'] as const)report.counts[key]-=1;
  const legacyPlatformLoginClient='view/admin-ts/src/api/legacyPlatformLogin.ts';
  const legacyPlatformLoginCalls=[
    {method:'POST',path:'/serve/login',source:legacyPlatformLoginClient,line:15,registered:true,matchedRoute:'/serve/login',
      matchedHandler:'AdminPlatformLogin.login',availability:'executable'},
  ];
  const legacyPlatformLoginSources=report.frontendSources.filter(row=>row.file===legacyPlatformLoginClient);
  if(legacyPlatformLoginSources.length!==1 || legacyPlatformLoginSources[0].sha256!=='46826c619c40332574f2ca569f3ce4e789c11bd1d174ae9988859d147471492b'
    || JSON.stringify(report.calls.filter(row=>row.source===legacyPlatformLoginClient))!==JSON.stringify(legacyPlatformLoginCalls))
    throw Error('legacy platform login calls differ');
  report.calls=report.calls.filter(row=>row.source!==legacyPlatformLoginClient);
  report.frontendSources=report.frontendSources.filter(row=>row.file!==legacyPlatformLoginClient);
  for(const key of ['callSites','pathVariants','registered','executable'] as const)report.counts[key]-=1;
  const smsRegistrationClient='view/admin-ts/src/api/smsRegistration.ts';
  const smsRegistrationCalls=[
    {method:'POST',path:'/notify/sms/register',source:smsRegistrationClient,line:20,registered:true,matchedRoute:'/notify/sms/register',
      matchedHandler:'AdminSmsRegistration.register',availability:'executable'},
  ];
  const smsRegistrationSources=report.frontendSources.filter(row=>row.file===smsRegistrationClient);
  if(smsRegistrationSources.length!==1 || smsRegistrationSources[0].sha256!=='498caff855319f13e37d6614878ae8c7911599c80eed08e68fb8f021078c0135'
    || JSON.stringify(report.calls.filter(row=>row.source===smsRegistrationClient))!==JSON.stringify(smsRegistrationCalls))
    throw Error('SMS registration calls differ');
  report.calls=report.calls.filter(row=>row.source!==smsRegistrationClient);
  report.frontendSources=report.frontendSources.filter(row=>row.file!==smsRegistrationClient);
  for(const key of ['callSites','pathVariants','registered','executable'] as const)report.counts[key]-=1;
  const smsConnectionClient='view/admin-ts/src/api/smsConnection.ts';
  const smsConnectionCalls=[
    {method:'GET',path:'/notify/sms/logout',source:smsConnectionClient,line:21,registered:true,matchedRoute:'/notify/sms/logout',
      matchedHandler:'AdminSmsConnection.logout',availability:'executable'},
    {method:'POST',path:'/notify/sms/config',source:smsConnectionClient,line:22,registered:true,matchedRoute:'/notify/sms/config',
      matchedHandler:'AdminSmsConnection.configure',availability:'executable'},
  ];
  const smsConnectionSources=report.frontendSources.filter(row=>row.file===smsConnectionClient);
  if(smsConnectionSources.length!==1 || smsConnectionSources[0].sha256!=='b30956143e35bcbb8f2115a0794f59493f2b4fd238a22c8d4db61b3751bc5209'
    || JSON.stringify(report.calls.filter(row=>row.source===smsConnectionClient))!==JSON.stringify(smsConnectionCalls))
    throw Error('SMS connection calls differ');
  report.calls=report.calls.filter(row=>row.source!==smsConnectionClient);
  report.frontendSources=report.frontendSources.filter(row=>row.file!==smsConnectionClient);
  for(const key of ['callSites','pathVariants','registered','executable'] as const)report.counts[key]-=2;
  const legacySmsCatalogClient='view/admin-ts/src/api/legacySmsCatalog.ts';
  const legacySmsCatalogCalls=[
    {method:'GET',path:'/notify/sms/public_temp',source:legacySmsCatalogClient,line:18,registered:true,matchedRoute:'/notify/sms/public_temp',
      matchedHandler:'AdminOnePassSms.publicTemplates',availability:'executable'},
    {method:'GET',path:'/notify/sms/price',source:legacySmsCatalogClient,line:19,registered:true,matchedRoute:'/notify/sms/price',
      matchedHandler:'AdminOnePassSms.price',availability:'executable'},
  ];
  const legacySmsCatalogSources=report.frontendSources.filter(row=>row.file===legacySmsCatalogClient);
  if(legacySmsCatalogSources.length!==1 || legacySmsCatalogSources[0].sha256!=='58df31329882c21bed7f3c516cd1645b044e034c17671e9a80b67d7ecc7faec9'
    || JSON.stringify(report.calls.filter(row=>row.source===legacySmsCatalogClient))!==JSON.stringify(legacySmsCatalogCalls))
    throw Error('legacy SMS catalogs calls differ');
  report.calls=report.calls.filter(row=>row.source!==legacySmsCatalogClient);
  report.frontendSources=report.frontendSources.filter(row=>row.file!==legacySmsCatalogClient);
  for(const key of ['callSites','pathVariants','registered','executable'] as const)report.counts[key]-=2;
  const verificationClient='view/admin-ts/src/api/onePassVerification.ts';
  const verificationCalls=[
    {method:'POST',path:'/serve/captcha',source:verificationClient,line:21,registered:true,matchedRoute:'/serve/captcha',
      matchedHandler:'AdminOnePassCode.send',availability:'executable'},
    {method:'POST',path:'/notify/sms/captcha',source:verificationClient,line:23,registered:true,matchedRoute:'/notify/sms/captcha',
      matchedHandler:'AdminOnePassCode.sms',availability:'executable'},
    {method:'POST',path:'/serve/checkCode',source:verificationClient,line:24,registered:true,matchedRoute:'/serve/checkCode',
      matchedHandler:'AdminOnePassCode.check',availability:'executable'},
  ];
  const verificationSources=report.frontendSources.filter(row=>row.file===verificationClient);
  if(verificationSources.length!==1 || verificationSources[0].sha256!=='729e56f277aa02afc72abbbf31c920078d7eb3b5c954eecc78c5107c96f1224b'
    || JSON.stringify(report.calls.filter(row=>row.source===verificationClient))!==JSON.stringify(verificationCalls))
    throw Error('OnePass verification calls differ');
  report.calls=report.calls.filter(row=>row.source!==verificationClient);
  report.frontendSources=report.frontendSources.filter(row=>row.file!==verificationClient);
  for(const key of ['callSites','pathVariants','registered','executable'] as const)report.counts[key]-=3;
  const expressSetupClient='view/admin-ts/src/api/onePassExpressSetup.ts';
  const expressSetupCalls=[
    {method:'POST',path:'/serve/opn_express',source:expressSetupClient,line:10,registered:true,matchedRoute:'/serve/opn_express',
      matchedHandler:'AdminExpressSetup.setup',availability:'executable'},
  ];
  const expressSetupSources=report.frontendSources.filter(row=>row.file===expressSetupClient);
  if(expressSetupSources.length!==1 || expressSetupSources[0].sha256!=='b7588697210388adf68d7184596e87fb928318e04940c7db46c4802417bb769f'
    || JSON.stringify(report.calls.filter(row=>row.source===expressSetupClient))!==JSON.stringify(expressSetupCalls))
    throw Error('express setup calls differ');
  report.calls=report.calls.filter(row=>row.source!==expressSetupClient);
  report.frontendSources=report.frontendSources.filter(row=>row.file!==expressSetupClient);
  for(const key of ['callSites','pathVariants','registered','executable'] as const)report.counts[key]-=1;
  const smsSettingClient='view/admin-ts/src/api/onePassSmsSettings.ts';
  const smsSettingCalls=[
    {method:'GET',path:'/serve/sms/open',source:smsSettingClient,line:23,registered:true,matchedRoute:'/serve/sms/open',
      matchedHandler:'AdminSmsSettings.open',availability:'executable'},
    {method:'PUT',path:'/serve/sms/sign',source:smsSettingClient,line:24,registered:true,matchedRoute:'/serve/sms/sign',
      matchedHandler:'AdminSmsSettings.sign',availability:'executable'},
  ];
  const smsSettingSources=report.frontendSources.filter(row=>row.file===smsSettingClient);
  if(smsSettingSources.length!==1 || smsSettingSources[0].sha256!=='26031706be0a52b82241fc9635ea1d27d66c279380449c46b52465da327d850c'
    || JSON.stringify(report.calls.filter(row=>row.source===smsSettingClient))!==JSON.stringify(smsSettingCalls))
    throw Error('SMS settings calls differ');
  report.calls=report.calls.filter(row=>row.source!==smsSettingClient);
  report.frontendSources=report.frontendSources.filter(row=>row.file!==smsSettingClient);
  for(const key of ['callSites','pathVariants','registered','executable'] as const)report.counts[key]-=2;
  const activationClient='view/admin-ts/src/api/onePassActivation.ts';
  const activationCalls=[
    {method:'GET',path:'/serve/open',source:activationClient,line:10,registered:true,matchedRoute:'/serve/open',
      matchedHandler:'AdminOnePassActivation.open',availability:'executable'},
  ];
  const activationSources=report.frontendSources.filter(row=>row.file===activationClient);
  if(activationSources.length!==1 || activationSources[0].sha256!=='7aa04644064fb22a0aeedef41c696c5efd0bf3a3ac4cbc3881ce3687b8957b76'
    || JSON.stringify(report.calls.filter(row=>row.source===activationClient))!==JSON.stringify(activationCalls))
    throw Error('OnePass activation calls differ');
  report.calls=report.calls.filter(row=>row.source!==activationClient);
  report.frontendSources=report.frontendSources.filter(row=>row.file!==activationClient);
  for(const key of ['callSites','pathVariants','registered','executable'] as const)report.counts[key]-=1;
  const mealClient='view/admin-ts/src/api/onePassMeals.ts';
  const mealCalls=[
    {method:'GET',path:'/serve/meal_list',source:mealClient,line:13,registered:true,matchedRoute:'/serve/meal_list',
      matchedHandler:'AdminServeExpress.meals',availability:'executable'},
  ];
  const mealSources=report.frontendSources.filter(row=>row.file===mealClient);
  if(mealSources.length!==1 || mealSources[0].sha256!=='836ec697715be41994ba85ec3737b922a5a618ca328ff2033ea43398822ac484'
    || JSON.stringify(report.calls.filter(row=>row.source===mealClient))!==JSON.stringify(mealCalls))
    throw Error('OnePass meal calls differ');
  report.calls=report.calls.filter(row=>row.source!==mealClient);
  report.frontendSources=report.frontendSources.filter(row=>row.file!==mealClient);
  for(const key of ['callSites','pathVariants','registered','executable'] as const)report.counts[key]-=1;
  const smsApplyClient='view/admin-ts/src/api/smsApplication.ts';
  const smsApplyCalls=[
    {method:'POST',path:'/notify/sms/temp',source:smsApplyClient,line:21,registered:true,matchedRoute:'/notify/sms/temp',
      matchedHandler:'AdminSmsApplication.notification',availability:'executable'},
    {method:'POST',path:'/serve/sms/apply',source:smsApplyClient,line:22,registered:true,matchedRoute:'/serve/sms/apply',
      matchedHandler:'AdminSmsApplication.service',availability:'executable'},
  ];
  const smsApplySources=report.frontendSources.filter(row=>row.file===smsApplyClient);
  if(smsApplySources.length!==1 || smsApplySources[0].sha256!=='e7f8c7d45690a55f7c4003a6906cb8c76193909dc6692a672794e36dcaa8bcc9'
    || JSON.stringify(report.calls.filter(row=>row.source===smsApplyClient))!==JSON.stringify(smsApplyCalls))
    throw Error('SMS application calls differ');
  report.calls=report.calls.filter(row=>row.source!==smsApplyClient);
  report.frontendSources=report.frontendSources.filter(row=>row.file!==smsApplyClient);
  for(const key of ['callSites','pathVariants','registered','executable'] as const)report.counts[key]-=2;
  const accountClient='view/admin-ts/src/api/onePassAccount.ts';
  const accountCalls=[
    {method:'GET',path:'/serve/info',source:accountClient,line:21,registered:true,matchedRoute:'/serve/info',
      matchedHandler:'AdminServeExpress.account',availability:'executable'},
    {method:'GET',path:'/serve/dump_open',source:accountClient,line:33,registered:true,matchedRoute:'/serve/dump_open',
      matchedHandler:'AdminServeExpress.dumpOpen',availability:'executable'},
  ];
  const accountSources=report.frontendSources.filter(row=>row.file===accountClient);
  if(accountSources.length!==1 || accountSources[0].sha256!=='3437def12e824a8fd4cdd6b6986f355a1b1e6a1ee3e60b18d226e71e7d673dba'
    || JSON.stringify(report.calls.filter(row=>row.source===accountClient))!==JSON.stringify(accountCalls))
    throw Error('Platform account calls differ');
  report.calls=report.calls.filter(row=>row.source!==accountClient);
  report.frontendSources=report.frontendSources.filter(row=>row.file!==accountClient);
  for(const key of ['callSites','pathVariants','registered','executable'] as const)report.counts[key]-=2;
  const promotionMode='view/admin-ts/src/api/promotionMode.ts';
  const promotionCall={method:'GET',path:'/agent/promoter/mode/:param',source:promotionMode,line:23,registered:true,
    matchedRoute:'/agent/promoter/mode/:type',matchedHandler:'AdminPromotionMode.read',availability:'executable'};
  const promotionPage='view/admin-ts/src/pages/agent/AgentList.vue';
  const promotionCalls=report.calls.filter(row=>row.source===promotionMode);
  const pages=report.frontendSources.filter(row=>row.file===promotionPage);
  if(report.frontendSources.filter(row=>row.file===promotionMode).length!==1 || promotionCalls.length!==1 ||
    pages.length!==1 || pages[0].sha256!=='9fb4b145dd56747d0c87abc98c5f58faa2d57bee650503d71635d21889b21d2c' ||
    Object.entries(promotionCall).some(([key,val])=>promotionCalls[0][key as keyof typeof promotionCall]!==val))
    throw Error('Promotion mode call differs');
  pages[0].sha256='88ed4d8afffe60edc7b78861c84b3df27e58bfbb5eb5be8d2b8d54325c518ff4';
  report.calls=report.calls.filter(row=>row.source!==promotionMode);
  report.frontendSources=report.frontendSources.filter(row=>row.file!==promotionMode);
  for(const key of ['callSites','pathVariants','registered','executable'] as const)report.counts[key]--;
  const imageDownload='view/admin-ts/src/api/attachmentDownload.ts';
  const imageDownloadCall={method:'GET',path:'/download',source:imageDownload,line:27,registered:true,
    matchedRoute:'/download',matchedHandler:'AdminAttachmentDownload.download',availability:'executable'};
  const imageDownloadCalls=report.calls.filter(row=>row.source===imageDownload);
  if(report.frontendSources.filter(row=>row.file===imageDownload).length!==1 || imageDownloadCalls.length!==1 ||
    Object.entries(imageDownloadCall).some(([key,val])=>imageDownloadCalls[0][key as keyof typeof imageDownloadCall]!==val))
    throw Error('Attachment download call differs');
  report.calls=report.calls.filter(row=>row.source!==imageDownload);
  report.frontendSources=report.frontendSources.filter(row=>row.file!==imageDownload);
  for(const key of ['callSites','pathVariants','registered','executable'] as const)report.counts[key]--;
  const routeDirectory='view/admin-ts/src/api/routeDirectory.ts';
  const routeDirectoryCall={method:'GET',path:'/r',source:routeDirectory,line:7,registered:true,
    matchedRoute:'/r',matchedHandler:'AdminRouteDirectory.list',availability:'executable'};
  const routeDirectoryCalls=report.calls.filter(row=>row.source===routeDirectory);
  if(report.frontendSources.filter(row=>row.file===routeDirectory).length!==1 || routeDirectoryCalls.length!==1 ||
    Object.entries(routeDirectoryCall).some(([key,val])=>routeDirectoryCalls[0][key as keyof typeof routeDirectoryCall]!==val))
    throw Error('Route directory call differs');
  report.calls=report.calls.filter(row=>row.source!==routeDirectory);
  report.frontendSources=report.frontendSources.filter(row=>row.file!==routeDirectory);
  for(const key of ['callSites','pathVariants','registered','executable'] as const)report.counts[key]--;
  const waybillQueue='view/admin-ts/src/api/queueWaybill.ts';
  const waybillCalls=[
    {method:'GET',path:'/queue/stop/wrong_queue/:param',source:waybillQueue,line:30,registered:true,
      matchedRoute:'/queue/stop/wrong_queue/:id',matchedHandler:'AdminManualQueueRetry.stop',availability:'executable'},
    {method:'GET',path:'/queue/again/do_queue/:param/8',source:waybillQueue,line:31,registered:true,
      matchedRoute:'/queue/again/do_queue/:id/:type',matchedHandler:'AdminManualQueueRetry.retry',availability:'executable'},
  ];
  const actualQueue=report.calls.filter(row=>row.source===waybillQueue);
  if(report.frontendSources.filter(row=>row.file===waybillQueue).length!==1 || actualQueue.length!==2 ||
    actualQueue.some((row,i)=>Object.entries(waybillCalls[i]).some(([key,val])=>row[key as keyof typeof row]!==val)))
    throw Error('Waybill queue calls differ');
  report.calls=report.calls.filter(row=>row.source!==waybillQueue);
  report.frontendSources=report.frontendSources.filter(row=>row.file!==waybillQueue);
  for(const key of ['callSites','pathVariants','registered','executable'] as const)report.counts[key]-=2;
  const manualRetryClient='view/admin-ts/src/api/manualQueueRetry.ts';
  const manualRetryCalls=report.calls.filter(row=>row.source===manualRetryClient);
  if(manualRetryCalls.length!==1 || report.frontendSources.filter(row=>row.file===manualRetryClient).length!==1 ||
    manualRetryCalls.some(row=>row.method!=='GET' || row.line!==26 || row.availability!=='executable' || !row.registered ||
      row.path!=='/queue/again/do_queue/:param/:param' || row.matchedRoute!=='/queue/again/do_queue/:id/:type' ||
      row.matchedHandler!=='AdminManualQueueRetry.retry'))throw Error('Queue retry caller differs');
  report.calls=report.calls.filter(row=>row.source!==manualRetryClient);
  report.frontendSources=report.frontendSources.filter(row=>row.file!==manualRetryClient);
  for(const key of ['callSites','pathVariants','registered','executable'] as const)report.counts[key]--;
  const inventoryClient='view/admin-ts/src/api/storageInventory.ts';
  const inventoryCalls=report.calls.filter(row=>row.source===inventoryClient);
  if(inventoryCalls.length!==1 || report.frontendSources.filter(row=>row.file===inventoryClient).length!==1 ||
    inventoryCalls.some(row=>row.method!=='PUT' || row.line!==21 || row.availability!=='executable' || !row.registered ||
      row.path!=='/setting/config/storage/synch/:param' || row.matchedRoute!=='/setting/config/storage/synch/:type' ||
      row.matchedHandler!=='AdminStorageInventory.sync'))throw Error('Storage inventory caller differs');
  report.calls=report.calls.filter(row=>row.source!==inventoryClient);
  report.frontendSources=report.frontendSources.filter(row=>row.file!==inventoryClient);
  for(const key of ['callSites','pathVariants','registered','executable'] as const)report.counts[key]--;
  const cancellationClient='view/admin-ts/src/api/cityCancellation.ts';
  const cancellationCalls=report.calls.filter(row=>row.source===cancellationClient);
  if(cancellationCalls.length!==1 || report.frontendSources.filter(row=>row.file===cancellationClient).length!==1 ||
    cancellationCalls.some(row=>row.method!=='POST' || row.line!==30 || row.availability!=='executable' || !row.registered ||
      row.path!=='/order/delivery_order/cancel/:param' || row.matchedRoute!=='/order/delivery_order/cancel/:id' ||
      row.matchedHandler!=='AdminCityCancelForm.cancel'))throw Error('Dada cancellation caller differs');
  report.calls=report.calls.filter(row=>row.source!==cancellationClient);
  report.frontendSources=report.frontendSources.filter(row=>row.file!==cancellationClient);
  for(const key of ['callSites','pathVariants','registered','executable'] as const)report.counts[key]--;
  const scheduleClient='view/admin-ts/src/api/shelfSchedule.ts';
  const schedule=report.calls.filter(row=>row.source===scheduleClient);
  if(schedule.length!==2 || report.frontendSources.filter(row=>row.file===scheduleClient).length!==1 ||
    schedule.some((row,i)=>row.method!=='POST' || row.line!==38+i || row.availability!=='executable' || !row.registered ||
      row.path!=='/system/timer/'+(i?'save':'update/:param') || row.matchedRoute!=='/system/timer/'+(i?'save':'update/:id') ||
      row.matchedHandler!=='AdminShelfSchedule.'+(i?'save':'update')))throw Error('Shelf schedule callers differ');
  report.calls=report.calls.filter(row=>row.source!==scheduleClient);
  report.frontendSources=report.frontendSources.filter(row=>row.file!==scheduleClient);
  for(const key of ['callSites','pathVariants','registered','executable'] as const)report.counts[key]-=2;
  const shelfTimerClient = 'view/admin-ts/src/api/shelfTimer.ts';
  const shelfTimer = report.calls.filter(row => row.source === shelfTimerClient);
  if (shelfTimer.length !== 1 || shelfTimer[0].method !== 'GET' || shelfTimer[0].path !== '/system/timer/set_show/:param/:param'
    || shelfTimer[0].matchedRoute !== '/system/timer/set_show/:id/:is_show' || shelfTimer[0].matchedHandler !== 'AdminShelfTimer.setOpen'
    || shelfTimer[0].availability !== 'executable' || report.frontendSources.filter(row => row.file === shelfTimerClient).length !== 1)
    throw Error('Shelf timer caller differs');
  report.calls = report.calls.filter(row => row.source !== shelfTimerClient);
  report.frontendSources = report.frontendSources.filter(row => row.file !== shelfTimerClient);
  for (const key of ['callSites','pathVariants','registered','executable'] as const) report.counts[key]--;
  const warmStockClient = 'view/admin-ts/src/api/marketingStockWarm.ts';
  const warmStock = report.calls.filter(row => row.source === warmStockClient);
  if (warmStock.length !== 1 || warmStock[0].method !== 'POST' || warmStock[0].path !== '/system/hot_product_stock'
    || warmStock[0].matchedRoute !== '/system/hot_product_stock' || warmStock[0].matchedHandler !== 'AdminMarketingStock.warm'
    || warmStock[0].availability !== 'executable' || report.frontendSources.filter(row => row.file === warmStockClient).length !== 1)
    throw Error('Stock warmer caller differs');
  report.calls = report.calls.filter(row => row.source !== warmStockClient);
  report.frontendSources = report.frontendSources.filter(row => row.file !== warmStockClient);
  for (const key of ['callSites','pathVariants','registered','executable'] as const) report.counts[key]--;
  const storeLoginClient = 'view/admin-ts/src/api/primaryStoreLogin.ts';
  const storeLogin = report.calls.filter(row => row.source === storeLoginClient);
  if (storeLogin.length !== 1 || storeLogin[0].method !== 'GET' || storeLogin[0].path !== '/store/store/login/:param'
    || storeLogin[0].matchedRoute !== '/store/store/login/:id' || storeLogin[0].matchedHandler !== 'PrimaryStoreLogin.entry'
    || storeLogin[0].availability !== 'executable' || report.frontendSources.filter(row => row.file === storeLoginClient).length !== 1)
    throw Error('Store login caller differs');
  report.calls = report.calls.filter(row => row.source !== storeLoginClient);
  report.frontendSources = report.frontendSources.filter(row => row.file !== storeLoginClient);
  for (const key of ['callSites','pathVariants','registered','executable'] as const) report.counts[key]--;
  const usageClient = 'view/admin-ts/src/api/onePassUsage.ts';
  const usage = report.calls.filter(row => row.source === usageClient);
  if (usage.length !== 1 || usage[0].method !== 'GET' || usage[0].path !== '/serve/record'
    || usage[0].matchedRoute !== '/serve/record' || usage[0].matchedHandler !== 'AdminServeExpress.records'
    || usage[0].availability !== 'executable' || report.frontendSources.filter(row => row.file === usageClient).length !== 1)
    throw Error('Logistics usage caller differs');
  report.calls = report.calls.filter(row => row.source !== usageClient);
  report.frontendSources = report.frontendSources.filter(row => row.file !== usageClient);
  for (const key of ['callSites','pathVariants','registered','executable'] as const) report.counts[key]--;
  const directStorageClient = 'view/admin-ts/src/api/directStorage.ts';
  const directStorageCalls = report.calls.filter(row => row.source === directStorageClient);
  if (directStorageCalls.length !== 1 || directStorageCalls[0].method !== 'GET' || directStorageCalls[0].path !== '/setting/config/storage/save_type/1'
    || directStorageCalls[0].matchedRoute !== '/setting/config/storage/save_type/:type' || directStorageCalls[0].matchedHandler !== 'AdminDirectStorage.restore'
    || directStorageCalls[0].availability !== 'executable' || report.frontendSources.filter(row => row.file === directStorageClient).length !== 1)
    throw Error('Direct storage caller differs');
  report.calls = report.calls.filter(row => row.source !== directStorageClient);
  report.frontendSources = report.frontendSources.filter(row => row.file !== directStorageClient);
  for (const key of ['callSites','pathVariants','registered','executable'] as const) report.counts[key] -= 1;
  const supplierEntryClient = 'view/admin-ts/src/api/supplierLogin.ts';
  const supplierEntryCalls = report.calls.filter(row => row.source === supplierEntryClient);
  if (supplierEntryCalls.length !== 1 || supplierEntryCalls[0].method !== 'GET' || supplierEntryCalls[0].path !== '/supplier/supplier/login/:param'
    || supplierEntryCalls[0].matchedRoute !== '/supplier/supplier/login/:id' || supplierEntryCalls[0].matchedHandler !== 'AdminSupplierLogin.entry'
    || supplierEntryCalls[0].availability !== 'executable' || report.frontendSources.filter(row => row.file === supplierEntryClient).length !== 1)
    throw Error('Supplier login caller differs');
  report.calls = report.calls.filter(row => row.source !== supplierEntryClient);
  report.frontendSources = report.frontendSources.filter(row => row.file !== supplierEntryClient);
  for (const key of ['callSites','pathVariants','registered','executable'] as const) report.counts[key] -= 1;
  const serviceEntryClient = 'view/admin-ts/src/api/serviceLogin.ts';
  const serviceEntryCalls = report.calls.filter(row => row.source === serviceEntryClient);
  if (serviceEntryCalls.length !== 1 || serviceEntryCalls[0].method !== 'GET' || serviceEntryCalls[0].path !== '/app/wechat/kefu/login/:param'
    || serviceEntryCalls[0].matchedRoute !== '/app/wechat/kefu/login/:id' || serviceEntryCalls[0].matchedHandler !== 'AdminKefuLogin.entry'
    || serviceEntryCalls[0].availability !== 'executable' || report.frontendSources.filter(row => row.file === serviceEntryClient).length !== 1)
    throw Error('Service login caller differs');
  report.calls = report.calls.filter(row => row.source !== serviceEntryClient);
  report.frontendSources = report.frontendSources.filter(row => row.file !== serviceEntryClient);
  for (const key of ['callSites','pathVariants','registered','executable'] as const) report.counts[key] -= 1;
  const removalClient = 'view/admin-ts/src/api/userRemoval.ts';
  const removalCalls = report.calls.filter(row => row.source === removalClient);
  if (removalCalls.length !== 1 || removalCalls[0].method !== 'DELETE' || removalCalls[0].path !== '/user/user/:param'
    || removalCalls[0].matchedRoute !== '/user/user/:id' || removalCalls[0].matchedHandler !== 'AdminUserRemoval.remove'
    || removalCalls[0].availability !== 'executable' || report.frontendSources.filter(row => row.file === removalClient).length !== 1)
    throw Error('User removal caller differs');
  report.calls = report.calls.filter(row => row.source !== removalClient);
  report.frontendSources = report.frontendSources.filter(row => row.file !== removalClient);
  for (const key of ['callSites','pathVariants','registered','executable'] as const) report.counts[key] -= 1;
  const productPurgeClient = 'view/admin-ts/src/api/productPurge.ts';
  const deletes = report.calls.filter(row => row.source === productPurgeClient);
  if (deletes.length !== 1 || deletes[0].method !== 'DELETE' || deletes[0].path !== '/product/product/thorough/:param'
    || deletes[0].matchedRoute !== '/product/product/thorough/:id' || deletes[0].matchedHandler !== 'AdminProductPurge.thorough'
    || deletes[0].availability !== 'executable' || report.frontendSources.filter(row => row.file === productPurgeClient).length !== 1)
    throw Error('Product purge caller differs');
  report.calls = report.calls.filter(row => row.source !== productPurgeClient);
  report.frontendSources = report.frontendSources.filter(row => row.file !== productPurgeClient);
  for (const key of ['callSites','pathVariants','registered','executable'] as const) report.counts[key] -= 1;
  const reasons = 'view/admin-ts/src/api/cityCancelForm.ts';
  const forms = report.calls.filter(row => row.source === reasons);
  if (forms.length !== 1 || forms[0].method !== 'GET' || forms[0].path !== '/order/delivery_order/cancelForm/:param'
    || forms[0].matchedRoute !== '/order/delivery_order/cancelForm/:id' || forms[0].matchedHandler !== 'AdminCityCancelForm.form'
    || forms[0].availability !== 'executable' || report.frontendSources.filter(row => row.file === reasons).length !== 1)
    throw Error('City cancellation form caller differs');
  report.calls = report.calls.filter(row => row.source !== reasons);
  report.frontendSources = report.frontendSources.filter(row => row.file !== reasons);
  for (const key of ['callSites','pathVariants','registered','executable'] as const) report.counts[key] -= 1;
  const replyClient = 'view/admin-ts/src/api/replyCode.ts';
  const reply = report.calls.filter(row => row.source === replyClient);
  if (reply.length !== 1 || reply[0].method !== 'GET' || reply[0].path !== '/app/wechat/code_reply/:param'
    || reply[0].matchedHandler !== 'AdminLegacyWechatContent.replyCode' || reply[0].availability !== 'executable'
    || report.frontendSources.filter(row => row.file === replyClient).length !== 1) throw Error('Reply image client differs');
  report.calls = report.calls.filter(row => row.source !== replyClient);
  report.frontendSources = report.frontendSources.filter(row => row.file !== replyClient);
  for (const key of ['callSites','pathVariants','registered','executable'] as const) report.counts[key] -= 1;
  const login = report.calls.filter(row => row.source === 'view/admin-ts/src/api/onePassSms.ts' && row.path === '/notify/sms/is_login');
  if (login.length !== 1 || login[0].method !== 'GET' || login[0].matchedHandler !== 'AdminOnePassSms.login'
    || login[0].availability !== 'executable') throw Error('SMS login client differs');
  report.calls = report.calls.filter(row => row !== login[0]);
  for (const key of ['callSites','pathVariants','registered','executable'] as const) report.counts[key] -= 1;
  const liveFile = 'view/admin-ts/src/api/liveCatalog.ts';
  const liveCalls = report.calls.filter(row=>row.source===liveFile);
  if (report.frontendSources.filter(row=>row.file===liveFile).length!==1 || liveCalls.length!==5 ||
    liveCalls[0].method!=='POST' || liveCalls[0].path!=='/live/room/add_goods' || liveCalls[0].matchedHandler!=='AdminLiveCatalog.importGoods' ||
    liveCalls[1].method!=='DELETE' || liveCalls[1].path!=='/live/goods/del/:param' || liveCalls[1].matchedHandler!=='AdminLiveCatalog.remove' ||
    liveCalls[2].method!=='POST' || liveCalls[2].path!=='/live/goods/create' || liveCalls[2].matchedHandler!=='AdminLiveCatalog.create' ||
    liveCalls[3].method!=='POST' || liveCalls[3].path!=='/live/goods/add' || liveCalls[3].matchedHandler!=='AdminLiveCatalog.save' ||
    liveCalls[4].method!=='POST' || liveCalls[4].path!=='/live/room/add' || liveCalls[4].matchedHandler!=='AdminLiveCatalog.createRoom' ||
    liveCalls.some(row=>row.availability!=='executable')) throw Error('Live catalogue client differs');
  report.calls = report.calls.filter(row=>row.source!==liveFile);
  report.frontendSources = report.frontendSources.filter(row=>row.file!==liveFile);
  for(const key of ['callSites','pathVariants','registered','executable'] as const) report.counts[key]-=5;
  const reviewFile = 'view/admin-ts/src/api/liveGoodsReview.ts';
  const reviewCalls = report.calls.filter(row=>row.source===reviewFile);
  if (report.frontendSources.filter(row=>row.file===reviewFile).length!==1 || reviewCalls.length!==2 ||
    reviewCalls[0].path!=='/live/goods/audit/:param' || reviewCalls[0].matchedHandler!=='AdminLiveGoodsReview.audit' ||
    reviewCalls[1].path!=='/live/goods/resestAudit/:param' || reviewCalls[1].matchedHandler!=='AdminLiveGoodsReview.withdraw' ||
    reviewCalls.some(row=>row.method!=='GET' || row.availability!=='executable')) throw Error('Live goods review client differs');
  report.calls = report.calls.filter(row=>row.source!==reviewFile);
  report.frontendSources = report.frontendSources.filter(row=>row.file!==reviewFile);
  for(const key of ['callSites','pathVariants','registered','executable'] as const) report.counts[key]-=2;
  const statusFile = 'view/admin-ts/src/api/storageStatus.ts';
  const statusCalls = report.calls.filter(row=>row.source===statusFile);
  if (report.frontendSources.filter(row=>row.file===statusFile).length!==1 || statusCalls.length!==2 ||
    statusCalls[0].method!=='GET' || statusCalls[0].path!=='/setting/config/storage' ||
    statusCalls[0].matchedHandler!=='AdminLegacyStorage.list' || statusCalls[1].method!=='PUT' ||
    statusCalls[1].path!=='/setting/config/storage/status/:param' || statusCalls[1].matchedHandler!=='AdminStorageHistory.status' ||
    statusCalls.some(row=>row.availability!=='executable')) throw Error('Storage status client differs');
  report.calls = report.calls.filter(row=>row.source!==statusFile);
  report.frontendSources = report.frontendSources.filter(row=>row.file!==statusFile);
  for(const key of ['callSites','pathVariants','registered','executable'] as const) report.counts[key]-=2;
  const backupDownload = 'view/admin-ts/src/api/backupDownload.ts';
  const downloads = report.calls.filter(row=>row.source===backupDownload);
  if (report.frontendSources.filter(row=>row.file===backupDownload).length!==1 || downloads.length!==1 ||
    downloads[0].method!=='GET' || downloads[0].path!=='/backup/download' ||
    downloads[0].matchedHandler!=='AdminDatabaseCatalog.download' || downloads[0].availability!=='executable')
    throw Error('Backup download client differs');
  report.calls = report.calls.filter(row=>row.source!==backupDownload);
  report.frontendSources = report.frontendSources.filter(row=>row.file!==backupDownload);
  for(const key of ['callSites','pathVariants','registered','executable'] as const) report.counts[key]--;
  const syncClient = 'view/admin-ts/src/api/wechatTemplateSync.ts';
  const syncCalls = report.calls.filter(row=>row.source===syncClient);
  if (report.frontendSources.filter(row=>row.file===syncClient).length!==1 || syncCalls.length!==2 ||
    ['routine','wechat'].some((channel,i)=>syncCalls[i].method!=='GET' || syncCalls[i].path!=='/app/'+channel+'/syncSubscribe'
      || syncCalls[i].matchedHandler!=='AdminWechatTemplateSync.'+channel || syncCalls[i].availability!=='executable'))
    throw Error('WeChat sync client differs');
  report.calls = report.calls.filter(row=>row.source!==syncClient);
  report.frontendSources = report.frontendSources.filter(row=>row.file!==syncClient);
  for(const key of ['callSites','pathVariants','registered','executable'] as const) report.counts[key]-=2;
  const cityPurge = 'view/admin-ts/src/api/cityCache.ts';
  const purge = report.calls.filter(row=>row.source===cityPurge);
  if (report.frontendSources.filter(row=>row.file===cityPurge).length!==1 || purge.length!==1
    || purge[0].method!=='GET' || purge[0].path!=='/setting/city/clean_cache'
    || purge[0].availability!=='executable' || purge[0].matchedHandler!=='AdminSystemCache.clearCity')
    throw Error('Admin city cache client differs');
  report.calls = report.calls.filter(row=>row.source!==cityPurge);
  report.frontendSources = report.frontendSources.filter(row=>row.file!==cityPurge);
  for(const key of ['callSites','pathVariants','registered','executable'] as const) report.counts[key]--;
  const delivery = 'view/admin-ts/src/api/membershipCardExport.ts';
  const cardSteps = report.calls.filter(row=>row.source===delivery);
  if (report.frontendSources.filter(row=>row.file===delivery).length!==1
    || cardSteps.some(row=>row.availability!=='executable') ||
    cardSteps.map(row=>row.method+' '+row.path+'='+row.matchedHandler).join(',')!==
      'POST /user/member_batch/save/0=AdminLegacyMembership.batch,GET /export/memberCard/:param=AdminLegacyMembership.exportCards')
    throw Error('Admin first delivery client differs');
  report.calls=report.calls.filter(row=>row.source!==delivery);
  report.frontendSources=report.frontendSources.filter(row=>row.file!==delivery);
  for(const key of ['callSites','pathVariants','registered','executable'] as const) report.counts[key]-=2;
  const pointClient='view/admin-ts/src/api/pointRecord.ts';
  const pointCalls=report.calls.filter(row=>row.source===pointClient);
  const pointPaths=[
    ['GET','/marketing/point_record','/marketing/point_record','AdminPointRecord.list'],
    ['POST','/marketing/point_record/remark/:param','/marketing/point_record/remark/:id','AdminPointRecord.remark'],
  ];
  if (report.frontendSources.filter(row=>row.file===pointClient).length!==1 || pointCalls.length!==2 ||
    pointCalls.some((row,i)=>row.method!==pointPaths[i][0] || row.availability!=='executable' ||
      row.path!==pointPaths[i][1] || row.matchedRoute!==pointPaths[i][2] ||
      row.matchedHandler!==pointPaths[i][3])) throw Error('Admin point record calls differ');
  report.calls=report.calls.filter(row=>row.source!==pointClient);
  report.frontendSources=report.frontendSources.filter(row=>row.file!==pointClient);
  for(const key of ['callSites','pathVariants','registered','executable'] as const) report.counts[key]-=2;
  const conversationClient='view/admin-ts/src/api/serviceConversation.ts';
  const conversationCalls=report.calls.filter(row=>row.source===conversationClient);
  const conversationPaths=[
    ['/app/wechat/kefu','/app/wechat/kefu','AdminServiceDirectory.list'],
    ['/app/wechat/kefu/record/:param','/app/wechat/kefu/record/:id','AdminServiceConversation.records'],
    ['/app/wechat/kefu/chat_list','/app/wechat/kefu/chat_list','AdminServiceConversation.dialogue'],
  ];
  if (report.frontendSources.filter(row=>row.file===conversationClient).length!==1 || conversationCalls.length!==3 ||
    conversationCalls.some((row,i)=>row.method!=='GET' || row.availability!=='executable' ||
      row.path!==conversationPaths[i][0] || row.matchedRoute!==conversationPaths[i][1] ||
      row.matchedHandler!==conversationPaths[i][2])) throw Error('Admin conversation review calls differ');
  report.calls=report.calls.filter(row=>row.source!==conversationClient);
  report.frontendSources=report.frontendSources.filter(row=>row.file!==conversationClient);
  for(const key of ['callSites','pathVariants','registered','executable'] as const) report.counts[key]-=3;
  const legacyQueueClearClient='view/admin-ts/src/api/legacyQueueClear.ts';
  const legacyQueueClearCalls=report.calls.filter(row=>row.source===legacyQueueClearClient);
  if (report.frontendSources.filter(row=>row.file===legacyQueueClearClient).length!==1 || legacyQueueClearCalls.length!==1
    || legacyQueueClearCalls[0].availability!=='executable' || legacyQueueClearCalls[0].method!=='GET'
    || legacyQueueClearCalls[0].path!=='/queue/del/wrong_queue/:param/:param' || legacyQueueClearCalls[0].matchedRoute!=='/queue/del/wrong_queue/:id/:type'
    || legacyQueueClearCalls[0].matchedHandler!=='AdminLegacyQueueClear.clear') throw Error('Admin legacy failed queue cleanup call differs');
  report.calls=report.calls.filter(row=>row.source!==legacyQueueClearClient);
  report.frontendSources=report.frontendSources.filter(row=>row.file!==legacyQueueClearClient);
  for(const key of ['callSites','pathVariants','registered','executable'] as const) report.counts[key]--;
  const legacyTimerDeletionClient='view/admin-ts/src/api/legacyTimerDeletion.ts';
  const legacyTimerDeletionCalls=report.calls.filter(row=>row.source===legacyTimerDeletionClient);
  if (report.frontendSources.filter(row=>row.file===legacyTimerDeletionClient).length!==1 || legacyTimerDeletionCalls.length!==1
    || legacyTimerDeletionCalls[0].availability!=='executable' || legacyTimerDeletionCalls[0].method!=='GET'
    || legacyTimerDeletionCalls[0].path!=='/system/timer/del/:param' || legacyTimerDeletionCalls[0].matchedRoute!=='/system/timer/del/:id'
    || legacyTimerDeletionCalls[0].matchedHandler!=='AdminLegacyTimerDeletion.remove') throw Error('Admin legacy timer deletion call differs');
  report.calls=report.calls.filter(row=>row.source!==legacyTimerDeletionClient);
  report.frontendSources=report.frontendSources.filter(row=>row.file!==legacyTimerDeletionClient);
  for(const key of ['callSites','pathVariants','registered','executable'] as const) report.counts[key]--;
  const cityDeliveryRemovalClient='view/admin-ts/src/api/cityDeliveryRemoval.ts';
  const cityDeliveryRemovalCalls=report.calls.filter(row=>row.source===cityDeliveryRemovalClient);
  if (report.frontendSources.filter(row=>row.file===cityDeliveryRemovalClient).length!==1 || cityDeliveryRemovalCalls.length!==1
    || cityDeliveryRemovalCalls[0].availability!=='executable' || cityDeliveryRemovalCalls[0].method!=='DELETE'
    || cityDeliveryRemovalCalls[0].path!=='/order/delivery_order/:param' || cityDeliveryRemovalCalls[0].matchedRoute!=='/order/delivery_order/:id'
    || cityDeliveryRemovalCalls[0].matchedHandler!=='AdminCityDeliveryRemoval.remove') throw Error('Admin city delivery archive call differs');
  report.calls=report.calls.filter(row=>row.source!==cityDeliveryRemovalClient);
  report.frontendSources=report.frontendSources.filter(row=>row.file!==cityDeliveryRemovalClient);
  for(const key of ['callSites','pathVariants','registered','executable'] as const) report.counts[key]--;
  const shipmentCancellationClient='view/admin-ts/src/api/shipmentCancellation.ts';
  const shipmentCancellationCalls=report.calls.filter(row=>row.source===shipmentCancellationClient);
  if (report.frontendSources.filter(row=>row.file===shipmentCancellationClient).length!==1 || shipmentCancellationCalls.length!==1
    || shipmentCancellationCalls[0].availability!=='executable' || shipmentCancellationCalls[0].method!=='POST'
    || shipmentCancellationCalls[0].path!=='/order/shipment_cancel_order/:param' || shipmentCancellationCalls[0].matchedRoute!=='/order/shipment_cancel_order/:id'
    || shipmentCancellationCalls[0].matchedHandler!=='AdminLegacyMerchantShipment.cancel') throw Error('Admin shipment cancellation call differs');
  report.calls=report.calls.filter(row=>row.source!==shipmentCancellationClient);
  report.frontendSources=report.frontendSources.filter(row=>row.file!==shipmentCancellationClient);
  for(const key of ['callSites','pathVariants','registered','executable'] as const) report.counts[key]--;
  const uploadOriginClient='view/admin-ts/src/api/uploadOrigin.ts';
  const uploadOriginCalls=report.calls.filter(row=>row.source===uploadOriginClient);
  if (report.frontendSources.filter(row=>row.file===uploadOriginClient).length!==1 || uploadOriginCalls.length!==1
    || uploadOriginCalls[0].availability!=='executable' || uploadOriginCalls[0].method!=='POST'
    || uploadOriginCalls[0].path!=='/system/replace_site_url' || uploadOriginCalls[0].matchedRoute!=='/system/replace_site_url'
    || uploadOriginCalls[0].matchedHandler!=='AdminUploadOrigin.replace') throw Error('Admin upload domain call differs');
  report.calls=report.calls.filter(row=>row.source!==uploadOriginClient);
  report.frontendSources=report.frontendSources.filter(row=>row.file!==uploadOriginClient);
  for(const key of ['callSites','pathVariants','registered','executable'] as const) report.counts[key]--;
  const logArchiveClient='view/admin-ts/src/api/systemLogArchive.ts';
  const logArchiveCalls=report.calls.filter(row=>row.source===logArchiveClient);
  if (report.frontendSources.filter(row=>row.file===logArchiveClient).length!==1 || logArchiveCalls.length!==1
    || logArchiveCalls[0].availability!=='executable' || logArchiveCalls[0].method!=='GET'
    || logArchiveCalls[0].path!=='/system/refresh_cache/log' || logArchiveCalls[0].matchedRoute!=='/system/refresh_cache/log'
    || logArchiveCalls[0].matchedHandler!=='AdminSystemLogArchive.clear') throw Error('Admin system log archive call differs');
  report.calls=report.calls.filter(row=>row.source!==logArchiveClient);
  report.frontendSources=report.frontendSources.filter(row=>row.file!==logArchiveClient);
  for(const key of ['callSites','pathVariants','registered','executable'] as const) report.counts[key]--;
  const deletionClient='view/admin-ts/src/api/rechargeDeletion.ts';
  const deletionCalls=report.calls.filter(row=>row.source===deletionClient);
  if (report.frontendSources.filter(row=>row.file===deletionClient).length!==1 || deletionCalls.length!==1
    || deletionCalls[0].availability!=='executable' || deletionCalls[0].method!=='DELETE'
    || deletionCalls[0].path!=='/finance/recharge/:param' || deletionCalls[0].matchedRoute!=='/finance/recharge/:id'
    || deletionCalls[0].matchedHandler!=='AdminRechargeDeletion.remove') throw Error('Admin recharge deletion call differs');
  report.calls=report.calls.filter(row=>row.source!==deletionClient);
  report.frontendSources=report.frontendSources.filter(row=>row.file!==deletionClient);
  for(const key of ['callSites','pathVariants','registered','executable'] as const) report.counts[key]--;
  const profileClient='view/admin-ts/src/api/storageProfile.ts';
  const profileCalls=report.calls.filter(row=>row.source===profileClient);
  if (report.frontendSources.filter(row=>row.file===profileClient).length!==1 || profileCalls.length!==2
    || ['form/:param','config'].some((suffix,i)=>{
      const row=profileCalls[i];
      return row.availability!=='executable' || row.method!==(i?'POST':'GET') || row.path!=='/setting/config/storage/'+suffix
        || row.path.replace(':param',':type')!==row.matchedRoute || row.matchedHandler!=='AdminStorageProfile.'+(i?'save':'form');
    })) throw Error('Admin storage profile calls differ');
  report.calls=report.calls.filter(row=>row.source!==profileClient);
  report.frontendSources=report.frontendSources.filter(row=>row.file!==profileClient);
  for(const key of ['callSites','pathVariants','registered','executable'] as const) report.counts[key]-=2;
  const tableArchiveClient = 'view/admin-ts/src/api/databaseArchive.ts';
  const tableArchiveCalls = report.calls.filter(row=>row.source===tableArchiveClient);
  if (report.frontendSources.filter(row=>row.file===tableArchiveClient).length!==1 || tableArchiveCalls.length!==2
    || ['backup','import'].some((op,i)=>{
      const row=tableArchiveCalls[i];
      return row.availability!=='executable' || row.method!==(i?'POST':'PUT') || row.path!=='/system/backup/'+op
        || row.path!==row.matchedRoute || row.matchedHandler!=='AdminDatabaseCatalog.'+(i?'restore':op);
    })) throw Error('Admin table archive calls differ');
  report.calls=report.calls.filter(row=>row.source!==tableArchiveClient);
  report.frontendSources=report.frontendSources.filter(row=>row.file!==tableArchiveClient);
  for(const key of ['callSites','pathVariants','registered','executable'] as const) report.counts[key]-=2;
  const maintenanceClient = 'view/admin-ts/src/api/databaseMaintenance.ts';
  const maintenanceCalls = report.calls.filter(row=>row.source===maintenanceClient);
  if (report.frontendSources.filter(row=>row.file===maintenanceClient).length!==1 || maintenanceCalls.length!==2
    || ['optimize','repair'].some((op,i)=>{
      const row=maintenanceCalls[i];
      return row.availability!=='executable' || row.method!=='PUT' || row.path!=='/system/backup/'+op
        || row.path!==row.matchedRoute || row.matchedHandler!=='AdminDatabaseCatalog.'+op;
    })) throw Error('Admin table maintenance calls differ');
  report.calls=report.calls.filter(row=>row.source!==maintenanceClient);
  report.frontendSources=report.frontendSources.filter(row=>row.file!==maintenanceClient);
  for(const key of ['callSites','pathVariants','registered','executable'] as const) report.counts[key]-=2;
  const chatCreateClient = 'view/admin-ts/src/api/workChatCreate.ts';
  const chatCreateCalls = report.calls.filter(row=>row.source===chatCreateClient);
  if (report.frontendSources.filter(row=>row.file===chatCreateClient).length!==1 || chatCreateCalls.length!==2
    || chatCreateCalls.some(row=>row.availability!=='executable' || row.path!=='/work/group_template_chat' || row.path!==row.matchedRoute)
    || chatCreateCalls[0].method!=='GET' || chatCreateCalls[0].matchedHandler!=='AdminLegacyWorkDirectory.templates'
    || chatCreateCalls[1].method!=='POST' || chatCreateCalls[1].matchedHandler!=='AdminLegacyWorkDirectory.createTemplate')
    throw Error('Admin work group chat creation calls differ');
  report.calls=report.calls.filter(row=>row.source!==chatCreateClient);
  report.frontendSources=report.frontendSources.filter(row=>row.file!==chatCreateClient);
  for(const key of ['callSites','pathVariants','registered','executable'] as const) report.counts[key]-=2;
  const channelClient = 'view/admin-ts/src/api/workChannelCreate.ts';
  const channelCalls = report.calls.filter(row=>row.source===channelClient);
  if (report.frontendSources.filter(row=>row.file===channelClient).length!==1 || channelCalls.length!==2
    || channelCalls.some(row=>row.availability!=='executable' || row.path!=='/work/channel/code' || row.path!==row.matchedRoute)
    || channelCalls[0].method!=='GET' || channelCalls[0].matchedHandler!=='AdminLegacyWorkDirectory.channels'
    || channelCalls[1].method!=='POST' || channelCalls[1].matchedHandler!=='AdminLegacyWorkDirectory.createChannel')
    throw Error('Admin work channel creation calls differ');
  report.calls=report.calls.filter(row=>row.source!==channelClient);
  report.frontendSources=report.frontendSources.filter(row=>row.file!==channelClient);
  for(const key of ['callSites','pathVariants','registered','executable'] as const) report.counts[key]-=2;
  const reminderClient = 'view/admin-ts/src/api/workGroupReminder.ts';
  const reminderCalls = report.calls.filter(row=>row.source===reminderClient);
  if (report.frontendSources.filter(row=>row.file===reminderClient).length!==1
    || reminderCalls.some(row=>row.availability!=='executable' || row.path!==row.matchedRoute?.replace(':id',':param'))
    || reminderCalls.map(row=>row.method+' '+row.path+'='+row.matchedHandler).join(',')!==
      'GET /work/group_template/:param=AdminWorkTemplateHistory.client,GET /work/group_template_chat/:param=AdminWorkTemplateHistory.chat,POST /work/group_template/sendMessage=AdminWorkTemplateHistory.remind')
    throw Error('Admin work reminder calls differ');
  report.calls=report.calls.filter(row=>row.source!==reminderClient);
  report.frontendSources=report.frontendSources.filter(row=>row.file!==reminderClient);
  for(const key of ['callSites','pathVariants','registered','executable'] as const) report.counts[key]-=3;
  const chatClient = 'view/admin-ts/src/api/workChatTemplateDelete.ts';
  const chatCalls = report.calls.filter(row=>row.source===chatClient);
  if (report.frontendSources.filter(row=>row.file===chatClient).length!==1 || chatCalls.length!==2
    || chatCalls.some(row=>row.availability!=='executable' || row.path!=='/work/group_template_chat/:param'
      || row.matchedRoute!=='/work/group_template_chat/:id')
    || chatCalls[0].method!=='GET' || chatCalls[0].matchedHandler!=='AdminWorkTemplateHistory.chat'
    || chatCalls[1].method!=='DELETE' || chatCalls[1].matchedHandler!=='AdminWorkTemplateHistory.remove')
    throw Error('Admin chat template removal calls differ');
  report.calls=report.calls.filter(row=>row.source!==chatClient);
  report.frontendSources=report.frontendSources.filter(row=>row.file!==chatClient);
  for(const key of ['callSites','pathVariants','registered','executable'] as const) report.counts[key]-=2;
  const eraseClient = 'view/admin-ts/src/api/backupErase.ts';
  const eraseCalls = report.calls.filter(row=>row.source===eraseClient);
  if (report.frontendSources.filter(row=>row.file===eraseClient).length!==1 || eraseCalls.length!==1
    || eraseCalls[0].availability!=='executable' || eraseCalls[0].method!=='DELETE'
    || eraseCalls[0].path!=='/system/backup/del_file' || eraseCalls[0].matchedHandler!=='AdminDatabaseCatalog.erase')
    throw Error('Admin backup erasure calls differ');
  report.calls=report.calls.filter(row=>row.source!==eraseClient);
  report.frontendSources=report.frontendSources.filter(row=>row.file!==eraseClient);
  for(const key of ['callSites','pathVariants','registered','executable'] as const) report.counts[key]--;
  const followerClient = 'view/admin-ts/src/api/wechatFollowerSync.ts';
  const followerCalls = report.calls.filter(row=>row.source===followerClient);
  if (report.frontendSources.filter(row=>row.file===followerClient).length!==1 || followerCalls.length!==1
    || followerCalls[0].availability!=='executable' || followerCalls[0].method!=='GET'
    || followerCalls[0].path!=='/user/user/syncUsers' || followerCalls[0].matchedHandler!=='AdminWechatFollowerSync.sync')
    throw Error('Admin official followers calls differ');
  report.calls=report.calls.filter(row=>row.source!==followerClient);
  report.frontendSources=report.frontendSources.filter(row=>row.file!==followerClient);
  for(const key of ['callSites','pathVariants','registered','executable'] as const) report.counts[key]--;
  const crawlFile = 'view/admin-ts/src/api/productCrawl.ts';
  const previewCalls = report.calls.filter(row=>row.source===crawlFile);
  if (report.frontendSources.filter(row=>row.file===crawlFile).length!==1 || previewCalls.length!==1
    || previewCalls[0].availability!=='executable' || previewCalls[0].method!=='POST'
    || previewCalls[0].path!=='/product/crawl' || previewCalls[0].matchedHandler!=='AdminLegacyProductCopyConfig.crawl')
    throw Error('Admin product crawl calls differ');
  report.calls=report.calls.filter(row=>row.source!==crawlFile);
  report.frontendSources=report.frontendSources.filter(row=>row.file!==crawlFile);
  for(const key of ['callSites','pathVariants','registered','executable'] as const) report.counts[key]--;
  const pushFile = 'view/admin-ts/src/api/outPush.ts';
  const pushSteps = report.calls.filter(row=>row.source===pushFile);
  if (report.frontendSources.filter(row=>row.file===pushFile).length!==1
    || pushSteps.some(row=>row.availability!=='executable')
    || pushSteps.map(row=>row.method+' '+row.path+'='+row.matchedHandler).join(',')!==
      'GET /setting/system_out/info/:param=AdminLegacyOutRead.accountInfo,POST /setting/system_out/text_out_url=AdminOutPush.probe,PUT /setting/system_out/set_up/:param=AdminOutPush.save')
    throw Error('Admin push editor calls differ');
  report.calls=report.calls.filter(row=>row.source!==pushFile);
  report.frontendSources=report.frontendSources.filter(row=>row.file!==pushFile);
  for(const key of ['callSites','pathVariants','registered','executable'] as const) report.counts[key]-=3;
  const registration = 'view/admin-ts/src/api/storageCreation.ts';
  const storageSteps = report.calls.filter(row=>row.source===registration);
  if (report.frontendSources.filter(row=>row.file===registration).length!==1
    || storageSteps.some(row=>row.availability!=='executable')
    || storageSteps.map(row=>row.method+' '+row.path+'='+row.matchedHandler).join(',')!==
      'GET /setting/config/storage/create/:param=AdminStorageCreation.form,POST /setting/config/storage/:param=AdminStorageCreation.save')
    throw Error('Admin storage creation client differs');
  report.calls=report.calls.filter(row=>row.source!==registration);
  report.frontendSources=report.frontendSources.filter(row=>row.file!==registration);
  for(const key of ['callSites','pathVariants','registered','executable'] as const) report.counts[key]-=2;
  const collection = 'view/admin-ts/src/api/orderOffline.ts';
  const confirmations = report.calls.filter(row=>row.source===collection);
  if (report.frontendSources.filter(row=>row.file===collection).length!==1
    || confirmations.some(row=>row.method!=='POST'||row.availability!=='executable')
    || confirmations.map(row=>row.path+'='+row.matchedHandler).join(',')!==
      '/supplier/order/pay_offline/:param=AdminLegacyOfflinePayment.confirmSupplier,/order/pay_offline/:param=AdminLegacyOfflinePayment.confirm')
    throw Error('Admin offline payment client differs');
  report.calls=report.calls.filter(row=>row.source!==collection);
  report.frontendSources=report.frontendSources.filter(row=>row.file!==collection);
  for(const key of ['callSites','pathVariants','registered','executable'] as const) report.counts[key]-=2;
  const loginSms = 'view/admin-ts/src/api/loginSms.ts';
  const smsSteps = report.calls.filter(row=>row.source===loginSms);
  if (report.frontendSources.filter(row=>row.file===loginSms).length!==1
    || smsSteps.some(row=>row.method!=='POST'||row.availability!=='executable')
    || smsSteps.map(row=>row.path+'='+row.matchedHandler).join(',')!==
      '/login/secure=AdminController.loginSecure,/verify=AdminController.loginVerify,/login=AdminController.adminLogin,/mobile_login=AdminPhoneAccess.login,/reset_pwd=AdminPhoneAccess.reset')
    throw Error('Admin SMS verification client differs');
  report.calls=report.calls.filter(row=>row.source!==loginSms);
  report.frontendSources=report.frontendSources.filter(row=>row.file!==loginSms);
  for(const key of ['callSites','pathVariants','registered','executable'] as const) report.counts[key]-=5;
  const captchaClient = 'view/admin-ts/src/api/loginCaptcha.ts';
  const handlers = report.calls.filter(row=>row.source===captchaClient).map(row=>row.matchedHandler);
  const policies = report.backend.registeredRoutes.filter(row=>row.path==='/is_captcha');
  if (handlers.join(',') !== 'AdminLoginCaptcha.enabled,AdminLoginCaptcha.imageCode,AdminLoginCaptcha.challenge,AdminLoginCaptcha.verify,AdminController.adminLogin'
    || report.frontendSources.filter(row=>row.file===captchaClient).length!==1
    || policies.length!==1 || policies[0].method!=='POST' || policies[0].handler!=='AdminLoginCaptcha.enabled')
    throw Error('Admin login puzzle bindings differ');
  policies[0].handler = '(c) =>\n  c.json({ status: 200, msg: "ok", data: { is_captcha: false } })';
  report.calls = report.calls.filter(row=>row.source!==captchaClient);
  report.frontendSources = report.frontendSources.filter(row=>row.file!==captchaClient);
  for (const key of ['callSites','pathVariants','registered','executable'] as const) report.counts[key] -= 5;
  const routineClient = 'view/admin-ts/src/api/routinePackage.ts';
  const packageCalls = report.calls.filter(row => row.source === routineClient);
  if (packageCalls.length !== 2 || packageCalls[0].matchedHandler !== 'AdminRoutinePackage.info'
    || packageCalls[1].matchedHandler !== 'AdminRoutinePackage.download'
    || report.frontendSources.filter(row => row.file === routineClient).length !== 1) throw Error('Routine package client differs');
  report.calls = report.calls.filter(row => row.source !== routineClient);
  report.frontendSources = report.frontendSources.filter(row => row.file !== routineClient);
  for (const key of ['callSites','pathVariants','registered','executable'] as const) report.counts[key] -= 2;
  const cacheClient = 'view/admin-ts/src/api/systemCache.ts';
  const cacheCalls = report.calls.filter(row => row.source === cacheClient);
  if (cacheCalls.length !== 1 || cacheCalls[0].matchedHandler !== 'AdminSystemCache.clear'
    || report.frontendSources.filter(row => row.file === cacheClient).length !== 1) throw Error('System cache client differs');
  report.calls = report.calls.filter(row => row.source !== cacheClient);
  report.frontendSources = report.frontendSources.filter(row => row.file !== cacheClient);
  for (const key of ['callSites','pathVariants','registered','executable'] as const) report.counts[key] -= 1;
  const saveClient = 'view/admin-ts/src/api/productCollectionSave.ts';
  const saveCalls = report.calls.filter(row => row.source === saveClient);
  if (saveCalls.length !== 1 || saveCalls[0].matchedHandler !== 'AdminLegacyProductCopyConfig.save'
    || report.frontendSources.filter(row => row.file === saveClient).length !== 1) throw Error('Collection save client differs');
  report.calls = report.calls.filter(row => row.source !== saveClient);
  report.frontendSources = report.frontendSources.filter(row => row.file !== saveClient);
  for (const key of ['callSites','pathVariants','registered','executable'] as const) report.counts[key] -= 1;
  const collectionClient = 'view/admin-ts/src/api/productCollection.ts';
  const collectionCalls = report.calls.filter(row => row.source === collectionClient);
  if (collectionCalls.length !== 1 || collectionCalls[0].matchedHandler !== 'AdminLegacyProductCopyConfig.collect'
    || report.frontendSources.filter(row => row.file === collectionClient).length !== 1) throw Error('Collection client differs');
  report.calls = report.calls.filter(row => row.source !== collectionClient);
  report.frontendSources = report.frontendSources.filter(row => row.file !== collectionClient);
  for (const key of ['callSites','pathVariants','registered','executable'] as const) report.counts[key] -= 1;
  const archiveClient = 'view/admin-ts/src/api/databaseBackups.ts';
  const archiveCalls = report.calls.filter(row => row.source === archiveClient);
  if (archiveCalls.length !== 1 || archiveCalls[0].matchedHandler !== 'AdminDatabaseCatalog.files'
    || report.frontendSources.filter(row => row.file === archiveClient).length !== 1) throw Error('Archive client differs');
  report.calls = report.calls.filter(row => row.source !== archiveClient);
  report.frontendSources = report.frontendSources.filter(row => row.file !== archiveClient);
  for (const key of ['callSites','pathVariants','registered','executable'] as const) report.counts[key] -= 1;
  const smsClient = 'view/admin-ts/src/api/onePassSms.ts';
  const noticeTemplates = report.calls.filter(row => row.source === smsClient && row.path === '/notify/sms/temp');
  if (noticeTemplates.length !== 1 || noticeTemplates[0].method !== 'GET' ||
    noticeTemplates[0].matchedHandler !== 'AdminOnePassSms.notificationTemplates' || noticeTemplates[0].availability !== 'executable')
    throw Error('Notification SMS templates client differs');
  report.calls = report.calls.filter(row => row !== noticeTemplates[0]);
  for (const key of ['callSites', 'pathVariants', 'registered', 'executable'] as const) report.counts[key] -= 1;
  const sms = report.calls.filter(row => row.source === smsClient);
  if (JSON.stringify(sms.map(row => row.matchedHandler)) !== JSON.stringify(['AdminOnePassSms.account','AdminOnePassSms.quota',
    'AdminOnePassSms.templates','AdminOnePassSms.applications']) || report.frontendSources.filter(row => row.file === smsClient).length !== 1)
    throw Error('SMS directory client differs');
  report.calls = report.calls.filter(row => row.source !== smsClient);
  report.frontendSources = report.frontendSources.filter(row => row.file !== smsClient);
  for (const key of ['callSites', 'pathVariants', 'registered', 'executable'] as const) report.counts[key] -= 4;
  const expressClient = 'view/admin-ts/src/api/serveExpress.ts';
  const directory = report.calls.filter(row => row.source === expressClient);
  if (JSON.stringify(directory.map(row => row.matchedHandler)) !== JSON.stringify(['AdminServeExpress.companies',
    'AdminServeExpress.templates']) || report.frontendSources.filter(row => row.file === expressClient).length !== 1)
    throw Error('Service logistics directory client differs');
  report.calls = report.calls.filter(row => row.source !== expressClient);
  report.frontendSources = report.frontendSources.filter(row => row.file !== expressClient);
  for (const key of ['callSites', 'pathVariants', 'registered', 'executable'] as const) report.counts[key] -= 2;
  const groupClient = 'view/admin-ts/src/api/groupDefinition.ts';
  const groups = report.calls.filter(row => row.source === groupClient);
  if (JSON.stringify(groups.map(row => row.matchedHandler)) !== JSON.stringify(['AdminLegacyGroupCatalog.createForm',
    'AdminLegacyGroupCatalog.create','AdminLegacyGroupCatalog.remove'])
    || report.frontendSources.filter(row => row.file === groupClient).length !== 1) throw Error('Group definition client differs');
  report.calls = report.calls.filter(row => row.source !== groupClient);
  report.frontendSources = report.frontendSources.filter(row => row.file !== groupClient);
  for (const key of ['callSites', 'pathVariants', 'registered', 'executable'] as const) report.counts[key] -= 3;
  const cityRemoval = 'view/admin-ts/src/api/cityRemoval.ts';
  const removals = report.calls.filter(row => row.source === cityRemoval);
  if (removals.length !== 1 || removals[0].matchedHandler !== 'AdminCityDefinition.remove'
    || report.frontendSources.filter(row => row.file === cityRemoval).length !== 1) throw Error('City removal client differs');
  report.calls = report.calls.filter(row => row.source !== cityRemoval);
  report.frontendSources = report.frontendSources.filter(row => row.file !== cityRemoval);
  for (const key of ['callSites', 'pathVariants', 'registered', 'executable'] as const) report.counts[key]--;
  const configImage = 'view/admin-ts/src/api/configImage.ts';
  const uploads = report.calls.filter(row => row.source === configImage);
  if (uploads.length !== 1 || uploads[0].matchedHandler !== 'AdminConfigImage.upload'
    || report.frontendSources.filter(row => row.file === configImage).length !== 1) throw Error('Config image client differs');
  report.calls = report.calls.filter(row => row.source !== configImage);
  report.frontendSources = report.frontendSources.filter(row => row.file !== configImage);
  for (const key of ['callSites', 'pathVariants', 'registered', 'executable'] as const) report.counts[key]--;
  const fileClient = 'view/admin-ts/src/api/fileSnapshot.ts';
  const files = report.calls.filter(row => row.source === fileClient);
  if (files.length !== 1 || files[0].matchedHandler !== 'AdminFileSnapshot.list'
    || report.frontendSources.filter(row => row.file === fileClient).length !== 1) throw Error('File snapshot client differs');
  report.calls = report.calls.filter(row => row.source !== fileClient);
  report.frontendSources = report.frontendSources.filter(row => row.file !== fileClient);
  for (const key of ['callSites', 'pathVariants', 'registered', 'executable'] as const) report.counts[key]--;
  const storage = 'view/admin-ts/src/api/storageHistory.ts';
  const storageCalls = report.calls.filter(row => row.source === storage);
  if (storageCalls.length !== 3 || storageCalls.some((row,i) => row.matchedHandler !== ['AdminStorageHistory.form',
    'AdminStorageHistory.update', 'AdminStorageHistory.remove'][i])
    || report.frontendSources.filter(row => row.file === storage).length !== 1) throw Error('Storage history client differs');
  report.calls = report.calls.filter(row => row.source !== storage);
  report.frontendSources = report.frontendSources.filter(row => row.file !== storage);
  for (const key of ['callSites', 'pathVariants', 'registered', 'executable'] as const) report.counts[key] -= 3;
  const city = 'view/admin-ts/src/api/cityDefinition.ts';
  const cityCalls = report.calls.filter(row => row.source === city);
  if (cityCalls.length !== 3 || cityCalls.some((row,i) => row.matchedHandler !== ['AdminCityDefinition.add',
    'AdminCityDefinition.edit', 'AdminCityDefinition.save'][i])
    || report.frontendSources.filter(row => row.file === city).length !== 1) throw Error('City definition client differs');
  report.calls = report.calls.filter(row => row.source !== city);
  report.frontendSources = report.frontendSources.filter(row => row.file !== city);
  for (const key of ['callSites', 'pathVariants', 'registered', 'executable'] as const) report.counts[key] -= 3;
  const catalog = 'view/admin-ts/src/api/databaseCatalog.ts';
  const catalogCalls = report.calls.filter(row => row.source === catalog);
  if (catalogCalls.length !== 2 || catalogCalls[0].matchedHandler !== 'AdminDatabaseCatalog.list'
    || catalogCalls[1].matchedHandler !== 'AdminDatabaseCatalog.detail'
    || report.frontendSources.filter(row => row.file === catalog).length !== 1) throw Error('Database catalog client differs');
  report.calls = report.calls.filter(row => row.source !== catalog);
  report.frontendSources = report.frontendSources.filter(row => row.file !== catalog);
  for (const key of ['callSites', 'pathVariants', 'registered', 'executable'] as const) report.counts[key] -= 2;
  const video = 'view/admin-ts/src/api/productVideoUpload.ts';
  const videoCalls = report.calls.filter(row => row.source === video && row.path === '/product/product/get_temp_keys');
  const videoSources = report.frontendSources.filter(row => row.file === video);
  if (videoCalls.length !== 1 || videoCalls[0].matchedHandler !== 'AdminProductVideo.tempKeys' || videoSources.length !== 1)
    throw Error('Video upload key client differs');
  report.calls = report.calls.filter(row => row !== videoCalls[0]);
  videoSources[0].sha256 = '2e106763549f533113f110666e18948cdd3998af3288016b4f35ada1b889e7e7';
  for (const key of ['callSites', 'pathVariants', 'registered', 'executable'] as const) report.counts[key]--;
  // The first card-file client adds exactly two literal calls. Preserve
  // every other source, call and count in the signed consumer predecessor.
  const client = 'view/admin-ts/src/api/virtualCardFile.ts';
  const calls = report.calls.filter(row => row.source === client);
  if (calls.length !== 2 || calls[0].matchedHandler !== 'AdminCardFile.upload' || calls[1].matchedHandler !== 'AdminCardFile.read'
    || report.frontendSources.filter(row => row.file === client).length !== 1) throw Error('Card file client differs');
  report.calls = report.calls.filter(row => row.source !== client);
  report.frontendSources = report.frontendSources.filter(row => row.file !== client);
  for (const key of ['callSites', 'pathVariants', 'registered', 'executable'] as const) report.counts[key] -= 2;
  const source = readConsumerRouteProof();
  const row = report.backend.rootRouteSources[2];
  if (row?.file !== source.file || row.sha256 !== source.current.sha256) throw Error('Consumer route digest differs');
  row.sha256 = source.predecessor.sha256;
  const prior = Buffer.from(JSON.stringify(report, null, 2) + '\n');
  verifyMembershipImage(prior, operations.current);
  return prior;
}

export const restoreAdminLegacyOperationsReport = (current: Buffer) => restoreExactAddition(restoreConsumerRouteReport(current), operations);
export const restoreAdminCombinationStatisticsReport = (current: Buffer) => restoreExactAddition(current, combination);
export const restoreAdminPromoterListReport = (current: Buffer) => restoreExactAddition(current, promoter);
export const restoreD322FreightReport = (current: Buffer) => restoreExactAddition(current, freight);

/** Check the live report first, then reconstruct D329, D322 and finally D316. */
export function restoreAdminProductShippingTemplateReport(current: Buffer): Buffer {
  return restoreD322FreightReport(restoreAdminPromoterListReport(restoreAdminCombinationStatisticsReport(restoreAdminLegacyOperationsReport(current))));
}

export function projectAdminProductShippingTemplateReport(current: Report): Report {
  const bytes = Buffer.from(JSON.stringify(current, null, 2) + '\n');
  return JSON.parse(decodeMembershipAuditBytes(restoreAdminProductShippingTemplateReport(bytes))) as Report;
}
