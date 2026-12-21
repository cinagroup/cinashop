// Owner-installed. The definer can only take these fixed locks. It cannot
// select account details, change balances or execute caller-provided SQL.
export const userRemovalReferences = [
  'wechat_user','store_user','store_service','system_store_staff','delivery_service','work_client','work_member',
  'user_bill','user_money','user_brokerage','user_brokerage_frozen','user_extract','user_recharge','user_level',
  'user_label_relation','user_sign','user_relation','user_invoice','user_address','user_card','user_enter',
  'store_coupon_user','store_coupon_issue_user','store_cart','store_order','store_order_cart_info','store_order_refund',
  'store_integral_order','other_order','store_delivery_order','promoter_apply','division_apply','agent_level_task_record',
  'user_spread','user_friends','store_pink','store_bargain_user','store_bargain_user_help','luck_lottery_record',
  'store_product_reply','video_comment','store_service_log',
  'store_order_product_coupon_reward','store_order_promotion_gift_coupon_reward','store_service_feedback',
  'store_product_virtual','capital_flow','store_finance_flow',
  'store_order_invoice_allocation','store_order_invoice_evidence','store_order_invoice_manual_red_note',
  'store_order_invoice_manual_red_review','luck_lottery_entitlement','user_message',
  'newcomer_cart_add_replay','user_notice_see','store_order_economize',
  'store_order_invoice','store_order_promotions','store_order_writeoff',
  'store_order_refund_split','store_order_fulfillment_branch','store_product_log',
  'store_visit','store_product_reply_comment','seckill_visit_event_v1',
  'system_user_apply','supplier_flowing_water','supplier_transactions',
  'system_form_data','user_search','user_visit',
  'wechat_qrcode','wechat_qrcode_record','work_client_current',
  'work_member_current',
] as const;
export const userRemovalGuarded = [...userRemovalReferences,'member_card','community','community_comment',
  'system_message','order_notification_delivery','customer_city_delivery_job',
  'customer_city_delivery_binding',
  'admin_user_write_replay','out_user_write_replay','store_service_record','store_service_transfer','kefu_visitor_session'];
export const userRemovalFence=`BEGIN
  LOCK TABLE ONLY public."user", ONLY public.community_user, ONLY public.system_log IN SHARE ROW EXCLUSIVE MODE NOWAIT;
  LOCK TABLE ${userRemovalGuarded.map(name=>'ONLY public.'+name).join(', ')} IN SHARE MODE NOWAIT;
END;`;

// Never delete this receipt when operational logs are archived. Its MAC
// binds the terminal images, actor, session and original request identity.
export const ADMIN_USER_REMOVAL_SQL=`
CREATE SCHEMA cinashop_user_removal;
REVOKE ALL ON SCHEMA cinashop_user_removal FROM PUBLIC;
CREATE TABLE cinashop_user_removal.receipt (
  uid integer PRIMARY KEY CHECK (uid>0),
  profile_id integer UNIQUE NOT NULL CHECK (profile_id>0),
  actor integer NOT NULL CHECK (actor>0),
  request_id uuid UNIQUE NOT NULL,
  revision text NOT NULL CHECK (revision ~ '^[0-9a-f]{64}$'),
  seal text NOT NULL CHECK (seal ~ '^[0-9a-f]{64}$'),
  created_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
REVOKE ALL ON cinashop_user_removal.receipt FROM PUBLIC;
CREATE FUNCTION cinashop_user_removal.fence() RETURNS void LANGUAGE plpgsql
SECURITY DEFINER SET search_path=pg_catalog, pg_temp AS $$${userRemovalFence}$$;
REVOKE ALL ON FUNCTION cinashop_user_removal.fence() FROM PUBLIC;
`;
