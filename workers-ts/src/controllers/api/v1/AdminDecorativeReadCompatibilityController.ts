import type { Context, MiddlewareHandler } from "hono";
import type { AppVariables, Env } from "@/env";
import { validateLegacyDecorativeRead } from "@/services/admin/AdminLegacyDecorativeReadInput";
import * as Frame from "./AdminActivityFrameController";
import * as Background from "./AdminActivityBackgroundController";

type C = Context<{ Bindings: Env; Variables: AppVariables }>;

/** Extend the existing private response boundary to alias auth/validation
 * failures without adding any new business or attachment operations. */
export const privateResponse: MiddlewareHandler<{ Bindings: Env; Variables: AppVariables }> = async (c, next) => {
  c.header("Cache-Control", "private, no-store, max-age=0");
  await next();
};

export async function frameList(c: C) {
  validateLegacyDecorativeRead("activity_frame", "list", new URL(c.req.url));
  return Frame.list(c);
}

export async function frameDetail(c: C) {
  validateLegacyDecorativeRead("activity_frame", "detail", new URL(c.req.url));
  return Frame.detail(c);
}

export async function backgroundList(c: C) {
  validateLegacyDecorativeRead("activity_background", "list", new URL(c.req.url));
  return Background.list(c);
}

export async function backgroundDetail(c: C) {
  validateLegacyDecorativeRead("activity_background", "detail", new URL(c.req.url));
  return Background.detail(c);
}
