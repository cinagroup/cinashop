import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
const requests = vi.hoisted(() => ({ get: vi.fn(), post: vi.fn() }));
vi.mock('@/utils/request', () => ({
  default: requests,
  getData: async (promise: Promise<{ data: { data: unknown } }>) => (await promise).data.data,
}));
async function api(search = '') {
  const target = new EventTarget() as Window;
  Object.defineProperty(target, 'location', { value: { search }, configurable: true });
  vi.stubGlobal('window', target);
  const module = await import('../src/api/enterpriseWechat');
  return { target, module };
}
describe('candidate welcome catalog does not expose the inherited global list', () => {
  beforeEach(() => { vi.resetModules(); requests.get.mockReset(); requests.post.mockReset(); });
  afterEach(() => vi.unstubAllGlobals());
  it.each(['', '?preview=1'])('blocks the welcome API path for mode %j', async search => {
    const { module } = await api(search);
    await expect(module.apiEnterpriseWechatCatalog('welcome')).rejects.toThrow('企业归属');
    expect(requests.get).not.toHaveBeenCalled();
    expect(requests.post).not.toHaveBeenCalled();
  });
  it('observes a later preview query before calling other real catalog paths', async () => {
    const { target, module } = await api();
    target.location.search = '?preview=1';
    const data = await module.apiEnterpriseWechatCatalog('member');
    expect(data.list.length).toBeGreaterThan(0);
    expect(requests.get).not.toHaveBeenCalled();
  });
  it('keeps the actual module cached preview sticky after the query disappears', async () => {
    const { target, module } = await api('?preview=1');
    target.location.search = '';
    expect(module.isEnterpriseWechatPreview()).toBe(true);
    const data = await module.apiEnterpriseWechatCatalog('member');
    expect(data.list.length).toBeGreaterThan(0);
    expect(requests.get).not.toHaveBeenCalled();
  });
  it('sends both live group-template filters including zero to the existing registered API', async () => {
    const { module } = await api();
    requests.get.mockResolvedValue({ data: { data: { list: [], count: 0 } } });
    const params = { page: 1, limit: 20, type: 0, client_type: 0, keyword: '新品', time: '2026/12/01 12:34-2026/12/02 00:00' };
    await expect(module.apiEnterpriseWechatCatalog('template', params)).resolves.toEqual({ list: [], count: 0 });
    expect(requests.get).toHaveBeenCalledExactlyOnceWith('/work/group_template', { params });
  });
  it('applies the two explicit zero-valued group-template filters in preview without network requests', async () => {
    const { module } = await api('?preview=1');
    const direct = await module.apiEnterpriseWechatCatalog('template', { type: 0 });
    expect(direct.list.map(row => row.id)).toEqual([77]);
    const allCustomers = await module.apiEnterpriseWechatCatalog('template', { type: 'all', client_type: 0 });
    expect(allCustomers.list.map(row => row.id)).toEqual([75]);
    const both = await module.apiEnterpriseWechatCatalog('template', { type: 0, client_type: 0 });
    expect(both.list).toEqual([]);
    expect(requests.get).not.toHaveBeenCalled();
  });
  it('makes the preview follow the same default, explicit all and Shanghai update-time semantics', async () => {
    const { module } = await api('?preview=1');
    expect((await module.apiEnterpriseWechatCatalog('template')).list.map(row => row.id)).toEqual([77]);
    expect((await module.apiEnterpriseWechatCatalog('template', { type: '' })).list.map(row => row.id)).toEqual([77]);
    expect((await module.apiEnterpriseWechatCatalog('template', { type: 'all' })).list.map(row => row.id)).toEqual([77, 75]);
    const time = '2026/08/08 11:33:20-2026/08/08 11:34';
    expect((await module.apiEnterpriseWechatCatalog('template', { type: 'all', time })).list.map(row => row.id)).toEqual([75]);
    expect((await module.apiEnterpriseWechatCatalog('template', { time })).list).toEqual([]);
    await expect(module.apiEnterpriseWechatCatalog('template', { type: 'all', time: 'bad' })).rejects.toThrow('群发更新时间格式错误');
    expect(requests.get).not.toHaveBeenCalled();
  });
  it('calls registered live Moment detail by valid record ID, while preview stays synthetic', async () => {
    const { module } = await api();
    requests.get.mockResolvedValue({ data: { data: { id: 5, info: { sendUserCount: 2 } } } });
    await expect(module.apiEnterpriseWechatMomentDetail(5)).resolves.toMatchObject({ id: 5, info: { sendUserCount: 2 } });
    expect(requests.get).toHaveBeenCalledExactlyOnceWith('/work/moment/5');
    await expect(module.apiEnterpriseWechatMomentDetail(0)).rejects.toThrow('朋友圈标识格式错误');
    expect(requests.get).toHaveBeenCalledTimes(1);
  });
  it('returns synthetic Moment detail including different list and strict detail counts without network', async () => {
    const { module } = await api('?preview=1');
    expect((await module.apiEnterpriseWechatMomentDetail(39)).info).toEqual({ userCount: 9, sendUserCount: 6, unSendUserCount: 2, externalUserCount: 14 });
    expect((await module.apiEnterpriseWechatMomentDetail(42)).info).toEqual({ userCount: 0, sendUserCount: 0, unSendUserCount: 0, externalUserCount: 0 });
    await expect(module.apiEnterpriseWechatMomentDetail(999)).rejects.toThrow('预览记录不存在');
    expect(requests.get).not.toHaveBeenCalled();
  });
  it('keeps the inherited mutable decision writer closed until recovery is implemented', async () => {
    const { module } = await api();
    await expect(module.apiDecideEnterpriseWechatContactAction(1, {
      request_key: 'fixture', operation: 'RETRY_WITH_RISK', reason: 'fixture reason', risk_accepted: true,
    })).rejects.toThrow('未决结果恢复');
    expect(requests.post).not.toHaveBeenCalled();
  });
});
