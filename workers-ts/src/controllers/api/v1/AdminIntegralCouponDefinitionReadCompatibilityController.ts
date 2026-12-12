import type { Context, MiddlewareHandler } from "hono";
import type { AppVariables, Env } from "@/env";
import { validateLegacyIntegralCouponDirectory, validateLegacyIntegralDefinitionDetail } from "@/services/admin/AdminLegacyIntegralCouponDefinitionInput";
import { readAdminIntegralDefinition } from "@/services/admin/AdminIntegralDefinitionReadService";
import { activityHash } from "@/services/admin/AdminSeckillActivityInput";
import { jsonOk } from "@/utils/json";
import * as Activity from "./AdminCrudController";
import * as Template from "./AdminCouponTemplateController";
import * as Issue from "./AdminCouponIssueController";

type C = Context<{ Bindings: Env; Variables: AppVariables }>;

/** Keep private read results, authentication and validation responses out of caches. */
export const privateResponse: MiddlewareHandler<{ Bindings: Env; Variables: AppVariables }> = async (c, next) => {
  c.header("Cache-Control", "private, no-store");
  await next();
};

export async function integralList(c: C) {
  validateLegacyIntegralCouponDirectory("integral-list", new URL(c.req.url));
  return Activity.adminIntegralList(c);
}

export async function integralDetail(c: C) {
  const id = validateLegacyIntegralDefinitionDetail(new URL(c.req.url));
  const row = await readAdminIntegralDefinition(c.get("container"), id);
  c.header("X-Admin-Revision", await activityHash(row));
  return jsonOk(c, row);
}

export async function templateList(c: C) {
  validateLegacyIntegralCouponDirectory("template-list", new URL(c.req.url));
  return Template.list(c);
}

export async function issueList(c: C) {
  validateLegacyIntegralCouponDirectory("issue-list", new URL(c.req.url));
  return Issue.list(c);
}
