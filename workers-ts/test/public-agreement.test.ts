import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { Hono } from "hono";
import { readFileSync } from "node:fs";
import { eq } from "drizzle-orm";
import type { Container } from "../src/lib/di";
import type { AppVariables, Env } from "../src/env";
import { agreement, legacyCache } from "../src/models/schema";
import { getAgreement } from "../src/controllers/api/v1/PublicController";
import { readAgreementByType, readVisibleAgreement } from "../src/services/user/PublicAgreementService";
import { financePostgres } from "./helpers/financePostgres";

const createContainer = vi.hoisted(() => vi.fn());
vi.mock("@/lib/di", async original => ({
  ...await original<typeof import("@/lib/di")>(),
  createContainer,
}));

describe("public PHP agreement contract", () => {
  let fixture: Awaited<ReturnType<typeof financePostgres>>;
  let container: Container;

  beforeAll(async () => {
    fixture = await financePostgres([agreement, legacyCache]);
    container = { db: fixture.db } as Container;
    createContainer.mockReturnValue(container);
    await fixture.db.insert(legacyCache).values([
      { key: "user", result: JSON.stringify("用户协议") },
      { key: "privacy", result: JSON.stringify("隐私政策") },
    ]);
    await fixture.db.insert(agreement).values([
      { id: 1, type: 1, title: "会员服务协议", content: "<p>会员说明</p>", sort: 5, status: 1, addTime: 1700000000 },
      { id: 2, type: 2, title: "推广协议", content: "<p>推广说明</p>", sort: 2, status: 1, addTime: 1700000001 },
    ]);
  });
  afterAll(async () => { await fixture?.close(); });

  it("routes the public path to the agreement table rather than user_agreement cache", () => {
    const routes = readFileSync("src/routes/v1/index.ts", "utf8");
    expect(routes).toContain('v1Routes.get("/agreement/:type", PublicController.getAgreement)');
    expect(routes).toContain('v1Routes.get("/user_agreement/:type", PublicController.getUserAgreement)');
  });

  it("dispatches both omitted types as type 1 without conflating cache and table responses", async () => {
    const { createApp } = await import("@/app");
    const app = createApp();
    const get = async (path: string) => {
      const response = await app.request("/api/" + path, {}, {} as Env);
      expect(response.status, path).toBe(200);
      return response.json();
    };
    expect(await get("agreement")).toEqual(await get("agreement/1"));
    expect(await get("agreement")).toMatchObject({
      status: 200, data: { member_explain: { type: 1, title: "会员服务协议" } },
    });
    expect(await get("user_agreement")).toEqual(await get("user_agreement/1"));
    expect(await get("user_agreement")).toMatchObject({ status: 200, data: { content: "用户协议", type: "1" } });
    expect(await get("user_agreement/2")).toMatchObject({ status: 200, data: { content: "隐私政策", type: "2" } });
    expect(await get("agreement/01")).toMatchObject({ status: 400, data: null });
  }, 30000);

  it("returns exact-type rows with PHP field names and envelope", async () => {
    const app = new Hono<{ Bindings: Env; Variables: AppVariables }>();
    app.use("*", async (c, next) => { c.set("container", container); await next(); });
    app.get("/api/agreement/:type", getAgreement);
    for (const [type, title] of [["1", "会员服务协议"], ["2", "推广协议"]]) {
      const response = await app.request(`http://localhost/api/agreement/${type}`);
      expect(response.status).toBe(200);
      const body = await response.json() as Record<string, unknown>;
      expect(body.status).toBe(200);
      const data = body.data as Record<string, unknown>;
      expect(Object.keys(data)).toEqual(["member_explain"]);
      const record = data.member_explain as Record<string, unknown>;
      expect(record).toMatchObject({ type: Number(type), title, status: 1 });
      expect(Object.keys(record)).toEqual(["id", "type", "title", "content", "sort", "status", "add_time"]);
      expect(record.content).not.toBe("用户协议");
    }
  });

  it("returns disabled public records while the membership home hides them", async () => {
    // The unrelated agent row stays visible: a disabled member row cannot fall back to it.
    await fixture.db.update(agreement).set({ status: 0 }).where(eq(agreement.type, 1));
    expect(await readAgreementByType(container, 1)).toMatchObject({ type: 1, status: 0 });
    expect(await readVisibleAgreement(container, 1)).toEqual([]);
    expect((await readVisibleAgreement(container, 2))).toMatchObject({ type: 2, status: 1 });

    const app = new Hono<{ Bindings: Env; Variables: AppVariables }>();
    app.use("*", async (c, next) => { c.set("container", container); await next(); });
    app.get("/api/agreement/:type", getAgreement);
    const disabled = await (await app.request("http://localhost/api/agreement/1")).json() as Record<string, unknown>;
    expect(disabled.data).toMatchObject({ member_explain: { type: 1, status: 0 } });
    const agent = await (await app.request("http://localhost/api/agreement/2")).json() as Record<string, unknown>;
    expect(agent.data).toMatchObject({ member_explain: { type: 2, status: 1 } });
  });

  it("fails closed on unsupported or ambiguous types", async () => {
    const app = new Hono<{ Bindings: Env; Variables: AppVariables }>();
    app.use("*", async (c, next) => { c.set("container", container); await next(); });
    app.get("/api/agreement/:type", getAgreement);
    for (const type of ["0", "3", "01", "payVip", "user"]) {
      const response = await (await app.request(`http://localhost/api/agreement/${type}`)).json() as Record<string, unknown>;
      expect(response.status).toBe(400);
      expect(response.data).toBeNull();
    }
  });
});
