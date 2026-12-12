import type { Context, MiddlewareHandler } from "hono";
import type { AppVariables, Env } from "@/env";
import { validateLegacySeckillWechatRead } from "@/services/admin/AdminLegacySeckillWechatReadInput";
import { listAdminActivities } from "@/services/admin/AdminActivityListService";
import { jsonOk } from "@/utils/json";
import * as Slot from "./AdminSeckillTimeController";
import * as Activity from "./AdminSeckillActivityController";
import * as Reply from "./AdminWechatContentController";

type C = Context<{ Bindings: Env; Variables: AppVariables }>;

export const privateResponse: MiddlewareHandler<{ Bindings: Env; Variables: AppVariables }> = async (c, next) => {
  c.header("Cache-Control", "private, no-store");
  await next();
};

export async function slotList(c: C) {
  validateLegacySeckillWechatRead("slot-list", new URL(c.req.url));
  return Slot.list(c);
}
export async function slotDetail(c: C) {
  validateLegacySeckillWechatRead("slot-detail", new URL(c.req.url));
  return Slot.detail(c);
}
export async function activityList(c: C) {
  validateLegacySeckillWechatRead("activity-list", new URL(c.req.url));
  return Activity.list(c);
}
export async function activityDetail(c: C) {
  validateLegacySeckillWechatRead("activity-detail", new URL(c.req.url));
  return Activity.detail(c);
}
export async function productList(c: C) {
  return jsonOk(c, await listAdminActivities(c.get("container"), "seckill", new URL(c.req.url).searchParams));
}
export async function reservedReply(c: C) {
  validateLegacySeckillWechatRead("reserved-reply", new URL(c.req.url));
  return Reply.reservedReply(c);
}
export async function replyList(c: C) {
  validateLegacySeckillWechatRead("reply-list", new URL(c.req.url));
  return Reply.replyList(c);
}
export async function replyDetail(c: C) {
  validateLegacySeckillWechatRead("reply-detail", new URL(c.req.url));
  return Reply.replyDetail(c);
}
