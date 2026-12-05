import type { Context } from "hono";
import type { AppVariables, Env } from "@/env";
import { WalletRecommendationsLabelIconsReadService } from "@/services/product/WalletRecommendationsLabelIconsReadService";
import { jsonOk } from "@/utils/json";

/** Independent anonymous v3 display read. Neither authorization header selects an actor. */
export async function read(c: Context<{ Bindings: Env; Variables: AppVariables }>) {
  c.header("Cache-Control", "no-store");
  c.header("Referrer-Policy", "no-referrer");
  return jsonOk(c, await new WalletRecommendationsLabelIconsReadService(c.get("container"), c.env)
    .read(new URL(c.req.url).searchParams));
}
