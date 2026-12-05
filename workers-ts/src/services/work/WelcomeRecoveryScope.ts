import {sql} from 'drizzle-orm';
import type {DbClient} from '@/lib/di';
import {normalizeConfigScalar} from '@/utils/config';

const invalid=():never=>{throw Error('welcome_recovery_scope_unavailable');};

/** Lock the transaction's physical config table before reading rows.
 * The table lock also fences inserts for keys absent from the snapshot. The
 * caller must have its existing PostgreSQL privileges and keep the transaction
 * open. Contention and missing permissions fail the operation immediately. */
export async function lockWelcomeConfigTable(tx:DbClient):Promise<void>{
 await tx.execute(sql`LOCK TABLE ONLY public.system_config IN SHARE MODE NOWAIT`);
 const catalog=await tx.execute<{safe:boolean}>(sql`SELECT pg_catalog.current_setting('transaction_isolation')='read committed'
  AND c.relkind='r' AND c.relpersistence='p' AND NOT c.relispartition
  AND NOT c.relrowsecurity AND NOT c.relforcerowsecurity
  AND NOT EXISTS(SELECT 1 FROM pg_catalog.pg_inherits i WHERE i.inhrelid=c.oid OR i.inhparent=c.oid) AS safe
  FROM pg_catalog.pg_class c WHERE c.oid=pg_catalog.to_regclass('public.system_config')`);
 if(!Array.isArray(catalog)||catalog.length!==1||catalog[0]?.safe!==true)return invalid();
}

/** Recovery uses the current corp independently of writer filter settings. */
export async function assertLockedWelcomeRecoveryCorp(tx:DbClient,observedCorp:string):Promise<void>{
 if(typeof observedCorp!=='string'||!/^[A-Za-z0-9_-]{1,18}$/u.test(observedCorp))return invalid();
 await lockWelcomeConfigTable(tx);
 // Match SystemConfigDao's sort DESC/id DESC winner, with a single bounded
 // response and the same fixed platform key. Do not read param_filter_*.
 const rows=await tx.execute<{value:string|null}>(sql`SELECT CASE WHEN pg_catalog.octet_length(value)<=20000 THEN value ELSE NULL END AS value
  FROM ONLY public.system_config WHERE menu_name='wechat_work_corpid' AND is_store=0
  ORDER BY sort DESC,id DESC LIMIT 1`);
 if(!Array.isArray(rows)||rows.length!==1||typeof rows[0]?.value!=='string')return invalid();
 const current=normalizeConfigScalar(rows[0].value);
 if(!/^[A-Za-z0-9_-]{1,18}$/u.test(current)||current!==observedCorp)return invalid();
}
