import { defineConfig } from "vitest/config";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL(".", import.meta.url));

export default defineConfig({
  resolve: {
    alias: { "@": root },
  },
  test: {
    environment: "node",
    include: ["tests/**/*.test.ts"],
    globalSetup: ["tests/global-setup.ts"],
    // Tests share one SQLite file, so run files one at a time.
    fileParallelism: false,
    testTimeout: 30_000,
    env: {
      // Separate database: tests never touch prisma/dev.db.
      DATABASE_URL: "file:./test.db",
      LOG_LEVEL: "silent",
      SESSION_SECRET: "test-session-secret-0123456789abcdefghijklmnop",
      DASHBOARD_PASSWORD: "correct horse battery staple",
      TRUST_PROXY: "false",
    },
  },
});
