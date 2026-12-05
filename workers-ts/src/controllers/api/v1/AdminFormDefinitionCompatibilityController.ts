import type { Context, MiddlewareHandler } from "hono";
import type { AppVariables, Env } from "@/env";
import { validateLegacyFormDefinitionRequest } from "@/services/admin/AdminLegacyFormDefinitionInput";
import * as AdminCrud from "./AdminCrudController";

type C = Context<{ Bindings: Env; Variables: AppVariables }>;

/** Include the private cache boundary even on auth/validation failure. */
export const privateResponse: MiddlewareHandler<{ Bindings: Env; Variables: AppVariables }> = async (c, next) => {
  c.header("Cache-Control", "private, no-store, max-age=0");
  c.header("Pragma", "no-cache");
  await next();
};

// Delegate the same existing definition-only service/DTO; never route to
// submissions, authors, status mutations or broader config capabilities.
export async function list(c: C) {
  validateLegacyFormDefinitionRequest("index", new URL(c.req.url));
  return AdminCrud.adminSystemFormList(c);
}

export async function info(c: C) {
  validateLegacyFormDefinitionRequest("info", new URL(c.req.url));
  return AdminCrud.adminSystemFormInfo(c);
}

export async function all(c: C) {
  validateLegacyFormDefinitionRequest("all", new URL(c.req.url));
  return AdminCrud.adminSystemFormAll(c);
}
