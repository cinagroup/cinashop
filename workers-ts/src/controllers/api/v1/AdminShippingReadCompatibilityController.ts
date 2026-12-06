import type { Context, MiddlewareHandler } from "hono";
import type { AppVariables, Env } from "@/env";
import { validateLegacyShippingReadRequest } from "@/services/admin/AdminLegacyShippingReadInput";
import * as AdminCrud from "./AdminCrudController";

type C = Context<{ Bindings: Env; Variables: AppVariables }>;

/** Apply the current private cache policy even on alias auth/validation failure. */
export const privateResponse: MiddlewareHandler<{ Bindings: Env; Variables: AppVariables }> = async (c, next) => {
  c.header("Cache-Control", "private, no-store, max-age=0");
  c.header("Pragma", "no-cache");
  await next();
};

export async function list(c: C) {
  validateLegacyShippingReadRequest("list", new URL(c.req.url));
  return AdminCrud.adminShippingTemplateList(c);
}

export async function detail(c: C) {
  validateLegacyShippingReadRequest("detail", new URL(c.req.url));
  return AdminCrud.adminShippingTemplateDetail(c);
}

export async function cities(c: C) {
  validateLegacyShippingReadRequest("cities", new URL(c.req.url));
  return AdminCrud.adminShippingTemplateCities(c);
}
