import { describe, expect, it } from "vitest";
import type { Container } from "@/lib/di";
import { systemMenus, systemRole } from "@/models/schema";
import {
  AdminPermissionService, canRetainOpaqueLegacyMenu, requiredAdminPermission,
} from "@/services/admin/AdminPermissionService";
import { AuthException } from "@/utils/errors";

const legacy = "/adminapi/agent/promoter/apply/list";
const modern = "/adminapi/promoter/apply/list";
const reads = ["GET", "HEAD"];
const others = ["POST", "PUT", "PATCH", "DELETE", "OPTIONS"];
const menuId = 1_900_029_001;
const actor = { id: 12, account: "fixture", realName: "fixture", divisionId: 0, level: 1, roles: "17" };

function permissions(rules: string, apiUrl = legacy, methods = "GET") {
  const menu = { id: menuId, pid: 0, type: 1, module: "", controller: "", action: "",
    authType: 2, apiUrl, methods, menuPath: "", uniqueAuth: "" };
  const db = { select: () => ({ from(table: unknown) {
    if (table === systemRole) return { where: async () => [{ id: 17, rules }] };
    if (table === systemMenus) return { where: async () => [menu] };
    throw Error("Unexpected permission query");
  } }) };
  return { menu, service: new AdminPermissionService({ db } as unknown as Container) };
}

describe("legacy promoter application list admission", () => {
  it("distinguishes list reads from confirmed GET reviews and DELETE operations", () => {
    for (const method of reads) {
      expect(requiredAdminPermission(method, legacy)).toBe("distribution.view");
      expect(requiredAdminPermission(method, modern)).toBe("distribution.view");
    }
    for (const method of others) expect(requiredAdminPermission(method, legacy)).toBeNull();
    for (const path of [
      "agent/promoter/apply/list", "/agent/promoter/apply/list", "/api/admin/agent/promoter/apply/list",
      legacy.toUpperCase(), legacy + "/", legacy + "/7", legacy + "?page=1", legacy + "#fragment",
      legacy.replace("/agent/", "//agent/"), legacy.replace("list", "%6cist"),
      "/adminapi/agent/promoter/apply/examine/1/2/0", "/adminapi/agent/promoter/apply/del/0",
    ]) for (const method of [...reads, ...others]) expect(requiredAdminPermission(method, path), path).toBeNull();
    for (const [verb, suffix] of [["GET", "examine/1/2/1"], ["DELETE", "del/1"]]) {
      for (const method of [...reads, ...others])
        expect(requiredAdminPermission(method, legacy.replace("list", suffix))).toBe(method === verb ? "distribution.manage" : null);
    }
    for (const method of ["GET", "POST"])
      expect(requiredAdminPermission(method, "/adminapi/promoter/apply/examine/1/2/1")).toBe("distribution.manage");
    expect(requiredAdminPermission("DELETE", "/adminapi/promoter/apply/del/1")).toBe("distribution.manage");
  });

  it("uses the current distribution roles for non-root admission without granting review access", async () => {
    for (const method of reads) {
      for (const rule of ["distribution.view", "distribution.manage"])
        await expect(permissions(rule).service.assertAuthorized(actor, method, legacy)).resolves.toBeUndefined();
      for (const rule of ["", "commission.view", "agent_agreement.manage", "division.manage"])
        await expect(permissions(rule).service.assertAuthorized(actor, method, legacy)).rejects.toThrow(AuthException);
    }
    const { service } = permissions("distribution.view");
    await expect(service.assertAuthorized(actor, "GET", "/adminapi/promoter/apply/examine/1/2/1")).rejects.toThrow(AuthException);
    await expect(service.assertAuthorized(actor, "DELETE", "/adminapi/promoter/apply/del/1")).rejects.toThrow(AuthException);
    await expect(service.assertAuthorized(actor, "GET", "/adminapi/agent/promoter/apply/examine/1/2/1")).rejects.toThrow(AuthException);
    await expect(service.assertAuthorized(actor, "DELETE", "/adminapi/agent/promoter/apply/del/1")).rejects.toThrow(AuthException);
  });

  it("keeps old numeric API rules opaque in both single and batch resolution", async () => {
    const rule = String(menuId);
    for (const url of [legacy, "agent/promoter/apply/list", "/api/admin/agent/promoter/apply/list",
      legacy.replace("list", "examine/<id>/<uid>/<status>"), legacy.replace("list", "examine/1/2/1"),
      legacy.replace("list", "del/<id>"), legacy.replace("list", "del/1")]) {
      for (const methods of [...reads, "GET|HEAD", "GET,POST", "DELETE"]) {
        const { service, menu } = permissions(rule, url, methods);
        expect(canRetainOpaqueLegacyMenu(menu)).toBe(true);
        expect(await service.resolveRulePermissionKeys(rule)).toEqual([]);
        expect(await service.resolveManyRulePermissionKeys([rule])).toEqual([[]]);
        await expect(service.assertAuthorized(actor, "GET", legacy)).rejects.toThrow(AuthException);
        await expect(service.assertAuthorized(actor, "GET", legacy.replace("list", "examine/1/2/1"))).rejects.toThrow(AuthException);
        await expect(service.assertAuthorized(actor, "DELETE", legacy.replace("list", "del/1"))).rejects.toThrow(AuthException);
      }
    }
    const { service, menu } = permissions(rule, modern);
    expect(canRetainOpaqueLegacyMenu(menu)).toBe(false);
    expect(await service.resolveRulePermissionKeys(rule)).toEqual(["distribution.view"]);
  });
});
