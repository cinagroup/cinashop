import {createHash} from 'node:crypto';
import type {Version} from './catalog-render';
/** Fixed Source122 source-only pre-render. No SQL or database is executed. */
export const TRUSTED_0195_SHA256='a3e91cff1ab3ac8f3ac049653322022b3558bca9d2e9e24d989e1709b57c3028';
export type Source122Patch=Readonly<{target:188|189|190|191|194;name:string;before:string;after:string}|{target:'inline190'|'inline191';before:string;after:string}|{target:'reset189'|'reset191'|'reset194';name:string;before:string;after:string}>;
export interface Source122RenderedBlock {readonly block:string;readonly outputVariable:string;readonly structureVariables:Readonly<Record<Version,string>>}
const versions=[188,189,190,191,192,193,194] as const;
const fail=(why:string):never=>{throw Error(`source122_render_${why}`);};
function literalEnd(source:string,start:number):number{let i=start;while(i<source.length){if(source[i]==="'"){if(source[i+1]==="'"){i+=2;continue;}return i;}i++;}return fail('literal');}
function dollar(value:string,base:string):string{let n=0;for(;;){const tag=`$${base}_${n++}$`;if(!value.includes(tag))return tag+value+tag;}}
function identifier(v:string):boolean{return /^wcr_[a-z][a-z0-9_]{0,43}$/u.test(v);}
export type Source122Definition = Readonly<{name:string;signature:string;body:string;[key:string]:unknown}>;
export interface Source122Templates {readonly definitions:Readonly<Record<188|189|190|191|192|193|194|195,readonly Source122Definition[]>>;readonly inline190:string;readonly inline191:string;readonly resetDefinitions189:readonly Source122Definition[];readonly resetDefinitions191:readonly Source122Definition[];readonly resetDefinitions194:readonly Source122Definition[]}
/** Extract fixed raw source templates for review and exact-before patches. This
 * parses source JSON only; it does not emulate PostgreSQL jsonb serialization. */
export function extractSource122Templates(source:string):Source122Templates {
 if(typeof source!=='string'||createHash('sha256').update(source,'utf8').digest('hex')!==TRUSTED_0195_SHA256)return fail('source_hash');
 const begin=source.indexOf('DECLARE owner_oid oid;'),end=source.indexOf('\nBEGIN\n SELECT oid INTO owner_oid',begin);
 if(begin<0||end<0)return fail('header');
 const header=source.slice(begin,end);const definitions={} as Record<188|189|190|191|192|193|194|195,readonly Source122Definition[]>;
 const counts=[42,19,23,48,24,28,38,2];
 for(const [ordinal,v] of ([188,189,190,191,192,193,194,195] as const).entries()){
  const marker=`defs${v} jsonb:='`,i=header.indexOf(marker);if(i<0)return fail('header_defs');
  const start=i+marker.length,stop=literalEnd(header,start);let raw:unknown;try{raw=JSON.parse(header.slice(start,stop).replace(/''/gu,"'"));}catch{return fail('header_json');}
  if(!Array.isArray(raw)||raw.length!==counts[ordinal]||raw.some(x=>!x||typeof x.name!=='string'||typeof x.signature!=='string'||typeof x.body!=='string'))return fail('header_shape');
  definitions[v]=Object.freeze(raw.map(x=>Object.freeze(x))) as readonly Source122Definition[];
 }
 const marker="inline_templates102:='",i=source.indexOf(marker,end);if(i<0)return fail('inline');const start=i+marker.length,stop=literalEnd(source,start);let inline:unknown;
 try{inline=JSON.parse(source.slice(start,stop).replace(/''/gu,"'"));}catch{return fail('inline_json');}
 if(!inline||typeof inline!=='object'||typeof (inline as Record<string,unknown>)['190']!=='string'||typeof (inline as Record<string,unknown>)['191']!=='string')return fail('inline_shape');
 const reset189Marker=" defs189:='",reset189At=source.indexOf(reset189Marker,end);if(reset189At<0)return fail('reset189');const reset189Start=reset189At+reset189Marker.length,reset189End=literalEnd(source,reset189Start);let reset189:unknown;try{reset189=JSON.parse(source.slice(reset189Start,reset189End).replace(/''/gu,"'"));}catch{return fail('reset189_json');}if(!Array.isArray(reset189)||reset189.length!==19||reset189.some(x=>!x||typeof x.name!=='string'||typeof x.signature!=='string'||typeof x.body!=='string'))return fail('reset189_shape');
 const resetMarker=" defs191:='",resetAt=source.indexOf(resetMarker,end);if(resetAt<0)return fail('reset191');const resetStart=resetAt+resetMarker.length,resetEnd=literalEnd(source,resetStart);let reset:unknown;try{reset=JSON.parse(source.slice(resetStart,resetEnd).replace(/''/gu,"'"));}catch{return fail('reset191_json');}if(!Array.isArray(reset)||reset.length!==48||reset.some(x=>!x||typeof x.name!=='string'||typeof x.signature!=='string'||typeof x.body!=='string'))return fail('reset191_shape');
 const reset194Marker=" defs194:='",reset194At=source.indexOf(reset194Marker,end);if(reset194At<0)return fail('reset194');const reset194Start=reset194At+reset194Marker.length,reset194End=literalEnd(source,reset194Start);let reset194:unknown;try{reset194=JSON.parse(source.slice(reset194Start,reset194End).replace(/''/gu,"'"));}catch{return fail('reset194_json');}if(!Array.isArray(reset194)||reset194.length!==38||reset194.some(x=>!x||typeof x.name!=='string'||typeof x.signature!=='string'||typeof x.body!=='string'))return fail('reset194_shape');
 return Object.freeze({definitions:Object.freeze(definitions),inline190:(inline as Record<string,string>)['190']!,inline191:(inline as Record<string,string>)['191']!,resetDefinitions194:Object.freeze(reset194.map(x=>Object.freeze(x))) as readonly Source122Definition[],resetDefinitions189:Object.freeze(reset189.map(x=>Object.freeze(x))) as readonly Source122Definition[],resetDefinitions191:Object.freeze(reset.map(x=>Object.freeze(x))) as readonly Source122Definition[]});
}
/** Source identity and narrow exact anchors prevent accidental promotion of the
 * 0194 baseline to the Source122 224/6/41 model. Inputs must be independently
 * commissioned PG JSONB structures; exact overlay patches need separate review. */
export function renderSource122ModelBlock(source:string,patches:readonly Source122Patch[],outputVar:string,structureVars:Readonly<Record<Version,string>>,oidVariable?:'wcr_writer_oid',shapeVariable?:'wcr_expected_welcome_shape'):Source122RenderedBlock{
 if(typeof source!=='string'||createHash('sha256').update(source,'utf8').digest('hex')!==TRUSTED_0195_SHA256)return fail('source_hash');
 if(!identifier(outputVar)||!structureVars||versions.some(n=>!identifier(structureVars[n]))||new Set([outputVar,...versions.map(n=>structureVars[n])]).size!==8||[outputVar,...versions.map(n=>structureVars[n])].includes('wcr_output_defs')||(oidVariable!==undefined&&oidVariable!=='wcr_writer_oid')||(oidVariable!==undefined&&[outputVar,...versions.map(n=>structureVars[n])].includes(oidVariable))||(shapeVariable!==undefined&&shapeVariable!=='wcr_expected_welcome_shape')||(shapeVariable!==undefined&&[outputVar,...versions.map(n=>structureVars[n])].includes(shapeVariable)))return fail('variables');
 const patched=(value:string,base:string):string=>{if(value.includes('__WCR_WELCOME_SHAPE_QUERY__'))return fail('shape_query_unresolved');if(value.includes('4294967294::oid')&&!oidVariable)return fail('oid_required');if(value.includes('__WCR_WELCOME_SHAPE_JSON__')&&!shapeVariable)return fail('shape_required');let expr=dollar(value,base);if(oidVariable)expr=`replace(${expr},'4294967294::oid',${oidVariable}::text||'::oid')`;if(shapeVariable)expr=`replace(${expr},'__WCR_WELCOME_SHAPE_JSON__',quote_literal(${shapeVariable}::text))`;return expr;};
 if(!Array.isArray(patches))return fail('patches');
 const begin=source.indexOf('DECLARE owner_oid oid;');const headerEnd=source.indexOf('\nBEGIN\n SELECT oid INTO owner_oid',begin);if(begin<0||headerEnd<0)return fail('header');
 const header=source.slice(begin,headerEnd).replace('DECLARE owner_oid oid;','DECLARE wcr_output_defs jsonb;owner_oid oid;');
 const headerPatches:string[]=[],inlinePatches:string[]=[],reset189Patches:string[]=[],resetPatches:string[]=[],reset194Patches:string[]=[];const header194Names=new Set<string>(),reset194Names=new Set<string>();const used=new Set<string>();const runtimePatched=new Set<number>(),inlinePatched=new Set<number>();
 for(const p of patches){if(!p||typeof p.before!=='string'||!p.before||typeof p.after!=='string'||!p.after||p.before===p.after)return fail('patch');
  if(p.target==='inline190'||p.target==='inline191'){const version=p.target==='inline190'?190:191;if(used.has(`${p.target}:${p.before}`))return fail('duplicate_patch');used.add(`${p.target}:${p.before}`);inlinePatched.add(version);const before=dollar(p.before,'wcr_inline_before'),after=patched(p.after,'wcr_inline_after');inlinePatches.push(`IF (length(inline_templates102->>'${version}')-length(replace(inline_templates102->>'${version}',${before},''))) IS DISTINCT FROM length(${before}) THEN RAISE EXCEPTION 'inline${version} patch anchor mismatch'; END IF;\ninline_templates102:=jsonb_set(inline_templates102,ARRAY['${version}'],to_jsonb(replace(inline_templates102->>'${version}',${before},${after})),false);`);continue;}
  if(p.target==='reset189'){
   if(used.has(`reset189:${p.name}`))return fail('duplicate_patch');used.add(`reset189:${p.name}`);
   const templates=extractSource122Templates(source),matches=templates.resetDefinitions189.map((x,i)=>({x,i})).filter(x=>x.x.name===p.name);
   if(matches.length!==1||matches[0]!.x.body!==p.before||p.name!=='wcb_runtime_ok_v0189')return fail('reset189_before');
   const index=matches[0]!.i,before=dollar(p.before,'wcr_reset189_before'),after=patched(p.after,'wcr_reset189_after');
   reset189Patches.push(`IF defs189->${index}->>'name' IS DISTINCT FROM ${dollar(p.name,'wcr_reset189_name')} OR defs189->${index}->>'body' IS DISTINCT FROM ${before} THEN RAISE EXCEPTION 'reset189 patch anchor mismatch'; END IF;\ndefs189:=jsonb_set(defs189,ARRAY['${index}','body'],to_jsonb(${after}),false);`);continue;
  }
  if(p.target==='reset194'){
   if(used.has(`reset194:${p.name}`))return fail('duplicate_patch');used.add(`reset194:${p.name}`);
   const templates=extractSource122Templates(source),matches=templates.resetDefinitions194.map((x,i)=>({x,i})).filter(x=>x.x.name===p.name);
   if(matches.length!==1||matches[0]!.x.body!==p.before||!['wcb_action_statement_guard_v0194','wcb_action_row_guard_v0194'].includes(p.name))return fail('reset194_before');
   reset194Names.add(p.name);
   const index=matches[0]!.i,before=dollar(p.before,'wcr_reset194_before'),after=patched(p.after,'wcr_reset194_after');
   reset194Patches.push(`IF defs194->${index}->>'name' IS DISTINCT FROM ${dollar(p.name,'wcr_reset194_name')} OR defs194->${index}->>'body' IS DISTINCT FROM ${before} THEN RAISE EXCEPTION 'reset194 patch anchor mismatch'; END IF;\ndefs194:=jsonb_set(defs194,ARRAY['${index}','body'],to_jsonb(${after}),false);`);continue;
  }
  if(p.target==='reset191'){
   if(used.has(`reset191:${p.name}`))return fail('duplicate_patch');used.add(`reset191:${p.name}`);
   const templates=extractSource122Templates(source),matches=templates.resetDefinitions191.map((x,i)=>({x,i})).filter(x=>x.x.name===p.name);
   if(matches.length!==1||matches[0]!.x.body!==p.before||p.name!=='wcb_directory_runtime_ok_v0191')return fail('reset191_before');
   const index=matches[0]!.i,before=dollar(p.before,'wcr_reset_before'),after=patched(p.after,'wcr_reset_after');
   resetPatches.push(`IF defs191->${index}->>'name' IS DISTINCT FROM ${dollar(p.name,'wcr_reset_name')} OR defs191->${index}->>'body' IS DISTINCT FROM ${before} THEN RAISE EXCEPTION 'reset191 patch anchor mismatch'; END IF;\ndefs191:=jsonb_set(defs191,ARRAY['${index}','body'],to_jsonb(${after}),false);`);continue;
  }
  if((p.target!==188&&p.target!==189&&p.target!==190&&p.target!==191&&p.target!==194)||typeof p.name!=='string'||!p.name||used.has(`${p.target}:${p.name}`))return fail('patch_target');used.add(`${p.target}:${p.name}`);
  if(p.target===194){if(!['wcb_action_statement_guard_v0194','wcb_action_row_guard_v0194'].includes(p.name))return fail('header194_name');header194Names.add(p.name);}
  const marker=`defs${p.target} jsonb:='`,i=header.indexOf(marker);if(i<0)return fail('header_defs');const start=i+marker.length,end=literalEnd(header,start);let defs:unknown;try{defs=JSON.parse(header.slice(start,end).replace(/''/gu,"'"));}catch{return fail('header_json');}
  if(!Array.isArray(defs))return fail('header_json');const indices=defs.map((x,j)=>x&&typeof x==='object'&&x.name===p.name?j:-1).filter(j=>j>=0);if(indices.length!==1||defs[indices[0]!].body!==p.before)return fail('patch_before');
  const idx=indices[0]!,before=dollar(p.before,'wcr_body_before'),after=patched(p.after,'wcr_body_after');headerPatches.push(`IF defs${p.target}->${idx}->>'name' IS DISTINCT FROM ${dollar(p.name,'wcr_name')} OR defs${p.target}->${idx}->>'body' IS DISTINCT FROM ${before} THEN RAISE EXCEPTION 'header patch mismatch'; END IF;\ndefs${p.target}:=jsonb_set(defs${p.target},ARRAY['${idx}','body'],to_jsonb(${after}),false);`);
  if((p.target===189&&p.name==='wcb_runtime_ok_v0189')||(p.target===190&&p.name==='wcb_client_runtime_ok_v0190')||(p.target===191&&p.name==='wcb_directory_runtime_ok_v0191'))runtimePatched.add(p.target);
 }
 for(const version of [190,191])if(runtimePatched.has(version)!==inlinePatched.has(version))return fail(`inline${version}_pair_required`);
 if(runtimePatched.has(189)!==Boolean(reset189Patches.length))return fail('reset189_pair_required');
 if(runtimePatched.has(191)!==Boolean(resetPatches.length))return fail('reset191_pair_required');
 if(header194Names.size!==reset194Names.size||[...header194Names].some(n=>!reset194Names.has(n)))return fail('reset194_pair_required');
 const afterStructure=source.indexOf('structure194:=pg_temp.wco195_structure194',headerEnd);const baselineStart=source.indexOf("old_pinned:='[]'::jsonb;prior_expected:='[]'::jsonb;",afterStructure);const baselineEnd=source.indexOf('\n IF fresh THEN',baselineStart);if(afterStructure<0||baselineStart<0||baselineEnd<0)return fail('baseline');
 const modelStart=source.indexOf(" defs189:='",baselineEnd);const allDefs=source.lastIndexOf('all_defs:=after222||rendered195;');const modelEnd=source.indexOf('\n IF fresh THEN',allDefs);if(modelStart<0||allDefs<modelStart||modelEnd<allDefs)return fail('model');
 let model=source.slice(modelStart,modelEnd);
 if(reset189Patches.length){const resetMarker=" defs189:='",resetAt=model.indexOf(resetMarker);if(resetAt<0)return fail('reset189');const resetEnd=literalEnd(model,resetAt+resetMarker.length);if(model.slice(resetEnd+1,resetEnd+9)!=='::jsonb;')return fail('reset189_end');model=model.slice(0,resetEnd+9)+'\n'+reset189Patches.join('\n')+model.slice(resetEnd+9);}
 if(resetPatches.length){const resetMarker=" defs191:='",resetAt=model.indexOf(resetMarker);if(resetAt<0)return fail('reset191');const resetEnd=literalEnd(model,resetAt+resetMarker.length);if(model.slice(resetEnd+1,resetEnd+9)!=='::jsonb;')return fail('reset191_end');model=model.slice(0,resetEnd+9)+'\n'+resetPatches.join('\n')+model.slice(resetEnd+9);}
 if(reset194Patches.length){const resetMarker=" defs194:='",resetAt=model.indexOf(resetMarker);if(resetAt<0)return fail('reset194');const resetEnd=literalEnd(model,resetAt+resetMarker.length);if(model.slice(resetEnd+1,resetEnd+9)!=='::jsonb;')return fail('reset194_end');model=model.slice(0,resetEnd+9)+'\n'+reset194Patches.join('\n')+model.slice(resetEnd+9);}
 const marker="inline_templates102:='",markerAt=model.indexOf(marker);if(markerAt<0)return fail('inline');const end=literalEnd(model,markerAt+marker.length);if(model.slice(end+1,end+9)!=='::jsonb;')return fail('inline_end');model=model.slice(0,end+9)+'\n'+inlinePatches.join('\n')+model.slice(end+9);
 // Nested lexical block keeps the original source variable names local. Outer
 // output and structure variables must be distinct wcr_-prefixed identifiers.
 const assignments=versions.map(n=>`structure${n}:=${structureVars[n]};`).join('\n');
 const oidCheck=oidVariable?`IF ${oidVariable} IS NULL OR ${oidVariable}=0::oid OR ${oidVariable}=4294967294::oid THEN RAISE EXCEPTION 'Source122 writer oid invalid'; END IF;`:'';
 const shapeCheck=shapeVariable?`IF ${shapeVariable} IS NULL THEN RAISE EXCEPTION 'Source122 welcome shape missing'; END IF;`:'';
 const block=`${header}\nBEGIN\nSELECT oid INTO owner_oid FROM pg_catalog.pg_roles WHERE rolname=current_user;SELECT oid INTO db FROM pg_catalog.pg_database WHERE datname=current_database();prefix:='wcb189_'||db::text||'_';\nIF owner_oid IS NULL OR db IS NULL THEN RAISE EXCEPTION 'Source122 runtime identity missing'; END IF;\n${oidCheck}\n${shapeCheck}\n${assignments}\nIF ${versions.map(n=>`structure${n} IS NULL`).join(' OR ')} THEN RAISE EXCEPTION 'Source122 structure missing'; END IF;\n${headerPatches.join('\n')}\n${source.slice(baselineStart,baselineEnd)}\n${model}\nSELECT jsonb_agg(x.v||jsonb_build_object('body_hash',encode(sha256(convert_to(x.v->>'body','UTF8')),'hex'),'role_prefix',COALESCE(x.v->>'role_prefix','wcb189'),'config',COALESCE(x.v->'config','["search_path=pg_catalog"]'::jsonb)) ORDER BY x.ord) INTO wcr_output_defs FROM jsonb_array_elements(all_defs) WITH ORDINALITY x(v,ord);\nIF jsonb_array_length(wcr_output_defs)<>224 THEN RAISE EXCEPTION 'Source122 rendered descriptor cardinality'; END IF;\n${outputVar}:=jsonb_build_object('all_defs',all_defs,'rendered_functions',wcr_output_defs,'canonical',canonical102,'slots',slots102,'root_meta',root_meta102,'baseline222',baseline222,'after222',after222,'expected195',expected195,'runtime188',runtime188,'runtime189',runtime189,'runtime190',runtime190,'runtime191',runtime191,'runtime192',runtime192,'runtime193',runtime193,'runtime194',runtime194);\nEND;`;
 return Object.freeze({block,outputVariable:outputVar,structureVariables:Object.freeze({...structureVars})});
}
