import { createPresentationPlugin, shopColors } from "../common/presentation/plugin.mjs";
import { defineConfig } from "vite";
import vue from "@vitejs/plugin-vue";
import { fileURLToPath, URL } from "node:url";

const apiProxyTarget = process.env.CINASHOP_API_PROXY_TARGET
  ?? "https://cinashop-api.cinagroup.workers.dev";

export default defineConfig({
  css: { postcss: { plugins: [shopColors()] } },
  plugins: [createPresentationPlugin(__dirname), vue()],
  resolve: {
    dedupe: ["vue"],
    alias: {
      "@": fileURLToPath(new URL("./src", import.meta.url)),
    },
  },
  server: {
    port: 5181,
    proxy: {
      "/api/get_script": { target: apiProxyTarget, changeOrigin: true },
      "/api/assets/": { target: apiProxyTarget, changeOrigin: true },
      "/supplierapi": {
        target: apiProxyTarget,
        changeOrigin: true,
      },
    },
  },
});
