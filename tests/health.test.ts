import { afterEach, describe, expect, it, vi } from "vitest";
import { Ollama } from "ollama";
import * as health from "@/app/api/health/route";
import { prisma } from "@/lib/prisma";
import { ctx, makeRequest, ollamaDownError } from "./helpers";

afterEach(() => vi.restoreAllMocks());

describe("GET /api/health", () => {
  it("is public, reports the database and the AI, and never shows details", async () => {
    vi.spyOn(Ollama.prototype, "list").mockRejectedValue(ollamaDownError());
    const res = await health.GET(makeRequest("/api/health"), ctx());
    expect(res.status).toBe(200);
    expect(res.headers.get("cache-control")).toBe("no-store");
    const body = await res.json();
    expect(body).toEqual({ status: "ok", database: "ok", ai: "unavailable", uptimeSeconds: expect.any(Number) });
  });

  it("fails with 503 when the database does not answer", async () => {
    vi.spyOn(Ollama.prototype, "list").mockResolvedValue({ models: [] } as never);
    vi.spyOn(prisma, "$queryRaw").mockRejectedValue(new Error("database is locked"));
    const res = await health.GET(makeRequest("/api/health"), ctx());
    expect(res.status).toBe(503);
    expect(await res.json()).toMatchObject({ status: "error", database: "error", ai: "ok" });
  });
});
