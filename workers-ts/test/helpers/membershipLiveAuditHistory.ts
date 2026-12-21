import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { copyFileSync, lstatSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { buildAdminFrontendApiAuditReport } from '../../scripts/admin-frontend-api-audit';
import {
  MEMBERSHIP_SOURCE_CONTINUITY_FILE, MEMBERSHIP_SOURCE_CONTINUITY_SHA,
  membershipContractSourceContinuity as datedProof,
} from './membershipContractSourceContinuity';
import { decodeMembershipAuditBytes, membershipLiveAuditProof as proof, reverseMembershipAuditInput, verifyMembershipImage } from './membershipAuditReaderSourceBinding';
import { projectAdminLegacyOperationsPredecessor } from './adminProductShippingTemplateAdminAudit';
import { restoreWorkHistoryAdminInput, verifyWorkHistoryAdminReport } from './workHistoryAdminAudit';

const root = resolve(import.meta.dirname, '../../..');
const sha = (data: Buffer) => createHash('sha256').update(data).digest('hex');
type Report = ReturnType<typeof buildAdminFrontendApiAuditReport>;
type History = { live: Report; dated: Report; historical: Report };
let cached: History | undefined;

function stageInputs(stage: string) {
  const dated = new Map(datedProof.report.inputFiles.map(row => [row.file, row]));
  const changes = new Map(proof.sourceChanges.map(row => [row.file, row]));
  const cardClient = 'view/admin-ts/src/api/virtualCardFile.ts';
  const memberCardClient = 'view/admin-ts/src/api/wechatMemberCardSave.ts';
  const replyClient = 'view/admin-ts/src/api/replyCode.ts';
  const liveFile = 'view/admin-ts/src/api/liveCatalog.ts';
  const reviewFile = 'view/admin-ts/src/api/liveGoodsReview.ts';
  const statusFile = 'view/admin-ts/src/api/storageStatus.ts';
  const backupDownload = 'view/admin-ts/src/api/backupDownload.ts';
  const syncClient = 'view/admin-ts/src/api/wechatTemplateSync.ts';
  const cityPurge = 'view/admin-ts/src/api/cityCache.ts';
  const cardExport = 'view/admin-ts/src/api/membershipCardExport.ts';
  const chatCreateForm = 'view/admin-ts/src/pages/operations/WorkChatCreate.vue';
  const chatCreateClient = 'view/admin-ts/src/api/workChatCreate.ts';
  const pointClient = 'view/admin-ts/src/api/pointRecord.ts';
  const conversation = 'view/admin-ts/src/api/serviceConversation.ts';
  const queueClear = 'view/admin-ts/src/api/legacyQueueClear.ts';
  const timerDelete = 'view/admin-ts/src/api/legacyTimerDeletion.ts';
  const legacySmsPayClient = 'view/admin-ts/src/api/legacySmsPay.ts';
  const platformCashierClient = 'view/admin-ts/src/api/platformCashier.ts';
  const onePassMealCodeClient = 'view/admin-ts/src/api/onePassMealCode.ts';
  const productErpImportClient = 'view/admin-ts/src/api/productErpImport.ts';
  const productRecycleClearClient = 'view/admin-ts/src/api/productRecycleClear.ts';
  const smsRemindersClient = 'view/admin-ts/src/api/smsReminders.ts';
  const levelTasksClient = 'view/admin-ts/src/api/levelTasks.ts';
  const withdrawalCorrectionClient = 'view/admin-ts/src/api/withdrawalCorrection.ts';
  const wechatNewsPushClient = 'view/admin-ts/src/api/wechatNewsPush.ts';
  const legacyPlatformChangeClient = 'view/admin-ts/src/api/legacyPlatformChange.ts';
  const legacyPlatformRegistrationClient = 'view/admin-ts/src/api/legacyPlatformRegistration.ts';
  const legacyPlatformLoginClient = 'view/admin-ts/src/api/legacyPlatformLogin.ts';
  const smsRegistrationClient = 'view/admin-ts/src/api/smsRegistration.ts';
  const smsConnectionClient = 'view/admin-ts/src/api/smsConnection.ts';
  const legacySmsCatalogClient = 'view/admin-ts/src/api/legacySmsCatalog.ts';
  const verificationClient = 'view/admin-ts/src/api/onePassVerification.ts';
  const expressSetupClient = 'view/admin-ts/src/api/onePassExpressSetup.ts';
  const smsSettingClient = 'view/admin-ts/src/api/onePassSmsSettings.ts';
  const activationClient = 'view/admin-ts/src/api/onePassActivation.ts';
  const mealClient = 'view/admin-ts/src/api/onePassMeals.ts';
  const smsApplyClient = 'view/admin-ts/src/api/smsApplication.ts';
  const accountClient = 'view/admin-ts/src/api/onePassAccount.ts';
  const promotionModeClient = 'view/admin-ts/src/api/promotionMode.ts';
  const imageDownloadClient = 'view/admin-ts/src/api/attachmentDownload.ts';
  const directoryClient = 'view/admin-ts/src/api/routeDirectory.ts';
  const waybillQueueClient = 'view/admin-ts/src/api/queueWaybill.ts';
  const manualRetryClient = 'view/admin-ts/src/api/manualQueueRetry.ts';
  const storageInventoryClient = 'view/admin-ts/src/api/storageInventory.ts';
  const cityCancellationClient = 'view/admin-ts/src/api/cityCancellation.ts';
  const scheduleClient = 'view/admin-ts/src/api/shelfSchedule.ts';
  const shelfTimerClient = 'view/admin-ts/src/api/shelfTimer.ts';
  const warmStockClient = 'view/admin-ts/src/api/marketingStockWarm.ts';
  const storeLoginClient = 'view/admin-ts/src/api/primaryStoreLogin.ts';
  const usageClient = 'view/admin-ts/src/api/onePassUsage.ts';
  const directStorageClient = 'view/admin-ts/src/api/directStorage.ts';
  const supplierEntryClient = 'view/admin-ts/src/api/supplierLogin.ts';
  const serviceEntryClient = 'view/admin-ts/src/api/serviceLogin.ts';
  const removalClient = 'view/admin-ts/src/api/userRemoval.ts';
  const purgeClient = 'view/admin-ts/src/api/productPurge.ts';
  const cityCancelForm = 'view/admin-ts/src/api/cityCancelForm.ts';
  const cityDeliveryArchive = 'view/admin-ts/src/api/cityDeliveryRemoval.ts';
  const shipmentCancellation = 'view/admin-ts/src/api/shipmentCancellation.ts';
  const uploadOrigin = 'view/admin-ts/src/api/uploadOrigin.ts';
  const logArchive = 'view/admin-ts/src/api/systemLogArchive.ts';
  const rechargeDeletion = 'view/admin-ts/src/api/rechargeDeletion.ts';
  const storageProfile = 'view/admin-ts/src/api/storageProfile.ts';
  const tableArchive = 'view/admin-ts/src/api/databaseArchive.ts';
  const tableMaintenance = 'view/admin-ts/src/api/databaseMaintenance.ts';
  const channelForm = 'view/admin-ts/src/pages/operations/WorkChannelCreate.vue';
  const channelClient = 'view/admin-ts/src/api/workChannelCreate.ts';
  const reminderClient = 'view/admin-ts/src/api/workGroupReminder.ts';
  const chatClient = 'view/admin-ts/src/api/workChatTemplateDelete.ts';
  const eraseClient = 'view/admin-ts/src/api/backupErase.ts';
  const followerClient = 'view/admin-ts/src/api/wechatFollowerSync.ts';
  const crawlClient = 'view/admin-ts/src/api/productCrawl.ts';
  const outPush = 'view/admin-ts/src/api/outPush.ts';
  const storageCreation = 'view/admin-ts/src/api/storageCreation.ts';
  const offlineClient = 'view/admin-ts/src/api/orderOffline.ts';
  const smsLogin = 'view/admin-ts/src/api/loginSms.ts';
  const captchaClient = 'view/admin-ts/src/api/loginCaptcha.ts';
  const routineClient = 'view/admin-ts/src/api/routinePackage.ts';
  const cacheClient = 'view/admin-ts/src/api/systemCache.ts';
  const saveClient = 'view/admin-ts/src/api/productCollectionSave.ts';
  const collectionClient = 'view/admin-ts/src/api/productCollection.ts';
  const archiveClient = 'view/admin-ts/src/api/databaseBackups.ts';
  const smsDirectory = 'view/admin-ts/src/api/onePassSms.ts';
  const serviceDirectory = 'view/admin-ts/src/api/serveExpress.ts';
  const groupClient = 'view/admin-ts/src/api/groupDefinition.ts';
  const cityRemoval = 'view/admin-ts/src/api/cityRemoval.ts';
  const configImage = 'view/admin-ts/src/api/configImage.ts';
  const fileClient = 'view/admin-ts/src/api/fileSnapshot.ts';
  const storageClient = 'view/admin-ts/src/api/storageHistory.ts';
  const cityClient = 'view/admin-ts/src/api/cityDefinition.ts';
  const catalogClient = 'view/admin-ts/src/api/databaseCatalog.ts';
  const expected = new Set([memberCardClient, ...dated.keys(), ...changes.keys(), cardClient, catalogClient, cityClient, storageClient, fileClient, configImage, cityRemoval, groupClient, serviceDirectory, smsDirectory, archiveClient, collectionClient, saveClient, cacheClient, routineClient, captchaClient, liveFile, reviewFile, statusFile, backupDownload, syncClient, cityPurge, cardExport, pointClient, conversation, queueClear, timerDelete, legacySmsPayClient, platformCashierClient, onePassMealCodeClient, productErpImportClient, productRecycleClearClient, smsRemindersClient, levelTasksClient, withdrawalCorrectionClient, wechatNewsPushClient, legacyPlatformChangeClient, legacyPlatformRegistrationClient, legacyPlatformLoginClient, smsRegistrationClient, smsConnectionClient, legacySmsCatalogClient, verificationClient, expressSetupClient, smsSettingClient, activationClient, mealClient, smsApplyClient, accountClient, promotionModeClient, imageDownloadClient, directoryClient, waybillQueueClient, manualRetryClient, storageInventoryClient, cityCancellationClient, scheduleClient, shelfTimerClient, warmStockClient, storeLoginClient, usageClient, directStorageClient, supplierEntryClient, serviceEntryClient, removalClient, purgeClient, cityCancelForm, cityDeliveryArchive, shipmentCancellation, uploadOrigin, logArchive, rechargeDeletion, storageProfile, tableArchive, tableMaintenance, chatCreateForm, chatCreateClient, channelForm, channelClient, reminderClient, chatClient, eraseClient, followerClient, crawlClient, outPush, storageCreation, offlineClient, smsLogin, replyClient]);
  const names = [...dated.keys()].filter(file => file.startsWith('workers-ts/'));
  function collect(dir: string): void {
    for (const entry of readdirSync(resolve(root, dir), { withFileTypes: true })) {
      if (entry.isSymbolicLink()) throw Error('Membership live audit input symlink');
      const path = dir + '/' + entry.name;
      if (entry.isDirectory()) collect(path);
      else if (/\.(ts|vue)$/i.test(entry.name)) names.push(path);
    }
  }
  collect('view/admin-ts/src/api'); collect('view/admin-ts/src/pages');
  if (JSON.stringify(names.sort()) !== JSON.stringify([...expected].sort())) throw Error('Membership live audit input inventory differs');
  for (const file of names) {
    if (!lstatSync(resolve(root, file)).isFile()) throw Error('Membership live audit input is not regular');
    const bytes = readFileSync(resolve(root, file));
    if (file === memberCardClient) {
      if (changes.has(file) || dated.has(file)) throw Error('Unexpected prior WeChat member card save client');
      verifyMembershipImage(bytes, {"bytes": 1516, "sha256": "75dda0c36f57d8a3f71b5d2d378e10fc6f17c1b0b8753393f6649bcc706c3afb", "gitBlobSha1": "80c28798e8e1bbc243804f58dcc338f5560ebd85"});
      continue;
    }
    if (file === replyClient) {
      if (changes.has(file) || dated.has(file)) throw Error('Unexpected prior reply code client');
      verifyMembershipImage(bytes, { bytes: 1279, sha256: 'b9367081d202c54de93292abf2ae5c02cbd83ff1d1bc23a36dfa5a3f4489b2b4',
        gitBlobSha1: '50ecdef643cef2199a661223fa89ac6a4b7ae8a9' });
      continue;
    }
    if (file === liveFile) {
      if (changes.has(file) || dated.has(file)) throw Error('Unexpected prior live catalogue writer');
      // Generation is appended to the previously reviewed deletion/import client.
      verifyMembershipImage(bytes.subarray(0,2795), { bytes: 2795, sha256: 'f5d7596be9aa71a6bdf40c2d71dbc8daae8ded97cbba0e52d1834ed466829eb7',
        gitBlobSha1: '0d4fee74d158476eb6169dcdebed01bd4af33cae' });
      verifyMembershipImage(bytes, { bytes: 8681, sha256: '174efa0ceb204432c89153415bff3949c0a1b58fff811d42af115195db43d1ad',
        gitBlobSha1: '0272f7b21e4e0ac5c28b07b9f2bdf5f140147ef3' });
      verifyMembershipImage(bytes.subarray(0,7262), { bytes: 7262, sha256: '6d3347d52f3aa55fc90549e9dd12502ac7d82e886bb625d6aef716f7dff9f459',
        gitBlobSha1: '2547e8ce3bba1b843f9cc9926c976b88a598a236' });
      verifyMembershipImage(bytes.subarray(0,4534), { bytes: 4534, sha256: '2250e3244ae37b44318aaad888c1a4d3fbc5a32ed25d7ece5aaeb9c057526c78',
        gitBlobSha1: '5a9c70a9ebd57789c9e122be6bd67e7e7473a467' });
      continue;
    }
    if (file === reviewFile) {
      if (changes.has(file) || dated.has(file)) throw Error('Unexpected prior live review client');
      verifyMembershipImage(bytes, { bytes: 2066, sha256: 'd9576120f45e9987ec6cbb129c720a339eb1f8918304d20e4bcdadaaa6658374',
        gitBlobSha1: 'd20f35dd730ce560365e95e796430b6fb4a7df41' });
      continue;
    }
    if (file === statusFile) {
      if (changes.has(file) || dated.has(file)) throw Error('Unexpected prior storage status client');
      verifyMembershipImage(bytes, { bytes: 3171, sha256: '0afe9b7a155e64f576e775bcc3072def540e02b572053fece6c77a91fac86327',
        gitBlobSha1: 'afb8d8a4d9f44d56ac7570a08767de5689453656' });
      continue;
    }
    if (file === backupDownload) {
      if (changes.has(file) || dated.has(file)) throw Error('Unexpected prior backup download client');
      verifyMembershipImage(bytes, { bytes: 2467, sha256: '814bdf98828bf60997026224cc2611f63ae51b6c4a09163278fefe386ccbc310',
        gitBlobSha1: '30f818e20349ebeb0a214748ea8d7982c289639a' });
      continue;
    }
    if (file === syncClient) {
      if (changes.has(file) || dated.has(file)) throw Error('Unexpected prior template sync client');
      verifyMembershipImage(bytes, { bytes: 1783, sha256: 'e4abbb3cf7b985a05636060facb76559a7c6d030a0cebef19964d6b6f248fe63',
        gitBlobSha1: '75de758b97d708bab250e690325f91b942931acc' });
      continue;
    }
    if (file === cityPurge) {
      if (changes.has(file) || dated.has(file)) throw Error('Unexpected prior city cache client');
      verifyMembershipImage(bytes, { bytes: 1245, sha256: 'a641a2bfb44513794be944cf71d01728fa63237000a04866b803d79a603c8dfc',
        gitBlobSha1: 'b8e074b0a6b9bceeff95beb5a8f7cc0af5fd396e' });
      continue;
    }
    if (file === cardExport) {
      if (changes.has(file) || dated.has(file)) throw Error('Unexpected prior card delivery client');
      verifyMembershipImage(bytes, { bytes: 3188, sha256: '6567119328e86965d88cc7671e53d2acb655c9b66bbe6c7a10f51d8cf57e754a',
        gitBlobSha1: '7b5285755aa0abc5cda3374a4427a04a1930b18f' });
      continue;
    }
    if (file === chatCreateForm) {
      if (changes.has(file) || dated.has(file)) throw Error('Unexpected prior group chat creation file');
      verifyMembershipImage(bytes, { bytes: 4423, sha256: '0b2cf22a71148a93d5375a6c37e4cca271e60c8e6b3340bb05df3389a6066226',
        gitBlobSha1: '1e3fc7a857b631cd4b8db33fadc09f212fdd66f2' });
      continue;
    }
    if (file === chatCreateClient) {
      if (changes.has(file) || dated.has(file)) throw Error('Unexpected prior group chat creation file');
      verifyMembershipImage(bytes, { bytes: 2926, sha256: '656c56bebffa845b8fdb2b51065b93a57473c3ade842127b82d025a2dcd21ef7',
        gitBlobSha1: 'e8ec72ff95e7f1c539bf7556ed27df88205b7958' });
      continue;
    }
    if (file === pointClient) {
      if (changes.has(file) || dated.has(file)) throw Error('Unexpected prior point record client');
      verifyMembershipImage(bytes, { bytes: 1598, sha256: '67a2dfe80ec3474e93efb678703ed3a45168414a64d97163f17861045e4f0555',
        gitBlobSha1: '06c63717d25405281cc4eef479c11b72d44d3c4e' });
      continue;
    }
    if (file === conversation) {
      if (changes.has(file) || dated.has(file)) throw Error('Unexpected prior conversation review client');
      verifyMembershipImage(bytes, { bytes: 3793, sha256: '4c77508bbb3b89594d8a3cc53a708995153a619c5529ad20e50ef9efd40ecf88',
        gitBlobSha1: 'febbcdc087ea9344a3d92b7c842f16646f9935c0' });
      continue;
    }
    if (file === queueClear) {
      if (changes.has(file) || dated.has(file)) throw Error('Unexpected prior failed queue cleanup client');
      verifyMembershipImage(bytes, { bytes: 2579, sha256: '24b28cb2584951f963f3d90c0615e6ff8f93f133a15cf882116f5131e83b4dce',
        gitBlobSha1: '8078e7d6fe2da6d2e8cfd53c58729d34ab15890c' });
      continue;
    }
    if (file === timerDelete) {
      if (changes.has(file) || dated.has(file)) throw Error('Unexpected prior legacy timer deletion client');
      verifyMembershipImage(bytes, { bytes: 2248, sha256: 'f7fee7fb5c00b05d55de3151cd1ef6f922c00dbb0105840ddd10b7448d6eb299',
        gitBlobSha1: 'e5299e7808c0dfa6cdec043aaa08584770d634b1' });
      continue;
    }
    if (file === legacySmsPayClient) {
      if (changes.has(file) || dated.has(file)) throw Error('Unexpected prior legacy SMS payment client');
      verifyMembershipImage(bytes, {"bytes": 2591, "sha256": "68f3fecf884515b5a509c9ec2c142f6878d598c601306a610fd7ddec01e0d23a", "gitBlobSha1": "dfa208a6b8281f13d427c29e716e16edf60a759d"});
      continue;
    }
    if (file === platformCashierClient) {
      if (changes.has(file) || dated.has(file)) throw Error('Unexpected prior platform cashier client');
      verifyMembershipImage(bytes, {"bytes": 2877, "sha256": "6843f519059db1e9344ba6086c330c9c0519162ab891dd027ee2f0b54e16f260", "gitBlobSha1": "b7dde72350699955b94a8b87f3c1c0f9dd52e9cb"});
      continue;
    }
    if (file === onePassMealCodeClient) {
      if (changes.has(file) || dated.has(file)) throw Error('Unexpected prior OnePass meal code client');
      verifyMembershipImage(bytes, {"bytes": 2416, "sha256": "ec3a6cfd944d89fd19dd64ea57857450a5da87c9b40c029f3281b48c0fdd2a89", "gitBlobSha1": "99afbb63b7216912dc96610714fd656e900cfd5f"});
      continue;
    }
    if (file === productErpImportClient) {
      if (changes.has(file) || dated.has(file)) throw Error('Unexpected prior ERP import client');
      verifyMembershipImage(bytes, {"bytes": 3022, "sha256": "4f7ee90605c4d4e4fe5850f86f24d4e9bee855c276722897341b7b1276286815", "gitBlobSha1": "e33565e3fdae9047ebc00d5c0e6c62d54b21d172"});
      continue;
    }
    if (file === productRecycleClearClient) {
      if (changes.has(file) || dated.has(file)) throw Error('Unexpected prior recycle bin client');
      verifyMembershipImage(bytes, {"bytes": 2633, "sha256": "165de81b9251e751af53bb973947fc26c995a6159f617404143df0bcad9fe2ec", "gitBlobSha1": "6bbffc3e2b8c00e268e50a048729dbbf166fd717"});
      continue;
    }
    if (file === smsRemindersClient) {
      if (changes.has(file) || dated.has(file)) throw Error('Unexpected prior SMS reminder client');
      verifyMembershipImage(bytes, {"bytes": 2336, "sha256": "b17f1449657cf00870a61a93394e84d5c8b963ae9b5e844390efe7bce13628c3", "gitBlobSha1": "e2122b9e21abe2b611d5b4b310d07b2542f26b01"});
      continue;
    }
    if (file === levelTasksClient) {
      if (changes.has(file) || dated.has(file)) throw Error('Unexpected prior ordinary level task client');
      verifyMembershipImage(bytes, {"bytes": 3741, "sha256": "0b1aec147bc4dc78ae86565058b98b9e91c54458444089711756c3ed067c0687", "gitBlobSha1": "d2fae250b4b0de886ce2aa54febae535e93bdcf0"});
      continue;
    }
    if (file === withdrawalCorrectionClient) {
      if (changes.has(file) || dated.has(file)) throw Error('Unexpected prior withdrawal correction client');
      verifyMembershipImage(bytes, {"bytes": 2447, "sha256": "ad04c5ee9204c4eefd7b59ffa276b6cc9308e697c3a19fc54a3e54f1fd71985d", "gitBlobSha1": "b8942f7b45db44e366c4f07fea2fd9c7ba065427"});
      continue;
    }
    if (file === wechatNewsPushClient) {
      if (changes.has(file) || dated.has(file)) throw Error('Unexpected prior WeChat news push client');
      verifyMembershipImage(bytes, {"bytes": 2344, "sha256": "6e3031c5da272b27f5c10955020d211c6c2d1e54d925f29a9ab0571db9a2c3fd", "gitBlobSha1": "f60d9f2fc869cb797922daa1d016d12c453a0d4f"});
      continue;
    }
    if (file === legacyPlatformChangeClient) {
      if (changes.has(file) || dated.has(file)) throw Error('Unexpected prior platform change client');
      verifyMembershipImage(bytes, {"bytes": 1347, "sha256": "7d89525af330e45d446b121f0bfe5e3d00cc4644401dc4ca147f4ffbc1b191e5", "gitBlobSha1": "e9db4cf4af814912dd735e85c5892a1c5ae0bbe1"});
      continue;
    }
    if (file === legacyPlatformRegistrationClient) {
      if (changes.has(file) || dated.has(file)) throw Error('Unexpected prior platform registration client');
      verifyMembershipImage(bytes, {"bytes": 1289, "sha256": "0ad79197aa0a9699ac876c1683960dcb0d562a1fe06c20e8e30955faa103d583", "gitBlobSha1": "d7fc5347d996b728885f469c849d06e94b5a7819"});
      continue;
    }
    if (file === legacyPlatformLoginClient) {
      if (changes.has(file) || dated.has(file)) throw Error('Unexpected prior legacy platform login client');
      verifyMembershipImage(bytes, {"bytes": 956, "sha256": "46826c619c40332574f2ca569f3ce4e789c11bd1d174ae9988859d147471492b", "gitBlobSha1": "855f9401271d7d7b66a83b8be3f7ea5781525f25"});
      continue;
    }
    if (file === smsRegistrationClient) {
      if (changes.has(file) || dated.has(file)) throw Error('Unexpected prior SMS registration client');
      verifyMembershipImage(bytes, {"bytes": 1360, "sha256": "498caff855319f13e37d6614878ae8c7911599c80eed08e68fb8f021078c0135", "gitBlobSha1": "33b9b194ab8d7a238d7e21e26d596d9f5e546c94"});
      continue;
    }
    if (file === smsConnectionClient) {
      if (changes.has(file) || dated.has(file)) throw Error('Unexpected prior SMS connection client');
      verifyMembershipImage(bytes, {"bytes": 2299, "sha256": "b30956143e35bcbb8f2115a0794f59493f2b4fd238a22c8d4db61b3751bc5209", "gitBlobSha1": "b7a5e5ede9f1d51b8e22eb600285592bd5281f5c"});
      continue;
    }
    if (file === legacySmsCatalogClient) {
      if (changes.has(file) || dated.has(file)) throw Error('Unexpected prior legacy SMS catalogs client');
      verifyMembershipImage(bytes, {"bytes": 1928, "sha256": "58df31329882c21bed7f3c516cd1645b044e034c17671e9a80b67d7ecc7faec9", "gitBlobSha1": "d5307ff3c11a6741b8d8de283ebb5a8c0b32bb12"});
      continue;
    }
    if (file === verificationClient) {
      if (changes.has(file) || dated.has(file)) throw Error('Unexpected prior OnePass verification client');
      verifyMembershipImage(bytes, {"bytes": 1577, "sha256": "729e56f277aa02afc72abbbf31c920078d7eb3b5c954eecc78c5107c96f1224b", "gitBlobSha1": "81f20efc4eb31afa099b09ab94bb78e970b1c943"});
      continue;
    }
    if (file === expressSetupClient) {
      if (changes.has(file) || dated.has(file)) throw Error('Unexpected prior express setup client');
      verifyMembershipImage(bytes, {"bytes": 1267, "sha256": "b7588697210388adf68d7184596e87fb928318e04940c7db46c4802417bb769f", "gitBlobSha1": "e094e00f75a2e10e47ceebf86b25ff435dd957f0"});
      continue;
    }
    if (file === smsSettingClient) {
      if (changes.has(file) || dated.has(file)) throw Error('Unexpected prior SMS settings client');
      verifyMembershipImage(bytes, {"bytes": 1613, "sha256": "26031706be0a52b82241fc9635ea1d27d66c279380449c46b52465da327d850c", "gitBlobSha1": "2704c6e55ababfaa19f72822ca5c0a75b7f19061"});
      continue;
    }
    if (file === activationClient) {
      if (changes.has(file) || dated.has(file)) throw Error('Unexpected prior OnePass activation client');
      verifyMembershipImage(bytes, {"bytes": 1084, "sha256": "7aa04644064fb22a0aeedef41c696c5efd0bf3a3ac4cbc3881ce3687b8957b76", "gitBlobSha1": "5b65e5cdfc2b53bb2098a87565ed681f033e7b0a"});
      continue;
    }
    if (file === mealClient) {
      if (changes.has(file) || dated.has(file)) throw Error('Unexpected prior OnePass meal client');
      verifyMembershipImage(bytes, {"bytes": 1445, "sha256": "836ec697715be41994ba85ec3737b922a5a618ca328ff2033ea43398822ac484", "gitBlobSha1": "773f8828ac09970b6720e6e9c54b4ff8e2e90271"});
      continue;
    }
    if (file === smsApplyClient) {
      if (changes.has(file) || dated.has(file)) throw Error('Unexpected prior SMS application client');
      verifyMembershipImage(bytes, {"bytes": 1229, "sha256": "e7f8c7d45690a55f7c4003a6906cb8c76193909dc6692a672794e36dcaa8bcc9", "gitBlobSha1": "96ef744543a0b299f179904f95dd94304ecd9e49"});
      continue;
    }
    if (file === accountClient) {
      if (changes.has(file) || dated.has(file)) throw Error('Unexpected prior platform account client');
      verifyMembershipImage(bytes, {"bytes": 1948, "sha256": "3437def12e824a8fd4cdd6b6986f355a1b1e6a1ee3e60b18d226e71e7d673dba", "gitBlobSha1": "1fb013e31eb341881f8ea4cd3bc232ece4ebe81a"});
      continue;
    }
    if (file === promotionModeClient) {
      if(changes.has(file) || dated.has(file))throw Error('Unexpected prior promotion mode client');
      verifyMembershipImage(bytes, {"bytes": 2056, "sha256": "24ce48bf547036e73e6acea9825011806b241d963207426436820a6906b2ebc1", "gitBlobSha1": "9ac0d0c08bb12bb8edeb6c40d3710bfa7213f5ee"});
      continue;
    }
    if (file === imageDownloadClient) {
      if(changes.has(file) || dated.has(file))throw Error('Unexpected prior attachment download client');
      verifyMembershipImage(bytes, {"bytes": 2532, "sha256": "fecd4c1184230cf0974fe896f8f8a866208a66769cc69210b804ceca473c850d", "gitBlobSha1": "5cf610b5c924e2df1e2bafbf9844708744fdbefd"});
      continue;
    }
    if (file === directoryClient) {
      if(changes.has(file) || dated.has(file))throw Error('Unexpected prior directory client');
      verifyMembershipImage(bytes, {"bytes": 358, "sha256": "eec5839272107f3827350a1072299053666c5d7ac9440cac8fa5739c55360d3a", "gitBlobSha1": "3ee3a8d750cb010d32d924a959b24397cdd6aa48"});
      continue;
    }
    if (file === waybillQueueClient) {
      if(changes.has(file) || dated.has(file))throw Error('Unexpected prior queue waybill client');
      verifyMembershipImage(bytes, {"bytes": 3572, "sha256": "f4681cf2f445c06a1c010aafd43048e64b6bd0f5c7aaeb4f54877bccb45606f4", "gitBlobSha1": "65dfad64c4adf91ca6686664f09d40ebf22f6f67"});
      continue;
    }
    if (file === manualRetryClient) {
      if(changes.has(file) || dated.has(file))throw Error('Unexpected prior manual retry client');
      verifyMembershipImage(bytes, {"bytes": 4787, "sha256": "cf59d15d615158a7b7aab827186fff199a3b5ec9723438892269773a708b72cb", "gitBlobSha1": "a7361db0afd806e5c982579d49137879cfe902c6"});
      continue;
    }
    if (file === storageInventoryClient) {
      if(changes.has(file) || dated.has(file))throw Error('Unexpected prior inventory client');
      verifyMembershipImage(bytes, {"bytes": 2438, "sha256": "58563c3406da9701668425bf2fbced31cf836de96161d4f8df2d2cc542ac4209", "gitBlobSha1": "fc15f3461c9b2a7e3200a86c1acd3eb6fbab344e"});
      continue;
    }
    if (file === cityCancellationClient) {
      if(changes.has(file) || dated.has(file))throw Error('Unexpected prior cancellation client');
      verifyMembershipImage(bytes, {"bytes": 3291, "sha256": "46a89901d5321429697eaffa1057cd94212aed880c134a5f11f9cdabf72903d6", "gitBlobSha1": "7c76ee63e187225ad72d0295b057a1cac6832408"});
      continue;
    }
    if (file === scheduleClient) {
      if(changes.has(file) || dated.has(file))throw Error('Unexpected prior shelf schedule client');
      verifyMembershipImage(bytes, {"bytes": 3077, "sha256": "2d8536b677c631bf3a78007e4eb7be760421bc1acd500c7d50cb208d5ad9cb3f", "gitBlobSha1": "f5113a8ce3c056bb4f6e3bb2adaa814406f692ec"});
      continue;
    }
    if (file === shelfTimerClient) {
      if (changes.has(file) || dated.has(file)) throw Error('Unexpected prior shelf timer client');
      verifyMembershipImage(bytes, {"bytes": 2794, "sha256": "a7a826b33db355b8ce257a663cf7850accd4e924eb551f50ef802f1adf5effc2", "gitBlobSha1": "f1a2dd6b2d9b6ce7fcd2306ea72df9473d2e5ee1"});
      const switchBefore=decodeMembershipAuditBytes(bytes)
        .replace('name:string;cycle:string;was_open:number','name:string;was_open:number')
        .replace("/^([1-9]|[1-5][0-9])$/u.test(row.cycle)","row.cycle==='1'")
        .replace('r.name===name && r.mark===mark && r.cycle===row.cycle','r.name===name && r.mark===mark');
      verifyMembershipImage(Buffer.from(switchBefore), {"bytes": 2734, "sha256": "6c813b155d7acc0d586d7c8052990b2e23cc1bf57bc335b086f58f96dcde0e45", "gitBlobSha1": "5b909d9056f70dd17a640efc01683c85c708d1ae"});
      continue;
    }
    if (file === warmStockClient) {
      if (changes.has(file) || dated.has(file)) throw Error('Unexpected prior inventory warm client');
      verifyMembershipImage(bytes, {"bytes": 1232, "sha256": "6273a591e933cdea33f9a3d7f426184d092c5764449cfe2f75d2e5053bce4538", "gitBlobSha1": "30adfdb9d9d03bf0806a034ceb32a2a81c204d3b"});
      continue;
    }
    if (file === storeLoginClient) {
      if (changes.has(file) || dated.has(file)) throw Error('Unexpected prior store login client');
      verifyMembershipImage(bytes, { bytes: 1289, sha256: 'f5dcfa6a526866da21bd5d7ff2afc5cfb7443b6ee7679fcc0f08efb96edd742e',
        gitBlobSha1: '8125d594f93518b572f56f3420a59bd737d13f86' });
      continue;
    }
    if (file === usageClient) {
      if (changes.has(file) || dated.has(file)) throw Error('Unexpected prior logistics usage client');
      verifyMembershipImage(bytes, { bytes: 2241, sha256: '334a1434f01aaa43fb8f5a33517949e3177f27722b82703647edb6f2b269846f',
        gitBlobSha1: '9ae74d01e11cad5d3e9726e2e5903e23d17f3ff9' });
      continue;
    }
    if (file === directStorageClient) {
      if (changes.has(file) || dated.has(file)) throw Error('Unexpected prior direct upload client');
      verifyMembershipImage(bytes, { bytes: 1651, sha256: '1758e68d7e2479b45398da7ad2e77b1191ae2643c6c248dfe087d19283366d2f',
        gitBlobSha1: 'aa99cd145bd4d8e0599a47008b5aba2ee3404bf2' });
      continue;
    }
    if (file === supplierEntryClient) {
      if (changes.has(file) || dated.has(file)) throw Error('Unexpected prior supplier login client');
      verifyMembershipImage(bytes, { bytes: 1726, sha256: '6c2a06efc3de6b93b73b51e120791413a2393714f6fbff0c77a16e7f2f94a670',
        gitBlobSha1: '436b47c7700c9859e722ea0064165ebb6a8478e0' });
      continue;
    }
    if (file === serviceEntryClient) {
      if (changes.has(file) || dated.has(file)) throw Error('Unexpected prior service login client');
      verifyMembershipImage(bytes, { bytes: 1538, sha256: '099de53c6539b9e04f6db23e3093b5bc5d6a03d8f505b58ddec1fb98fb3b3908',
        gitBlobSha1: '5d33f61f93c97fe812c5413be40281011127ecf8' });
      continue;
    }
    if (file === removalClient) {
      if (changes.has(file) || dated.has(file)) throw Error('Unexpected prior user removal client');
      verifyMembershipImage(bytes, { bytes: 2363, sha256: 'b69b0b7833df41beadf6d85180a8f46f552d58910625b7e3da9d011d92b7582a',
        gitBlobSha1: 'e725d106015bda6cfec6a65ceac2032767e82137' });
      continue;
    }
    if (file === purgeClient) {
      if (changes.has(file) || dated.has(file)) throw Error('Unexpected prior product purge client');
      verifyMembershipImage(bytes, { bytes: 2419, sha256: 'acd9911924081e0c6ab18eb4b12f70362758b35bb00903e07ef4eb46b2f7591b',
        gitBlobSha1: 'e4c742ca62639ad341e910968c690360a59f70c7' });
      continue;
    }
    if (file === cityCancelForm) {
      if (changes.has(file) || dated.has(file)) throw Error('Unexpected prior city cancellation form');
      verifyMembershipImage(bytes, { bytes: 2588, sha256: 'c98fef0af1aa7c85e84f07a5b390241f128cfb3460ab37fbbe2cc1bf5ec835bf',
        gitBlobSha1: '7784080ec4296d251b175a2d02ece1342b42baab' });
      continue;
    }
    if (file === cityDeliveryArchive) {
      if (changes.has(file) || dated.has(file)) throw Error('Unexpected prior city delivery archive client');
      verifyMembershipImage(bytes, { bytes: 2357, sha256: '9a07a608951ad039bb7aba2e0a8de405d27552b381931e7b11444bca71c436e8',
        gitBlobSha1: 'a27e8edb9c5ee622e3dd4e8842ee4c7f71a696fa' });
      continue;
    }
    if (file === shipmentCancellation) {
      if (changes.has(file) || dated.has(file)) throw Error('Unexpected prior shipment cancellation client');
      verifyMembershipImage(bytes, { bytes: 2610, sha256: '4da54667d9f6d6faf07977260e2d430ff68c8e1e5545b75d9348147559e3e10f',
        gitBlobSha1: '9e436fe5629a11e3012afc5a4a7b84bd4b8340fe' });
      continue;
    }
    if (file === uploadOrigin) {
      if (changes.has(file) || dated.has(file)) throw Error('Unexpected prior upload origin client');
      verifyMembershipImage(bytes, { bytes: 2317, sha256: 'dd20cc5aa6f71b5042a31e2a2f5a7dae889df6f12abcc2264b2e858a6b59ad30',
        gitBlobSha1: 'f336a93ad9755b310cd7696f0b6ccb845f5ff5b4' });
      continue;
    }
    if (file === logArchive) {
      if (changes.has(file) || dated.has(file)) throw Error('Unexpected prior system log archive client');
      verifyMembershipImage(bytes, { bytes: 1583, sha256: '82fba5e2154b1ff47de79309d7a5030dd06cb935e26456dd063e00581279bb80',
        gitBlobSha1: 'f734ab9e8250976aa355c7f7626ea0f68acf53a3' });
      continue;
    }
    if (file === rechargeDeletion) {
      if (changes.has(file) || dated.has(file)) throw Error('Unexpected prior recharge deletion client');
      verifyMembershipImage(bytes, { bytes: 1938, sha256: '956a40b268684cace8db66972c0746962ebce08b0137e3b06b01f51587260e02',
        gitBlobSha1: '57d84bf0b129a3be130aaa4a3ec379140e7320c1' });
      continue;
    }
    if (file === storageProfile) {
      if (changes.has(file) || dated.has(file)) throw Error('Unexpected prior storage profile client');
      verifyMembershipImage(bytes, { bytes: 2531, sha256: 'ff42b43ed198ba0778c1e5ac76e1838e258a30930b2b266a7ef46b74fa8d7272',
        gitBlobSha1: 'f0453f9e8693316999dac88a61b10a02cf79d284' });
      continue;
    }
    if (file === tableArchive) {
      if (changes.has(file) || dated.has(file)) throw Error('Unexpected prior table archive client');
      verifyMembershipImage(bytes, { bytes: 2303, sha256: '646c71064b7841e9af96be1b4e57af49638f063f2e9ec2923818b404d946d196',
        gitBlobSha1: '1537019f0e8bfe26717ace3638ec6f0caf43e84d' });
      continue;
    }
    if (file === tableMaintenance) {
      if (changes.has(file) || dated.has(file)) throw Error('Unexpected prior table maintenance client');
      verifyMembershipImage(bytes, { bytes: 1800, sha256: '0d0730b20d9fb3fcbe3b85dfff1e5bee5eee38cbeee181dd93739af7631157d7',
        gitBlobSha1: '4875dcaf0dbc0c197669a1d979e07c3441aa42a6' });
      continue;
    }
    if (file === channelForm) {
      if (changes.has(file) || dated.has(file)) throw Error('Unexpected prior channel creation form');
      verifyMembershipImage(bytes, { bytes: 9102, sha256: '760a6f766f6bf6e9bd4eb0e2c7755cc602eea36d99d4032c06eb16408a7001fa',
        gitBlobSha1: '06d7fa02703f34523b759b080e0d9d32987f8e38' });
      continue;
    }
    if (file === channelClient) {
      if (changes.has(file) || dated.has(file)) throw Error('Unexpected prior channel creation client');
      verifyMembershipImage(bytes, { bytes: 3229, sha256: '34b9b1779eb81a36946ad99b8c375ac671ad3dcaf911963c18ee4386973fd354',
        gitBlobSha1: 'cffdb65ba6e512923ff281bf13c0dd07dbd9b559' });
      continue;
    }
    if (file === reminderClient) {
      if (changes.has(file) || dated.has(file)) throw Error('Unexpected prior work reminder client');
      verifyMembershipImage(bytes, { bytes: 3600, sha256: '08037e3cb62588f196339387fa7bc3ec5c43d90e613c6787405608d16851abfa',
        gitBlobSha1: 'f4578d5512ecf39ef9bee5e5cf67772d5e3a4601' });
      continue;
    }
    if (file === chatClient) {
      if (changes.has(file) || dated.has(file)) throw Error('Unexpected prior chat template removal client');
      verifyMembershipImage(bytes, { bytes: 2425, sha256: '534c4ecd449f5a3f1f48180f5c79005c48623ebce2f688a7303de9737f9e6ecf',
        gitBlobSha1: '5619f34b3c0db27f72cc3a5d291676f608b3bbd9' });
      continue;
    }
    if (file === eraseClient) {
      if (changes.has(file) || dated.has(file)) throw Error('Unexpected prior backup erasure client');
      verifyMembershipImage(bytes, { bytes: 1423, sha256: '4aa52e0562cd1a5e3820a6ba5bea1a62388955eaa0d725c7458002cd82c5e074',
        gitBlobSha1: 'b8d5b15df2401745dd7407776a6eadd209c2dc49' });
      continue;
    }
    if (file === followerClient) {
      if (changes.has(file) || dated.has(file)) throw Error('Unexpected prior follower sync client');
      verifyMembershipImage(bytes, { bytes: 1863, sha256: '93aee4253a4d1988fcf1a7a93255c378ab8a5b2b7d3b62fe741e6297e7742c98',
        gitBlobSha1: '781267747d1881d349477864e19ce2b29f672806' });
      continue;
    }
    if (file === crawlClient) {
      if (changes.has(file) || dated.has(file)) throw Error('Unexpected prior product crawl client');
      verifyMembershipImage(bytes, { bytes: 1358, sha256: '7440e44fbaa9af284522a40f7c669d160fc601a8ad35b3aadcf35f4c4d1ad897',
        gitBlobSha1: 'f5d84424b62f70e796de590d92324ad6a01cdf7c' });
      continue;
    }
    if (file === outPush) {
      if (changes.has(file) || dated.has(file)) throw Error('Unexpected prior external push client');
      verifyMembershipImage(bytes, { bytes: 3215, sha256: 'cf95bac1c149672b374de5c9b5f66fc3c80d506baed45fb7c6349ddbff205b96',
        gitBlobSha1: '078e3e6353c3a571566bc00054d4b46836a6f089' });
      continue;
    }
    if (file === storageCreation) {
      if (changes.has(file) || dated.has(file)) throw Error('Unexpected prior storage creation client');
      verifyMembershipImage(bytes, { bytes: 2714, sha256: '97e0b141086869a051702eaeec7934bd43246b4aed391ebae637584a0df93810',
        gitBlobSha1: '5ea13e523657cf09aa900e789cb0a1af96b20c95' });
      continue;
    }
    if (file === offlineClient) {
      if (changes.has(file) || dated.has(file)) throw Error('Unexpected prior offline payment client');
      verifyMembershipImage(bytes, { bytes: 2456, sha256: 'db62dcd281edb24d7f398184bd835372d14829843bb192cc3e964c5e28f0b358',
        gitBlobSha1: 'f38345fa2438fd147b4608735fbf5455817fa788' });
      continue;
    }
    if (file === smsLogin) {
      if (changes.has(file) || dated.has(file)) throw Error('Unexpected prior SMS login client');
      verifyMembershipImage(bytes, { bytes: 3021, sha256: 'b76420726be5f34ec02e252f4cdcad3acde4a574f95aada8253223748d77edbe',
        gitBlobSha1: '76c8854ae42b439903cb45132390e0fe5a74c49d' });
      verifyMembershipImage(bytes.subarray(0,1263), { bytes: 1263, sha256: '8375e0e7463ace49caf13058fa12143ad0b755cefd6676c0e6e8fdd0b4d6bd73',
        gitBlobSha1: '0b02b129f55003d835ccff28544e2b2d3f2fd559' });
      continue;
    }
    if (file === captchaClient) {
      if (changes.has(file) || dated.has(file)) throw Error('Unexpected prior login puzzle client');
      verifyMembershipImage(bytes, { bytes: 2753, sha256: '82dbbd3c082db456054145ae2af223c99d34db0eafbbf68d130cc709b2c4980a',
        gitBlobSha1: 'aa94d407c8a6718de931fc4231bab1888f3a4990' });
      const oldPolicy=Buffer.from(new TextDecoder('utf-8',{fatal:true,ignoreBOM:true}).decode(bytes).replace(', actions: unknown','')
        .replace('; phone_access?: unknown','').replace(', policy.phone_access',''));
      verifyMembershipImage(oldPolicy, { bytes: 2690, sha256: '0fa5b697278dad8b8672d2bca39011fc7e53d40e9702fd57e92b42d2aa8082aa',
        gitBlobSha1: '2fcce4e7594673574c5ac7d5177fb8aef458745f' });
      continue;
    }
    if (file === routineClient) {
      if (changes.has(file) || dated.has(file)) throw Error('Unexpected prior routine package client');
      verifyMembershipImage(bytes, { bytes: 2118, sha256: 'e87ade851dda526975fc568858124f8e1a8195b2de5b0a22d35589f611bdd633',
        gitBlobSha1: 'eecf6cb3d5c5dbbdb419621cf2ba411006553cc4' });
      continue;
    }
    if (file === cacheClient) {
      if (changes.has(file) || dated.has(file)) throw Error('Unexpected prior system cache client');
      verifyMembershipImage(bytes, { bytes: 1324, sha256: 'd825a71ac39a7004d8f5daf0a067ad889798e6cf4d5bcb6e20f3a675bb057346',
        gitBlobSha1: '4cfe6be986f5e15d01ef418b5c23d8ef9c1935f1' });
      continue;
    }
    if (file === saveClient) {
      if (changes.has(file) || dated.has(file)) throw Error('Unexpected prior collection save client');
      verifyMembershipImage(bytes, { bytes: 1123, sha256: '97afc8c1f0b88bcd5824586f34b4b3db75d9eec5664bc596777f7aff2ed39fe3',
        gitBlobSha1: 'd273279e9aa56eae3c7937f0f427947ca1e93fea' });
      continue;
    }
    if (file === collectionClient) {
      if (changes.has(file) || dated.has(file)) throw Error('Unexpected prior collection client');
      verifyMembershipImage(bytes, { bytes: 1157, sha256: '2c826882f6a2a572afcb6c491b052dbe47eecce6d53c75f396280f416cf431f6',
        gitBlobSha1: '17aafc6b3baf7f9b69efd5d288059f02eee3abba' });
      continue;
    }
    if (file === archiveClient) {
      if (changes.has(file) || dated.has(file)) throw Error('Unexpected prior archive client');
      verifyMembershipImage(bytes, { bytes: 1030, sha256: '7b4b53d88fc4efdc02ef1f6720e845a7b4f1b9ce9bcad5b5a4cfc52d347faf1c',
        gitBlobSha1: 'ba93631575bbce1d02fa93b5024c2944437b51e3' });
      continue;
    }
    if (file === smsDirectory) {
      if (changes.has(file) || dated.has(file)) throw Error('Unexpected prior SMS directory client');
      verifyMembershipImage(bytes, { bytes: 5567, sha256: '8184e143d3d3f1a0003a8421d9d0532a81d6c8d4b6275765bffb921848e72ccf',
        gitBlobSha1: '9c099007be3d7f71e49525e61f8b31db733245a5' });
      verifyMembershipImage(bytes.subarray(0,5134), { bytes: 5134, sha256: 'fd0afa1e7eab8c19e44dddadf0f8fe743cbb15851b57b8ad30461d90f50cef1e',
        gitBlobSha1: '1c3d42c93f58222aa9c6cc322083e6ced944c18b' });
      verifyMembershipImage(bytes.subarray(0, 4223), { bytes: 4223, sha256: 'c98b2a6e8f0e11761be5df9cb7cc056401ea841a89cc937b0dfbd457218c0f68',
        gitBlobSha1: 'b332a2c85002edb49cd57ce612f2ef535479146b' });
      continue;
    }
    if (file === serviceDirectory) {
      if (changes.has(file) || dated.has(file)) throw Error('Unexpected prior platform logistics directory client');
      verifyMembershipImage(bytes, { bytes: 2374, sha256: '29ba65e0673cd9e8c73fcf786988716c506c8062606473e0a3765f33a4c6ab05',
        gitBlobSha1: '0a21329c1bf18c3f38428a2ba106ff6dbc57ca18' });
      continue;
    }
    if (file === groupClient) {
      if (changes.has(file) || dated.has(file)) throw Error('Unexpected prior group definition client');
      verifyMembershipImage(bytes, { bytes: 2994, sha256: 'f2b43af91c36d385b24ae1839ee00918de61283cc62ad00ee2e752052d266db3',
        gitBlobSha1: 'e579b1e33eb3414d9f903fd6c58bbd3e8c67a0bf' });
      continue;
    }
    if (file === cityRemoval) {
      if (changes.has(file) || dated.has(file)) throw Error('Unexpected prior city removal client');
      verifyMembershipImage(bytes, { bytes: 1125, sha256: '52a57a9fc4cf84f4bec4a9728f9ff9faa49625933401b66f737697a993c18d91',
        gitBlobSha1: 'cf4038496543f7177433fbe336a7a40df5a3558f' });
      continue;
    }
    if (file === configImage) {
      if (changes.has(file) || dated.has(file)) throw Error('Unexpected prior config image client');
      verifyMembershipImage(bytes, { bytes: 1308, sha256: '1ef1d659541633e4dd11af6a8c5b9eded8ab1d88bbbd6b60c93ab9bf0f9c5117',
        gitBlobSha1: '2c052674590585c2fb90efd60f48c89bea317316' });
      continue;
    }
    if (file === fileClient) {
      if (changes.has(file) || dated.has(file)) throw Error('Unexpected prior file snapshot client');
      verifyMembershipImage(bytes, { bytes: 1616, sha256: 'c9fd8abaae18671d4357f32ad89707868e4a370bed0db4e09424721f93dce36f',
        gitBlobSha1: 'fe875666d3a9285dd47b31d3c5648115d500b0d2' });
      continue;
    }
    if (file === storageClient) {
      if (changes.has(file) || dated.has(file)) throw Error('Unexpected prior storage history client');
      verifyMembershipImage(bytes, { bytes: 3040, sha256: '1f340984d3034fcdb34a727e880aa1e5b9363a37bb4f4b138564b2f7244ad3b5',
        gitBlobSha1: 'b67f0b0dc40a62aa6b3c2bda08cd3d42848401b2' });
      continue;
    }
    if (file === cityClient) {
      if (changes.has(file) || dated.has(file)) throw Error('Unexpected prior city definition client');
      verifyMembershipImage(bytes, { bytes: 2695, sha256: '3445559fd543d1d9a544c840dcba1ab5a3589d56a3f2a0b816fc4c408ecab961',
        gitBlobSha1: 'd06f820a2f2b9e1a7039a76e8bea1b6f0e0cbda7' });
      continue;
    }
    if (file === catalogClient) {
      if (changes.has(file) || dated.has(file)) throw Error('Unexpected prior database catalog client');
      verifyMembershipImage(bytes, { bytes: 1991, sha256: 'a93a174f88a2d68a68d7023ab572a55649b51e5503dd4d85cccab8da9e422d8a',
        gitBlobSha1: 'f3f4f3acbf1202460b7c9db29901463bc802bf87' });
      continue;
    }
    if (file === cardClient) {
      // This complete file was added after the dated inventory.
      if (changes.has(file) || dated.has(file)) throw Error('Unexpected prior card file client');
      verifyMembershipImage(bytes, { bytes: 1960, sha256: '3f1376a14424458fa012531d69d70d3f287d7e30433dc3960f3036828f550f47',
        gitBlobSha1: '477207e66e3061f84eb62111db9a8813e736a6bc' });
      continue;
    }
    const source = file === 'view/admin-ts/src/pages/supplier/SupplierOrderStatistics.vue'
      ? reverseMembershipAuditInput(bytes, {
          file, current: {"bytes": 20628, "sha256": "a72bbc1e14232e4b77651d9ee6b0132ebd33e8805c1eca6228276cac11917b6a", "gitBlobSha1": "557d88cb7b9149495960e39fed23bee82e3f85b0"},
          inverseEdits: [
            {"start": 93, "after": ["    <PlatformCashier v-if=\"canView && !supplierId && !appliedScope?.supplier_id\" :key=\"identity\" />\n"], "before": []},
            {"start": 98, "after": ["import PlatformCashier from \"@/components/PlatformCashier.vue\";\n"], "before": []}
          ],
        }, {"bytes": 20464, "sha256": "8c54f21e2116bc71dbe275165476e512fb3dbb855830af22175bf08ef5176c9c", "gitBlobSha1": "4df8071ef954230779bac9a89f895e8c7b1412d1"})
      : file === 'view/admin-ts/src/pages/level/LevelList.vue'
      ? reverseMembershipAuditInput(bytes, {
          file, current: {"bytes": 19907, "sha256": "82da3886f37457a085717f6d59095d4a596d9832b672d71097e0244a3de6bbf7", "gitBlobSha1": "14d302504df09ddc60461a698a1d5e73c2e2a988"},
          inverseEdits: [
            {"start": 13, "after": ["        <div v-if=\"state.snapshot && !state.loading\" class=\"rows\" aria-label=\"会员等级列表\"><article v-for=\"item in rows\" :key=\"item.key\" class=\"level-row\"><div class=\"level-info\"><div class=\"identity\"><img v-if=\"levelPreview(item.row.icon_preview)\" class=\"level-icon\" :src=\"levelPreview(item.row.icon_preview)\" :alt=\"`${item.row.name}图标`\" /><div><strong :style=\"{color:levelColor(item.row.color)}\">{{ item.row.name || '未命名历史等级' }}</strong><p>#{{ item.row.id }} · 级别 {{ item.row.grade }} · {{ item.row.isShow ? '显示' : '隐藏' }}</p></div></div><p>会员折扣 {{ discountLabel(item.row.discount) }} · 解锁经验 {{ item.row.expNum }}</p><p>正在使用：{{ item.row.in_use }} 位用户</p><p class=\"explain\">{{ item.row.explain || '未填写等级说明' }}</p><el-tag v-if=\"item.row.merId !== 0\" type=\"info\" size=\"small\">非平台历史等级 #{{ item.row.merId }} · 只读</el-tag></div><LevelTasks v-if=\"item.row.merId === 0\" :level=\"item.row.id\" :disabled=\"viewLocked || !!state.editor\" /><div v-if=\"canManage && item.row.merId === 0\" class=\"actions\"><el-button :disabled=\"!model.writable() || !!state.editor\" @click=\"item.edit\">编辑</el-button><el-button :disabled=\"!model.writable() || !!state.editor\" @click=\"item.show\">{{ item.row.isShow ? '隐藏' : '显示' }}</el-button><el-button type=\"danger\" plain :disabled=\"!model.writable() || !!state.editor\" @click=\"item.remove\">删除</el-button></div></article><p v-if=\"!visible.length\" class=\"empty\">没有符合条件的等级</p></div>\n"], "before": ["        <div v-if=\"state.snapshot && !state.loading\" class=\"rows\" aria-label=\"会员等级列表\"><article v-for=\"item in rows\" :key=\"item.key\" class=\"level-row\"><div class=\"level-info\"><div class=\"identity\"><img v-if=\"levelPreview(item.row.icon_preview)\" class=\"level-icon\" :src=\"levelPreview(item.row.icon_preview)\" :alt=\"`${item.row.name}图标`\" /><div><strong :style=\"{color:levelColor(item.row.color)}\">{{ item.row.name || '未命名历史等级' }}</strong><p>#{{ item.row.id }} · 级别 {{ item.row.grade }} · {{ item.row.isShow ? '显示' : '隐藏' }}</p></div></div><p>会员折扣 {{ discountLabel(item.row.discount) }} · 解锁经验 {{ item.row.expNum }}</p><p>正在使用：{{ item.row.in_use }} 位用户</p><p class=\"explain\">{{ item.row.explain || '未填写等级说明' }}</p><el-tag v-if=\"item.row.merId !== 0\" type=\"info\" size=\"small\">非平台历史等级 #{{ item.row.merId }} · 只读</el-tag></div><div v-if=\"canManage && item.row.merId === 0\" class=\"actions\"><el-button :disabled=\"!model.writable() || !!state.editor\" @click=\"item.edit\">编辑</el-button><el-button :disabled=\"!model.writable() || !!state.editor\" @click=\"item.show\">{{ item.row.isShow ? '隐藏' : '显示' }}</el-button><el-button type=\"danger\" plain :disabled=\"!model.writable() || !!state.editor\" @click=\"item.remove\">删除</el-button></div></article><p v-if=\"!visible.length\" class=\"empty\">没有符合条件的等级</p></div>\n"]},
            {"start": 28, "after": ["import LevelTasks from '@/components/LevelTasks.vue';\n"], "before": []}
          ],
        }, {"bytes": 19749, "sha256": "a83d32e43b68735ca1ba084babe7acb5402e5b87796b1edf08846f79d7612d54", "gitBlobSha1": "27eab295552951c7477f281df19aabf2aca736b2"})
      : file === 'view/admin-ts/src/pages/finance/ExtractReview.vue'
      ? reverseMembershipAuditInput(reverseMembershipAuditInput(bytes, {
          file, current: {"bytes": 8659, "sha256": "eb8ac600a74cdb0e7d5b6042d3a80b913017a80c1851a0be50f830d6a1c905a2", "gitBlobSha1": "e44ef0dc1daf7d69d2ad7a5d51be5fc55d252d20"},
          inverseEdits: [
            {"start": 116, "after": ["type ReviewItem = ExtractItem & { reviewVersion?: string };\n", "const currentRow = ref<ReviewItem | null>(null);\n"], "before": ["const currentRow = ref<ExtractItem | null>(null);\n"]},
            {"start": 156, "after": ["async function audit(row: ReviewItem, status: number) {\n"], "before": ["async function audit(row: ExtractItem, status: number) {\n"]},
            {"start": 158, "after": ["  const decision = { status, reviewVersion: row.reviewVersion };\n", "  if (!previewMode && !/^[a-f0-9]{64}$/.test(decision.reviewVersion ?? \"\")) {\n", "    ElMessage.error(\"提现记录版本缺失，请刷新列表\");\n", "    return;\n", "  }\n"], "before": []},
            {"start": 166, "after": ["      `确认通过用户「${row.nickname || row.account || row.uid}」的 ¥${row.extractPrice} 提现申请？收款人 ${row.realName}，账号 ${row.extractNumber}。`,\n"], "before": ["      `确认通过用户「${row.nickname || row.account || row.uid}」的 ¥${row.extractPrice} 提现申请？`,\n"]},
            {"start": 175, "after": ["    await apiAdminExtractStatus(row.id, decision);\n"], "before": ["    await apiAdminExtractStatus(row.id, { status });\n"]},
            {"start": 185, "after": ["function openReject(row: ReviewItem) {\n", "  if (!previewMode && !/^[a-f0-9]{64}$/.test(row.reviewVersion ?? \"\")) {\n", "    ElMessage.error(\"提现记录版本缺失，请刷新列表\");\n", "    return;\n", "  }\n", "  currentRow.value = { ...row };\n"], "before": ["function openReject(row: ExtractItem) {\n", "  currentRow.value = row;\n"]},
            {"start": 199, "after": ["    const decision = {\n", "      reviewVersion: currentRow.value.reviewVersion,\n"], "before": ["    await apiAdminExtractStatus(currentRow.value.id, {\n"]},
            {"start": 203, "after": ["    };\n", "    await apiAdminExtractStatus(currentRow.value.id, decision);\n"], "before": ["    });\n"]}
          ],
        }, {"bytes": 8073, "sha256": "871e6a9b91a6e9300c2e4fb830126231344b8ba64846fb531816393cd23eb2a5", "gitBlobSha1": "afd2ea2f3407054f029e0d87021276daf9e2ec85"}), {
          file, current: {"bytes": 8073, "sha256": "871e6a9b91a6e9300c2e4fb830126231344b8ba64846fb531816393cd23eb2a5", "gitBlobSha1": "afd2ea2f3407054f029e0d87021276daf9e2ec85"},
          inverseEdits: [
            {"start": 45, "after": ["        <el-table-column label=\"操作\" width=\"305\" fixed=\"right\">\n"], "before": ["        <el-table-column label=\"操作\" width=\"200\" fixed=\"right\">\n"]},
            {"start": 48, "after": ["              <WithdrawalCorrection v-if=\"!previewMode && !submitting && !loading && row.extractType !== 'balance'\"\n", "                :key=\"row.id\" :id=\"row.id\" @saved=\"load(page)\" />\n"], "before": []},
            {"start": 90, "after": ["import WithdrawalCorrection from \"@/components/WithdrawalCorrection.vue\";\n"], "before": []}
          ],
        }, {"bytes": 7817, "sha256": "b48ae8ae063f714933084fc5824580313031ccc500ac08ba31b6497b4a177407", "gitBlobSha1": "164bc7d452d1ae76a0bc946702492e2c2525374f"})
      : ['view/admin-ts/src/pages/agent/AgentList.vue', 'view/admin-ts/src/pages/operations/StoreCatalogAuthor.vue', 'view/admin-ts/src/pages/express/ExpressList.vue', 'view/admin-ts/src/pages/supplier/SupplierDirectory.vue', 'view/admin-ts/src/pages/marketing/IntegralLog.vue', 'view/admin-ts/src/pages/kefu/KefuList.vue', 'view/admin-ts/src/pages/operations/LegacyRuntimeHistory.vue', 'view/admin-ts/src/pages/setting/CityDeliveryRecords.vue', 'view/admin-ts/src/pages/order/OrderDetail.vue', 'view/admin-ts/src/pages/product/VirtualInventory.vue', 'view/admin-ts/src/api/productVideoUpload.ts',
      'view/admin-ts/src/components/ProductVideoUploader.vue', 'view/admin-ts/src/pages/system/SystemList.vue', 'view/admin-ts/src/pages/system/LogList.vue',
      'view/admin-ts/src/pages/user/UserList.vue', 'view/admin-ts/src/pages/product/ProductList.vue', 'view/admin-ts/src/pages/system/ExternalApi.vue', 'view/admin-ts/src/pages/system/AttachmentLibrary.vue', 'view/admin-ts/src/pages/marketing/WechatLiveCatalog.vue',
      'view/admin-ts/src/pages/config/CommerceSettings.vue', 'view/admin-ts/src/pages/Login.vue',
      'view/admin-ts/src/pages/setting/NotificationList.vue', 'view/admin-ts/src/pages/content/WechatContent.vue',
      'view/admin-ts/src/api/rechargeRefund.ts','view/admin-ts/src/pages/finance/RechargeOrders.vue',
      'view/admin-ts/src/pages/finance/RechargeRefundDialog.vue','view/admin-ts/src/pages/user/PaidMembership.vue',
      'workers-ts/src/app.ts', 'view/admin-ts/src/api/welcomeScopedList.ts', 'workers-ts/src/routes/index.ts'].includes(file)
      ? Buffer.from(projectAdminLegacyOperationsPredecessor(file, decodeMembershipAuditBytes(bytes))) : bytes;
    let content: Buffer = restoreWorkHistoryAdminInput(file, source);
    const old = dated.get(file), change = changes.get(file);
    if (change) {
      verifyMembershipImage(content, change.current);
      if (!old && !change.dated) continue;
      if (!change.dated) throw Error('Membership audit source origin differs');
      content = reverseMembershipAuditInput(content, change, change.dated);
    }
    if (!old || content.length !== old.bytes || sha(content) !== old.sha256) throw Error('Membership dated audit source differs: '+file);
    const target = resolve(stage, file);
    mkdirSync(dirname(target), { recursive: true });
    writeFileSync(target, content);
  }
}

/** Run the immutable builder and report projector against all 329 verified
 * original inputs. No Git history or network is needed in a shallow checkout. */
export function buildMembershipAuditHistory(): History {
  if (cached) return structuredClone(cached);
  const live = buildAdminFrontendApiAuditReport();
  verifyWorkHistoryAdminReport(Buffer.from(JSON.stringify(live, null, 2) + '\n'));
  if (live.unregistered.length || live.unresolved.length || live.counts.registered !== live.counts.pathVariants) {
    throw Error('Membership live Admin call has no registered backend');
  }
  const stage = mkdtempSync(join(tmpdir(), 'cinashop-membership-report-'));
  try {
    stageInputs(stage);
    for (const [file, expected] of [[proof.membershipReader.file, proof.membershipReader.sha256],
      [MEMBERSHIP_SOURCE_CONTINUITY_FILE, MEMBERSHIP_SOURCE_CONTINUITY_SHA]] as const) {
      const content = readFileSync(resolve(root, file));
      if (sha(content) !== expected) throw Error('Membership report reader or proof differs');
      mkdirSync(dirname(resolve(stage, file)), { recursive: true });
      writeFileSync(resolve(stage, file), content);
    }
    const worker = join(stage, 'workers-ts'), liveWorker = join(root, 'workers-ts');
    symlinkSync(join(liveWorker, 'node_modules'), join(worker, 'node_modules'), 'dir');
    writeFileSync(join(worker, 'package.json'), '{"type":"module"}\n');
    const runner = join(worker, 'test/helpers/membershipAuditReplay.ts');
    copyFileSync(resolve(import.meta.dirname, 'membershipAuditReplay.ts'), runner);
    execFileSync(process.execPath, [join(liveWorker, 'node_modules/tsx/dist/cli.mjs'), runner],
      { cwd: worker, timeout: 60_000, maxBuffer: 1024 * 1024 });
    const dated = readFileSync(join(worker, 'dated.json')), historical = readFileSync(join(worker, 'historical.json'));
    verifyMembershipImage(dated, proof.report.dated);
    verifyMembershipImage(dated, datedProof.report.current);
    verifyMembershipImage(historical, datedProof.report.historical);
    cached = { live, dated: JSON.parse(decodeMembershipAuditBytes(dated)), historical: JSON.parse(decodeMembershipAuditBytes(historical)) };
    return structuredClone(cached);
  } finally { rmSync(stage, { recursive: true, force: true }); }
}

export function projectDatedMembershipAuditReport(candidate: Report): Report {
  verifyMembershipImage(Buffer.from(JSON.stringify(candidate, null, 2) + '\n'), datedProof.report.current);
  return buildMembershipAuditHistory().historical;
}
