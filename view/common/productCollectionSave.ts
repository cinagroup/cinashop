import { collectionConfirmation, collectionIntent, collectionPreview } from './productCollection';

type Preview = ReturnType<typeof collectionPreview>;
export type CollectionSave = {
  request_id: string;
  url: string;
  product: Preview;
  cate_id: number[];
  slider_image: string[];
  sku_images?: string[];
  code?: string;
  sku_codes?: string[];
};

function invalid(): never { throw Error('采集预览或本地商品资料无效'); }

// A provider response may have extra fields. A submitted preview must have
// exactly the public shape returned to the operator, including nested SKUs.
function identical(input: unknown, normalized: unknown): boolean {
  if (input === normalized) return true;
  if (!input || !normalized || typeof input !== 'object' || typeof normalized !== 'object'
    || Array.isArray(input) !== Array.isArray(normalized)) return false;
  return Object.keys(input).length === Object.keys(normalized).length &&
    Object.entries(normalized).every(([key, value]) => Object.hasOwn(input,key) &&
      identical((input as Record<string, unknown>)[key], value));
}

function image(value: unknown) {
  if (typeof value !== 'string' || !/^\/api\/assets\/[1-9]\d{0,9}$/u.test(value)
    || Number(value.slice(12)) > 2147483647) invalid();
  return value;
}

function code(value: unknown) {
  if (typeof value !== 'string' || !/^[A-Za-z0-9._-]{1,50}$/u.test(value)) invalid();
  return value;
}

export function collectionSaveInput(input: Record<string, unknown>) {
  const { url, request_id } = collectionIntent({url:input.url, request_id:input.request_id, confirm:collectionConfirmation});
  if (Object.keys(input).some(key => !['url','request_id','product','cate_id','slider_image','sku_images','code','sku_codes'].includes(key)))
    invalid();
  const product = collectionPreview(input.product,'preview');
  if (!identical(input.product,product) || product.items.some(item => ['__proto__','prototype','constructor'].includes(item.value)))
    invalid();
  const categories = input.cate_id, images = input.slider_image;
  if (!Array.isArray(categories) || !categories.length || categories.length > 64 || new Set(categories).size !== categories.length
    || categories.some(id => !Number.isSafeInteger(id) || id <= 0 || id > 2147483647)
    || !Array.isArray(images) || !images.length || images.length > 10 || new Set(images).size !== images.length) invalid();
  const size = product.variants.length || 1;
  function perSku(value: unknown, parse: typeof image) {
    if (value === undefined) return [];
    if (!Array.isArray(value) || value.length !== size) invalid();
    return value.map(parse);
  }
  const sku_images = perSku(input.sku_images,image);
  const sku_codes = perSku(input.sku_codes,code);
  return { url, request_id, product, cate_id:categories as number[], slider_image:images.map(image),
    ...(sku_images.length ? {sku_images} : {}),
    ...(input.code !== undefined ? {code:code(input.code)} : {}), ...(sku_codes.length ? {sku_codes} : {}) };
}
