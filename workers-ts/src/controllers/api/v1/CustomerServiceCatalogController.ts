import type { Context } from "hono";
import type { AppVariables, Env } from "@/env";
import { CustomerServiceCatalogService } from "@/services/message/CustomerServiceCatalogService";
import { SystemConfigService } from "@/services/system/SystemConfigService";
import { legacyWriteBody } from "@/middleware/private-exact-admin-write";
import { ValidateException } from "@/utils/errors";
import { jsonOk } from "@/utils/json";

type C = Context<{ Bindings: Env; Variables: AppVariables }>;

function service(c: C) {
  return new CustomerServiceCatalogService(c.get("container"));
}

async function body(c: C): Promise<Record<string, unknown>> {
  const value: unknown = await c.req.json().catch(() => null);
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    throw new ValidateException("请求数据格式错误");
  }
  return value as Record<string, unknown>;
}

function positiveId(value: string | undefined, label = "ID"): number {
  const id = Number(value);
  if (!Number.isSafeInteger(id) || id <= 0) throw new ValidateException(`${label}错误`);
  return id;
}

export async function submitFeedback(c: C) {
  return jsonOk(c, await service(c).submitFeedback(c.get("uid"), await body(c)), "提交成功");
}

export async function feedbackInfo(c: C) {
  const config = new SystemConfigService(c.get("container"), c.env);
  return jsonOk(c, { feedback: await config.get("service_feedback") });
}

export async function adminFeedbackList(c: C) {
  return jsonOk(c, await service(c).feedbackList(c.req.query()));
}

export async function adminFeedbackDetail(c: C) {
  return jsonOk(c, await service(c).feedbackDetail(positiveId(c.req.param("id"))));
}

export async function adminFeedbackUpdate(c: C) {
  await service(c).updateFeedback(positiveId(c.req.param("id")), await body(c));
  return jsonOk(c, null, "修改成功");
}

export async function adminFeedbackDelete(c: C) {
  await service(c).deleteFeedback(positiveId(c.req.param("id")));
  return jsonOk(c, null, "删除成功");
}

/** The historic Admin page displays 15 rows by default. Do not clamp malformed
 * paging or accept selectors from unrelated service-account endpoints. */
export async function legacyFeedbackList(c: C) {
  const params = new URL(c.req.url).searchParams;
  for (const key of params.keys()) {
    if (!["page", "limit", "title", "status", "time"].includes(key)) throw new ValidateException("留言筛选字段无效");
  }
  for (const [key, max] of [["page", 10001], ["limit", 100]] as const) {
    const value = params.get(key);
    if (value !== null && (!/^[1-9][0-9]{0,4}$/u.test(value) || Number(value) > max))
      throw new ValidateException("留言分页参数无效");
  }
  if (!["", "0", "1"].includes(params.get("status") ?? "")) throw new ValidateException("留言状态无效");
  return jsonOk(c, await service(c).feedbackList({ limit: "15", ...Object.fromEntries(params) }));
}

/** Both view and edit dialogs read the current row. Only the dedicated
 * management actions below may record a response or remove a message. */
export async function legacyFeedbackEdit(c: C) {
  if (new URL(c.req.url).search) throw new ValidateException("留言详情不接受筛选条件");
  return adminFeedbackDetail(c);
}

export async function legacyFeedbackUpdate(c: C) {
  const input = await legacyWriteBody(c.req.raw, 4096);
  if (Object.keys(input).some(key => key !== "make" && key !== "status")
    || (input.make !== undefined && (typeof input.make !== "string" || /[\p{Cc}\uD800-\uDFFF]/u.test(input.make)))
    || (input.status !== undefined && input.status !== 1)) throw new ValidateException("留言处理内容无效");
  await service(c).updateFeedback(positiveId(c.req.param("id")), input);
  return jsonOk(c, null, "修改成功");
}

export async function legacyFeedbackDelete(c: C) {
  if (c.req.raw.body !== null) throw new ValidateException("删除留言不接受正文");
  return adminFeedbackDelete(c);
}

export async function adminSpeechcraftList(c: C) {
  return jsonOk(c, await service(c).speechcraftList(0, c.req.query()));
}

export async function adminSpeechcraftCategories(c: C) {
  return jsonOk(c, await service(c).speechcraftCategories(0));
}

export async function adminSpeechcraftCategoryCreate(c: C) {
  return jsonOk(c, await service(c).saveSpeechcraftCategory(0, 0, await body(c)), "添加分类成功");
}

export async function adminSpeechcraftCategoryUpdate(c: C) {
  return jsonOk(
    c,
    await service(c).saveSpeechcraftCategory(0, positiveId(c.req.param("id")), await body(c)),
    "修改分类成功",
  );
}

export async function adminSpeechcraftCategoryDelete(c: C) {
  await service(c).deleteSpeechcraftCategory(0, positiveId(c.req.param("id")));
  return jsonOk(c, null, "删除分类成功");
}

export async function adminSpeechcraftDetail(c: C) {
  return jsonOk(c, await service(c).speechcraftDetail(0, positiveId(c.req.param("id"))));
}

export async function adminSpeechcraftCreate(c: C) {
  return jsonOk(c, await service(c).saveSpeechcraft(0, 0, await body(c)), "创建话术成功");
}

export async function adminSpeechcraftUpdate(c: C) {
  return jsonOk(
    c,
    await service(c).saveSpeechcraft(0, positiveId(c.req.param("id")), await body(c)),
    "修改成功",
  );
}

export async function adminSpeechcraftDelete(c: C) {
  await service(c).deleteSpeechcraft(0, positiveId(c.req.param("id")));
  return jsonOk(c, null, "删除成功");
}
