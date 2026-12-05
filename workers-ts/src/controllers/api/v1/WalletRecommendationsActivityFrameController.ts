import type { Context } from "hono";
import type { AppVariables, Env } from "@/env";
import { WalletRecommendationsActivityFrameReadService } from "@/services/product/WalletRecommendationsActivityFrameReadService";
import { jsonOk } from "@/utils/json";

/** Independent anonymous v4 decorative read. Authorization headers never select an actor. */
export async function read(c: Context<{ Bindings: Env; Variables: AppVariables }>) {
  c.header("Cache-Control", "no-store");
  c.header("Referrer-Policy", "no-referrer");
  return jsonOk(c, await new WalletRecommendationsActivityFrameReadService(c.get("container"), c.env)
    .read(new URL(c.req.url).searchParams));
}
