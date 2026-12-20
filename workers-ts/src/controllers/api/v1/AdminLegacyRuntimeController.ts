import type { Context } from "hono";
import type { AppVariables, Env } from "@/env";
import { LegacyRuntimeCatalogService } from "@/services/system/LegacyRuntimeCatalogService";
import { adminReadSnapshot } from "@/services/admin/AdminReadSnapshot";
import { loadAdminAuthorityReadActor } from "@/services/admin/AdminAuthorityWriteService";
import { assertAdminLegacyProductReadDeadline } from "@/services/admin/AdminLegacyProductReadAuthority";
import { ApiErrorCode, AuthException, ValidateException } from "@/utils/errors";
import { jsonOk } from "@/utils/json";

type C = Context<{ Bindings: Env; Variables: AppVariables }>;

function service(c: C) {
  return new LegacyRuntimeCatalogService(c.get("container"));
}

export async function timerTasks(c: C) {
  return jsonOk(c, service(c).taskNames());
}

export async function timerList(c: C) {
  return jsonOk(c, await service(c).timerList(c.req.query()));
}

export async function timerDetail(c: C) {
  return jsonOk(c, await service(c).timerDetail(c.req.param("id") ?? ""));
}

async function readQueue(c: C, detail: boolean) {
  c.header("Cache-Control", "private, no-store");
  const request = c.req.raw, url = new URL(request.url);
  const invalid = () => new ValidateException("批处理历史查询参数无效");
  const actor = { id: c.get("adminId") ?? 0, authVersion: c.get("socketAuthVersion") ?? "", expiresAt: c.get("socketTokenExp") ?? 0 };
  if (!actor.id || actor.id !== c.get("socketAuthId") || actor.id !== c.get("adminInfo")?.id) throw new AuthException("请重新登录");
  const id = c.req.param("id") ?? "", type = c.req.param("type") ?? "";
  const path = detail ? "/queue/delivery/log/" + id + "/" + type : "/queue/index";
  if (!["/adminapi", "/api/admin"].some(prefix => url.pathname === prefix + path)
    || (detail && (!/^[1-9]\d{0,9}$/u.test(id) || !/^[3-6]$/u.test(type)))
    || request.body || (request.headers.get("content-length") ?? "0") !== "0" ||
    ["x-admin-id","x-store-id","x-user-id","x-supplier-id","x-merchant-id","x-tenant-id","transfer-encoding",
      "x-original-method","x-http-method","x-http-method-override","x-method-override"].some(k => request.headers.has(k))) throw invalid();
  const allowed = new Set(detail ? ["page","limit","status"] : ["page","limit","status","type"]);
  for (const [name, value] of url.searchParams) {
    if (!allowed.delete(name) || !/^(?:0|[1-9]\d{0,9})$/u.test(value)) throw invalid();
  }
  const assignments = c.env.ADMIN_FULFILLMENT_ASSIGNMENT_RUNTIME !== undefined ||
    c.env.MANAGER_FULFILLMENT_ASSIGNMENT_RUNTIME !== undefined;
  const result = await adminReadSnapshot(c.get("container"), async container => {
    const live = await loadAdminAuthorityReadActor(container.db, actor, "legacy_runtime.view");
    if (live.divisionId !== 0) throw new AuthException("无权查看平台任务", ApiErrorCode.ERR_AUTH);
    const catalog = new LegacyRuntimeCatalogService(container);
    const rows = detail ? await catalog.queueDeliveryLog(id, type, c.req.query(), assignments) : await catalog.queueHistory(c.req.query());
    await assertAdminLegacyProductReadDeadline(container.db, actor);
    return rows;
  });
  return jsonOk(c, result);
}

export const queueList = (c: C) => readQueue(c, false);
export const queueDeliveryLog = (c: C) => readQueue(c, true);
