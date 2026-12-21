/**
 * Restricted XML for the OSS and COS bucket directories. Only elements,
 * simple text and an optional default namespace on the root are needed.
 * Reject DTDs, arbitrary attributes, instructions, mixed content and aliases.
 */
type Element = { name:string; text:string; children:Element[] };
const limit=512*1024;
const invalid=()=>new Error('invalid_bucket_directory');
function parse(xml:string,rootName:string) {
  if(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffe\uffff]/u.test(xml))throw invalid();
  const declaration=/^<\?xml\s+version=(?:"1\.0"|'1\.0')(?:\s+encoding=(?:"utf-8"|'utf-8'))?(?:\s+standalone=(?:"yes"|"no"|'yes'|'no'))?\s*\?>/iu;
  const document:Element={name:'',text:'',children:[]};
  const stack=[document];
  const tag=/<(\/?)([A-Za-z][A-Za-z0-9_.-]{0,63})(\s+xmlns="https?:\/\/[A-Za-z0-9./_-]{1,200}")?\s*(\/?)>/uy;
  let offset=declaration.exec(xml)?.[0].length??0, count=0;
  while(offset<xml.length){
    const parent=stack[stack.length-1];
    if(xml[offset]!=='<'){
      const next=xml.indexOf('<',offset), end=next===-1?xml.length:next;
      const value=xml.slice(offset,end);
      if(value.trim()){
        if(parent===document || parent.children.length || value.length>2048 || value.includes(']]>') ||
          /&(?!(?:lt|gt|amp|apos|quot);)/u.test(value))throw invalid();
        parent.text=value.replace(/&lt;/gu,'<').replace(/&gt;/gu,'>').replace(/&apos;/gu,"'")
          .replace(/&quot;/gu,'"').replace(/&amp;/gu,'&');
      }
      offset=end;
      continue;
    }
    tag.lastIndex=offset;
    const match=tag.exec(xml);
    if(!match)throw invalid();
    offset=tag.lastIndex;
    const [,closing,name,namespace,selfClosing]=match;
    if(closing) {
      if(namespace || selfClosing || stack.length===1 || parent.name!==name)throw invalid();
      stack.pop();
    } else {
      if((namespace && parent!==document) || parent.text || stack.length>10 || ++count>20000 ||
        (parent===document && (name!==rootName || parent.children.length)))throw invalid();
      const node:Element={name,text:'',children:[]};
      parent.children.push(node);
      if(!selfClosing)stack.push(node);
    }
  }
  if(stack.length!==1 || document.children.length!==1)throw invalid();
  return document.children[0];
}

export async function bucketListXml(response:Response,rootName:string) {
  const size=response.headers.get('content-length');
  if(response.status!==200 || response.redirected || !response.body || response.headers.has('content-range') ||
    (size!==null && (!/^\d+$/u.test(size) || Number(size)>limit))){
    void response.body?.cancel().catch(()=>{});
    throw invalid();
  }
  const reader=response.body.getReader(),decoder=new TextDecoder('utf-8',{fatal:true,ignoreBOM:false});
  let xml='',bytes=0;
  try {
    for(;;){
      const chunk=await reader.read();
      if(chunk.done)break;
      if((bytes+=chunk.value.byteLength)>limit)throw invalid();
      xml+=decoder.decode(chunk.value,{stream:true});
    }
    return parse(xml+decoder.decode(),rootName);
  } catch {throw invalid();}
  finally {void reader.cancel().catch(()=>{});}
}

export function bucketChildren(root:Element,...path:string[]):Element[] {
  let nodes=[root];
  for(const tag of path){
    if(nodes.length>1)throw invalid();
    if(!nodes.length)return [];
    nodes=nodes[0].children.filter(child=>child.name===tag);
  }
  return nodes;
}
export function bucketText(root:Element,...path:string[]):string|undefined {
  const nodes=bucketChildren(root,...path);
  if(nodes.length>1 || nodes[0]?.children.length)throw invalid();
  return nodes[0]?.text;
}
