import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import worker, { sites } from "./frontends.mjs";

const admin = "https://admin.shop.cinaseek.si";
const kefu = "https://kefu.shop.cinaseek.si";

test("the exact .ai root serves only the public Pages shell, with no credentials or query", async t => {
  const base = "https://shop.cinaseek.ai";
  const upstream = t.mock.method(globalThis, "fetch", async (url, init) => {
    assert.equal(url, "https://cinashop-pc.pages.dev/");
    assert.deepEqual(init, { method: "GET", redirect: "manual" });
    return new Response("shop", { headers: { "Cache-Control": "max-age=3600" } });
  });
  const page = await worker.fetch(new Request(base + "/?from=link", { headers: { Cookie: "other=1" } }));
  assert.equal(await page.text(), "shop");
  assert.match(page.headers.get("Cache-Control"), /no-cache/);
  assert.equal((await worker.fetch(new Request(base + "/api/site_config"))).status, 404);
  assert.equal((await worker.fetch(new Request(base, { method: "POST" }))).status, 405);
  assert.equal(upstream.mock.callCount(), 1);
});

test("an unavailable PC alias falls back to the existing Pages custom domain", async t => {
  const request = new Request("https://shop.cinaseek.ai/");
  let attempts = 0;
  t.mock.method(globalThis, "fetch", async target => {
    if (target === request) return new Response("original");
    if (++attempts === 1) throw new Error("unavailable");
    return new Response(null, { status: 503 });
  });
  assert.equal(await (await worker.fetch(request)).text(), "original");
  assert.equal(await (await worker.fetch(request)).text(), "original");
});

test("new and legacy hosts route only to their respective production Pages projects", async t => {
  const config = readFileSync(new URL("./wrangler.toml", import.meta.url), "utf8");
  const domains = Array.from(config.matchAll(/pattern = "([^"]+)", custom_domain = true/g), m => m[1]);
  assert.deepEqual(domains.sort(), [...sites.keys()].sort());
  const upstream = t.mock.method(globalThis, "fetch", async () => new Response("ok"));
  for (const name of ["h5", "admin", "supplier", "kefu"]) {
    const path = "//other.invalid/path?test=one%20two";
    for (const host of [`${name === "h5" ? "m" : name}.shop.cinaseek.si`, `shop-${name}.cinaseek.si`]) {
      await worker.fetch(new Request("https://" + host + path));
      assert.equal(upstream.mock.calls.at(-1).arguments[0].href, "https://cinashop-" + name + ".pages.dev" + path);
      const http = await worker.fetch(new Request("http://" + host + "/login?from=test"));
      assert.equal(http.status, 308);
      assert.equal(http.headers.get("Location"), "https://" + host + "/login?from=test");
    }
  }
  assert.equal((await worker.fetch(new Request("https://shop.cinaseek.si/"))).status, 404);
  assert.equal((await worker.fetch(new Request(admin + ":8443/"))).status, 404);
  assert.equal(upstream.mock.callCount(), 8);
});

test("only plaintext API reads redirect, and TLS stays on the API Worker", async t => {
  const upstream = t.mock.method(globalThis, "fetch", async () => new Response("unexpected"));
  const url = "http://api.shop.cinaseek.si/health?check=1";
  const tls = url.replace("http:", "https:");
  const response = await worker.fetch(new Request(url));
  assert.equal(response.status, 308);
  assert.equal(response.headers.get("location"), tls);
  assert.equal((await worker.fetch(new Request(url, { method: "POST" }))).status, 403);
  assert.equal((await worker.fetch(new Request(tls))).status, 404);
  assert.equal(upstream.mock.callCount(), 0);
});

test("cross-site API, socket and write requests never reach Pages", async t => {
  const upstream = t.mock.method(globalThis, "fetch", async () => new Response("unexpected"));
  for (const headers of [{ Origin: "null" }, { Origin: kefu }, { Origin: "https://shop-admin.cinaseek.si" }, { Referer: kefu + "/" },
    { Origin: "https://cinashop-admin.pages.dev" }, { "Sec-Fetch-Site": "same-site" }]) {
    for (const method of ["POST", "GET"]) {
      const response = await worker.fetch(new Request(admin + "/adminapi/config/list", { method, headers }));
      assert.equal(response.status, 403);
    }
  }
  assert.equal((await worker.fetch(new Request(kefu + "/socket", {
    headers: { Upgrade: "websocket", Origin: admin },
  }))).status, 403);
  assert.equal(upstream.mock.callCount(), 0);
});

test("same-origin login preserves the stream and strips unrelated cookies and private referrer data", async t => {
  t.mock.method(globalThis, "fetch", async (target, init) => {
    assert.equal(target.href, "https://cinashop-kefu.pages.dev/kefuapi/login");
    assert.equal(init.method, "POST");
    assert.equal(await new Response(init.body).text(), "test");
    assert.equal(init.redirect, "manual");
    assert.equal(init.headers.get("Origin"), target.origin);
    assert.equal(init.headers.get("Referer"), target.origin + "/");
    assert.equal(init.headers.get("Cookie"), "__Host-cinashop-kefu-oauth-test=one");
    return Response.redirect(target.origin + "/workbench?a=b", 303);
  });
  const res = await worker.fetch(new Request(kefu + "/kefuapi/login", {
    method: "POST", body: "test", headers: {
      Origin: kefu, Referer: kefu + "/login?private=1", "Sec-Fetch-Site": "same-origin",
      Cookie: "other=two; __Host-cinashop-kefu-oauth-test=one",
    },
  }));
  assert.equal(res.status, 303);
  assert.equal(res.headers.get("Location"), kefu + "/workbench?a=b");
});

test("WebSocket upgrades return the original response object", async t => {
  const socket = { status: 101, headers: new Headers(), webSocket: {} };
  t.mock.method(globalThis, "fetch", async (_, init) => {
    assert.equal(init.headers.get("Upgrade"), "websocket");
    assert.equal(init.headers.get("Origin"), "https://cinashop-kefu.pages.dev");
    return socket;
  });
  assert.equal(await worker.fetch(new Request(kefu + "/kefuapi/socket", {
    headers: { Upgrade: "websocket", Origin: kefu },
  })), socket);
});
