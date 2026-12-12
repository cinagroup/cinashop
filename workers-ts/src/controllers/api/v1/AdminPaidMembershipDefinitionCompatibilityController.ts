import type { Context, MiddlewareHandler } from "hono";
import type { AppVariables, Env } from "@/env";
import { parseMembershipDefinitionPage, validateMembershipDefinitionPath } from "@/services/admin/AdminLegacyPaidMembershipDefinitionInput";
import { AdminLegacyPaidMembershipDefinitionService } from "@/services/admin/AdminLegacyPaidMembershipDefinitionService";
import { membershipAgreementRevision } from "@/services/admin/AdminLegacyMembershipAgreement";
import { jsonOk } from "@/utils/json";

type C = Context<{ Bindings: Env; Variables: AppVariables }>;

export const privateResponse: MiddlewareHandler<{ Bindings: Env; Variables: AppVariables }> = async (c, next) => {
  c.header("Cache-Control", "private, no-store");
  await next();
};

function service(c: C) {
  return new AdminLegacyPaidMembershipDefinitionService(c.get("container"));
}

export async function plans(c: C) {
  const page = parseMembershipDefinitionPage(new URL(c.req.url));
  return jsonOk(c, await service(c).plans(page));
}

export async function planSelect(c: C) {
  validateMembershipDefinitionPath("ship_select", new URL(c.req.url));
  return jsonOk(c, await service(c).planSelect());
}

export async function membershipAgreement(c: C) {
  validateMembershipDefinitionPath("agreement", new URL(c.req.url));
  const terms = await service(c).membershipAgreement();
  c.header('X-Admin-Revision', await membershipAgreementRevision(terms));
  return jsonOk(c, terms);
}

export async function rights(c: C) {
  validateMembershipDefinitionPath("right", new URL(c.req.url));
  return jsonOk(c, await service(c).rights());
}
