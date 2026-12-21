import { describe, expect, it } from "vitest";
import { checkEnvironment } from "@/lib/config-check";

const good = {
  NODE_ENV: "production",
  DATABASE_URL: "file:./dev.db",
  DASHBOARD_PASSWORD: "a long and private passphrase",
  SESSION_SECRET: "s".repeat(48),
} as NodeJS.ProcessEnv;

const settings = (list: { setting: string }[]) => list.map((p) => p.setting);

describe("checkEnvironment", () => {
  it("accepts a complete configuration", () => {
    expect(checkEnvironment(good)).toEqual({ errors: [], warnings: [] });
  });

  it("reports what stops sign-in or the database from working", () => {
    const report = checkEnvironment({ NODE_ENV: "production" } as NodeJS.ProcessEnv);
    expect(settings(report.errors)).toEqual(["DATABASE_URL", "DASHBOARD_PASSWORD", "SESSION_SECRET"]);
    expect(settings(checkEnvironment({ ...good, SESSION_SECRET: "short", DASHBOARD_PASSWORD: "change-me", DATABASE_URL: "postgres://x" }).errors))
      .toEqual(["DATABASE_URL", "DASHBOARD_PASSWORD", "SESSION_SECRET"]);
  });

  it("warns about ignored and risky values without showing them", () => {
    const report = checkEnvironment({
      ...good,
      DASHBOARD_PASSWORD: "short-pass",
      SESSION_COOKIE_SECURE: "false",
      TRUST_PROXY: "yes",
      LOG_LEVEL: "verbose",
      OLLAMA_HOST: "localhost:11434",
      AI_CHAT_TIMEOUT_MS: "999999999",
      AI_RETRIEVAL_TOP_K: "many",
      API_SLOW_MS: "-1",
    });
    expect(report.errors).toEqual([]);
    expect(settings(report.warnings)).toEqual([
      "DASHBOARD_PASSWORD", "SESSION_COOKIE_SECURE", "TRUST_PROXY", "LOG_LEVEL", "OLLAMA_HOST",
      "AI_CHAT_TIMEOUT_MS", "AI_RETRIEVAL_TOP_K", "API_SLOW_MS",
    ]);
    expect(JSON.stringify(report)).not.toContain("short-pass");
  });

  it("warns when the saved text given to the model cannot fit its context window", () => {
    expect(settings(checkEnvironment({ ...good, AI_CONTEXT_CHARS: "50000", OLLAMA_NUM_CTX: "4096" }).warnings)).toEqual(["AI_CONTEXT_CHARS"]);
  });
});
