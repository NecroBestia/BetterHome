import { dirname, resolve } from "node:path";
import { defineConfig } from "vitest/config";

// En config CJS existe __dirname; si se carga como ESM caemos al cwd del repo.
const root = typeof __dirname !== "undefined" ? __dirname : process.cwd();

export default defineConfig({
  resolve: {
    alias: {
      obsidian: resolve(root, "tests/mocks/obsidian.ts"),
    },
  },
  test: {
    environment: "jsdom",
    include: ["tests/**/*.test.ts"],
  },
});
