import { onRequest as api } from "./functions/api/[[path]].ts";
import { onRequest as kefu } from "./functions/kefuapi/[[path]].ts";
import { onRequest as offlineReturn } from "./functions/offline-payment-return.ts";

export default {
  fetch(request, env) {
    const { hostname, pathname } = new URL(request.url);
    if (hostname !== "shop.cinaseek.si") return new Response(null, { status: 404 });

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
