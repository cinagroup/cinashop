/** Install separately after ADMIN_AUTHORITY_OPERATION_SQL and the Work tables. */
export const ADMIN_WORK_CHAT_CREATE_SQL = `
CREATE TABLE public.work_chat_create_intent (
  request_key uuid PRIMARY KEY,
  template_id integer UNIQUE NOT NULL REFERENCES public.work_group_template(id) ON DELETE RESTRICT,
  corp_id varchar(18) NOT NULL CHECK(corp_id ~ '^[A-Za-z0-9_-]{1,18}$'),
  actor_id integer NOT NULL CHECK(actor_id>0),
  request_hash varchar(64) NOT NULL CHECK(request_hash ~ '^[a-f0-9]{64}$'),
  audience_hash varchar(64) NOT NULL CHECK(audience_hash ~ '^[a-f0-9]{64}$'),
  created_at integer NOT NULL CHECK(created_at>0)
);
CREATE TABLE public.work_chat_create_ack (
  request_key uuid PRIMARY KEY REFERENCES public.work_chat_create_intent(request_key) ON DELETE RESTRICT,
  msg_id varchar(64) UNIQUE NOT NULL CHECK(msg_id ~ '^[A-Za-z0-9_-]{1,64}$'),
  created_at integer NOT NULL CHECK(created_at>0)
);
REVOKE ALL ON public.work_chat_create_intent,public.work_chat_create_ack FROM PUBLIC;
CREATE TRIGGER wcti_immutable BEFORE UPDATE OR DELETE OR TRUNCATE ON public.work_chat_create_intent
  FOR EACH STATEMENT EXECUTE FUNCTION public.admin_authority_operation_immutable_v1();
CREATE TRIGGER wcta_immutable BEFORE UPDATE OR DELETE OR TRUNCATE ON public.work_chat_create_ack
  FOR EACH STATEMENT EXECUTE FUNCTION public.admin_authority_operation_immutable_v1();
`;
