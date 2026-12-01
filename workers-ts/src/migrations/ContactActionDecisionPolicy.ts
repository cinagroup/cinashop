import {extractSource122Templates, type Source122Patch} from './source122-render';

/** Both frozen 194 copies are changed identically. Original role/context and
 * all non-matching UNKNOWN/DEAD rejection remain in the old body. */
export function describeContactActionDecisionPolicy(source:string,processOwner:string):readonly Source122Patch[] {
 if(typeof processOwner!=='string'||!/^wcb189_[0-9]+_process$/u.test(processOwner))throw Error('action_decision_process_owner');
 const t=extractSource122Templates(source);
 const bodies=[['wcb_action_statement_guard_v0194','statement',"CONSTRAINT='wcb_0194_statement_context';END IF;"],['wcb_action_row_guard_v0194','row',"CONSTRAINT='wcb_0194_row_context';END IF;"]] as const;
 const patches:Source122Patch[]=[];
 for(const [name,kind,anchor] of bodies){
  for(const [target,defs] of [[194,t.definitions[194]],['reset194',t.resetDefinitions194]] as const){
   const m=defs.filter(x=>x.name===name);if(m.length!==1)throw Error('action_decision_policy_function');const before=m[0]!.body;
   if(before.includes('wcb_action_decision_statement_ok_v231')||before.includes('wcb_action_decision_row_ok_v231')||before.split(anchor).length!==2)throw Error('action_decision_policy_anchor');
   const check=kind==='statement'?'public.wcb_action_decision_statement_ok_v231()':'public.wcb_action_decision_row_ok_v231(OLD,NEW)';
   const result=kind==='statement'?'NULL':'NEW';
   const after=before.replace(anchor,`${anchor}\n IF current_user='${processOwner}' AND TG_TABLE_NAME='work_contact_action_outbox' AND TG_OP='UPDATE' THEN\n  IF ${check} THEN RETURN ${result}; END IF;\n END IF;`);
   patches.push(Object.freeze({target,name,before,after}) as Source122Patch);
  }
 }
 return Object.freeze(patches);
}
