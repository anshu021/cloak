import { defineConfig, type Plugin } from "vite";
import tailwind from "@tailwindcss/vite";
import { snapshot } from "./status.ts";
import type { IncomingMessage, ServerResponse } from "node:http";
function api(req: IncomingMessage, res: ServerResponse, next: () => void) {
  if (req.url?.split("?")[0] !== "/api/patrol") return next();
  res.setHeader("Cache-Control", "no-store");
  res.setHeader("Content-Type", "application/json; charset=utf-8");
  if (req.method !== "GET") {
    res.statusCode = 405;
    res.end();
    return;
  }
  try {
    res.end(JSON.stringify(snapshot()));
  } catch {
    res.statusCode = 503;
    res.end(JSON.stringify({ error: "Evidence temporarily unavailable" }));
  }
}
const patrol: Plugin = {
  name: "cloak-readonly-api",
  configureServer(server) {
    server.middlewares.use(api);
  },
  configurePreviewServer(server) {
    server.middlewares.use(api);
  },
};
export default defineConfig({
  plugins: [tailwind(), patrol],
  server: {
    host: "127.0.0.1",
    fs: {
      strict: true,
      deny: [".env", ".env.*", "**/.git/**", "**/.omega/**", "**/runs/**"],
    },
  },
  preview: { host: "127.0.0.1" },
});
