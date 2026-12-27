/// <reference types="vitest" />
import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { sentryVitePlugin } from "@sentry/vite-plugin";
import { randomBytes } from "node:crypto";
import { cpSync, existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { extname, join, normalize, relative, resolve } from "path";
import { defineConfig, type Plugin } from "vite";

const landingDir = resolve(__dirname, "../landing");
const LANDING_TYPES: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".webp": "image/webp",
  ".json": "application/json",
  ".woff2": "font/woff2",
};

// In dev the SPA fallback would swallow /landing/ and bounce through the router;
// in build we bundle ../landing into dist/landing for production static hosts (Cloudflare Pages, Caddy).
function landingPlugin(): Plugin {
  return {
    name: "emtiaz-landing",
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        const url = req.url?.split("?")[0] ?? "";
        if (url !== "/landing" && !url.startsWith("/landing/")) return next();
        if (url === "/landing") {
          res.writeHead(308, { Location: "/landing/" });
          res.end();
          return;
        }
        let rel = decodeURIComponent(url.slice("/landing".length));
        if (rel.endsWith("/")) rel += "index.html";
        const file = normalize(join(landingDir, rel));
        if (relative(landingDir, file).startsWith("..") || !existsSync(file) || statSync(file).isDirectory()) {
          return next();
        }
        res.setHeader("Content-Type", LANDING_TYPES[extname(file).toLowerCase()] ?? "application/octet-stream");
        res.end(readFileSync(file));
      });
    },
    closeBundle() {
      const outDir = resolve(__dirname, "dist/landing");
      if (existsSync(landingDir)) {
        cpSync(landingDir, outDir, { recursive: true });
      }
      const distIndex = resolve(__dirname, "dist/index.html");
      const dist200 = resolve(__dirname, "dist/200.html");
      if (existsSync(distIndex)) {
        cpSync(distIndex, dist200);
      }
    },
  };
}

const sentryAuthToken = process.env.SENTRY_AUTH_TOKEN;

function computeBuildId(command: "build" | "serve"): string {
  if (command === "serve") return "dev";
  const prefix = (
    process.env.VITE_APP_VERSION ||
    process.env.CF_PAGES_COMMIT_SHA ||
    process.env.GITHUB_SHA ||
    "build"
  ).slice(0, 12);
  const ts = Date.now().toString(36);
  const rand = randomBytes(3).toString("hex");
  return `${prefix}-${ts}-${rand}`;
}

function versionManifestPlugin(buildId: string, isBuild: boolean): Plugin {
  const devBuiltAt = new Date().toISOString();
  return {
    name: "emtiaz-version-manifest",
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        const pathname = req.url?.split("?")[0] ?? "";
        if (pathname !== "/version.json" || (req.method !== "GET" && req.method !== "HEAD")) {
          return next();
        }
        const payload = JSON.stringify({
          version: buildId,
          builtAt: devBuiltAt,
        });
        res.statusCode = 200;
        res.setHeader("Content-Type", "application/json; charset=utf-8");
        res.setHeader("Cache-Control", "no-store, no-cache, must-revalidate");
        res.setHeader("Pragma", "no-cache");
        res.end(req.method === "HEAD" ? undefined : payload);
      });
    },
    closeBundle() {
      if (!isBuild) return;
      const distDir = resolve(__dirname, "dist");
      mkdirSync(distDir, { recursive: true });
      const manifest = {
        version: buildId,
        builtAt: new Date().toISOString(),
      };
      writeFileSync(
        resolve(distDir, "version.json"),
        `${JSON.stringify(manifest, null, 2)}\n`,
        "utf8",
      );
    },
  };
}

export default defineConfig(({ command }) => {
  const buildId = computeBuildId(command);
  const isBuild = command === "build";

  return {
    define: {
      __APP_BUILD_ID__: JSON.stringify(buildId),
    },
    build: {
      sourcemap: "hidden",
      rolldownOptions: {
        output: {
          manualChunks(id) {
            if (!id.includes("node_modules")) return undefined;
            if (id.includes("@sentry/")) return "vendor-sentry";
            if (id.includes("@tanstack/react-table") || id.includes("@tanstack/table-core")) return "vendor-table";
            if (id.includes("@tanstack/")) return "vendor-tanstack";
            if (id.includes("react-dom") || id.includes("/react/") || id.includes("scheduler")) return "vendor-react";
            if (id.includes("lucide-react")) return "vendor-icons";
            if (id.includes("react-hook-form") || id.includes("@hookform/resolvers") || id.includes("/zod/")) return "vendor-forms";
            if (id.includes("qrcode")) return "vendor-qrcode";
            if (id.includes("sonner")) return "vendor-ui";
            return undefined;
          },
        },
      },
    },
    plugins: [
      react(),
      tailwindcss(),
      landingPlugin(),
      versionManifestPlugin(buildId, isBuild),
      ...(sentryAuthToken
        ? [
            sentryVitePlugin({
              org: process.env.SENTRY_ORG ?? "eyads-company",
              project: process.env.SENTRY_PROJECT ?? "emtyaz-frontend",
              authToken: sentryAuthToken,
              telemetry: false,
              sourcemaps: { delete: true },
            }),
          ]
        : []),
    ],
    server: {
      port: 5173,
      proxy: {
        "/api": {
          target: process.env.API_PROXY_TARGET ?? "http://localhost:3000",
          changeOrigin: true,
          configure: (proxy) => {
            const origin = process.env.API_PROXY_ORIGIN;
            if (!origin) return;
            proxy.on("proxyReq", (proxyReq) => proxyReq.setHeader("origin", origin));
          },
        },
      },
      fs: {
        // Allow serving files from one level up (or your custom path)
        allow: [".."],
      },
    },
    resolve: {
      alias: {
        "@shared": resolve(__dirname, "../shared"),
      },
    },
    test: {
      environment: "jsdom",
      include: ["src/**/*.{test,spec}.{ts,tsx}"],
    },
  };
});
