/** The only external input the provider receives is a public, canonical product URL. */
export function productSource(url: unknown) {
  if (typeof url !== 'string' || url.length > 180) return null;
  if (/^https:\/\/item\.jd\.com\/[1-9]\d{0,19}\.html$/u.test(url)) return 'jd';
  if (/^https:\/\/item\.taobao\.com\/item\.htm\?id=[1-9]\d{0,19}$/u.test(url)) return 'taobao';
  if (/^https:\/\/detail\.1688\.com\/offer\/[1-9]\d{0,19}\.html$/u.test(url)) return '1688';
  if (/^https:\/\/product\.suning\.com\/\d{1,16}\/\d{1,24}\.html$/u.test(url)) return 'suning';
  return null;
}

export const collectionConfirmation = '确认有权采集并消耗一号通额度';
export function collectionIntent(input: Record<string,unknown>) {
  const { url, request_id, confirm } = input;
  if (Object.keys(input).length !== 3 || typeof url !== 'string' || !productSource(url)
    || typeof request_id !== 'string' || !/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/u.test(request_id)
    || confirm !== collectionConfirmation) throw Error('商品采集参数或确认无效');
  return { url, request_id, confirm };
}

const invalid = () => Error('商品资料无效');
function row(value: unknown): Record<string,unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw invalid();
  return value as Record<string,unknown>;
}
function text(value: unknown, max: number, required = false) {
  if (!required && value == null) return '';
  if (typeof value !== 'string' || value.length > max || (required && !value.trim())
    || /[<>\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f-\u009f\p{Cf}]/u.test(value)) throw invalid();
  return value.trim();
}
function decimal(value: unknown, required = false) {
  if (!required && (value == null || value === '')) return null;
  const raw = typeof value === 'number' ? String(value) : text(value, 16);
  if (!/^(0|[1-9]\d{0,8})(?:\.\d{1,2})?$/u.test(raw)) throw invalid();
  const [whole, fraction = ''] = raw.split('.');
  return whole + '.' + fraction.padEnd(2,'0');
}
function stock(value: unknown) {
  if (value == null || value === '') return null;
  if (typeof value !== 'number' && typeof value !== 'string') throw invalid();
  if (!/^(0|[1-9]\d{0,8})$/u.test(String(value))) throw invalid();
  return Number(value);
}
function array(value: unknown, max: number): unknown[] {
  if (value == null) return [];
  if (!Array.isArray(value) || value.length > max) throw invalid();
  return value;
}
// References only. The Worker never fetches images, follows redirects or imports them into attachments.
function photo(value: unknown) {
  if (value == null || value === '') return '';
  const raw = text(value, 1024);
  if (!/^https:\/\/(?:[a-z0-9-]+\.)+(?:alicdn\.com|360buyimg\.com|suning\.cn|suning\.com|1688\.com)\/[a-zA-Z0-9_./!@~-]+$/u.test(raw)
    || new URL(raw).href !== raw || raw.includes('/../')) throw invalid();
  return raw;
}
function images(value: unknown, max: number) {
  return array(value,max).map(item => {
    const image = photo(item);
    if (!image) throw invalid();
    return image;
  });
}

export function collectionPreview(value: unknown, format: 'provider'|'preview') {
  const product = row(value);
  const names = new Set<string>();
  const items = array(product.items, 8).map(entry => {
    const item = row(entry), name = text(item.value,64,true);
    const detail = array(item.detail,100).map(option => text(option,100,true));
    if (names.has(name) || !detail.length || new Set(detail).size !== detail.length) throw invalid();
    names.add(name);
    return { value:name, detail };
  });
  const info = product.info == null || (Array.isArray(product.info) && !product.info.length) ? {} : row(product.info);
  const combinations = new Set<string>();
  if (format === 'preview' && (!Array.isArray(product.variants) || !Array.isArray(product.items))) throw invalid();
  const variants = array(format === 'preview' ? product.variants : info.value,500).map(entry => {
    const variant = row(entry);
    const detail = format === 'preview' || variant.detail == null ? {} : row(variant.detail);
    const labels = format === 'preview' ? array(variant.options,8) : null;
    if (labels && labels.length !== items.length) throw invalid();
    const options = items.map((item,i) => {
      const column = labels ? labels[i] : variant['value' + (i + 1)];
      const label = text(detail[item.value] ?? column,100,true);
      if (!item.detail.includes(label) || (column != null && text(column,100,true) !== label)) throw invalid();
      return label;
    });
    const key = JSON.stringify(options);
    if (combinations.has(key)) throw invalid();
    combinations.add(key);
    return { options, price:decimal(variant.price,true), cost:decimal(variant.cost), ot_price:decimal(variant.ot_price),
      stock:stock(variant.stock), pic:photo(variant.pic), bar_code:text(variant.bar_code,64) };
  });
  if (items.length && !variants.length) throw invalid();
  const sku = product.sku == null ? {} : row(product.sku);
  return {
    store_name:text(product.store_name,256,true), store_info:text(product.store_info,2048),
    unit_name:text(product.unit_name,32), keyword:text(product.keyword,512),
    price:decimal(product.price ?? sku.price,true), cost:decimal(product.cost ?? sku.cost),
    ot_price:decimal(product.ot_price), postage:decimal(product.postage), stock:stock(product.stock),
    image:photo(product.image || sku.pic), slider_image:images(product.slider_image,30),
    description_images:images(product.description_images,100), items, variants,
  };
}
