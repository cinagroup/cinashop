/** Separately installed after ADMIN_AUTHORITY_OPERATION_SQL. The HTTP
 * handlers never execute this DDL or grant themselves access. */
export const ADMIN_WORK_CHANNEL_CREATE_SQL = `
CREATE TABLE public.work_channel_create_intent (
  request_key uuid PRIMARY KEY,
  operation_id uuid NOT NULL UNIQUE,
  channel_id integer NOT NULL UNIQUE CHECK(channel_id>0),
  corp_id varchar(18) NOT NULL CHECK(corp_id ~ '^[A-Za-z0-9_-]{1,18}$'),
  actor_id integer NOT NULL CHECK(actor_id>0),
  request_hash varchar(64) NOT NULL CHECK(request_hash ~ '^[a-f0-9]{64}$'),
  scope_hash varchar(64) NOT NULL CHECK(scope_hash ~ '^[a-f0-9]{64}$'),
  created_at integer NOT NULL CHECK(created_at>0),
  UNIQUE(operation_id,channel_id)
);
CREATE TABLE public.work_channel_create_ack (
  operation_id uuid PRIMARY KEY,
  channel_id integer NOT NULL UNIQUE REFERENCES public.work_channel_code(id) ON DELETE RESTRICT,
  binding_hash varchar(64) NOT NULL CHECK(binding_hash ~ '^[a-f0-9]{64}$'),
  created_at integer NOT NULL CHECK(created_at>0),
  FOREIGN KEY(operation_id,channel_id) REFERENCES public.work_channel_create_intent(operation_id,channel_id) ON DELETE RESTRICT
);
REVOKE ALL ON public.work_channel_create_intent,public.work_channel_create_ack FROM PUBLIC;
CREATE TRIGGER wcci_immutable BEFORE UPDATE OR DELETE OR TRUNCATE ON public.work_channel_create_intent
  FOR EACH STATEMENT EXECUTE FUNCTION public.admin_authority_operation_immutable_v1();
CREATE TRIGGER wcca_immutable BEFORE UPDATE OR DELETE OR TRUNCATE ON public.work_channel_create_ack
  FOR EACH STATEMENT EXECUTE FUNCTION public.admin_authority_operation_immutable_v1();
`;
