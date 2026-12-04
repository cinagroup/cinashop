const products=Array.from({length:25},(_,i)=>({id:70+i,store_name:'目录商品'+(70+i),image:'/static/product.png',price:(20+i)+'.00',stock:8,sales:i,unit_name:'件',brand:i%2?4:3,labels:i%3===0?[8,9]:i%3===1?[8]:[9]}));
const tree=[{id:1,pid:0,cate_name:'分类甲',children:[{id:11,pid:1,cate_name:'二级甲',children:[{id:111,pid:11,cate_name:'三级甲',children:[]}]}]},{id:2,pid:0,cate_name:'分类乙',children:[]}];
const choices={brand:[{id:3,brand_name:'品牌甲'},{id:4,brand_name:'品牌乙'}],store_label:[{id:8,label_name:'标签甲'},{id:9,label_name:'标签乙'}],promotions:[]};
const ids=products.map(row=>row.id).join(',');
const parse=value=>value?String(value).split(',').map(Number):null;
function result(query) {
  const allowed=parse(query.ids),brands=parse(query.brand_id),labels=parse(query.store_label_id);
  let rows=products.filter(row=>(!allowed||allowed.includes(row.id))&&(!brands||brands.includes(row.brand))&&(!labels||labels.some(id=>row.labels.includes(id))));
  if(query.priceOrder==='desc'||query.salesOrder==='desc')rows=rows.slice().reverse();
  const page=Number(query.page),limit=Number(query.limit);
  return {list:rows.slice((page-1)*limit,page*limit).map(({brand,labels,...row})=>row),count:rows.length};
}
module.exports={products,tree,choices,ids,result};
