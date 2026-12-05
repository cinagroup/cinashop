import { createHash } from 'node:crypto';
import { SOURCE122_0195_SHA256 } from './WelcomeCatalogAdmission';

export interface Source122Controls {
  declarations: string;
  /** Exact, independently generated temp controls; includes seven assignments. */
  setup: string;
  structures: Readonly<Record<number,string>>;
  profilePair: string;
  cleanup: string;
  /** Other installer/model steps need these variables; setup itself does not. */
  modelVariables: readonly string[];
}
const once = (source:string, anchor:string):number => {
 const first=source.indexOf(anchor);
 if(first<0 || source.indexOf(anchor,first+anchor.length)>=0) throw Error('source122_control_anchor_mismatch');
 return first;
};
/** Pure extraction of fixed Source122 temp DDL, without installed catalog access.
 * Parent must take all locks before setup, build fresh model, compare against
 * actual catalog, and explicitly cleanup in the same clean temp session. */
export function renderSource122Controls(source:string):Source122Controls {
 if(typeof source!=='string'||createHash('sha256').update(source,'utf8').digest('hex')!==SOURCE122_0195_SHA256) throw Error('source122_control_source_mismatch');
 const startAnchor=" IF EXISTS(SELECT 1 FROM pg_catalog.pg_class WHERE relnamespace=pg_catalog.pg_my_temp_schema() AND (relname LIKE 'wcs188_expected_%'";
 const endAnchor=" structure194:=pg_temp.wco195_structure194((SELECT nspname FROM pg_catalog.pg_namespace WHERE oid=pg_catalog.pg_my_temp_schema()),'wca194_expected_');\n";
 const cleanupStart=' DROP FUNCTION pg_temp.wco195_structure188(text,text),pg_temp.wco195_structure189(text,text),';
 const cleanupEnd='DROP TABLE pg_temp.wcs188_expected_profile_pair;\n';
 const begin=once(source,startAnchor),end=once(source,endAnchor)+endAnchor.length;
 const cleanBegin=once(source,cleanupStart),cleanEnd=once(source,cleanupEnd)+cleanupEnd.length;
 if(begin>=end||end>=cleanBegin||cleanBegin>=cleanEnd)throw Error('source122_control_order_invalid');
 const setup=source.slice(begin,end),cleanup=source.slice(cleanBegin,cleanEnd);
 if(!setup.includes('-- BEGIN fixed dual188 source profiles; no public catalog expectation.') || !setup.includes('-- END fixed dual188 source profiles; original canonical temp FK targets retained.') || !setup.includes('SELECT jsonb_agg(structure ORDER BY profile) INTO structure188 FROM pg_temp.wcs188_expected_profile_pair;')) throw Error('source122_control_profile_mismatch');
 for(let n=188;n<=194;n++)if((setup.match(new RegExp(`CREATE FUNCTION pg_temp\\.wco195_structure${n}\\(`,'g'))||[]).length!==1)throw Error('source122_control_structure_mismatch');
 const structures=Object.freeze(Object.fromEntries(Array.from({length:7},(_,i)=>[188+i,`structure${188+i}`])));
 return Object.freeze({declarations:'structure188 jsonb; structure189 jsonb; structure190 jsonb; structure191 jsonb; structure192 jsonb; structure193 jsonb; structure194 jsonb;',setup,structures,profilePair:'pg_temp.wcs188_expected_profile_pair',cleanup,modelVariables:Object.freeze(['owner_oid','db','prefix','expected188','old_pinned'])});
}
