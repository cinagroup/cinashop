/** Read-only storefront projection; product catalogue fields never quote a purchase. */
import { integralImage } from './integralPurchase';
export interface IntegralCatalogueRow {
  id: number; product_id: number; title: string; image: string; integral: number;
  price: number; sales: number; stock: number; brand_name?: string;
}
export interface IntegralRange { label: string; value: string }
const invalid = (): never => { throw new Error('积分商城数据格式错误，请刷新或稍后重试'); };
const object = (value:unknown):Record<string,unknown> => value && typeof value==='object' && !Array.isArray(value) ? value as Record<string,unknown> : invalid();
function integer(value:unknown,min=0,max=2_147_483_647):number {
  return typeof value==='number'&&Number.isSafeInteger(value)&&value>=min&&value<=max?value:invalid();
}
function text(value:unknown,max:number):string {
  return typeof value==='string'&&value.length<=max*2&&[...value].length<=max&&!/[\u0000-\u001f\u007f]/u.test(value)?value:invalid();
}
export function parseIntegralCatalogue(value:unknown,limit:number):IntegralCatalogueRow[] {
  integer(limit,1,50);
  if(!Array.isArray(value)||value.length>limit)return invalid();
  const seen = new Set<number>();
  return value.map(raw=>{
    const row=object(raw),id=integer(row.id,1);
    if(seen.has(id))return invalid();seen.add(id);
    const price=row.price;
    if(typeof price!=='number'||!Number.isFinite(price)||price<0||price>9_999_999_999.99)return invalid();
    const item:IntegralCatalogueRow={id,product_id:integer(row.product_id,1),title:text(row.title,256),
      image:integralImage(row.image),integral:integer(row.integral),price,sales:integer(row.sales),stock:integer(row.stock, -2_147_483_648)};
    if(row.brand_name!==undefined)item.brand_name=text(row.brand_name,100);
    return item;
  });
}
export function parseIntegralRanges(value:unknown):IntegralRange[] {
  if(!Array.isArray(value)||value.length>1000)return invalid();
  const result:IntegralRange[]=[];
  for(const raw of value) {
    const row=object(raw),label=text(row.label,255),range=text(row.value,64);
    const match=/^(\d+)\s*-\s*(\d+)$/u.exec(range);
    if(!match)return invalid();
    const minimum=integer(Number(match[1])),maximum=integer(Number(match[2]));
    // A reversed configured range yields the backend’s empty interval; never
    // convert it into an unfiltered list or discard the other labels.
    result.push({label,value:minimum+'-'+maximum});
  }
  return result;
}
export function parseIntegralHome(value:unknown,limit:number):{list:IntegralCatalogueRow[];integral:number} {
  const row=object(value);
  return {list:parseIntegralCatalogue(row.list,limit),integral:integer(row.integral)};
}
