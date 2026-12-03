import { drizzle } from "drizzle-orm/pg-proxy";
import { Hono } from "hono";
import { describe, expect, it } from "vitest";
import { moments, templates, welcomes } from "../src/controllers/api/v1/AdminEnterpriseWechatController";
import type { AppVariables, Env } from "../src/env";
import type { Container } from "../src/lib/di";
import { requiredAdminPermission } from "../src/services/admin/AdminPermissionService";

function catalog(page: unknown[][], count: number) {
  const queries: { statement: string; params: unknown[] }[] = [];
  const db = drizzle(async (statement, params) => {
    queries.push({ statement, params });
    return { rows: statement.startsWith("select count(*) from") ? [[count]] : page };
  });
  const app = new Hono<{ Bindings: Env; Variables: AppVariables }>();
  app.use("*", async (c, next) => {
    c.set("container", { db } as unknown as Container);
    await next();
  });
  app.get("/adminapi/work/welcome", welcomes);
  app.get("/adminapi/work/moment", moments);
  app.get("/adminapi/work/group_template", templates);
  app.onError((error, c) => c.json({ message: error.message }, 400));
  return { app, queries };
}

describe("Enterprise WeChat imported history", () => {
  it("orders Welcome previews by priority then creation time before paginating", async () => {
    const { app, queries } = catalog([[11, 1, " Hello\nteam ", '[{"private":"asset"}]', 5, 300, 310, null]], 8);
    const response = await app.request("/adminapi/work/welcome?page=2&limit=3");
    expect(await response.json()).toEqual({ status: 200, msg: "ok", data: {
      list: [{ id: 11, type: 1, content_preview: "Hello team", attachment_count: 1, sort: 5,
        create_time: 300, update_time: 310 }],
      count: 8, catalog_authority: "postgresql_imported_history",
      remote_write_authority: "not_migrated_requires_idempotent_outbox", pii_display: "masked",
    } });
    expect(queries).toHaveLength(2);
    expect(queries.every(q => q.statement.includes('where "work_welcome"."delete_time" is null'))).toBe(true);
    expect(queries[0].statement).toContain('order by "work_welcome"."sort" desc, "work_welcome"."create_time" desc, "work_welcome"."id" desc limit $1 offset $2');
    expect(queries[0].params).toEqual([3, 3]);
  });

  it("counts every matching Moment result in its sent or unsent bucket on the filtered page", async () => {
    const { app, queries } = catalog([[7, "Sale", 1, '["private-id"]', 0, null, "Launch", 1, 200,
      "private-job", null, "private-moment", null, 100, 110, "4", "2"]], 5);
    const response = await app.request("/adminapi/work/moment?name=Sale&page=2&limit=2");
    expect(await response.json()).toEqual({ status: 200, msg: "ok", data: {
      list: [{ id: 7, name: "Sale", type: 1, assigned_member_count: 1, user_count: 4, unuser_count: 2,
        client_type: 0, content_preview: "Launch", send_type: 1, send_time: 200, remote_job_state: "recorded",
        remote_moment_state: "recorded", has_invalid_recipients: false, create_time: 100 }],
      count: 5, catalog_authority: "postgresql_imported_history",
      remote_write_authority: "not_migrated_requires_idempotent_outbox", pii_display: "masked",
    } });
    expect(queries).toHaveLength(2);
    const page = queries[0].statement;
    expect(page).toContain('limit $2 offset $3) "moment_page" cross join lateral');
    expect(page).toContain('count(*) FILTER (WHERE "status" <> 0) as "sent"');
    expect(page).toContain('count(*) FILTER (WHERE "status" = 0) as "unsent"');
    expect(page).toContain('where "work_moment_send_result"."moment_id" = "moment_page"."moment_id"');
    expect(page).toContain('order by "moment_page"."create_time" desc, "moment_page"."id" desc');
    expect(queries[0].params).toEqual(["%Sale%", 2, 2]);
    expect(queries[1].statement).toBe('select count(*) from "work_moment" where "work_moment"."name" ilike $1');
    expect(queries[1].params).toEqual(["%Sale%"]);
  });

  it("filters imported group send templates by exact type and customer scope, including zero", async () => {
    const { app, queries } = catalog([[7, 0, "Sale", '["private-id"]', 0, "", null, null, 0, 200, 1,
      "Launch", null, "", 100, 120]], 5);
    expect(requiredAdminPermission("GET", "/adminapi/work/group_template")).toBe("enterprise_wechat.view");
    const response = await app.request("/adminapi/work/group_template?type=0&client_type=0&name=Sale&page=2&limit=2");
    expect(await response.json()).toEqual({ status: 200, msg: "ok", data: {
      list: [{ id: 7, type: 0, name: "Sale", assigned_member_count: 1, client_type: 0,
        where_time: "", template_type: 0, send_time: 200, send_type: 1, content_preview: "Launch",
        has_failure_detail: false, fail_message: "", create_time: 100 }],
      count: 5, catalog_authority: "postgresql_imported_history",
      remote_write_authority: "not_migrated_requires_idempotent_outbox", pii_display: "masked",
    } });
    expect(queries).toHaveLength(2);
    const where = '("work_group_template"."type" = $1 and "work_group_template"."client_type" = $2 and "work_group_template"."name" ilike $3)';
    expect(queries[0].statement).toContain('where ' + where + ' order by "work_group_template"."create_time" desc, "work_group_template"."id" desc limit $4 offset $5');
    expect(queries[0].params).toEqual([0, 0, "%Sale%", 2, 2]);
    expect(queries[1]).toEqual({ statement: 'select count(*) from "work_group_template" where ' + where,
      params: [0, 0, "%Sale%"] });
  });

  it("keeps blank customer scope optional and validates malformed inputs before reading", async () => {
    const { app, queries } = catalog([], 3);
    const filtered = await app.request("/adminapi/work/group_template?type=1&client_type=");
    expect(await filtered.json()).toMatchObject({ status: 200, data: { list: [], count: 3 } });
    expect(queries[1]).toEqual({ statement: 'select count(*) from "work_group_template" where "work_group_template"."type" = $1', params: [1] });
    for (const bad of ["bad", "-1", "1.5", "256"]) {
      const result = await app.request("/adminapi/work/group_template?client_type=" + bad);
      expect(result.status).toBe(400);
      expect(await result.json()).toEqual({ message: "客户范围格式错误" });
    }
    expect(queries).toHaveLength(2);
  });

  it("retains the Moment total for a page beyond the last result", async () => {
    const { app } = catalog([], 3);
    const response = await app.request("/adminapi/work/moment?page=3&limit=2");
    expect(await response.json()).toMatchObject({ status: 200, data: { list: [], count: 3 } });
  });
});
