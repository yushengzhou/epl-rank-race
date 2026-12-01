import { defineConfig } from "vite";

// Relative base so the same build works on GitHub Pages (/<repo>/) and in local preview.
export default defineConfig({
  base: "./",
  build: {
    target: "es2022",
    outDir: "dist",
  },
});
