import {extractSource122Templates,type Source122Patch} from './source122-render';

const marker=4294967294;
function once(source:string,before:string,after:string):string {
 const i=source.indexOf(before);
 if(i<0||source.indexOf(before,i+before.length)>=0)throw Error('welcome_member_policy_anchor_mismatch');
 return source.slice(0,i)+after+source.slice(i+before.length);
}
/** Only the three columns used to render a scoped member label. All original
 * table grants and other column restrictions remain exact. The full Source122
 * before model and independently built table structures remain prerequisites.
 * This allowance is not provenance for legacy member rows or tenant identity. */
export function describeWelcomeMemberPolicy(source122:string,ownerOid:number):readonly Source122Patch[] {
 if(ownerOid!==marker)throw Error('welcome_member_policy_owner_template_required');
 const templates=extractSource122Templates(source122);
 const defs=templates.definitions[191].filter(x=>x.name==='wcb_directory_runtime_ok_v0191');
 if(defs.length!==1)throw Error('welcome_member_policy_definition_mismatch');
 const reset=templates.resetDefinitions191.filter(x=>x.name==='wcb_directory_runtime_ok_v0191');
 if(reset.length!==1)throw Error('welcome_member_policy_reset_mismatch');
 const patch=(source:string,alias:'x'|'table_row108')=>{
  const original=`EXISTS(SELECT 1 FROM pg_catalog.pg_attribute aa WHERE aa.attrelid=${alias}.oid AND aa.attnum>0 AND aa.attacl IS NOT NULL)`;
  // Keep non-NULL empty ACLs observable: aclexplode('{}') returns zero
  // rows and must not erase the original exact column-metadata restriction.
  const exactACL=`(SELECT jsonb_agg(jsonb_build_array(ca.grantee,ca.privilege_type,ca.is_grantable,ca.grantor) ORDER BY ca.grantee,ca.privilege_type) FROM pg_catalog.aclexplode(aa.attacl) ca) IS NOT DISTINCT FROM jsonb_build_array(jsonb_build_array(${marker}::oid,'SELECT',false,owner_oid))`;
  const allowed=`${alias}.relname='work_member' AND aa.attname IN('userid','name','corp_id') AND NOT aa.attisdropped AND (${exactACL})`;
  const actual=`(SELECT count(*) FROM pg_catalog.pg_attribute ma WHERE ma.attrelid=${alias}.oid AND ma.attnum>0 AND NOT ma.attisdropped AND ma.attname IN('userid','name','corp_id') AND ma.attacl IS NOT NULL)`;
  const replacement=`(EXISTS(SELECT 1 FROM pg_catalog.pg_attribute aa WHERE aa.attrelid=${alias}.oid AND aa.attnum>0 AND aa.attacl IS NOT NULL AND NOT (${allowed})) OR (${alias}.relname='work_member' AND ${actual}<>3))`;
  return once(source,original,replacement);
 };
 return Object.freeze([
  Object.freeze({target:191 as const,name:defs[0]!.name,before:defs[0]!.body,after:patch(defs[0]!.body,'x')}),
  Object.freeze({target:'reset191' as const,name:reset[0]!.name,before:reset[0]!.body,after:patch(reset[0]!.body,'x')}),
  Object.freeze({target:'inline191' as const,before:templates.inline191,after:patch(templates.inline191,'table_row108')}),
 ]);
}
