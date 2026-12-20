import { userRemovalGuarded, userRemovalReferences } from './adminUserRemoval';

// Installed separately by a non-login owner. The application can test
// eligibility, never read financial/identity details through this function.
const related = [
  ...userRemovalReferences.map(table => [table, 'uid = wanted']),
  ['user', 'wanted in (spread_uid, work_uid, division_id, agent_id, staff_id)'],
  ['user_card', 'spread_uid = wanted'],
  ['store_integral_order', 'delivery_uid = wanted'],
  ['store_product_log', 'pay_uid = wanted'],
  ['customer_city_delivery_job', 'wanted in (actor_uid,customer_uid)'],
  ['customer_city_delivery_binding', 'customer_uid = wanted'],
  ['order_notification_delivery', 'user_id = wanted'],
  ['system_message', 'user_id = wanted'],
  ['user_spread', 'spread_uid = wanted'],
  ['user_friends', 'friends_uid = wanted'],
  ['store_order', 'wanted in (spread_uid,spread_two_uid,delivery_uid)'],
  ['member_card', 'use_uid = wanted'],
  ['community', 'type=2 and relation_id = wanted'],
  ['community_comment', '(type=2 and uid=wanted) or wanted in (reply_uid,comment_reply_uid)'],
  ['admin_user_write_replay', 'user_id = wanted'],
  ['out_user_write_replay', 'user_id = wanted'],
  ['store_service_log', 'to_uid = wanted'],
  ['store_service_record', 'wanted in (user_id,to_uid)'],
  ['store_service_transfer', 'wanted in (customer_uid,from_kefu_uid,to_kefu_uid)'],
  ['kefu_visitor_session', 'wanted in (visitor_uid,kefu_uid)'],
];
const relations = ['user','community_user','cache',...userRemovalGuarded];
const table = (name:string) => `ONLY public."${name}"`;

// Re-evaluate after taking locks. A failure to inspect any referenced source
// aborts the transaction. No input is ever interpolated into an SQL command.
export const cancellationGuard = `BEGIN
  IF wanted <= 0 THEN RETURN false; END IF;
  IF committing THEN
    LOCK TABLE ONLY public."user", ONLY public.community_user IN SHARE ROW EXCLUSIVE MODE NOWAIT;
    LOCK TABLE ${relations.slice(2).map(table).join(', ')} IN SHARE MODE NOWAIT;
  END IF;
  IF (SELECT count(*) FROM pg_class c WHERE c.relnamespace='public'::regnamespace
      AND c.relname IN (${relations.map(n=>"'"+n+"'").join(',')})
      AND c.relkind='r' AND c.relpersistence='p' AND NOT c.relispartition AND NOT c.relhassubclass
      AND NOT c.relrowsecurity AND NOT c.relforcerowsecurity AND NOT c.relhasrules
      AND NOT EXISTS (SELECT FROM pg_trigger WHERE tgrelid=c.oid AND NOT tgisinternal AND c.relname IN ('user','community_user')))
      <> ${relations.length} THEN RETURN false; END IF;
  RETURN NOT (${related.map(([name,where])=>`EXISTS(SELECT FROM ${table(name)} WHERE ${where})`).join('\n    OR ')});
END;`;

export const ACCOUNT_CANCELLATION_SQL=`
CREATE SCHEMA cinashop_cancellation;
REVOKE ALL ON SCHEMA cinashop_cancellation FROM PUBLIC;
CREATE FUNCTION cinashop_cancellation.eligible(wanted integer, committing boolean)
RETURNS boolean LANGUAGE plpgsql STRICT SECURITY DEFINER SET search_path=pg_catalog, pg_temp AS $$${cancellationGuard}$$;
REVOKE ALL ON FUNCTION cinashop_cancellation.eligible(integer,boolean) FROM PUBLIC;
CREATE TABLE cinashop_cancellation.receipt (
  uid integer PRIMARY KEY CHECK (uid>0),
  request_id uuid UNIQUE NOT NULL,
  proof text NOT NULL CHECK (proof ~ '^[0-9a-f]{64}$'),
  agreement_digest text NOT NULL CHECK (agreement_digest ~ '^[0-9a-f]{64}$'),
  completed_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
REVOKE ALL ON cinashop_cancellation.receipt FROM PUBLIC;`;
