import type { Context } from "hono";
import type { AppVariables, Env } from "@/env";
import { WalletRecommendationsBadgesReadService } from "@/services/product/WalletRecommendationsBadgesReadService";
import { jsonOk } from "@/utils/json";

/** Separate public version path. No auth middleware, actor or credential use. */
export async function read(c: Context<{ Bindings: Env; Variables: AppVariables }>) {
  c.header("Cache-Control", "no-store");
  c.header("Referrer-Policy", "no-referrer");
  return jsonOk(c, await new WalletRecommendationsBadgesReadService(c.get("container"), c.env)
    .read(new URL(c.req.url).searchParams));
}
