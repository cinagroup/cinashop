import type { Context, MiddlewareHandler } from "hono";
import type { AppVariables, Env } from "@/env";
import { validateLegacyCombinationBargainRead } from "@/services/admin/AdminLegacyCombinationBargainReadInput";
import { AdminBargainDefinitionReadService } from "@/services/admin/AdminBargainDefinitionReadService";
import { jsonOk } from "@/utils/json";
import * as Combination from "./AdminCombinationController";
import * as Crud from "./AdminCrudController";

type C = Context<{ Bindings: Env; Variables: AppVariables }>;

export const privateResponse: MiddlewareHandler<{ Bindings: Env; Variables: AppVariables }> = async (c, next) => {
  c.header("Cache-Control", "private, no-store");
  await next();
};

export async function combinationList(c: C) {
  validateLegacyCombinationBargainRead("combination-list", new URL(c.req.url));
  return Combination.list(c);
}
export async function combinationDetail(c: C) {
  validateLegacyCombinationBargainRead("combination-detail", new URL(c.req.url));
  return Combination.detail(c);
}
export async function bargainList(c: C) {
  validateLegacyCombinationBargainRead("bargain-list", new URL(c.req.url));
  return Crud.adminBargainList(c);
}
export async function bargainDetail(c: C) {
  validateLegacyCombinationBargainRead("bargain-detail", new URL(c.req.url));
  return jsonOk(c, await new AdminBargainDefinitionReadService(c.get("container")).detail(c.req.param("id")));
}
