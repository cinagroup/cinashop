import { createPresentationPlugin, shopColors } from "../common/presentation/plugin.mjs";
import { defineConfig, type Connect } from "vite";
import vue from "@vitejs/plugin-vue";
import { fileURLToPath, URL } from "node:url";

const apiProxyTarget = process.env.CINASHOP_API_PROXY_TARGET
  ?? "https://cinashop-api.cinagroup.workers.dev";

// Serve the Pages directory index before the Vue history fallback.
const haineiIndex: Connect.NextHandleFunction = (req, res, next) => {
  const url = req.url ?? "";
  if (/^\/hainei(?:\?|$)/.test(url)) {
    res.writeHead(302, { Location: url.replace("/hainei", "/hainei/") });
    return res.end();
  }
  req.url = url.replace(/^\/hainei\/(?=\?|$)/, "/hainei/index.html");
  next();
};

export default defineConfig({
  css: { postcss: { plugins: [shopColors()] } },
  plugins: [createPresentationPlugin(__dirname), vue(), {
    name: "hainei-directory-index",
    configureServer(server) {
      server.middlewares.use(haineiIndex);
      server.middlewares.use((req, _res, next) => {
        if (req.url === "/catalog-account.js") req.url = "/src/catalogAccount.ts";
        next();
      });
    },
    configurePreviewServer(server) { server.middlewares.use(haineiIndex); },
  }],
  resolve: {
    dedupe: ["vue"],
    alias: {
      "@": fileURLToPath(new URL("./src", import.meta.url)),
    },
  },
  server: {
    port: 5173,
    // 本地开发代理到 Workers (部署后走同源 /api)
    proxy: {
      "/api": {
        target: apiProxyTarget,
        changeOrigin: true,
        ws: true,
      },
      "/adminapi": {
        target: apiProxyTarget,
        changeOrigin: true,
      },
      "/kefuapi": {
        target: apiProxyTarget,
        changeOrigin: true,
        ws: true,
      },
    },
  },
  build: {
    outDir: "dist",
    rollupOptions: {
      input: { index: "index.html", catalogAccount: "src/catalogAccount.ts" },
      output: {
        entryFileNames: chunk => chunk.name === "catalogAccount" ? "catalog-account.js" : "assets/[name]-[hash].js",
      },
    },
    sourcemap: false,
    chunkSizeWarningLimit: 2000,
  },
});
