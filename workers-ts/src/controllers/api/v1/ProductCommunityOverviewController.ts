import type { Context } from "hono";
import type { AppVariables, Env } from "@/env";
import { ProductCommunityOverviewReadService } from "@/services/product/ProductCommunityOverviewReadService";
import { jsonOk } from "@/utils/json";

/** No actor or auth middleware: the explicit product community overview is
 * an anonymous presentation of independently public persisted data. */
export async function read(c: Context<{ Bindings: Env; Variables: AppVariables }>) {
  c.header("Cache-Control", "no-store");
  c.header("Referrer-Policy", "no-referrer");
  const url = new URL(c.req.url);
  // Validate the raw pathname segment, not a percent-decoded alternate ID.
  const id = url.pathname.split("/").at(-2);
  return jsonOk(c, await new ProductCommunityOverviewReadService(c.get("container"), c.env).read(id, url.searchParams));
}
