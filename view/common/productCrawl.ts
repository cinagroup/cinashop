import { collectionPreview, productSource } from './productCollection';

type Product = ReturnType<typeof collectionPreview>;

// A multi-SKU preview must summarize the actual variants that will be saved,
// not the headline price or stock supplied for the source item.
export function crawlSummary(url: string, product: Product) {
  const platform = productSource(url);
  if (!platform) throw Error('采集来源无效');
  const rows = product.variants.length ? product.variants : [product];
  const prices = rows.map(row => {
    if (row.price === null) throw Error('缺少商品价格');
    return row.price;
  }).sort((a,b) => a.length - b.length || (a < b ? -1 : a > b ? 1 : 0));
  return { platform, sku_count: rows.length, lowest_price: prices[0], highest_price: prices[prices.length - 1],
    stock_total: rows.every(row => row.stock !== null) ? rows.reduce((n,row) => n + (row.stock ?? 0),0) : null };
}
