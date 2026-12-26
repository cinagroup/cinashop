// Each branded host has exactly one Pages production origin. Assets, Functions
// and WebSockets follow the same deployment, including a Pages rollback.
export const sites = new Map([
  ["m.shop.cinaseek.si", "cinashop-h5.pages.dev"],
  ["admin.shop.cinaseek.si", "cinashop-admin.pages.dev"],
  ["supplier.shop.cinaseek.si", "cinashop-supplier.pages.dev"],
  ["kefu.shop.cinaseek.si", "cinashop-kefu.pages.dev"],
  ["shop-h5.cinaseek.si", "cinashop-h5.pages.dev"],
  ["shop-admin.cinaseek.si", "cinashop-admin.pages.dev"],
  ["shop-supplier.cinaseek.si", "cinashop-supplier.pages.dev"],
  ["shop-kefu.cinaseek.si", "cinashop-kefu.pages.dev"],
]);

const deny = () => new Response(null, { status: 403, headers: { "Cache-Control": "no-store" } });

export default {
  async fetch(request) {
    const url = new URL(request.url);
    const read = request.method === "GET" || request.method === "HEAD";
    // The .ai zone caches the bare home page for an hour, even across releases.
    // Serve only its public SPA shell from the current Pages production alias.
    if (url.origin === "https://shop.cinaseek.ai" && url.pathname === "/") {
      if (!read) return new Response(null, { status: 405, headers: { Allow: "GET, HEAD" } });
      try {
        const home = await fetch("https://cinashop-pc.pages.dev/", { method: request.method, redirect: "manual" });
        if (home.status === 200) {
          const shell = new Response(home.body, home);
          shell.headers.set("Cache-Control", "no-cache, must-revalidate");
          return shell;
        }
      } catch {
        // If the production alias is unavailable, use the original Pages route.
      }
      return fetch(request);
    }
    const upstream = sites.get(url.host);
    // Never relay API requests here. Only the plaintext route reaches this
    // Worker; TLS goes directly to the existing API Worker.
    const apiRedirect = url.origin === "http://api.shop.cinaseek.si";
    if ((!upstream && !apiRedirect) || url.username || url.password) return new Response(null, { status: 404 });
    if (url.protocol !== "https:") {
      if (!read || url.protocol !== "http:") return deny();
      url.protocol = "https:";
      return Response.redirect(url.href, 308);
    }

    // Change only the host, even for paths beginning with two slashes.
    const target = new URL(url);
    target.hostname = upstream;
    const headers = new Headers(request.headers);
    headers.delete("Host");
    const site = headers.get("Sec-Fetch-Site");
    const api = /^\/(?:admin|supplier|kefu)?api(?:\/|$)/.test(url.pathname);
    const sensitive = api || !read || headers.has("Upgrade");
    if (sensitive && site && site !== "same-origin" && site !== "none") return deny();

    // The existing Pages handlers validate their own exact origin. Translate
    // only this site's metadata. Never promote a foreign request to same origin.
    if (headers.has("Origin")) {
      if (headers.get("Origin") !== url.origin) return deny();
      headers.set("Origin", target.origin);
    }
    if (headers.has("Referer")) {
      let referrer;
      try { referrer = new URL(headers.get("Referer")); } catch { return deny(); }
      if (referrer.origin === url.origin && !referrer.username && !referrer.password) {
        headers.set("Referer", target.origin + "/");
      } else if (sensitive) return deny();
      else headers.delete("Referer");
    }

    // Do not forward parent-domain cookies to Pages. CinaShop OAuth uses
    // host-only, Secure cookies, scoped to the issuing frontend.
    const cookies = (headers.get("Cookie") || "").split(";").map(s => s.trim())
      .filter(s => s.startsWith("__Host-cinashop-"));
    if (cookies.length) headers.set("Cookie", cookies.join("; "));
    else headers.delete("Cookie");

    const response = await fetch(target, {
      method: request.method, headers, body: request.body, redirect: "manual",
    });
    // Return the original response on upgrade so the socket stays attached.
    const location = response.headers.get("Location");
    if (response.status < 300 || response.status >= 400 || !location) return response;
    const next = new URL(location, target);
    if (next.origin !== target.origin) return response;
    next.hostname = url.hostname;
    const result = new Response(response.body, response);
    result.headers.set("Location", next.href);
    return result;
  },
};
