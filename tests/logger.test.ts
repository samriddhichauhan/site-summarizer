import { afterEach, describe, expect, it, vi } from "vitest";
import { logger, redact } from "@/lib/logger";

afterEach(() => {
  vi.restoreAllMocks();
  process.env.LOG_LEVEL = "silent";
});

describe("logger redaction", () => {
  it("redacts sensitive keys at any depth", () => {
    const out = redact({
      password: "hunter2",
      headers: { authorization: "Bearer abc", cookie: "df_session=xyz", "x-api-key": "df_live_abc" },
      nested: { config: { webhookUrl: "https://hooks.slack.com/T/B/secret" } },
      keyHash: "deadbeef",
      ok: "visible",
    }) as Record<string, Record<string, Record<string, string>> & string>;
    expect(out.password).toBe("[redacted]");
    expect(out.headers.authorization).toBe("[redacted]");
    expect(out.headers.cookie).toBe("[redacted]");
    expect(out.headers["x-api-key"]).toBe("[redacted]");
    expect(out.nested.config.webhookUrl).toBe("[redacted]");
    expect(out.keyHash).toBe("[redacted]");
    expect(out.ok).toBe("visible");
  });

  it("masks API keys that appear inside free text and error messages", () => {
    const key = `df_live_${"a".repeat(48)}`;
    expect(redact(`failed for ${key}`)).not.toContain(key);
    const err = redact(new Error(`bad key ${key}`)) as { message: string };
    expect(err.message).not.toContain(key);
    expect(err.message).toContain("df_live_aaaaaaaa");
  });

  it("writes one JSON line without secrets", () => {
    process.env.LOG_LEVEL = "info";
    const spy = vi.spyOn(console, "log").mockImplementation(() => undefined);
    logger.info("test.event", { token: "abc", user: "x" });
    const line = JSON.parse(spy.mock.calls[0][0] as string);
    expect(line).toMatchObject({ level: "info", event: "test.event", token: "[redacted]", user: "x" });
  });
});
