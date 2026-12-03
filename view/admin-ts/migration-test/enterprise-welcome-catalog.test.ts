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
    const params = { page: 1, limit: 20, type: 0, client_type: 0, keyword: '新品' };
    await expect(module.apiEnterpriseWechatCatalog('template', params)).resolves.toEqual({ list: [], count: 0 });
    expect(requests.get).toHaveBeenCalledExactlyOnceWith('/work/group_template', { params });
  });
  it('applies the two explicit zero-valued group-template filters in preview without network requests', async () => {
    const { module } = await api('?preview=1');
    const direct = await module.apiEnterpriseWechatCatalog('template', { type: 0 });
    expect(direct.list.map(row => row.id)).toEqual([77]);
    const allCustomers = await module.apiEnterpriseWechatCatalog('template', { client_type: 0 });
    expect(allCustomers.list.map(row => row.id)).toEqual([75]);
    const both = await module.apiEnterpriseWechatCatalog('template', { type: 0, client_type: 0 });
    expect(both.list).toEqual([]);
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
