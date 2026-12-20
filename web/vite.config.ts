import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

export default defineConfig({
  plugins: [react()],
  // Relative base so the app deploys cleanly to GitHub Pages subpaths
  base: "./",
  build: {
    outDir: "dist",
    sourcemap: false,
  },
});
