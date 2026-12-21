import { ServiceUnavailableException } from '@/utils/errors';
import { erpInteger, erpObject, erpText } from './ErpInput';

const unavailable = () => new ServiceUnavailableException('ERP 门店目录暂不可用');

export function erpShopPage(data: Record<string, unknown>, limit: number, secrets: string[]) {
  // The legacy driver returns data.datas. The current connection client
  // consumes data.shops. Never merge two different views of a page.
  if (('datas' in data) === ('shops' in data)) throw unavailable();
  const rows = 'datas' in data ? data.datas : data.shops;
  if (!Array.isArray(rows) || rows.length > limit || (data.has_next !== undefined && typeof data.has_next !== 'boolean')
    || (!rows.length && data.has_next)) throw unavailable();
  const seen = new Set<number>();
  return rows.map(item => {
    const row = erpObject(item), shop_id = erpInteger(row.shop_id, 'ERP 店铺');
    const shop_name = erpText(row.shop_name, 'ERP 店铺名称', 128).trim();
    if (seen.has(shop_id) || !shop_name || /[<>\u202a-\u202e\u2066-\u2069]/iu.test(shop_name)
      || secrets.some(secret => shop_name.includes(secret))) throw unavailable();
    seen.add(shop_id);
    return { shop_id, shop_name };
  });
}
