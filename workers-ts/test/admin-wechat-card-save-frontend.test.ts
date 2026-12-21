import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import { build } from 'esbuild';
import { expect, it, vi } from 'vitest';

it('sends the confirmed card form using the original identity and UUID without retrying ambiguous outcomes', async () => {
  const admin = resolve(import.meta.dirname,'../../view/admin-ts');
  const require = createRequire(resolve(admin,'package.json'));
  const bundle = await build({ absWorkingDir: admin, bundle: true, platform: 'node', format: 'cjs',
    alias: { '@':resolve(admin,'src') }, write:false, external:['axios','vue','pinia','vue-router'],
    define: { 'import.meta.env.DEV':'false' }, stdin: { loader:'ts', resolveDir:admin,
      contents:"export {saveWechatMemberCard as save} from '@/api/wechatMemberCardSave'; export {default as http} from '@/utils/request';" } });
  const module = { exports: {} };
  let token = 'synthetic-session';
  vi.stubGlobal('localStorage',{ getItem:(name: string) => name === 'admin_token' ? token : null });
  try {
    new Function('require','module','exports',bundle.outputFiles[0].text)(require,module,module.exports);
    const { save, http } = module.exports as {
      save(body: object, id: string, signal: AbortSignal): Promise<void>;
      http: { getUri(config: unknown):string; defaults:{ adapter?: (config:any) => Promise<unknown> } };
    };
    const id = crypto.randomUUID(), controller = new AbortController();
    const body = { title: '会员卡', brand_name: '商店', logo_url:'/uploads/logo.png', service_phone:'400-12345' };
    let calls = 0;
    http.defaults.adapter = async config => {
      calls++;
      expect(http.getUri(config)).toBe('/adminapi/app/wechat/card');
      expect(config.method).toBe('post');
      expect(config.headers['Idempotency-Key']).toBe(id);
      expect(config.headers['X-Admin-Confirmed']).toBe('wechat-card-save');
      expect(JSON.parse(config.data)).toEqual(body);
      if (calls === 2) throw Error('timeout');
      if (calls === 3) token = 'changed-session';
      return { config, status:200, data:{ status:200, msg:'设置成功', data:null } };
    };
    await save(body,id,controller.signal);
    await expect(save(body,id,controller.signal)).rejects.toThrow('timeout');
    expect(calls).toBe(2);
    await expect(save(body,id,controller.signal)).rejects.toThrow('请核对会员卡保存结果');
    await expect(save(body,'',controller.signal)).rejects.toThrow();
    controller.abort();
    await expect(save(body,id,controller.signal)).rejects.toThrow();
    expect(calls).toBe(3);
  } finally { vi.unstubAllGlobals(); }
});
