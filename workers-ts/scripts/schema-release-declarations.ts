/** Exact declaration transition since fa8ba617. The complete 677-file
 * candidate remains the only input to current metadata and strict auditing.
 * Only dated proof reconstruction consumes the verified earlier file set. */
import { sourceProofSha256 } from './data-migration/schema-constant-source-proof.js';

const additions: Readonly<Record<string, string>> = {
  "workers-ts/src/migrations/accountCancellation.ts": "fc1ac2b099652adf962b81e8f778e597123be643325bff832681c6121d4f4300",
  "workers-ts/src/migrations/adminCatalogWriters.ts": "4dd1c173c368ca7760e22b5bf1d6578026b825f4504649147ba9b4611b937171",
  "workers-ts/src/migrations/adminCityCancellation.ts": "1af86386e29f974b606fe2b61c07475d63e80a82f92eceb0a6187131162ccbd3",
  "workers-ts/src/migrations/adminCityDeliveryRemoval.ts": "678f15cda57d18305f671e33234cb78925b83ab2ca12bfc86b9b52e2d7ee4237",
  "workers-ts/src/migrations/adminLegacyQueueClear.ts": "11c2ba496eed5037810f472206fcdeebd0e1f770a2b62beed19a16a58e6881ee",
  "workers-ts/src/migrations/adminLegacyTimerDeletion.ts": "6e9c6eb3730a120a7e4843ccf741b3f30fc75a2bef3d96ecf1a09b4024c9fa92",
  "workers-ts/src/migrations/adminLiveGoodsInsert.ts": "799b0ee2faf55f644e22e5f7d75e25b77c3508bf43a94a641180f8b668ecaf01",
  "workers-ts/src/migrations/adminLiveRoomGoods.ts": "9e01fb3dad3663fc4476d32193e28fa4c03e3719f617ba578ff80ce1865b1895",
  "workers-ts/src/migrations/adminManualQueueRetry.ts": "41b448b25e27f452ce3cb64de4161cbfe24f9f313cc49e9cf8c39255c61734ad",
  "workers-ts/src/migrations/adminProductPurge.ts": "5ad3999a23d0792906c3ef1a7e0cfdb862376b8bfb4dea0fccb761a02acf9ecf",
  "workers-ts/src/migrations/adminQueueWaybill.ts": "4dd0ae540024670bf5b23991d535db2806879924255d6cc544e4dfcb1ea3b773",
  "workers-ts/src/migrations/adminRechargeDeletion.ts": "73502efbf995f27535bf9a9ff462317927fb01d3cb9f2c81591d8e45a8a94364",
  "workers-ts/src/migrations/adminShelfSchedule.ts": "8ef273d70070027dde76b731896c06cf8fb4312988cb61c1fa117eb05f9c659f",
  "workers-ts/src/migrations/adminShelfTimer.ts": "4ff54badf88d4da59cf4c8bb9779359ddfe66cfbbcc5c5a16d1bb19acdfe4c33",
  "workers-ts/src/migrations/adminStorageInventory.ts": "4aacbb5111090d128004b5e77644f518c9c18e06e8661cf62700fb9fa5eef7ed",
  "workers-ts/src/migrations/adminSystemLogArchive.ts": "791dcaa87e950019f31e3f03278142300b39822af49046a9736ad1aaa863ab3f",
  "workers-ts/src/migrations/adminTableMaintenance.ts": "633785292466407cb4b5c7acfd88fcc2557e24a68959409fc89acd48658e5817",
  "workers-ts/src/migrations/adminTemplateDelete.ts": "0c1ae57e8cac5dfaf9ae30306fda907c910b2f55d17669a351af4ec31837f7b1",
  "workers-ts/src/migrations/adminUserRemoval.ts": "4461f96353f9a65fb14a8bc5ddba0b65b91ce720e7e851bfa197bfb6f8b73806",
  "workers-ts/src/migrations/adminWorkChannelCreate.ts": "ad541797ad5c57d53d3e8878ce46ace75633ed4c5267faa0ccee891ea029404b",
  "workers-ts/src/migrations/adminWorkChatCreate.ts": "b573d04fc5a5b407086fb402cb27564791ace564e5c75e0b120cdb2c39277fb8",
  "workers-ts/src/migrations/adminWorkChatDelete.ts": "f0379313d1303621d60da1d3f2fc2f16727a87850c1d452407353c3d9a12bf6a",
  "workers-ts/src/migrations/adminWorkDailyReader.ts": "200bf104689b4853d5b7d45b440da36e0fa38b878c6cd27e347e0dd4ce177f84",
  "workers-ts/src/migrations/maintenance/0210_supplier_product_visit.sql": "50c60069255a0afdd647739ea7414db1aca322fe24898353f94df1ae0dedfae3",
  "workers-ts/src/migrations/maintenance/0211_ordinary_level_tasks.sql": "6d7b64d4aeb7059b854bc596071e43da00ff6799b2a7188658edacf89fd0c1ac",
};
const changed = 'workers-ts/src/migrations/auditRuntimeBusinessPrivileges.ts';
const edits: Array<[number,number,string]> = [
  [
    0,
    9,
    ""
  ],
  [
    89,
    21,
    "  declaredPeers?:RuntimeGiftPeerDeclarations, appReader?:RuntimeAppCashierOriginReaderAddon) {\n"
  ],
  [
    124,
    1,
    "    return inspectRuntimeBusinessProfile(tx,kind,names,'current',true,onStage,peers,reader);\n"
  ],
  [
    143,
    4,
    "  appReader?:RuntimeAppCashierOriginReaderAddon) {\n"
  ],
  [
    178,
    67,
    ""
  ]
];

export function beforeReleaseDeclarations(sources: ReadonlyMap<string,string>) {
  const selected = Object.keys(additions).filter(path => sources.has(path));
  if (!selected.length) return undefined;
  if (selected.length !== 25) throw new Error('Incomplete release declaration set');
  const before = new Map(sources);
  for (const path of selected) {
    if (sourceProofSha256(before.get(path)!) !== additions[path])
      throw new Error('Release declaration source differs: ' + path);
    before.delete(path);
  }
  const audit = before.get(changed);
  if (!audit || sourceProofSha256(audit) !== '235875a2d48a3fdccaed621e8096adb69d437a61cf271244b0757f979d57e665')
    throw new Error('Release privilege audit source differs');
  const lines = audit.split(/(?<=\n)/u);
  for (const [start,count,text] of [...edits].reverse()) lines.splice(start,count,text);
  const previous = lines.join('');
  if (sourceProofSha256(previous) !== '058aa9f7dc02fba29d8fa4db4c34808cfdeb5c0f6cf187c3b55a455b259d68e5')
    throw new Error('Earlier privilege audit source differs');
  before.set(changed,previous);
  return before;
}
