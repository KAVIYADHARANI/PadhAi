/// <reference types="vitest" />
import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import path from "path";

// https://vitejs.dev/config/
export default defineConfig({
  plugins: [react()],
  envDir: path.resolve(__dirname, ".."),
  resolve: {
    preserveSymlinks: true,
    alias: {
      "@": path.resolve(__dirname, "./src"),
      // Single source of buddy dialogue lines: the backend persona packs (N3).
      "@persona": path.resolve(__dirname, "../backend/app/persona"),
    },
  },
  server: {
    port: 5173,
    fs: {
      // Allow the dev server to serve the persona JSON that lives outside frontend/.
      allow: [".", path.resolve(__dirname, "../backend/app/persona")],
    },
    proxy: {
      "/api": {
        target: "http://127.0.0.1:8000",
        changeOrigin: true,
      },
      "/health": {
        target: "http://127.0.0.1:8000",
        changeOrigin: true,
      },
    },
  },
  test: {
    globals: true,
    environment: "jsdom",
    setupFiles: path.resolve(__dirname, "./src/setupTests.ts"),
  },
});
