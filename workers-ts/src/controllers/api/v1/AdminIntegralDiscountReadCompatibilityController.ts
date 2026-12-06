import type { Context, MiddlewareHandler } from "hono";
import type { AppVariables, Env } from "@/env";
import { validateLegacyIntegralDiscountRead } from "@/services/admin/AdminLegacyIntegralDiscountReadInput";
import * as Integral from "./AdminIntegralCategoryController";
import * as Discount from "./AdminDiscountPackageController";

type C = Context<{ Bindings: Env; Variables: AppVariables }>;

/** No private definition responses or alias auth/validation errors are cached. */
export const privateResponse: MiddlewareHandler<{ Bindings: Env; Variables: AppVariables }> = async (c, next) => {
  c.header("Cache-Control", "private, no-store");
  await next();
};

export async function integralList(c: C) {
  validateLegacyIntegralDiscountRead("integral-list", new URL(c.req.url));
  return Integral.list(c);
}

export async function integralDetail(c: C) {
  validateLegacyIntegralDiscountRead("integral-detail", new URL(c.req.url));
  return Integral.detail(c);
}

export async function discountList(c: C) {
  validateLegacyIntegralDiscountRead("discount-list", new URL(c.req.url));
  return Discount.list(c);
}

export async function discountDetail(c: C) {
  validateLegacyIntegralDiscountRead("discount-detail", new URL(c.req.url));
  return Discount.detail(c);
}
