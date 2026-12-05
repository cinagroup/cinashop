import type { Context, MiddlewareHandler } from "hono";
import type { AppVariables, Env } from "@/env";
import { validateLegacyCmsReadRequest } from "@/services/admin/AdminLegacyCmsReadInput";
import * as AdminArticle from "./AdminArticleController";

type C = Context<{ Bindings: Env; Variables: AppVariables }>;

/** Match the admitted modern private cache policy even on alias auth and
 * validation failures. */
export const privateResponse: MiddlewareHandler<{ Bindings: Env; Variables: AppVariables }> = async (c, next) => {
  c.header("Cache-Control", "private, no-store");
  await next();
};

// These historic names expose the existing definition DTOs only.
export async function list(c: C) {
  validateLegacyCmsReadRequest("list", new URL(c.req.url));
  return AdminArticle.list(c);
}

export async function detail(c: C) {
  validateLegacyCmsReadRequest("detail", new URL(c.req.url));
  return AdminArticle.detail(c);
}

export async function category(c: C) {
  validateLegacyCmsReadRequest("category", new URL(c.req.url));
  return AdminArticle.categoryList(c);
}
