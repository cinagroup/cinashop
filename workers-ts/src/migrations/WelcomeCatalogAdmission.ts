import { createHash } from 'node:crypto';

/** Fixed Source122 after-source, not a claim that any target DB is in this state. */
export const SOURCE122_0195_SHA256 = 'a3e91cff1ab3ac8f3ac049653322022b3558bca9d2e9e24d989e1709b57c3028';
export interface Source122AdmissionBinding {
  database: string; databaseOid: number;
  installer: string; installerOid: number;
  freshWriterOwner: string;
}
export interface Source122AdmissionFragments {
  /** Include in the enclosing PL/pgSQL declaration section. */
  declarations: string;
  /** Execute first, including on rollback; does not require writer absence. */
  profileAndLocks: string;
  /** Execute only for exact fresh forward; never on rollback. */
  freshChecks: string;
  /** Backward-compatible concatenation of profileAndLocks and freshChecks. */
  lockAndFreshChecks: string;
  /** Execute after independently generated Source122 224-function before-model. */
  exactBeforeChecks: string;
}
const identifier = (s: string): string => {
  if (typeof s !== 'string' || !/^[a-z_][a-z0-9_]{0,62}$/.test(s)) throw new Error('admission_identifier_invalid');
  return s;
};
const oid = (n: number): number => {
  if (!Number.isSafeInteger(n) || n < 1 || n > 4294967295) throw new Error('admission_oid_invalid');
  return n;
};
/**
 * Render source fragments only. The parent must generate wcr_before_rendered_functions
 * FROM THE FROZEN SOURCE122 0195 MODEL and independently built approved structure
 * templates in the same DB transaction; a target-catalog snapshot is not that model.
 * The 222-function raw W0194 renderer is deliberately insufficient. This renderer
 * never connects, installs, runs SQL, grants roles, or authorizes the transition.
 */
export function renderSource122Admission(source0195: string, input: Source122AdmissionBinding): Source122AdmissionFragments {
  if (typeof source0195 !== 'string' || createHash('sha256').update(source0195, 'utf8').digest('hex') !== SOURCE122_0195_SHA256) throw new Error('admission_source122_mismatch');
  const database = identifier(input.database), installer = identifier(input.installer), owner = identifier(input.freshWriterOwner);
  const databaseOid = oid(input.databaseOid), installerOid = oid(input.installerOid);
  if (installer === owner) throw new Error('admission_owner_not_distinct');
  // The exact frozen source has one top-level list at line 20; never search another
  // source or treat an installed model, caller hash, or conditional fixture as proof.
  const lines = source0195.split('\n').slice(0, 30);
  const matches = lines.filter(line => line.includes('FOR item IN SELECT unnest(ARRAY['));
  if (matches.length !== 1) throw new Error('admission_source_table_list_ambiguous');
  const tableLine = matches[0];
  const tableMatch = tableLine.match(/unnest\(ARRAY\[(.*)\]\) name LOOP/);
  if (!tableMatch || !/^(?:'[a-z][a-z0-9_]*')(?:,'[a-z][a-z0-9_]*')*$/.test(tableMatch[1])) throw new Error('admission_source_table_list_invalid');
  const tables = [...tableMatch[1].matchAll(/'([a-z][a-z0-9_]*)'/g)].map(x => x[1]);
  if (tables.length !== 59 || new Set(tables).size !== 59 || !['work_welcome','work_welcome_relation','work_callback_welcome_owner','work_contact_action_authority','work_contact_action_lease','work_contact_action_dispatch','work_contact_action_receipt'].every(x => tables.includes(x))) throw new Error('admission_source_table_set_invalid');
  const tableArray = tables.map(t => `'${t}'`).join(',');
  const maintenance = ['work-channel-statistics-maintenance:v0188','work-callback-worker-maintenance:v0189','work-callback-client-maintenance:v0190','work-callback-directory-maintenance:v0191','work-callback-group-chat-maintenance:v0192','work-callback-external-tag-maintenance:v0193','work-contact-action-maintenance:v0194','work-callback-other-maintenance:v0195'];
  const locks = ["pg_catalog.pg_try_advisory_xact_lock(731746,4)","pg_catalog.pg_try_advisory_xact_lock(731626,42)","pg_catalog.pg_try_advisory_xact_lock(731626,38)",...maintenance.map(s => `pg_catalog.pg_try_advisory_xact_lock(pg_catalog.hashtextextended('${s}',0))`)];
  const profileAndLocks = `
-- Source122-only offline profile; not a role or user authorization.
IF current_database() IS DISTINCT FROM '${database}' OR (SELECT oid FROM pg_catalog.pg_database WHERE datname=current_database()) IS DISTINCT FROM ${databaseOid}::oid OR current_schema() IS DISTINCT FROM 'public' OR current_user IS DISTINCT FROM '${installer}' OR session_user IS DISTINCT FROM '${installer}' OR current_setting('role') IS DISTINCT FROM 'none' OR current_setting('server_version_num')::integer NOT BETWEEN 160000 AND 169999 OR current_setting('server_encoding') IS DISTINCT FROM 'UTF8' OR current_setting('transaction_isolation') IS DISTINCT FROM 'read committed' OR current_setting('transaction_read_only') IS DISTINCT FROM 'off' OR current_setting('session_replication_role') IS DISTINCT FROM 'origin' OR EXISTS(SELECT 1 FROM pg_catalog.pg_event_trigger WHERE evtenabled<>'D') OR NOT EXISTS(SELECT 1 FROM pg_catalog.pg_roles r WHERE r.oid=${installerOid}::oid AND r.rolname=session_user AND r.rolcanlogin AND r.rolsuper) THEN RAISE EXCEPTION 'source122 admission profile mismatch'; END IF;
${locks.map(lock => `IF NOT ${lock} THEN RAISE EXCEPTION 'source122 admission maintenance busy'; END IF;`).join('\n')}
FOR wcr_admission_table IN SELECT unnest(ARRAY[${tableArray}]) LOOP
 IF NOT EXISTS(SELECT 1 FROM pg_catalog.pg_class q WHERE q.relnamespace='public'::regnamespace AND q.relname=wcr_admission_table AND q.relkind='r' AND q.relpersistence='p' AND q.relowner=${installerOid}::oid AND NOT q.relispartition AND NOT q.relrowsecurity AND NOT q.relforcerowsecurity) THEN RAISE EXCEPTION 'source122 admission protected table mismatch'; END IF;
 EXECUTE format('LOCK TABLE ONLY public.%I IN ACCESS EXCLUSIVE MODE NOWAIT',wcr_admission_table);
END LOOP;
`;
  const freshChecks = `
-- Seed under the installer while all old tables are locked; never enlarge old ACLs.
IF NOT pg_catalog.has_table_privilege(current_user,'public.work_contact_action_outbox','SELECT') THEN RAISE EXCEPTION 'action version bootstrap SELECT unavailable'; END IF;
IF EXISTS(SELECT 1 FROM pg_catalog.pg_roles WHERE rolname='${owner}') OR EXISTS(SELECT 1 FROM pg_catalog.pg_class c WHERE c.relnamespace='public'::regnamespace AND c.relname IN ('wcb_welcome_tx_cap_v220','wcb_welcome_receipt_v220','wcb_welcome_tombstone_v220','wcb_welcome_wire_v225','wcb_welcome_reservation_v227','wcb_welcome_reservation_active_v227','wcb_action_version_v230','wcb_action_decision_receipt_v231','wcb_action_reservation_v231','wcb_action_decision_marker_v231','wcb_action_reservation_active_v231')) OR EXISTS(SELECT 1 FROM pg_catalog.pg_proc p WHERE p.pronamespace='public'::regnamespace AND (p.proname ~ '^wcb_welcome_.*_v220$' OR p.proname='wcb_welcome_list_v224' OR p.proname ~ '^wcb_welcome_.*_v225$' OR p.proname ~ '^wcb_welcome_.*_v227$' OR p.proname ~ '^wcb_action_.*_v229$' OR p.proname='wcb_action_version_capture_v230' OR p.proname ~ '^wcb_action_.*_v231$' OR p.proname='wcb_action_history_v233')) OR EXISTS(SELECT 1 FROM pg_catalog.pg_trigger t JOIN pg_catalog.pg_class c ON c.oid=t.tgrelid WHERE c.relnamespace='public'::regnamespace AND t.tgname IN ('wcad231receipt_insert','wcad231receipt_immutable','wcb_action_reservation_receipt_close_v231','wcb_action_reservation_guard_v231','wcb_action_reservation_truncate_v231','wcb_action_reservation_close_v231','wcad231marker_close','wca230out_version','welcome_rows_v220','welcome_truncate_v220','welcome_relation_rows_v220','welcome_relation_truncate_v220','welcome_receipt_immutable_v220','welcome_tombstone_immutable_v220','welcome_receipt_close_v220','welcome_tombstone_close_v220','welcome_wire_immutable_v225','welcome_wire_receipt_close_v225','welcome_wire_close_v225','welcome_reservation_guard_v227','welcome_reservation_truncate_v227','welcome_reservation_close_v227','welcome_reservation_receipt_close_v227','welcome_reservation_wire_close_v227')) THEN RAISE EXCEPTION 'source122 admission partial or preexisting v220 state'; END IF;
`;
  return {
    declarations: 'wcr_admission_table text; wcr_admission_function record;',
    profileAndLocks, freshChecks, lockAndFreshChecks: profileAndLocks + freshChecks,
    exactBeforeChecks: `
-- wcr_before_rendered_functions must be independently rendered from exact Source122,
-- not read from the target catalog. It must include complete body text and metadata.
IF jsonb_typeof(wcr_before_rendered_functions) IS DISTINCT FROM 'array' OR jsonb_array_length(wcr_before_rendered_functions)<>224 OR (SELECT count(DISTINCT v->>'signature' COLLATE "C") FROM jsonb_array_elements(wcr_before_rendered_functions) a(v))<>224 THEN RAISE EXCEPTION 'source122 before-model incomplete'; END IF;
FOR wcr_admission_function IN SELECT * FROM jsonb_to_recordset(wcr_before_rendered_functions) AS e(name text,signature text,body text,body_hash text,language text,volatility text,security text,role_prefix text,cap text,returns text,argnames jsonb,config text[]) LOOP
 IF wcr_admission_function.body IS NULL OR wcr_admission_function.body_hash IS DISTINCT FROM encode(sha256(convert_to(wcr_admission_function.body,'UTF8')),'hex') OR (SELECT count(*) FROM pg_catalog.pg_proc p WHERE p.pronamespace='public'::regnamespace AND p.proname=wcr_admission_function.name)<>1 OR NOT EXISTS(SELECT 1 FROM pg_catalog.pg_proc p JOIN pg_catalog.pg_language l ON l.oid=p.prolang WHERE p.oid=to_regprocedure('public.'||wcr_admission_function.signature) AND p.prosrc COLLATE "C" IS NOT DISTINCT FROM wcr_admission_function.body COLLATE "C" AND p.proowner=(SELECT oid FROM pg_catalog.pg_roles WHERE rolname=wcr_admission_function.role_prefix||'_'||${databaseOid}::text||'_'||wcr_admission_function.cap) AND l.lanname=wcr_admission_function.language AND p.prosecdef=(wcr_admission_function.security='DEFINER') AND p.provolatile=left(lower(wcr_admission_function.volatility),1)::"char" AND p.proconfig=wcr_admission_function.config AND p.prokind='f' AND NOT p.proleakproof AND p.proparallel='u' AND NOT p.proisstrict AND NOT p.proretset AND p.prosupport=0 AND p.provariadic=0 AND p.pronargdefaults=0 AND p.proargdefaults IS NULL AND p.proargmodes IS NULL AND p.proallargtypes IS NULL AND p.procost=100 AND p.prorows=0 AND p.prorettype=to_regtype(wcr_admission_function.returns) AND to_jsonb(p.proargnames) IS NOT DISTINCT FROM NULLIF(wcr_admission_function.argnames,'null'::jsonb)) THEN RAISE EXCEPTION 'source122 exact before function mismatch'; END IF;
END LOOP;
-- Validator code has now been compared byte-for-byte to the independent model.
-- Its source predicates still cannot prove the external all-writer freeze/drain.
IF public.wcb_runtime_ok_v0189() IS DISTINCT FROM true OR public.wcb_other_runtime_ok_v0195() IS DISTINCT FROM true THEN RAISE EXCEPTION 'source122 before runtime/catalog mismatch'; END IF;
`,
  };
}
