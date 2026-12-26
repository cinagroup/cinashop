// Run with the repository's tsx loader so the real Pages handlers are exercised.
import assert from "node:assert/strict";
import test from "node:test";
import worker from "../shop-si-worker.mjs";

const host = "https://shop.cinaseek.si";
const env = { ASSETS: { fetch: () => new Response("storefront") } };

test("upgrade HTTP navigation without forwarding insecure writes", async () => {
  const path = "/hainei/?group=42";
  const http = "http://shop.cinaseek.si";
  for (const method of ["GET", "HEAD"]) {
    const redirect = await worker.fetch(new Request(http + path, { method }), env);
    assert.equal(redirect.status, 308);
    assert.equal(redirect.headers.get("Location"), host + path);
  }
  const post = await worker.fetch(new Request(http + "/api/login", { method: "POST" }), env);
  assert.equal(post.status, 403);
  assert.equal(post.headers.has("Location"), false);
  assert.equal((await worker.fetch(new Request(host + ":8090/"), env)).status, 404);
});

test("serves only the .si storefront and keeps special endpoints out of SPA fallback", async () => {
  const request = (path, method) => worker.fetch(new Request(host + path, { method }), env);
  assert.equal((await worker.fetch(new Request("https://shop.cinaseek.ai/"), env)).status, 404);
  assert.equal(await (await request("/user/orders")).text(), "storefront");
  assert.equal((await request("/api-other", "POST")).status, 405);
  assert.equal((await request("/offline-payment-return")).status, 400);
  const result = await request("/offline-payment-return?orderId=xx123456789012345678901234567890&success=1");
  assert.equal(result.status, 303);
  assert.equal(result.headers.get("location"), "/user/offline-result?orderId=xx123456789012345678901234567890");
});

test("keeps API paths, origin, status and body intact", async t => {
  const upstream = t.mock.method(globalThis, "fetch", async () => new Response("denied", { status: 403 }));
  for (const path of ["/api", "/api/account?a=b", "/kefuapi", "/kefuapi/help"]) {
    const result = await worker.fetch(new Request(host + path, {
      method: "POST", headers: { Origin: host }, body: "synthetic",
    }), env);
    assert.equal(result.status, 403);
    assert.equal(await result.text(), "denied");
    const [url, init] = upstream.mock.calls.at(-1).arguments;
    assert.equal(url, "https://cinashop-api.cinagroup.workers.dev" + path);
    assert.equal(init.method, "POST");
    assert.equal(init.headers.get("origin"), host);
    assert.equal(new TextDecoder().decode(init.body), "synthetic");
  }
});
