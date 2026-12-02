/// <reference types="vitest" />
import { readFileSync } from "node:fs";
import { availableParallelism } from "node:os";
import { defineConfig } from "vite";

const pkg = JSON.parse(readFileSync("./package.json", "utf8"));

// base './' so the build works from any path: the Capacitor webview, GitHub Pages, file://
export default defineConfig({
  base: "./",
  define: { __VERSION__: JSON.stringify(pkg.version) },
  build: { target: "es2020", assetsInlineLimit: 0 },
  test: {
    environment: "node",
    // the level tests run a full solver on every level
    testTimeout: 60000,
    // the solver and bot-team tests keep a core busy each: leave one core to Vitest itself, or on
    // a small CI machine its workers can't report back in time ("Timeout calling onTaskUpdate")
    pool: "forks",
    poolOptions: { forks: { maxForks: Math.max(1, availableParallelism() - 1), minForks: 1 } },
  },
});
