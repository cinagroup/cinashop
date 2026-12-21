// Data-only archives are restricted to explicitly reviewed content and catalog models.
const tables=new Set([
  'article_category','article_content','system_article','system_attachment_category','wechat_news_category',
  'page_category','category','store_brand','store_product_category','store_product_category_brand',
  'store_product_description','store_product_ensure','store_product_label','store_product_specs',
  'store_product_unit','store_product_words',
]);
export const eligible=(name:string)=>tables.has(name);
export type Action='backup'|'import';
export function archiveConfirmation(action:Action,table:string,name:string,id:string,file?:{size:number;uploaded_at:number}) {
  return ['table',action,table,name,id,...(file?[file.size,file.uploaded_at]:[])].join(':');
}
