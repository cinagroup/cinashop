import {extractSource122Templates, type Source122Patch} from './source122-render';

/** Extend both currently-admitted and historical trigger arrays; never infer
 * a template from a live catalog. This is a source-only overlay. */
export function describeContactActionVersionPolicy(source:string):readonly Source122Patch[] {
 const defs=extractSource122Templates(source).definitions[188];
 const name='wcs_triggers_ok_v0188',matches=defs.filter(d=>d.name===name);
 if(matches.length!==1)throw Error('action_version_policy_runtime_count');
 const before=matches[0]!.body;
 const anchor='["work_contact_action_outbox","wca194out_truncate",34,"O",0,"","",false,false,false,null,"wcb_action_row_guard_v0194","public"]';
 const added='["work_contact_action_outbox","wca230out_version",29,"O",0,"","",false,false,false,null,"wcb_action_version_capture_v230","public"]';
 if(before.includes('wca230out_version')||before.split(anchor).length!==3)throw Error('action_version_policy_anchor');
 const after=before.split(anchor).join(`${anchor},${added}`);
 return Object.freeze([Object.freeze({target:188 as const,name,before,after})]);
}
