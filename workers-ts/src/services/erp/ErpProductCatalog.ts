import { BadRequestException, ServiceUnavailableException } from '@/utils/errors';
import { erpObject } from './ErpInput';
import { ErpProviderClient, type ErpProviderCredentials } from './ErpProviderPolicy';

const invalid=()=>new BadRequestException('请提供 1 至 10 个有效的 ERP 款式编码');
const unavailable=()=>new ServiceUnavailableException('ERP 普通商品资料不完整或不支持导入');
function code(value:unknown):value is string {
  return typeof value==='string' && value!=='0' && /^[A-Za-z0-9][A-Za-z0-9_.-]{0,49}$/u.test(value);
}
export function parseErpStyles(values:unknown[]) {
  if (!values.length || values.length>1000) throw invalid();
  const styles=new Set<string>();
  for(const value of values){
    if(typeof value!=='string')throw invalid();
    const style=value.trim();
    if(!style)continue;
    if(!code(style))throw invalid();
    styles.add(style);
  }
  if(!styles.size || styles.size>10)throw invalid();
  return [...styles];
}
function amount(value:unknown) {
  if(typeof value!=='number' || !Number.isFinite(value) || Object.is(value,-0) ||
      !/^(?:0|[1-9]\d{0,7})(?:\.\d{1,2})?$/u.test(String(value)))throw unavailable();
  return value.toFixed(2);
}
function label(value:unknown,max:number,optional=false) {
  if(optional && (value==null || value===''))return '';
  if(typeof value!=='string' || !value || value!==value.trim() || [...value].length>max ||
     /[<>\p{Cc}\p{Cf}]/u.test(value))throw unavailable();
  return value;
}
function sku(value:unknown) {
  const row=erpObject(value);
  if(!code(row.i_id) || !code(row.sku_id) || row.sku_type!=='normal' || row.enabled!==1 ||
      row.stock_disabled!==0 || row.item_type!=='成品' || (row.is_series_number!=null && row.is_series_number!==false) ||
      (row.batch_enabled!=null && row.batch_enabled!==false) ||
      (row.autoid!=null && (typeof row.autoid!=='number' || !Number.isSafeInteger(row.autoid) || row.autoid<=0)))
    throw unavailable();
  const option=label(row.properties_value,64,true);
  if(/[,\uFF0C]/u.test(option))throw unavailable();
  return {style:row.i_id,code:row.sku_id,autoid:row.autoid??null,modified:label(row.modified,40),
    name:label(row.name,128),unit:label(row.unit,32,true)||'件',option,
    price:amount(row.sale_price),cost:amount(row.cost_price),market:amount(row.market_price??0),
    barcode:label(row.sku_code,50,true)};
}
export type ErpProductCatalog = Awaited<ReturnType<typeof queryErpStyles>>;

// Use the documented style selector on the ordinary SKU endpoint. It is
// account-wide, so the caller must verify the exclusively platform binding.
export async function queryErpStyles(provider:ErpProviderClient,credentials:ErpProviderCredentials & {accessToken:string},styles:string[],shopId:number) {
  const page=await provider.query('skuCatalog',credentials,{i_ids:styles,page_index:1,page_size:100},Math.floor(Date.now()/1000));
  try {
    if(page.page_index!==1 || page.page_size!==100 || page.page_count!==1 || page.has_next!==false ||
       !Array.isArray(page.datas) || !page.datas.length || page.datas.length>100 || page.data_count!==page.datas.length)
      throw unavailable();
    // The account-wide query need not echo the shop or application, but
    // neither the page nor one of its SKUs may assert a different owner.
    function checkOwner(data:Record<string,unknown>){
      if((Object.hasOwn(data,'shop_id') && data.shop_id!==shopId) ||
         (Object.hasOwn(data,'app_key') && data.app_key!==credentials.appKey))throw unavailable();
    }
    checkOwner(page);
    const rows=page.datas.map(value=>{
      checkOwner(erpObject(value));
      const projected=sku(value);
      if(Object.values(projected).some(field=>field!==null &&
        (String(field).includes(credentials.accessToken) || String(field).includes(credentials.appSecret))))
        throw unavailable();
      return projected;
    });
    const identities=rows.flatMap(r=>r.autoid===null?[]:[r.autoid]);
    if(new Set(rows.map(r=>r.code)).size!==rows.length || new Set(identities).size!==identities.length ||
        rows.some(row=>!styles.includes(row.style)))throw unavailable();
    return styles.map(style=>{
      const variants=rows.filter(r=>r.style===style).sort((a,b)=>a.code<b.code?-1:a.code>b.code?1:0);
      const first=variants[0];
      if(!first || variants.length>50 || variants.some(r=>r.name!==first.name || r.unit!==first.unit ||
          (variants.length>1 && !r.option)) || new Set(variants.map(r=>r.option)).size!==variants.length)
        throw unavailable();
      return {style,name:first.name,unit:first.unit,variants};
    });
  } catch {throw unavailable();}
}

export function erpDraft(product:ErpProductCatalog[number],category:number,cover:number) {
  const pic='/api/assets/'+cover, hasOptions=!!product.variants[0].option;
  return {type:0,product_type:0,is_show:0,supplier_id:0,store_name:product.name,unit_name:product.unit,
    code:product.style,cate_id:[category],slider_image:[pic],delivery_type:['1'],freight:1,
    description:'<p>'+product.name.replaceAll('&','&amp;')+'</p>',
    spec_type:hasOptions?1:0,items:hasOptions?[{value:'规格',detail:product.variants.map(row=>row.option)}]:[],
    attrs:product.variants.map(row=>({detail:hasOptions?{'规格':row.option}:{},pic,code:row.code,
      bar_code:row.barcode,price:row.price,cost:row.cost,ot_price:row.market,stock:0}))};
}
