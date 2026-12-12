import type { Context } from "hono";
import type { AppVariables, Env } from "@/env";
import {
  AdminArticleService,
  type AdminArticleActor,
} from "@/services/content/AdminArticleService";
import {
  adminAttachmentScope,
  AttachmentService,
} from "@/services/system/AttachmentService";
import { ValidateException } from "@/utils/errors";
import { jsonOk } from "@/utils/json";
import { readBoundedJsonObject } from "@/utils/request-body";
import { legacyWriteBody } from "@/middleware/private-exact-admin-write";

type C = Context<{ Bindings: Env; Variables: AppVariables }>;

const MAX_ARTICLE_BODY_BYTES = 1024 * 1024;
const MAX_CATEGORY_BODY_BYTES = 16 * 1024;

function service(c: C): AdminArticleService {
  return new AdminArticleService(c.get("container"), c.env);
}

function actor(c: C): AdminArticleActor {
  const admin = c.get("adminInfo");
  if (!admin) throw new ValidateException("管理员身份不存在");
  const ip = (c.req.header("CF-Connecting-IP") ?? c.req.header("X-Forwarded-For")?.split(",")[0] ?? "")
    .trim().slice(0, 45);
  return { id: admin.id, name: admin.realName || admin.account, ip };
}

function noStore(c: C): void {
  c.header("Cache-Control", "private, no-store");
}

export async function list(c: C) {
  noStore(c);
  return jsonOk(c, await service(c).list(c.req.query()));
}

export async function detail(c: C) {
  noStore(c);
  return jsonOk(c, await service(c).detail(c.req.param("id")));
}

export async function save(c: C) {
  noStore(c);
  const result = await service(c).save(
    await readBoundedJsonObject(c.req.raw, MAX_ARTICLE_BODY_BYTES),
    actor(c),
  );
  return jsonOk(c, result, result.article.id ? "文章已保存并核验" : "文章保存失败");
}

export async function remove(c: C) {
  noStore(c);
  return jsonOk(c, await service(c).remove(c.req.param("id"), actor(c)), "文章已删除并核验");
}

export async function categoryList(c: C) {
  noStore(c);
  return jsonOk(c, await service(c).categories(c.req.query()));
}

export async function createCategory(c: C) {
  noStore(c);
  const result = await service(c).saveCategory(
    await readBoundedJsonObject(c.req.raw, MAX_CATEGORY_BODY_BYTES),
    actor(c),
  );
  return jsonOk(c, result, "分类已创建并核验");
}

export async function updateCategory(c: C) {
  noStore(c);
  const result = await service(c).saveCategory(
    await readBoundedJsonObject(c.req.raw, MAX_CATEGORY_BODY_BYTES),
    actor(c),
    c.req.param("id"),
  );
  return jsonOk(c, result, "分类已更新并核验");
}

export async function categoryStatus(c: C) {
  noStore(c);
  const body = await readBoundedJsonObject(c.req.raw, MAX_CATEGORY_BODY_BYTES);
  return jsonOk(
    c,
    await service(c).setCategoryStatus(c.req.param("id"), body.status, actor(c)),
    Number(body.status) === 1 ? "分类已启用" : "分类已停用",
  );
}

export async function removeCategory(c: C) {
  noStore(c);
  return jsonOk(c, await service(c).removeCategory(c.req.param("id"), actor(c)), "分类已删除并核验");
}

// Dedicated old URLs take the target only from the path. The current Admin
// editor submits a complete form on PUT, never a patch of arbitrary columns.
const articleFields = ["cid", "title", "author", "content", "synopsis", "status", "image_input", "share_title",
  "share_synopsis", "sort", "url", "product_id", "is_hot", "is_banner"];
const categoryFields = ["title", "intr", "image", "status", "sort"];
const numericFields = new Set(["cid", "status", "sort", "product_id", "is_hot", "is_banner"]);
async function legacyForm(c: C, kind: "article" | "category") {
  const fields = kind === "category" ? categoryFields : articleFields;
  const body = await legacyWriteBody(c.req.raw, kind === "category" ? MAX_CATEGORY_BODY_BYTES : MAX_ARTICLE_BODY_BYTES);
  if (c.req.method === "PUT" && !fields.every(field => Object.hasOwn(body, field))) throw new ValidateException("请提交完整编辑表单");
  for (const [key, value] of Object.entries(body)) {
    if (!fields.includes(key)) throw new ValidateException("不支持的文章或分类字段");
    if (numericFields.has(key) ? !Number.isSafeInteger(value)
      : typeof value !== "string" || /[\u0000\uD800-\uDFFF]/u.test(value))
      throw new ValidateException("文章或分类字段格式错误");
  }
  if (typeof body.image_input === "string" && body.image_input.split(",").some(token => !token.trim()))
    throw new ValidateException("文章封面无效");
  return body;
}

function emptyBody(c: C) {
  if (c.req.raw.body !== null) throw new ValidateException("此操作不接受请求体");
}

export async function legacyCategoryDetail(c: C) {
  if (new URL(c.req.url).search) throw new ValidateException("分类详情不接受查询参数");
  return jsonOk(c, await service(c).categoryDetail(c.req.param("id")));
}
export async function legacyCreate(c: C) {
  const input = await legacyForm(c, "article");
  return jsonOk(c, await service(c).save(input, actor(c)), "文章已保存并核验");
}
export async function legacyUpdate(c: C) {
  const input = await legacyForm(c, "article");
  return jsonOk(c, await service(c).save({ ...input, id: c.req.param("id") }, actor(c)), "文章已保存并核验");
}
export async function legacyRemove(c: C) {
  emptyBody(c);
  return remove(c);
}
export async function legacyRelation(c: C) {
  const input = await legacyWriteBody(c.req.raw, 1024);
  if (Object.keys(input).length !== 1 || typeof input.product_id !== "number" || input.product_id <= 0)
    throw new ValidateException("请指定关联商品ID");
  return jsonOk(c, await service(c).setProduct(c.req.param("id"), input.product_id, actor(c)), "已关联商品");
}
export async function legacyUnrelation(c: C) {
  emptyBody(c);
  return jsonOk(c, await service(c).setProduct(c.req.param("id"), 0, actor(c)), "已取消关联商品");
}
export async function legacyCreateCategory(c: C) {
  const input = await legacyForm(c, "category");
  return jsonOk(c, await service(c).saveCategory(input, actor(c)), "分类已创建并核验");
}
export async function legacyUpdateCategory(c: C) {
  const input = await legacyForm(c, "category");
  return jsonOk(c, await service(c).saveCategory(input, actor(c), c.req.param("id")), "分类已更新并核验");
}
export async function legacyCategoryStatus(c: C) {
  emptyBody(c);
  const status = Number(c.req.param("status"));
  return jsonOk(c, await service(c).setCategoryStatus(c.req.param("id"), status, actor(c)),
    status ? "分类已启用" : "分类已停用");
}
export async function legacyRemoveCategory(c: C) {
  emptyBody(c);
  return removeCategory(c);
}

export async function productOptions(c: C) {
  noStore(c);
  return jsonOk(c, await service(c).productOptions(c.req.query()));
}

/** Article editors can read existing platform assets without acquiring attachment mutation rights. */
export async function attachmentOptions(c: C) {
  noStore(c);
  const attachments = new AttachmentService(c.get("container"), c.env);
  return jsonOk(c, await attachments.list(adminAttachmentScope(), {
    page: c.req.query("page") ?? "1",
    limit: c.req.query("limit") ?? "20",
    pid: c.req.query("pid") ?? "0",
    name: c.req.query("name") ?? "",
    file_type: "1",
  }));
}

/** Keep the editor read-only while exposing the same image folders as the attachment center. */
export async function attachmentCategories(c: C) {
  noStore(c);
  const attachments = new AttachmentService(c.get("container"), c.env);
  return jsonOk(c, await attachments.listCategories(adminAttachmentScope(), {
    pid: c.req.query("pid") ?? "0",
    all: "1",
    file_type: "1",
  }));
}
