import {describe,it,expect} from 'vitest';
import {normalizeWelcomeWriteBody as normalize} from '../../src/services/work/WelcomeWriteContract';
const identity={filterString:(s:string)=>s};
// app/Request.php filterArrayValues: these keys skip filter_str at any depth.
const phpFilterExceptions=['menu_path','api_url','unique_auth','description','custom_form','product_detail_diy','member','product_category_diy'];
describe('PHP-derived welcome form candidate',()=>{
 it('uses defaults, ignores unrelated keys and freezes a copy',()=>{const body={content:'hello',unknown:{x:1}};const result=normalize(body,identity);expect(result).toEqual({type:0,content:'hello',attachments:[],userids:[],sort:0});expect(Object.isFrozen(result)).toBe(true);expect(Object.isFrozen(result.attachments)).toBe(true);});
 it('uses PHP empty semantics for content and required member list',()=>{for(const content of ['', '0'])expect(()=>normalize({content},identity)).toThrow();expect(()=>normalize({type:1,content:'hello',userids:[]},identity)).toThrow();expect(normalize({type:'1',content:'hello',userids:['0']},identity).userids).toEqual(['0']);});
 it('checks content using UTF-8 bytes and not characters',()=>{expect(normalize({content:'界'.repeat(1000)},identity).content.length).toBe(1000);expect(()=>normalize({content:'界'.repeat(1001)},identity)).toThrow('content_length');});
 it('validates every PHP required field of the five known attachment kinds',()=>{const valid=[{msgtype:'image',image:{pic_url:'x'}},{msgtype:'link',link:{title:'x',url:'u'}},{msgtype:'miniprogram',miniprogram:{title:'x',appid:'a',page:'p',pic_url:'i'}},{msgtype:'video',video:{url:'v'}},{msgtype:'file',file:{url:'f'}}];expect(normalize({content:'ok',attachments:valid},identity).attachments).toEqual(valid);for(const a of [{msgtype:'image',image:{pic_url:'0'}},{msgtype:'link',link:{title:'t'}},{msgtype:'miniprogram',miniprogram:{title:'t',appid:'a',page:'p'}},{msgtype:'video',video:{}},{msgtype:'file',file:{}}])expect(()=>normalize({content:'ok',attachments:[a]},identity)).toThrow();});
 it('preserves unknown msgtype, empty unknown item, all attachments and duplicate member order',()=>{const attachments=Array.from({length:12},(_,n)=>({msgtype:'future',custom:n}));const r=normalize({content:'ok',attachments:[...attachments,{}],userids:['u','u','v']},identity);expect(r.attachments).toHaveLength(13);expect(r.attachments).toEqual([...attachments,[]]);expect(r.userids).toEqual(['u','u','v']);});
 it('supports associative PHP attachment and userid arrays without dropping keys or duplicate values',()=>{const r=normalize({content:'ok',attachments:{main:{msgtype:'image',image:{pic_url:'x'}},other:{msgtype:'unknown',extra:1}},userids:{first:'u',second:'u',third:'v'}},identity);expect(r.attachments).toEqual({main:{msgtype:'image',image:{pic_url:'x'}},other:{msgtype:'unknown',extra:1}});expect(r.userids).toEqual(['u','u','v']);});
 it('handles JSON null defaults, empty and sequential PHP array encodings, and scalar /a member cast',()=>{expect(normalize({content:'ok',attachments:null,userids:null},identity)).toMatchObject({attachments:[],userids:[]});expect(normalize({content:'ok',attachments:{},userids:'u'},identity)).toMatchObject({attachments:[],userids:['u']});expect(normalize({content:'ok',attachments:{'0':{msgtype:'file',file:{url:'x'}}}},identity).attachments).toEqual([{msgtype:'file',file:{url:'x'}}]);});
 it('invokes only explicit server string filter recursively on the snapshot before validation',()=>{const body={content:'prefix',attachments:[{msgtype:'image',image:{pic_url:'source'}}],userids:['x']};const policy={filterString:(v:string)=>{body.attachments[0]!.image.pic_url='mutated';return v==='prefix'?'clean':v;}};const r=normalize(body,policy);expect(r.content).toBe('clean');expect(r.attachments).toEqual([{msgtype:'image',image:{pic_url:'source'}}]);expect(()=>normalize({content:'hello'},undefined as never)).toThrow('filter_unavailable');});
 it.each(phpFilterExceptions)('keeps PHP-exempt %s scalars while filtering siblings and case variants',key=>{
  const seen:string[]=[];
  const result=normalize({content:'DROP:hello',attachments:[{msgtype:'future',nested:{[key]:'DROP:retained',[key.toUpperCase()]:'DROP:case',ordinary:'DROP:sibling'},values:['DROP:index']}],userids:['DROP:user']},{filterString(value){seen.push(value);return value.replaceAll('DROP:','');}});
  expect(result).toMatchObject({content:'hello',userids:['user'],attachments:[{msgtype:'future',nested:{[key]:'DROP:retained',[key.toUpperCase()]:'case',ordinary:'sibling'},values:['index']}]});
  expect(seen).not.toContain('DROP:retained');
  expect(seen).toEqual(['DROP:hello','future','DROP:case','DROP:sibling','DROP:index','DROP:user']);
 });
 it.each(phpFilterExceptions)('skips the entire PHP-exempt %s subtree rather than only its strings',key=>{
  const subtree={ordinary:'DROP:inside',nested:[true,false,{ordinary:'DROP:deep'}]};
  const result=normalize({content:'DROP:hello',attachments:[{msgtype:'future',nested:[{[key]:subtree,ordinary:'DROP:outside'}]}]},{filterString:value=>value.replaceAll('DROP:','')});
  expect(result.attachments).toEqual([{msgtype:'future',nested:[{[key]:subtree,ordinary:'outside'}]}]);
  expect(result.content).toBe('hello');
 });
 it.each(phpFilterExceptions)('preserves finite fractions throughout PHP-exempt %s subtrees',key=>{
  const seen:string[]=[];
  const body={content:'DROP:hello',attachments:[{msgtype:'future',nested:[{[key]:{amount:1.5,values:[-2.25,{deep:0.5}],label:'DROP:retained'},ordinary:'DROP:outside'}]}]};
  const result=normalize(body,{filterString(value){seen.push(value);return value.replaceAll('DROP:','');}});
  expect(result.attachments).toEqual([{msgtype:'future',nested:[{[key]:{amount:1.5,values:[-2.25,{deep:0.5}],label:'DROP:retained'},ordinary:'outside'}]}]);
  expect(result.content).toBe('hello');expect(seen).not.toContain('DROP:retained');expect(seen).toContain('DROP:outside');
  expect(normalize({content:'hello',attachments:[{msgtype:'future',[key]:1.5}]},identity).attachments).toEqual([{msgtype:'future',[key]:1.5}]);
  expect(()=>normalize({content:'hello',attachments:[{msgtype:'future',[key]:1.5,ordinary:1.5}]},identity)).toThrow('welcome_body_number');
 });
 it('retains fractional exempt snapshots even when a later filter mutates the input',()=>{
  const description={amount:1.5,values:[0.5]};const body={content:'hello',attachments:[{msgtype:'future',description}]};
  const result=normalize(body,{filterString(value){description.amount=9.5;description.values[0]=7.5;return value.toUpperCase();}});
  expect(result.attachments).toEqual([{msgtype:'FUTURE',description:{amount:1.5,values:[0.5]}}]);
  const saved=(result.attachments as any)[0].description;expect(Object.isFrozen(saved)).toBe(true);expect(Object.isFrozen(saved.values)).toBe(true);
 });
 it('rejects nonfinite and unsafe integer values even within an exempt subtree',()=>{
  for(const n of [Number.NaN,Number.POSITIVE_INFINITY,Number.NEGATIVE_INFINITY,Number.MAX_SAFE_INTEGER+1,-(Number.MAX_SAFE_INTEGER+1)]){
   expect(()=>normalize({content:'hello',attachments:[{msgtype:'future',description:{value:n}}]},identity)).toThrow('welcome_body_number');
  }
 });
 it('copies exempt subtrees before filtering and freezes the copied output',()=>{
  const description={text:'DROP:original',nested:['DROP:original']};
  const body={content:'DROP:hello',attachments:[{msgtype:'future',description}]};
  const result=normalize(body,{filterString(value){description.text='mutated';description.nested[0]='mutated';return value.replaceAll('DROP:','');}});
  expect(result.attachments).toEqual([{msgtype:'future',description:{text:'DROP:original',nested:['DROP:original']}}]);
  function frozen(value:unknown):void{if(value&&typeof value==='object'){expect(Object.isFrozen(value)).toBe(true);for(const child of Object.values(value))frozen(child);}}
  frozen(result);
  expect(Object.isFrozen(description)).toBe(false);
 });
 it('still copies and validates exempt data before any filter runs',()=>{
  let getters=0,filters=0;
  const description={};Object.defineProperty(description,'text',{enumerable:true,get(){getters++;return 'secret';}});
  const policy={filterString(value:string){filters++;return value;}};
  expect(()=>normalize({content:'hello',attachments:[{description}]},policy)).toThrow('non_data');
  expect(getters).toBe(0);expect(filters).toBe(0);
  const cycle:{self?:unknown}={};cycle.self=cycle;
  expect(()=>normalize({content:'hello',attachments:[{description:cycle}]},policy)).toThrow('cycle');
  expect(()=>normalize({content:'hello',attachments:[{description:'retained'}]},undefined as never)).toThrow('filter_unavailable');
 });
 it('fails closed on non-data accessors, cycles, ambiguous coercion and storage-invalid values',()=>{const a:any={content:'ok'};Object.defineProperty(a,'attachments',{enumerable:true,get(){throw Error('getter');}});expect(()=>normalize(a,identity)).toThrow('non_data');const cycle:any={};cycle.self=cycle;expect(()=>normalize({content:'ok',attachments:[cycle]},identity)).toThrow('cycle');for(const body of [{content:'ok',userids:[{}]},{content:'ok',userids:['x'.repeat(65)]},{content:'ok',sort:3.4},{content:'ok',type:32768}])expect(()=>normalize(body,identity)).toThrow();});
});
