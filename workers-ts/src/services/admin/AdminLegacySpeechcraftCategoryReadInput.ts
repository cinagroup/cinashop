import { ValidateException } from "@/utils/errors";

const SPEECH="/adminapi/app/wechat/speechcraft";
const CATEGORY=SPEECH+"cate";
const QR="/adminapi/app/wechat_qrcode";
const QR_CATEGORY=QR+"/cate";
type DefinitionRead="speech-list"|"speech-detail"|"speech-edit-detail"|"category-list"|"category-detail"|"qr-category-list"|"qr-category-detail";

/** Reserve legacy platform and channel routes independently from menu grants. */
export function legacySpeechcraftCategoryReadNamespace(route:string){
  return route==="app/wechat/speechcraft" || route.startsWith("app/wechat/speechcraft/")
    || route==="app/wechat/speechcraftcate" || route.startsWith("app/wechat/speechcraftcate/")
    || route==="app/wechat_qrcode" || route.startsWith("app/wechat_qrcode/");
}

function canonicalInteger(value:string,max=2_147_483_647,allowZero=false){
  if(allowZero && value==="0")return true;
  if(!/^[1-9][0-9]{0,9}$/u.test(value))return false;
  const n=Number(value);
  return Number.isSafeInteger(n) && String(n)===value && n<=max;
}
function admittedId(id:string,permission=false){return (permission && id===":id") || canonicalInteger(id);}
function idSuffix(path:string,prefix:string,edit:boolean,permission=false){
  if(!path.startsWith(prefix+"/"))return false;
  const suffix=path.slice(prefix.length+1);
  return edit ? suffix.endsWith("/edit") && admittedId(suffix.slice(0,-5),permission) : admittedId(suffix,permission);
}

export function legacySpeechcraftCategoryReadRequestPermission(method:string,path:string): "speechcraft.view"|"speechcraft.manage"|"wechat_qrcode.view"|"wechat_qrcode.manage"|null{
  const verb=method.toUpperCase();
  if(verb==="POST" && (path===SPEECH || path===CATEGORY))return "speechcraft.manage";
  if((verb==="PUT" || verb==="DELETE") && (idSuffix(path,SPEECH,false,true) || idSuffix(path,CATEGORY,false,true)))
    return "speechcraft.manage";
  if((verb==="POST" && path===QR_CATEGORY+"/save") ||
    (verb==="DELETE" && idSuffix(path,QR_CATEGORY+"/del",false,true)))return "wechat_qrcode.manage";
  if(!["GET","HEAD"].includes(verb))return null;
  if(path===SPEECH+"/create" || path===CATEGORY+"/create" || idSuffix(path,CATEGORY,true,true))return "speechcraft.manage";
  if(path===SPEECH || idSuffix(path,SPEECH,false,true) || idSuffix(path,SPEECH,true,true)
    || path===CATEGORY || idSuffix(path,CATEGORY,false,true))return "speechcraft.view";
  if(path===QR_CATEGORY+"/list" || idSuffix(path,QR_CATEGORY+"/create",false,true) || path===QR+"/list")return "wechat_qrcode.view";
  for(const prefix of [QR+"/user_list/",QR+"/statistic/"]){
    if(path.startsWith(prefix)){
      const qid=path.slice(prefix.length);
      return qid===":qid" || canonicalInteger(qid) ? "wechat_qrcode.view" : null;
    }
  }
  return null;
}
function validText(value:string,raw:number,characters:number){
  return value.length<=raw && [...value.trim()].length<=characters && !/[\p{Cc}\uD800-\uDFFF]/u.test(value);
}

/** Existing current DTOs; old edit paths are positive-ID row reads only.
 * The two existing category lists retain their historical unbounded result
 * capacity and the speechcraft list its current separate count/list reads. */
export function validateLegacySpeechcraftCategoryRead(kind:DefinitionRead,url:URL){
  const path=url.pathname,query=url.searchParams;
  if(kind==="speech-list"){
    if(path!==SPEECH)throw new ValidateException("定义读取路径无效");
    for(const key of query.keys()){
      if(!["page","limit","title","message","cate_id"].includes(key) || query.getAll(key).length!==1)
        throw new ValidateException("定义查询参数无效");
      const value=query.get(key)!;
      if((key==="page" && !canonicalInteger(value)) || (key==="limit" && !canonicalInteger(value,100))
        || (key==="title" && !validText(value,200,100)) || (key==="message" && !validText(value,510,255))
        || (key==="cate_id" && value!=="" && !canonicalInteger(value,2_147_483_647,true)))
        throw new ValidateException("定义查询参数无效");
    }
    if((Number(query.get("page")??"1")-1)*Number(query.get("limit")??"20")>10_000)
      throw new ValidateException("定义分页偏移超出范围");
    return;
  }
  const valid=kind==="speech-detail"?idSuffix(path,SPEECH,false)
    :kind==="speech-edit-detail"?idSuffix(path,SPEECH,true)
    :kind==="category-list"?path===CATEGORY
    :kind==="category-detail"?idSuffix(path,CATEGORY,false)
    :kind==="qr-category-list"?path===QR_CATEGORY+"/list"
    :idSuffix(path,QR_CATEGORY+"/create",false);
  if(!valid)throw new ValidateException("定义读取路径或记录ID无效");
  if(query.size)throw new ValidateException("定义读取不接受查询参数");
}
