import { defineConfig } from "vitest/config";
import { fileURLToPath } from "node:url";

/** Unit tests for client logic that does not need a browser (e.g. src/audio). */
export default defineConfig({
  resolve: {
    alias: {
      "@necro-crown/shared": fileURLToPath(
        new URL("../shared/src", import.meta.url),
      ),
    },
  },
  test: {
    include: ["src/**/*.test.ts"],
    environment: "node",
  },
});
