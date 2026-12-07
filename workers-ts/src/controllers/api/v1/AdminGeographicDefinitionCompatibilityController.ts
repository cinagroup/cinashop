import type { Context, MiddlewareHandler } from "hono";
import type { AppVariables, Env } from "@/env";
import { parseLegacyGeographicDefinitionParent } from "@/services/admin/AdminLegacyGeographicDefinitionInput";
import { AdminLegacyGeographicDefinitionService } from "@/services/admin/AdminLegacyGeographicDefinitionService";
import { jsonOk } from "@/utils/json";

type C = Context<{ Bindings: Env; Variables: AppVariables }>;
export const privateResponse: MiddlewareHandler<{ Bindings: Env; Variables: AppVariables }> = async (c, next) => {
  c.header("Cache-Control", "private, no-store");
  await next();
};
export async function children(c: C) {
  const pid = parseLegacyGeographicDefinitionParent(new URL(c.req.url));
  return jsonOk(c, await new AdminLegacyGeographicDefinitionService(c.get("container")).children(pid));
}
