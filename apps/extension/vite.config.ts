import * as path from "node:path";
import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { build, defineConfig } from "vite";

function buildContentScriptsPlugin() {
  return {
    name: "build-mv3-content-scripts",
    async closeBundle() {
      const scripts = [
        { name: "content-youtube", entry: "src/content/youtube-injector.ts" },
        { name: "content-ai-tools", entry: "src/content/ai-tools-injector.ts" },
      ];
      for (const script of scripts) {
        await build({
          configFile: false,
          logLevel: "silent",
          build: {
            outDir: path.resolve(import.meta.dirname, "dist"),
            emptyOutDir: false,
            lib: {
              entry: path.resolve(import.meta.dirname, script.entry),
              name: script.name.replace(/-/g, "_"),
              formats: ["iife"],
              fileName: () => `${script.name}.js`,
            },
          },
        });
      }
    },
  };
}

export default defineConfig({
  plugins: [react(), tailwindcss(), buildContentScriptsPlugin()],
  base: "./",
  build: {
    outDir: "dist",
    emptyOutDir: true,
    rollupOptions: {
      input: {
        sidepanel: path.resolve(import.meta.dirname, "sidepanel.html"),
        background: path.resolve(import.meta.dirname, "src/background.ts"),
      },
      output: {
        entryFileNames: (chunkInfo) => {
          if (chunkInfo.name === "background") {
            return "background.js";
          }
          return "assets/[name]-[hash].js";
        },
        chunkFileNames: "assets/[name]-[hash].js",
        assetFileNames: "assets/[name]-[hash][extname]",
      },
    },
  },
});
