import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    globals: true,
    environment: "node",
    // The chat-grader model test performs two dynamic imports; under the
    // full parallel suite on Windows its 5s default was consistently too tight.
    testTimeout: 15000,
    include: ["tests/**/*.test.ts"],
    exclude: ["tests/integration/**"]
  },
  resolve: {
    alias: {
      "@": new URL("./src", import.meta.url).pathname
    }
  }
});
