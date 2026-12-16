import { beforeEach, describe, expect, it } from "vitest";
import { prisma } from "@/lib/prisma";
import { ApiKeyService } from "@/services/api-key.service";
import { resetAuthTables } from "./helpers";

beforeEach(resetAuthTables);

describe("ApiKeyService", () => {
  it("returns the raw key once and stores only its hash", async () => {
    const { apiKey, rawKey } = await ApiKeyService.createKey({ name: "ci", scopes: ["read"] });
    expect(rawKey).toMatch(/^df_live_[a-f0-9]{48}$/);
    expect(apiKey).not.toHaveProperty("keyHash");
    expect(JSON.stringify(apiKey)).not.toContain(rawKey);
    expect(apiKey.keyPrefix).toBe(rawKey.slice(0, 16));

    const stored = await prisma.apiKey.findUniqueOrThrow({ where: { id: apiKey.id } });
    expect(stored.keyHash).toBe(ApiKeyService.hashKey(rawKey));
    expect(JSON.stringify(stored)).not.toContain(rawKey);
    expect(stored.scopes).toBe("read");
  });

  it("never lists hashes or raw keys", async () => {
    const { rawKey } = await ApiKeyService.createKey({ name: "list-me" });
    const keys = await ApiKeyService.listKeys();
    const serialized = JSON.stringify(keys);
    expect(serialized).not.toContain(rawKey);
    expect(serialized).not.toContain(ApiKeyService.hashKey(rawKey));
    expect(keys[0]).not.toHaveProperty("keyHash");
  });

  it("validates good keys and rejects missing, malformed, unknown and revoked ones", async () => {
    const { apiKey, rawKey } = await ApiKeyService.createKey({ name: "auth" });
    const ok = await ApiKeyService.authenticate(rawKey);
    expect(ok.status).toBe("valid");
    if (ok.status === "valid") expect(ok.key.scopes).toEqual(["read", "write"]);

    expect((await ApiKeyService.authenticate(null)).status).toBe("invalid");
    expect((await ApiKeyService.authenticate("")).status).toBe("invalid");
    expect((await ApiKeyService.authenticate("df_live_short")).status).toBe("invalid");
    expect((await ApiKeyService.authenticate(`df_live_${"0".repeat(48)}`)).status).toBe("invalid");

    await ApiKeyService.revokeKey(apiKey.id);
    expect((await ApiKeyService.authenticate(rawKey)).status).toBe("invalid");
    const revoked = await prisma.apiKey.findUniqueOrThrow({ where: { id: apiKey.id } });
    expect(revoked.revokedAt).not.toBeNull();
  });

  it("enforces the per-minute rate limit", async () => {
    const { apiKey, rawKey } = await ApiKeyService.createKey({ name: "limited", rateLimit: 10 });
    await prisma.apiLog.createMany({
      data: Array.from({ length: 10 }, () => ({
        apiKeyId: apiKey.id,
        endpoint: "/api/v1/clean",
        method: "GET",
        statusCode: 200,
        responseTimeMs: 1,
      })),
    });
    expect((await ApiKeyService.authenticate(rawKey)).status).toBe("rate_limited");
  });

  it("clamps rate limits and defaults scopes", async () => {
    const { apiKey } = await ApiKeyService.createKey({ name: "clamp", rateLimit: 99999 });
    expect(apiKey.rateLimit).toBe(1000);
    expect(apiKey.scopes).toBe("read,write");
  });

  it("reports revoking an unknown key as 404", async () => {
    await expect(ApiKeyService.revokeKey(999999)).rejects.toMatchObject({ status: 404 });
  });

  it("does not expose key hashes through request logs", async () => {
    const { apiKey, rawKey } = await ApiKeyService.createKey({ name: "logs" });
    await ApiKeyService.logRequest(apiKey.id, "/api/v1/clean", "GET", 200, 5, "1.2.3.4");
    const logs = await ApiKeyService.getLogs();
    const serialized = JSON.stringify(logs);
    expect(serialized).not.toContain(ApiKeyService.hashKey(rawKey));
    expect(logs[0].apiKey?.keyPrefix).toBe(apiKey.keyPrefix);
  });
});
