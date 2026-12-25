import { defineConfig } from "vitest/config";

export default defineConfig({
  test: { include: ["tests/**/*.test.ts"], testTimeout: 30_000, coverage: { include: ["src/**"], exclude: ["src/cli/main.ts"], thresholds: { lines: 90 } } },
});
