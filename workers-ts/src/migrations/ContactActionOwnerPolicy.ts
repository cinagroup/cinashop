import {extractSource122Templates, type Source122Patch} from './source122-render';

/** Exact Source122 header and reset overlays; this only renders source. */
export function describeContactActionOwnerPolicy(source:string):readonly Source122Patch[] {
 const templates=extractSource122Templates(source);
 const name='wcb_runtime_ok_v0189';
 const anchor='AND p.oid NOT IN(';
 const signatures=['public.wcb_action_read_bridge_v229(text,text,jsonb)','public.wcb_action_catalog_v231()','public.wcb_action_decision_statement_ok_v231()','public.wcb_action_decision_row_ok_v231(public.work_contact_action_outbox,public.work_contact_action_outbox)','public.wcb_action_decision_receipt_guard_v231()','public.wcb_action_decision_marker_close_v231()','public.wcb_action_decide_private_v231(jsonb,text,text)'];
 const patch=(defs:typeof templates.definitions[189],target:189|'reset189'):Source122Patch=>{
  const matches=defs.filter(d=>d.name===name);
  if(matches.length!==1)throw Error('contact_action_policy_runtime_count');
  const before=matches[0]!.body;
  if(signatures.some(sig=>before.includes(sig))||before.split(anchor).length!==2)throw Error('contact_action_policy_anchor');
  return Object.freeze({target,name,before,after:before.replace(anchor,`${anchor}${signatures.map(sig=>"'"+sig+"'::regprocedure,").join('')}`)});
 };
 return Object.freeze([patch(templates.definitions[189],189),patch(templates.resetDefinitions189,'reset189')]);
}
