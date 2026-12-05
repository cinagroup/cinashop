import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {resolve} from 'node:path';
import {describe,expect,it} from 'vitest';
import {projectAdminFormSettingsLogoutHistoricalInput,projectD291AdminFormSettingsLogoutHistoricalInput} from './helpers/adminFormSettingsLogoutHistoricalInput';
import {projectAdminCmsUserReadHistoricalInput} from './helpers/adminCmsUserReadHistoricalInput';
const root=resolve(import.meta.dirname,'../..');
const physical=(file:string)=>readFileSync(resolve(root,file),'utf8');
const image=(value:string)=>({bytes:Buffer.byteLength(value),sha256:createHash('sha256').update(value).digest('hex'),gitBlobSha1:createHash('sha1').update('blob '+Buffer.byteLength(value)+'\0').update(value).digest('hex')});
const proof=JSON.parse(physical('workers-ts/test/fixtures/admin-form-settings-logout-predecessors-20261205.json')) as {predecessorCommit:string;sources:Array<{file:string;current:ReturnType<typeof image>;predecessor:ReturnType<typeof image>}>};
describe('exact Admin form and settings logout successor (historical inputs only)',()=>{
  it('pins only the 21 modified existing sources to the immutable exact previous release',()=>{
    expect(proof.predecessorCommit).toBe('075e8bc694692e40285cddc061e7a32fa3ac2575');
    expect(proof.sources.map(row=>row.file)).toEqual([
      ".github/workflows/worker-seckill-qr-delivery-pg16.yml",
      "view/admin-ts/scripts/admin-navigation-runtime.test.cjs",
      "view/admin-ts/src/router/index.ts",
      "view/uniapp-ts/scripts/account-settings-runtime.test.cjs",
      "view/uniapp-ts/src/composables/useAccountSettings.ts",
      "view/uniapp-ts/src/pages/user/settings.vue",
      "workers-ts/hosted-test/seckill-qr-delivery.vitest.mjs",
      "workers-ts/src/routes/adminapi.ts",
      "workers-ts/src/services/admin/AdminPermissionService.ts",
      "workers-ts/test/account-settings-source-continuity.test.ts",
      "workers-ts/test/admin-staff-source-binding.test.ts",
      "workers-ts/test/admin-store-source-binding.test.ts",
      "workers-ts/test/helpers/accountSettingsHistoricalInput.cjs",
      "workers-ts/test/helpers/accountSettingsHistoricalInput.ts",
      "workers-ts/test/helpers/kefuProofReaderSourceBinding.ts",
      "workers-ts/test/helpers/providerHistoricalInputs.ts",
      "workers-ts/test/helpers/providerTransportSourceContinuity.ts",
      "workers-ts/test/helpers/workHistoryAdminAudit.ts",
      "workers-ts/test/message-center-source-binding.test.ts",
      "workers-ts/test/reviewed-route-tail-source-binding.test.ts",
      "workers-ts/test/uniapp-frontend-parity.test.ts",
    ]);
    expect(projectAdminFormSettingsLogoutHistoricalInput('./'+proof.sources[0]!.file,'unmodified')).toBe('unmodified');
    expect(projectAdminFormSettingsLogoutHistoricalInput('unrelated.ts','untouched')).toBe('untouched');
  });
  it.each(proof.sources)('restores $file exactly and rejects predecessor and corrupted complete images',row=>{
    const actual=projectAdminCmsUserReadHistoricalInput(row.file,physical(row.file));expect(image(actual)).toEqual(row.current);
    const before=projectD291AdminFormSettingsLogoutHistoricalInput(row.file,actual);expect(image(before)).toEqual(row.predecessor);
    expect(actual).not.toBe(before);
    for(const invalid of [before,actual+'\n',actual.slice(1),actual.replace(/^[\s\S]/u,actual[0]==='a'?'b':'a')])
      expect(()=>projectD291AdminFormSettingsLogoutHistoricalInput(row.file,invalid)).toThrow('complete current source differs');
  });
});
