import { createRequire } from "node:module";
import { defineConfig } from "vite";
import { createApi } from "./server.mjs";
export default defineConfig({
  resolve: {
    // The browser build of this Markdown dependency requires a DOM, unavailable in ZIP workers.
    alias: {
      "decode-named-character-reference": createRequire(import.meta.url).resolve(
        "decode-named-character-reference",
      ),
    },
    dedupe: ["react", "react-dom", "yaml", "zod", "three", "unified", "remark-parse", "remark-gfm"],
  },
  server: { fs: { allow: [".", "../lib"] } },
  css: { postcss: { plugins: [] } },
  plugins: [
    {
      name: "studio-local-api",
      configureServer(server) {
        server.middlewares.use(createApi());
      },
    },
  ],
});
