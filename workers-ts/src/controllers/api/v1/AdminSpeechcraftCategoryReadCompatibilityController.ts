import type { Context, MiddlewareHandler } from "hono";
import type { AppVariables, Env } from "@/env";
import { validateLegacySpeechcraftCategoryRead } from "@/services/admin/AdminLegacySpeechcraftCategoryReadInput";
import { AdminPlatformSpeechcraftCategoryReadService } from "@/services/admin/AdminPlatformSpeechcraftCategoryReadService";
import { jsonOk } from "@/utils/json";
import * as Speechcraft from "./CustomerServiceCatalogController";
import * as QrCategory from "./AdminWechatQrcodeController";

type C=Context<{Bindings:Env;Variables:AppVariables}>;

export const privateResponse:MiddlewareHandler<{Bindings:Env;Variables:AppVariables}>=async(c,next)=>{
  c.header("Cache-Control","private, no-store");await next();
};

export async function speechList(c:C){
  validateLegacySpeechcraftCategoryRead("speech-list",new URL(c.req.url));
  return Speechcraft.adminSpeechcraftList(c);
}
export async function speechDetail(c:C){
  validateLegacySpeechcraftCategoryRead("speech-detail",new URL(c.req.url));
  return Speechcraft.adminSpeechcraftDetail(c);
}
export async function speechEditDetail(c:C){
  validateLegacySpeechcraftCategoryRead("speech-edit-detail",new URL(c.req.url));
  return Speechcraft.adminSpeechcraftDetail(c);
}
export async function categoryList(c:C){
  validateLegacySpeechcraftCategoryRead("category-list",new URL(c.req.url));
  return Speechcraft.adminSpeechcraftCategories(c);
}
export async function categoryDetail(c:C){
  validateLegacySpeechcraftCategoryRead("category-detail",new URL(c.req.url));
  return jsonOk(c,await new AdminPlatformSpeechcraftCategoryReadService(c.get("container")).detail(Number(c.req.param("id"))));
}
export async function qrCategoryList(c:C){
  validateLegacySpeechcraftCategoryRead("qr-category-list",new URL(c.req.url));
  return QrCategory.categoryList(c);
}
export async function qrCategoryDetail(c:C){
  validateLegacySpeechcraftCategoryRead("qr-category-detail",new URL(c.req.url));
  return QrCategory.categoryDetail(c);
}
