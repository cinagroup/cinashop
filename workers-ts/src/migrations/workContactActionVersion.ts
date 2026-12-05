/** Installation source only. The caller must hold the complete catalog lock set
 * and install the table, bootstrap and trigger in the same transaction. */
export function renderContactActionVersionCandidate(owner:string,processOwner:string):string {
 for(const x of [owner,processOwner])if(typeof x!=='string'||!/^[A-Za-z_][A-Za-z0-9_]{0,62}$/u.test(x))throw Error('action_version_owner_invalid');
 if(owner===processOwner)throw Error('action_version_distinct_owner_required');
 return `
CREATE TABLE public.wcb_action_version_v230 (
 action_id integer PRIMARY KEY,
 action_key varchar(64) NOT NULL,
 corp_id varchar(18) COLLATE "C" NOT NULL,
 version integer NOT NULL,
 tombstone boolean NOT NULL,
 CONSTRAINT wcb_action_version_values_v230 CHECK(action_id>0 AND action_key ~ '^[0-9a-f]{64}$' AND corp_id ~ '^[A-Za-z0-9_-]{1,18}$' AND version>0)
);
REVOKE ALL ON TABLE public.wcb_action_version_v230 FROM PUBLIC;
GRANT SELECT ON TABLE public.wcb_action_version_v230 TO "${processOwner}";
-- The complete installation lock set is held by the surrounding transaction.
INSERT INTO public.wcb_action_version_v230(action_id,action_key,corp_id,version,tombstone)
 SELECT id,action_key,corp_id,1,false FROM public.work_contact_action_outbox;
ALTER TABLE public.wcb_action_version_v230 OWNER TO "${owner}";
CREATE FUNCTION public.wcb_action_version_capture_v230() RETURNS trigger LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path=pg_catalog AS $version$
BEGIN
 IF current_user IS DISTINCT FROM '${owner}' OR TG_RELID IS DISTINCT FROM 'public.work_contact_action_outbox'::regclass OR TG_NAME<>'wca230out_version' OR TG_WHEN<>'AFTER' OR TG_LEVEL<>'ROW' OR TG_NARGS<>0 OR TG_OP NOT IN ('INSERT','UPDATE','DELETE') THEN RAISE EXCEPTION 'action version trigger context invalid' USING ERRCODE='23514'; END IF;
 IF TG_OP='INSERT' THEN
  INSERT INTO public.wcb_action_version_v230(action_id,action_key,corp_id,version,tombstone)
   VALUES(NEW.id,NEW.action_key,NEW.corp_id,1,false)
   ON CONFLICT(action_id) DO UPDATE SET action_key=EXCLUDED.action_key,corp_id=EXCLUDED.corp_id,version=wcb_action_version_v230.version+1,tombstone=false
   WHERE wcb_action_version_v230.tombstone AND wcb_action_version_v230.version<2147483647;
  IF NOT FOUND THEN RAISE EXCEPTION 'action version insert conflict or overflow' USING ERRCODE='23514';END IF;
 ELSIF TG_OP='UPDATE' THEN
  IF NEW.id IS DISTINCT FROM OLD.id OR NEW.action_key IS DISTINCT FROM OLD.action_key OR NEW.corp_id IS DISTINCT FROM OLD.corp_id THEN RAISE EXCEPTION 'action version identity changed' USING ERRCODE='23514';END IF;
  UPDATE public.wcb_action_version_v230 SET version=version+1 WHERE action_id=OLD.id AND action_key=OLD.action_key AND corp_id COLLATE "C"=OLD.corp_id COLLATE "C" AND NOT tombstone AND version<2147483647;
  IF NOT FOUND THEN RAISE EXCEPTION 'action version update mismatch or overflow' USING ERRCODE='23514';END IF;
 ELSE
  UPDATE public.wcb_action_version_v230 SET version=version+1,tombstone=true WHERE action_id=OLD.id AND action_key=OLD.action_key AND corp_id COLLATE "C"=OLD.corp_id COLLATE "C" AND NOT tombstone AND version<2147483647;
  IF NOT FOUND THEN RAISE EXCEPTION 'action version delete mismatch or overflow' USING ERRCODE='23514';END IF;
 END IF;
 RETURN NULL;
END $version$;
REVOKE ALL ON FUNCTION public.wcb_action_version_capture_v230() FROM PUBLIC;
ALTER FUNCTION public.wcb_action_version_capture_v230() OWNER TO "${owner}";
CREATE TRIGGER wca230out_version AFTER INSERT OR UPDATE OR DELETE ON public.work_contact_action_outbox
 FOR EACH ROW EXECUTE FUNCTION public.wcb_action_version_capture_v230();
`;
}
