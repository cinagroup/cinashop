import {createHash} from 'node:crypto';

/** Source construction only. Never execute the returned PL/pgSQL here. */
export const TRUSTED_0194_SHA256='00974335f334592c61e95c83ca94d9ca460e8e595c9d32db715a4350629ccb47';
export type Version=188|189|190|191|192|193|194;
export interface CatalogDefinition {readonly name:string;readonly signature:string;readonly body:string;readonly [key:string]:unknown}
export interface CatalogModel {readonly sourceSha256:string;readonly definitions:Readonly<Record<Version,readonly CatalogDefinition[]>>}
export interface CatalogPatch {readonly name:string;readonly before:string;readonly after:string}
export interface RenderedCatalogSource {readonly declarations:string;readonly statements:string;readonly variables:Readonly<{structures:Readonly<Record<Version,string>>;definitions:Readonly<Record<Version,string>>;expected:Readonly<Record<Version,string>>;runtime:Readonly<Record<Version,string>>;oldPinned:string;priorExpected:string;renderedFunctions:string}>}
const versions=[188,189,190,191,192,193,194] as const;
const counts:Record<Version,number>={188:42,189:19,190:23,191:48,192:24,193:28,194:38};
const runtimes:Record<Version,string>={188:'wcs_runtime_ok_v0188',189:'wcb_runtime_ok_v0189',190:'wcb_client_runtime_ok_v0190',191:'wcb_directory_runtime_ok_v0191',192:'wcb_group_chat_runtime_ok_v0192',193:'wcb_external_tag_runtime_ok_v0193',194:'wcb_action_runtime_ok_v0194'};
const branded=new WeakSet<object>();
const fail=(reason:string):never=>{throw Error(`catalog_render_${reason}`);};
function freeze<T>(x:T):T{if(x&&typeof x==='object'){for(const v of Object.values(x))freeze(v);Object.freeze(x);}return x;}
function validModel(model:CatalogModel):void{if(!model||typeof model!=='object'||!branded.has(model))fail('model_brand');}
function literal(source:string,marker:string):string {
 const start=source.indexOf(marker);if(start<0)return fail('declaration_missing');let pos=start+marker.length;const out:string[]=[];
 while(pos<source.length){const c=source[pos]!;if(c==="'"){if(source[pos+1]==="'"){out.push("'");pos+=2;continue;}if(source.slice(pos+1,pos+8)!=='::jsonb')return fail('declaration_end');return out.join('');}out.push(c);pos++;}
 return fail('declaration_unterminated');
}
/** Only exact reviewed W 0194 source is accepted; this is a source identity
 * check, not evidence that the live PostgreSQL catalog matches it. */
export function extractCatalogTemplates(source:string):CatalogModel{
 if(typeof source!=='string'||createHash('sha256').update(source,'utf8').digest('hex')!==TRUSTED_0194_SHA256)return fail('source_hash');
 const defs={} as Record<Version,readonly CatalogDefinition[]>;const signatures=new Set<string>();
 for(const n of versions){let parsed:unknown;try{parsed=JSON.parse(literal(source,`defs${n} jsonb:='`));}catch{return fail('json');}
  if(!Array.isArray(parsed)||parsed.length!==counts[n])return fail('count');let runtimeCount=0;
  for(const x of parsed){if(!x||typeof x!=='object'||Array.isArray(x)||typeof x.name!=='string'||typeof x.signature!=='string'||typeof x.body!=='string'||typeof x.args!=='string'||typeof x.returns!=='string'||typeof x.language!=='string'||typeof x.volatility!=='string'||typeof x.security!=='string'||typeof x.cap!=='string'||signatures.has(x.signature))return fail('definition');signatures.add(x.signature);if(x.name===runtimes[n])runtimeCount++;}
  if(runtimeCount!==1)return fail('runtime_count');defs[n]=parsed as CatalogDefinition[];
 }
 const model=freeze({sourceSha256:TRUSTED_0194_SHA256,definitions:defs});branded.add(model);return model;
}
/** Explicit byte-for-byte old-body matching. This helper does not decide which
 * patches are authorized; commissioning must bind and review its patch list. */
export function applyCatalogBodyPatches(model:CatalogModel,patches:readonly CatalogPatch[]):CatalogModel{
 validModel(model);if(!Array.isArray(patches)||patches.length===0)return fail('patches');const seen=new Set<string>();
 const defs={} as Record<Version,CatalogDefinition[]>;for(const n of versions)defs[n]=model.definitions[n].map(d=>({...d}));
 for(const p of patches){if(!p||typeof p.name!=='string'||typeof p.before!=='string'||typeof p.after!=='string'||!p.after||p.after===p.before||seen.has(p.name))return fail('patch');seen.add(p.name);const matches=versions.flatMap(n=>defs[n].filter(x=>x.name===p.name));if(matches.length!==1||matches[0]!.body!==p.before)return fail('patch_before');(matches[0] as {body:string}).body=p.after;}
 const next=freeze({sourceSha256:model.sourceSha256,definitions:defs});branded.add(next);return next;
}
function pgDollar(text:string,base:string):string {let i=0;for(;;){const tag=`$${base}_${i++}$`;if(!text.includes(tag))return tag+text+tag;}}
/** Returns declarations and statements for insertion into a caller-owned DO
 * block. Each `<namespace>_structureNNN` must already be declared/assigned
 * JSONB from an independently admitted actual commissioning structure. */
export function renderCatalogPlpgsql(model:CatalogModel,namespace:string):RenderedCatalogSource{
 validModel(model);if(typeof namespace!=='string'||!/^wcr_[a-z][a-z0-9_]{0,23}$/u.test(namespace))return fail('namespace');
 const v=(x:string)=>`${namespace}_${x}`,structures={} as Record<Version,string>,definitions={} as Record<Version,string>,expected={} as Record<Version,string>,runtime={} as Record<Version,string>;
 const declarations:string[]=[`${v('item')} record;`,`${v('expected_body')} text;`,`${v('old_pinned')} jsonb:='[]'::jsonb;`,`${v('prior_expected')} jsonb:='[]'::jsonb;`,`${v('rendered_functions')} jsonb:='[]'::jsonb;`];
 for(const n of versions){structures[n]=v(`structure${n}`);definitions[n]=v(`defs${n}`);expected[n]=v(`expected${n}`);runtime[n]=v(`runtime${n}`);const json=JSON.stringify(model.definitions[n]);declarations.push(`${v(`defs${n}`)} jsonb:=${pgDollar(json,`wcr_defs${n}`)}::jsonb;`,`${expected[n]} jsonb:='[]'::jsonb;`,`${runtime[n]} text;`);}
 const item=v('item'),body=v('expected_body'),prior=v('prior_expected'),old=v('old_pinned'),rendered=v('rendered_functions');const stmts:string[]=[];
 for(const n of versions){const row=`${item}.v`;let fields:string;if(n<=190){const keys=['name','signature','language','volatility','security','cap','api','returns','argnames',...(n===190?['config']:[])];fields=`jsonb_build_object(${keys.map(k=>`'${k}',${row}->'${k}'`).join(',')},'body_hash',CASE WHEN ${row}->>'name'='${runtimes[n]}' THEN NULL ELSE encode(sha256(convert_to(${row}->>'body','UTF8')),'hex') END)`;}else fields=`(${row}-'body')||jsonb_build_object('body_hash',CASE WHEN ${row}->>'name'='${runtimes[n]}' THEN NULL ELSE encode(sha256(convert_to(${row}->>'body','UTF8')),'hex') END)`;
  const where=n===188?` WHERE value->>'name'<>'${runtimes[n]}'`:'';stmts.push(`FOR ${item} IN SELECT value v FROM jsonb_array_elements(${v(`defs${n}`)})${where} LOOP ${expected[n]}:=${expected[n]}||jsonb_build_array(${fields}); END LOOP;`);
 }
 stmts.push(`IF ${versions.map(n=>`${structures[n]} IS NULL`).join(' OR ')} THEN RAISE EXCEPTION 'catalog structure missing'; END IF;`);
 const replace=(source:string,pairs:readonly [string,string][])=>pairs.reduce((s,[a,b])=>`replace(${s},'${a}',${b})`,source);
 const quote=(name:string)=>`quote_literal(${name}::text)||'::jsonb'`;
 const selectRuntime=(n:Version,pairs:readonly [string,string][])=>`SELECT ${replace('render_src.body',pairs)} INTO ${runtime[n]} FROM jsonb_to_recordset(${v(`defs${n}`)}) render_src(name text,body text) WHERE render_src.name='${runtimes[n]}';`;
 const body188=replace(`${item}.v->>'body'`,[['@EXPECTED_STRUCTURE@',quote(structures[188])],['@EXPECTED_FUNCTIONS@',quote(expected[188])]]);
 stmts.push(selectRuntime(188,[['@EXPECTED_STRUCTURE@',quote(structures[188])],['@EXPECTED_FUNCTIONS@',quote(expected[188])]]));
 stmts.push(`FOR ${item} IN SELECT value v FROM jsonb_array_elements(${v('defs188')}) LOOP ${body}:=${body188}; ${old}:=${old}||jsonb_build_array(jsonb_build_object('signature',${item}.v->>'signature','body_hash',encode(sha256(convert_to(${body},'UTF8')),'hex'))); END LOOP;`);
 stmts.push(selectRuntime(189,[['@NEW_STRUCTURE@',quote(structures[189])],['@NEW_FUNCTIONS@',quote(expected[189])],['@OLD_PINNED@',quote(old)]]));
 stmts.push(selectRuntime(190,[['@CLIENT_STRUCTURE@',quote(structures[190])],['@CLIENT_FUNCTIONS@',quote(expected[190])],['@WORKER_RUNTIME_HASH@',`quote_literal(encode(sha256(convert_to(${runtime[189]},'UTF8')),'hex'))`]]));
 function renderedBody(n:Version):string{return n===188?body188:`CASE WHEN ${item}.v->>'name'='${runtimes[n]}' THEN ${runtime[n]} ELSE ${item}.v->>'body' END`;}
 function appendPrior(n:Version):void{stmts.push(`FOR ${item} IN SELECT value v FROM jsonb_array_elements(${v(`defs${n}`)}) LOOP ${body}:=${renderedBody(n)}; ${prior}:=${prior}||jsonb_build_array((${item}.v-'body')||jsonb_build_object('body_hash',encode(sha256(convert_to(${body},'UTF8')),'hex'),'role_prefix','${n===188?'wcs188':'wcb189'}','config',COALESCE(${item}.v->'config','["search_path=pg_catalog"]'::jsonb))); END LOOP;`);}
 for(const n of [188,189,190] as const)appendPrior(n);
 for(const [n,need,prefix] of [[191,84,'DIRECTORY'],[192,132,'GROUP'],[193,156,'TAG'],[194,184,'ACTION']] as const){stmts.push(`IF jsonb_array_length(${prior})<>${need} THEN RAISE EXCEPTION 'catalog predecessor pin cardinality'; END IF;`);stmts.push(selectRuntime(n,[[`@${prefix}_STRUCTURE@`,quote(structures[n])],[`@${prefix}_FUNCTIONS@`,quote(expected[n])],['@PRIOR_FUNCTIONS@',quote(prior)]]));if(n!==194)appendPrior(n);}
 for(const n of versions)stmts.push(`FOR ${item} IN SELECT value v FROM jsonb_array_elements(${v(`defs${n}`)}) LOOP ${body}:=${renderedBody(n)}; ${rendered}:=${rendered}||jsonb_build_array((${item}.v-'body')||jsonb_build_object('body',${body},'body_hash',encode(sha256(convert_to(${body},'UTF8')),'hex'),'role_prefix','${n===188?'wcs188':'wcb189'}','config',COALESCE(${item}.v->'config','["search_path=pg_catalog"]'::jsonb))); END LOOP;`);
 stmts.push(`IF ${versions.map(n=>`${runtime[n]} IS NULL`).join(' OR ')} OR jsonb_array_length(${rendered})<>222 THEN RAISE EXCEPTION 'catalog render incomplete'; END IF;`);
 return freeze({declarations:declarations.join('\n'),statements:stmts.join('\n'),variables:{structures,definitions,expected,runtime,oldPinned:old,priorExpected:prior,renderedFunctions:rendered}});
}
