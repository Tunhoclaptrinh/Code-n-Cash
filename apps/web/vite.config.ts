/// <reference types="vitest/config" />
import { defineConfig, loadEnv } from "vite";
import react from "@vitejs/plugin-react";
import { readFileSync } from "node:fs";
import { fileURLToPath, URL } from "node:url";

const workspaceRoot = fileURLToPath(new URL("../../", import.meta.url));
const { version } = JSON.parse(
  readFileSync(new URL("./package.json", import.meta.url), "utf8"),
) as { version: string };

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, workspaceRoot, [
    "VITE_",
    "API_PORT",
    "SIGNER_PORT",
    "PORT",
  ]);
  const apiTarget =
    process.env.VITE_API_PROXY ??
    env.VITE_API_PROXY ??
    `http://127.0.0.1:${process.env.PORT ?? env.PORT ?? process.env.API_PORT ?? env.API_PORT ?? 3000}`;
  const signerTarget =
    process.env.VITE_SIGNER_PROXY ??
    env.VITE_SIGNER_PROXY ??
    `http://127.0.0.1:${process.env.SIGNER_PORT ?? env.SIGNER_PORT ?? 3200}`;
  const proxy = {
    "/api": { target: apiTarget, changeOrigin: true },
    "/signer-api": {
      target: signerTarget,
      rewrite: (path: string) => path.replace(/^\/signer-api/, ""),
      changeOrigin: true,
    },
  };
  return {
    envDir: workspaceRoot,
    plugins: [react()],
    define: { __APP_VERSION__: JSON.stringify(version) },
    resolve: {
      // Share singleton contexts across workspace packages and their pnpm peer variants.
      dedupe: [
        "react",
        "react-dom",
        "i18next",
        "react-i18next",
        "@tanstack/react-query",
      ],
      alias: { "@": fileURLToPath(new URL("./src", import.meta.url)) },
    },
    test: {
      // Component and hook tests run in a browser-like DOM; pure helpers need none.
      environment: "jsdom",
      include: ["src/**/*.test.{ts,tsx}"],
      setupFiles: ["src/test/setup.ts"],
    },
    server: {
      port: 5173,
      proxy,
      allowedHosts: true,
    },
    preview: {
      port: 4173,
      proxy,
      allowedHosts: true,
    },
    build: {
      // Ant Design is one shared, long-cached chunk (~365 kB gzip); everything else stays well below.
      chunkSizeWarningLimit: 1300,
      rolldownOptions: {
        output: {
          // Long-lived vendor chunks cache across releases; feature pages stay lazy per route.
          codeSplitting: {
            groups: [
              {
                name: "vendor-react",
                test: /node_modules[\\/](react|react-dom|react-router|react-router-dom|scheduler)[\\/]/,
                priority: 30,
              },
              {
                name: "vendor-antd",
                test: /node_modules[\\/](antd|@ant-design|@rc-component|rc-[^\\/]+|@emotion|dayjs)[\\/]/,
                priority: 20,
              },
              {
                name: "vendor",
                test: /node_modules[\\/]/,
                priority: 10,
              },
            ],
          },
        },
      },
    },
  };
});
