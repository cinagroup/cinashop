import type { Context } from "hono";
import type { AppVariables, Env } from "@/env";
import { WalletRecommendationsLabelPaletteReadService } from "@/services/product/WalletRecommendationsLabelPaletteReadService";
import { jsonOk } from "@/utils/json";

/** Independent anonymous v5 decorative read. No credential selects an actor. */
export async function read(c: Context<{ Bindings: Env; Variables: AppVariables }>) {
  c.header("Cache-Control", "no-store");
  c.header("Referrer-Policy", "no-referrer");
  return jsonOk(c, await new WalletRecommendationsLabelPaletteReadService(c.get("container"), c.env)
    .read(new URL(c.req.url).searchParams));
}
