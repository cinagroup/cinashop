import type { Context } from "hono";
import type { AppVariables, Env } from "@/env";
import { WalletRecommendationsReadService } from "@/services/product/WalletRecommendationsReadService";
import { jsonOk } from "@/utils/json";

/** Deliberately has no authentication middleware and never consults bearer
 * headers. Public recommendations are independent of private wallet reads. */
export async function read(c: Context<{ Bindings: Env; Variables: AppVariables }>) {
  c.header("Cache-Control", "no-store");
  c.header("Referrer-Policy", "no-referrer");
  return jsonOk(c, await new WalletRecommendationsReadService(c.get("container"), c.env)
    .read(new URL(c.req.url).searchParams));
}
