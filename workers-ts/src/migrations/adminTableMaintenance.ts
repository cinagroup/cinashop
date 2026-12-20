/**
 * Separate, opt-in installation by the existing NOLOGIN owner of the
 * maintained tables. No grants to the HTTP role are implicit. Never run
 * installation, issue approvals or take ownership from a Worker request.
 */
export const MAINTENANCE_BODY = `
DECLARE
  permit cinashop_maintenance.approval%ROWTYPE;
  before_image jsonb;
  after_image jsonb;
  idx text;
BEGIN
  SELECT * INTO permit FROM cinashop_maintenance.approval
    WHERE id=p_id AND actor=p_actor AND operation=p_operation AND target=p_target FOR UPDATE NOWAIT;
  IF NOT FOUND THEN RETURN 'denied'; END IF;
  IF permit.finished IS NOT NULL THEN RETURN 'replay'; END IF;
  IF permit.issued>clock_timestamp() OR permit.expires<=clock_timestamp() THEN RETURN 'denied'; END IF;
  EXECUTE format('LOCK TABLE ONLY public.%I IN ACCESS EXCLUSIVE MODE NOWAIT', permit.target);
  before_image:=cinashop_maintenance.fingerprint(permit.target);
  IF before_image IS NULL OR before_image<>permit.original THEN RETURN 'stale'; END IF;

  IF permit.operation='optimize' THEN
    idx:=coalesce(before_image->>'clustered',before_image->>'primary');
    IF idx IS NULL THEN RETURN 'stale'; END IF;
    EXECUTE format('CLUSTER public.%I USING %I',permit.target,idx);
    IF before_image->>'clustered' IS NULL THEN
      EXECUTE format('ALTER TABLE ONLY public.%I SET WITHOUT CLUSTER',permit.target);
    END IF;
    EXECUTE format('ANALYZE public.%I',permit.target);
  ELSIF permit.operation='repair' THEN
    EXECUTE format('REINDEX TABLE public.%I',permit.target);
  ELSE
    RETURN 'denied';
  END IF;

  after_image:=cinashop_maintenance.fingerprint(permit.target);
  IF after_image IS NULL OR (after_image-'heap'-'indexes')<>(before_image-'heap'-'indexes')
    OR ((before_image->'heap'=after_image->'heap') IS DISTINCT FROM (permit.operation='repair'))
    OR (SELECT count(*) FROM jsonb_object_keys(before_image->'indexes')) <>
       (SELECT count(*) FROM jsonb_object_keys(after_image->'indexes'))
    OR EXISTS(SELECT FROM jsonb_each(before_image->'indexes') b
      WHERE NOT (after_image->'indexes' ? b.key) OR b.value=after_image->'indexes'->b.key)
    OR permit.expires<=clock_timestamp() THEN RAISE EXCEPTION 'maintenance verification failed'; END IF;
  UPDATE cinashop_maintenance.approval SET finished=clock_timestamp(),result=after_image
    WHERE id=p_id AND finished IS NULL;
  IF NOT FOUND OR NOT EXISTS (SELECT FROM cinashop_maintenance.approval WHERE id=p_id AND actor=p_actor
    AND target=p_target AND operation=p_operation AND original=before_image AND result=after_image AND finished IS NOT NULL)
    THEN RAISE EXCEPTION 'maintenance receipt missing'; END IF;
  RETURN 'completed';
END
`;

export const ADMIN_TABLE_MAINTENANCE_SQL = `
CREATE SCHEMA cinashop_maintenance;
REVOKE ALL ON SCHEMA cinashop_maintenance FROM PUBLIC;
CREATE FUNCTION cinashop_maintenance.fingerprint(p_target text)
RETURNS jsonb LANGUAGE sql VOLATILE SET search_path=pg_catalog,pg_temp AS $fn$
  SELECT jsonb_build_object('oid',c.oid::int8,'heap',c.relfilenode::int8,
    'indexes',jsonb_object_agg(i.indexrelid::text,ic.relfilenode::int8),
    'clustered',max(ic.relname::text) FILTER (WHERE i.indisclustered),
    'primary',max(ic.relname::text) FILTER (WHERE i.indisprimary))
  FROM pg_class c JOIN pg_index i ON i.indrelid=c.oid JOIN pg_class ic ON ic.oid=i.indexrelid
  JOIN pg_am am ON am.oid=ic.relam JOIN pg_roles r ON r.oid=c.relowner
  WHERE c.relnamespace='public'::regnamespace AND c.relname=p_target AND c.relkind='r'
    AND c.relpersistence='p' AND NOT c.relispartition AND NOT c.relisshared
    AND NOT c.relrowsecurity AND NOT c.relforcerowsecurity AND NOT c.relhassubclass
    AND r.rolname=current_user AND NOT r.rolsuper AND NOT r.rolcanlogin AND NOT r.rolbypassrls
    AND NOT EXISTS(SELECT FROM pg_inherits WHERE inhrelid=c.oid OR inhparent=c.oid)
    AND pg_total_relation_size(c.oid) BETWEEN 1 AND 16777216
  GROUP BY c.oid,c.relfilenode
  HAVING bool_and(i.indisvalid AND i.indisready AND i.indislive AND i.indexprs IS NULL AND i.indpred IS NULL
    AND ic.relkind='i' AND ic.relowner=c.relowner AND ic.relfilenode<>0 AND am.amname='btree')
$fn$;
CREATE TABLE cinashop_maintenance.approval (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  actor integer NOT NULL CHECK(actor>0),
  operation text NOT NULL CHECK(operation IN ('repair','optimize')),
  target text NOT NULL CHECK(target ~ '^[a-z][a-z0-9_]{0,62}$'
    AND target NOT IN ('system_admin','system_role','system_log','system_menus','admin_authority_operation')),
  original jsonb NOT NULL,
  issued timestamptz NOT NULL DEFAULT clock_timestamp(),
  expires timestamptz NOT NULL,
  finished timestamptz,
  result jsonb,
  CHECK(expires>issued AND expires<=issued+interval '10 minutes'),
  CHECK((finished IS NULL)=(result IS NULL)),
  CHECK(finished IS NULL OR (finished>=issued AND finished<expires))
);
CREATE FUNCTION cinashop_maintenance.run_v1(p_id uuid,p_actor integer,p_operation text,p_target text)
RETURNS text LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $fn$${MAINTENANCE_BODY}$fn$;
REVOKE ALL ON TABLE cinashop_maintenance.approval FROM PUBLIC;
REVOKE ALL ON FUNCTION cinashop_maintenance.fingerprint(text) FROM PUBLIC;
REVOKE ALL ON FUNCTION cinashop_maintenance.run_v1(uuid,integer,text,text) FROM PUBLIC;
`;
