// Adapted from PHP 8.3.36 ext/filter and ext/standard/url.c.
// Copyright (c) The PHP Group. PHP License 3.01 and upstream author notices:
// ../../../vendor/php-compat/LICENSE and PHP-SOURCE-NOTICES.txt.
import { copyPhpBytes } from './PhpByteString';

/** The contract is limited to FILTER_VALIDATE_URL followed by parse_url in
 * PHP 8.3/C locale. Byte budgets are application policy, not PHP limits. */
export type PhpUrlResult = Readonly<{valid:false}> | Readonly<{
  valid:true; scheme?:Uint8Array; host?:Uint8Array; user?:Uint8Array;
  pass?:Uint8Array; port?:number; path?:Uint8Array; query?:Uint8Array; fragment?:Uint8Array;
}>;
type Parts = {scheme?:string;host?:string;user?:string;pass?:string;port?:number;path?:string;query?:string;fragment?:string};
const allowed = new Set(Array.from("abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789$-_.+!*'(),{}|\\^~[]`<>#%\";/?:@&=", c => c.charCodeAt(0)));
const alnum = (c:string):boolean => /^[A-Za-z0-9]$/.test(c);
const digit = (c:string):boolean => /^[0-9]$/.test(c);
const uncontrol = (s:string):string => s.replace(/[\x00-\x1f\x7f]/g, '_');
const bytes = (s:string):Uint8Array => Uint8Array.from(s, c => c.charCodeAt(0));
function validDomain(host:string):boolean {
  // PHP excludes a final dot from the loop/length, but still reads the
  // ORIGINAL next byte when rejecting a hyphen at the NUL terminator.
  // Thus its final label can end in '-' only when that original dot exists.
  const end=host.endsWith('.')?host.length-1:host.length;
  if(end>253 || !alnum(host[0]??''))return false;
  let labelLength=1;
  for(let pos=0;pos<end;pos++){
    const c=host[pos]!;
    if(c==='.'){
      if(host[pos+1]==='.' || !alnum(host[pos-1]??'') || !alnum(host[pos+1]??''))return false;
      labelLength=1;
    }else{
      if(labelLength>63 || ((c!=='-' || pos+1===host.length) && !alnum(c)))return false;
      labelLength++;
    }
  }
  return true;
}
function validIpv4(s:string):boolean {
  const p=s.split('.');return p.length===4 && p.every(x=>/^(?:0|[1-9][0-9]{0,2})$/.test(x) && Number(x)<=255);
}
function validIpv6(s:string):boolean {
  if(!s.includes(':'))return false;
  let v=s, count=0;
  if(v.includes('.')) { const n=v.lastIndexOf(':'); if(n<0||!validIpv4(v.slice(n+1)))return false; v=v.slice(0,n)+(v[n-1]===':'?':':''); count=2; }
  const first=v.indexOf('::'); if(first>=0 && v.indexOf('::',first+2)>=0)return false;
  if(first>=0){const left=v.slice(0,first),right=v.slice(first+2);const groups=[...(left?left.split(':'):[]),...(right?right.split(':'):[])];return groups.every(x=>/^[0-9a-fA-F]{1,4}$/.test(x)) && count+groups.length<8;}
  const groups=v.split(':');return groups.every(x=>/^[0-9a-fA-F]{1,4}$/.test(x)) && count+groups.length===8;
}
function validUserInfo(s:string):boolean {
  for(let i=0;i<s.length;i++){const c=s[i]!;if(alnum(c)||"-._~!$&'()*+,;=:".includes(c))continue;
    if(c==='%' && i+2<s.length && digit(s[i+1]!) && /^[0-9A-Fa-f]$/.test(s[i+2]!)){i+=2;continue;}return false;}
  return true;
}
function parse(s0:string):Parts|null {
  const r:Parts={};let s=0;const ue=s0.length;let e=s0.indexOf(':');let host=false;
  const path=():Parts => {let end=ue;const frag=s0.indexOf('#',s);if(frag>=0){r.fragment=uncontrol(s0.slice(frag+1,end));end=frag;}
    const q=s0.indexOf('?',s);if(q>=0&&q<end){r.query=uncontrol(s0.slice(q+1,end));end=q;}
    if(s<end||s===ue)r.path=uncontrol(s0.slice(s,end));return r;};
  const parsePortBranch=():Parts|null => {let pp=e+1;const p=pp;while(pp<ue&&pp-p<6&&digit(s0[pp]!))pp++;
    if(pp-p>0&&pp-p<6&&(pp===ue||s0[pp]==='/')){const n=Number(s0.slice(p,pp));if(n>65535)return null;r.port=n;if(s0.slice(s,s+2)==='//')s+=2;host=true;return r;}
    if(p===pp&&pp===ue)return null;if(s0.slice(s,s+2)==='//'){s+=2;host=true;return r;}return path();};
  if(e>0){const scheme=s0.slice(s,e);if(!/^[A-Za-z0-9+.-]+$/.test(scheme)){
      const delim=s0.slice(s).search(/[?#]/);const before=delim<0?ue:s+delim;
      if(e+1<ue&&e<before){const p=parsePortBranch();if(!p||!host)return p;}
      else if(s0.slice(s,s+2)==='//'){s+=2;host=true;}else return path();
    } else if(e+1===ue){r.scheme=uncontrol(scheme);return r;}
    else if(s0[e+1]!=='/'){
      let p=e+1;while(p<ue&&digit(s0[p]!))p++;
      if((p===ue||s0[p]==='/')&&p-e<7){const x=parsePortBranch();if(!x||!host)return x;}
      else {r.scheme=uncontrol(scheme);s=e+1;return path();}
    } else {r.scheme=uncontrol(scheme);if(e+2<ue&&s0[e+2]==='/'){s=e+3;
        if(scheme.toLowerCase()==='file' && e+3<ue&&s0[e+3]==='/'){if(e+5<ue&&s0[e+5]===':')s=e+4;return path();}host=true;
      }else{s=e+1;return path();}}
  } else if(e===0){const p=parsePortBranch();if(!p||!host)return p;}
  else if(s0.slice(s,s+2)==='//'){s+=2;host=true;}else return path();
  if(!host)return path();
  const stop=s0.slice(s).search(/[/?#]/);e=stop<0?ue:s+stop;
  const at=s0.lastIndexOf('@',e-1);if(at>=s){const colon=s0.indexOf(':',s);if(colon>=0&&colon<at){r.user=uncontrol(s0.slice(s,colon));r.pass=uncontrol(s0.slice(colon+1,at));}else r.user=uncontrol(s0.slice(s,at));s=at+1;}
  let p=(s<ue&&s0[s]==='['&&s0[e-1]===']')?-1:s0.lastIndexOf(':',e-1);if(p<s)p=-1;
  if(p>=0){if(!r.port){const port=s0.slice(p+1,e);if(port.length>5)return null;if(port.length){const m=port.match(/^[+-]?[0-9]+/);if(!m)return null;const n=Number(m[0]);if(n<0||n>65535)return null;r.port=n===0?0:n;}}}else p=e;
  if(p-s<1)return null;r.host=uncontrol(s0.slice(s,p));if(e===ue)return r;s=e;return path();
}
export function validatePhpUrl(input:Uint8Array, options:Readonly<{phpMinor:'8.3';locale:'C';maxUrlBytes:number}>):PhpUrlResult {
  if(options.phpMinor!=='8.3'||options.locale!=='C')throw new TypeError('unsupported PHP URL profile');
  const data=copyPhpBytes(input,options.maxUrlBytes);let str='';for(const b of data){if(!allowed.has(b))return {valid:false};str+=String.fromCharCode(b);}
  const parsed=parse(str);if(!parsed||!parsed.scheme)return {valid:false};
  const lower=parsed.scheme.toLowerCase();if(lower==='http'||lower==='https'){
    const h=parsed.host;if(h===undefined||!(h.startsWith('[')&&h.endsWith(']')&&validIpv6(h.slice(1,-1)))&&!validDomain(h))return {valid:false};
  }
  if(parsed.host===undefined&&!['mailto','news','file'].includes(parsed.scheme))return {valid:false};
  if((parsed.user!==undefined&&!validUserInfo(parsed.user))||(parsed.pass!==undefined&&!validUserInfo(parsed.pass)))return {valid:false};
  const result:Record<string,unknown>={valid:true};for(const [k,v] of Object.entries(parsed))result[k]=typeof v==='string'?bytes(v):v;
  return result as PhpUrlResult;
}
