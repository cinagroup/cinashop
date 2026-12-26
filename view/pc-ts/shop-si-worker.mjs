import { onRequest as api } from "./functions/api/[[path]].ts";
import { onRequest as kefu } from "./functions/kefuapi/[[path]].ts";
import { onRequest as offlineReturn } from "./functions/offline-payment-return.ts";

export default {
  fetch(request, env) {
    const url = new URL(request.url);
    if (url.host !== "shop.cinaseek.si") return new Response(null, { status: 404 });
    if (url.protocol !== "https:") {
      if (url.protocol !== "http:" || !["GET", "HEAD"].includes(request.method)) {
        return new Response(null, { status: 403, headers: { "Cache-Control": "no-store" } });
      }
      url.protocol = "https:";
      return Response.redirect(url.href, 308);
    }

    const { pathname } = url;
    const context = { request, env };
    if (pathname === "/api" || pathname.startsWith("/api/")) return api(context);
    if (pathname === "/kefuapi" || pathname.startsWith("/kefuapi/")) return kefu(context);
    if (pathname === "/offline-payment-return") return offlineReturn(context);
    if (request.method !== "GET" && request.method !== "HEAD") {
      return new Response(null, { status: 405, headers: { Allow: "GET, HEAD" } });
    }
    return env.ASSETS.fetch(request);
  },
};
