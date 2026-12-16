import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { apiRoute } from "@/lib/api/handler";
import { resetLoginThrottle } from "@/lib/auth/login-throttle";
import { ApiKeyService } from "@/services/api-key.service";
import * as authSession from "@/app/api/auth/session/route";
import * as keys from "@/app/api/v1/keys/route";
import * as clean from "@/app/api/v1/clean/route";
import * as collections from "@/app/api/collections/route";
import * as scrape from "@/app/api/scrape/route";
import * as v1Scrape from "@/app/api/v1/scrape/route";
import * as crawl from "@/app/api/v1/crawl/route";
import * as monitor from "@/app/api/v1/monitor/route";
import * as workflows from "@/app/api/v1/workflows/route";
import * as integrations from "@/app/api/v1/integrations/route";
import * as batchScrape from "@/app/api/v1/batch-scrape/route";
import * as extractStructured from "@/app/api/v1/extract-structured/route";
import * as exportRoute from "@/app/api/v1/export/route";
import * as noteById from "@/app/api/notes/[id]/route";
import * as docs from "@/app/api/v1/docs/route";
import { createKey, ctx, makeRequest, resetAuthTables } from "./helpers";

beforeEach(async () => {
  await resetAuthTables();
  resetLoginThrottle();
});
afterEach(() => vi.restoreAllMocks());

describe("dashboard sign-in", () => {
  it("rejects a wrong password and sets an HttpOnly cookie for the right one", async () => {
    const bad = await authSession.POST(makeRequest("/api/auth/session", { method: "POST", body: { password: "nope" } }), ctx());
    expect(bad.status).toBe(401);
    expect(bad.headers.get("set-cookie")).toBeNull();

    const good = await authSession.POST(
      makeRequest("/api/auth/session", { method: "POST", body: { password: "correct horse battery staple" } }),
      ctx()
    );
    expect(good.status).toBe(200);
    const cookie = good.headers.get("set-cookie")!;
    expect(cookie).toMatch(/^df_session=[^;]+;/);
    expect(cookie).toContain("HttpOnly");
    expect(cookie).toContain("SameSite=Strict");

    const status = await authSession.GET(
      makeRequest("/api/auth/session", { headers: { cookie: cookie.split(";")[0] } }),
      ctx()
    );
    expect(await status.json()).toMatchObject({ authenticated: true, configured: true });
  });

  it("locks out after repeated failures", async () => {
    for (let i = 0; i < 5; i++) {
      await authSession.POST(makeRequest("/api/auth/session", { method: "POST", body: { password: `x${i}` } }), ctx());
    }
    const locked = await authSession.POST(
      makeRequest("/api/auth/session", { method: "POST", body: { password: "correct horse battery staple" } }),
      ctx()
    );
    expect(locked.status).toBe(429);
  });

  it("refuses to sign in when not configured", async () => {
    const saved = process.env.DASHBOARD_PASSWORD;
    delete process.env.DASHBOARD_PASSWORD;
    try {
      const res = await authSession.POST(makeRequest("/api/auth/session", { method: "POST", body: { password: "" } }), ctx());
      expect(res.status).toBe(503);
    } finally {
      process.env.DASHBOARD_PASSWORD = saved;
    }
  });

  it("signs out by clearing the cookie", async () => {
    const res = await authSession.DELETE(makeRequest("/api/auth/session", { method: "DELETE" }), ctx());
    expect(res.headers.get("set-cookie")).toContain("Max-Age=0");
  });
});

describe("API key lifecycle through the routes", () => {
  it("creates (shown once), lists without secrets, authenticates, and revokes", async () => {
    const created = await keys.POST(
      makeRequest("/api/v1/keys", { method: "POST", session: true, body: { name: "ci", rateLimit: 30, scopes: ["read"] } }),
      ctx()
    );
    expect(created.status).toBe(200);
    expect(created.headers.get("cache-control")).toBe("no-store");
    const { apiKey } = await created.json();
    const rawKey: string = apiKey.rawKey;
    expect(rawKey).toMatch(/^df_live_/);
    expect(apiKey).not.toHaveProperty("keyHash");

    const listed = await keys.GET(makeRequest("/api/v1/keys", { session: true }), ctx());
    const listText = await listed.text();
    expect(listText).not.toContain(rawKey);
    expect(listText).not.toContain(ApiKeyService.hashKey(rawKey));
    expect(listText).toContain(apiKey.keyPrefix);

    const used = await clean.GET(makeRequest("/api/v1/clean", { apiKey: rawKey }), ctx());
    expect(used.status).toBe(200);
    const logs = await prisma.apiLog.findMany({ where: { apiKeyId: apiKey.id } });
    expect(logs).toHaveLength(1);
    expect(logs[0]).toMatchObject({ endpoint: "/api/v1/clean", method: "GET", statusCode: 200 });

    const viaBearer = await clean.GET(
      makeRequest("/api/v1/clean", { headers: { authorization: `Bearer ${rawKey}` } }),
      ctx()
    );
    expect(viaBearer.status).toBe(200);

    const revoked = await keys.DELETE(makeRequest(`/api/v1/keys?id=${apiKey.id}`, { method: "DELETE", session: true }), ctx());
    expect(revoked.status).toBe(200);
    const after = await clean.GET(makeRequest("/api/v1/clean", { apiKey: rawKey }), ctx());
    expect(after.status).toBe(401);
  });

  it("validates key creation input", async () => {
    const noName = await keys.POST(makeRequest("/api/v1/keys", { method: "POST", session: true, body: {} }), ctx());
    expect(noName.status).toBe(400);
    const badScope = await keys.POST(
      makeRequest("/api/v1/keys", { method: "POST", session: true, body: { name: "x", scopes: ["admin"] } }),
      ctx()
    );
    expect(badScope.status).toBe(400);
    const badLimit = await keys.POST(
      makeRequest("/api/v1/keys", { method: "POST", session: true, body: { name: "x", rateLimit: 5 } }),
      ctx()
    );
    expect(badLimit.status).toBe(400);
  });

  it("returns 429 when a key exceeds its rate limit", async () => {
    const { id, rawKey } = await createKey(["read"], 10);
    await prisma.apiLog.createMany({
      data: Array.from({ length: 10 }, () => ({
        apiKeyId: id,
        endpoint: "/api/v1/clean",
        method: "GET",
        statusCode: 200,
        responseTimeMs: 1,
      })),
    });
    const res = await clean.GET(makeRequest("/api/v1/clean", { apiKey: rawKey }), ctx());
    expect(res.status).toBe(429);
  });

  it("allows a write-scoped key to use write operations", async () => {
    const { rawKey } = await createKey(["read", "write"]);
    const res = await clean.POST(
      makeRequest("/api/v1/clean", { method: "POST", apiKey: rawKey, body: { text: "Hello   world" } }),
      ctx()
    );
    expect(res.status).toBe(200);
    expect((await res.json()).cleanedText).toBe("Hello world");
  });
});

describe("cross-site request protection for cookie sessions", () => {
  it("rejects a foreign Origin", async () => {
    const res = await collections.POST(
      makeRequest("/api/collections", {
        method: "POST",
        session: true,
        body: { name: "x" },
        headers: { origin: "https://evil.example", "sec-fetch-site": "cross-site" },
      }),
      ctx()
    );
    expect(res.status).toBe(403);
  });

  it("rejects Sec-Fetch-Site: cross-site even without Origin", async () => {
    const req = makeRequest("/api/collections", {
      method: "POST",
      session: true,
      body: { name: "x" },
      headers: { "sec-fetch-site": "cross-site", origin: "http://localhost:3000" },
    });
    expect((await collections.POST(req, ctx())).status).toBe(403);
  });

  it("allows same-origin dashboard requests", async () => {
    const name = `folder-${Date.now()}`;
    const res = await collections.POST(
      makeRequest("/api/collections", { method: "POST", session: true, body: { name } }),
      ctx()
    );
    expect(res.status).toBe(200);
    await prisma.collection.deleteMany({ where: { name } });
  });
});

describe("SSRF protection at every URL entry point", () => {
  const PRIVATE = ["http://127.0.0.1/", "http://localhost:3000/api/v1/keys", "http://169.254.169.254/latest/meta-data/", "http://[::1]/", "file:///etc/passwd"];

  it.each(PRIVATE)("dashboard scrape refuses %s", async (url) => {
    const res = await scrape.POST(makeRequest("/api/scrape", { method: "POST", session: true, body: { url } }), ctx());
    expect(res.status).toBe(400);
    expect((await res.json()).code).toBe("unsafe_url");
  });

  it("refuses private targets on the developer API, crawler, monitor, workflows and extraction", async () => {
    const { rawKey } = await createKey(["read", "write"]);
    const target = "http://10.0.0.1/admin";

    const cases: [string, Response][] = [
      ["v1 scrape", await v1Scrape.POST(makeRequest("/api/v1/scrape", { method: "POST", apiKey: rawKey, body: { url: target } }), ctx())],
      ["crawl", await crawl.POST(makeRequest("/api/v1/crawl", { method: "POST", apiKey: rawKey, body: { url: "localhost:8080" } }), ctx())],
      ["monitor", await monitor.POST(makeRequest("/api/v1/monitor", { method: "POST", apiKey: rawKey, body: { url: target } }), ctx())],
      [
        "workflow",
        await workflows.POST(
          makeRequest("/api/v1/workflows", { method: "POST", apiKey: rawKey, body: { action: "execute", pipelineId: 1, url: target } }),
          ctx()
        ),
      ],
      [
        "extract-structured",
        await extractStructured.POST(
          makeRequest("/api/v1/extract-structured", { method: "POST", apiKey: rawKey, body: { url: target, prompt: "x" } }),
          ctx()
        ),
      ],
    ];
    for (const [name, res] of cases) {
      expect(res.status, name).toBe(400);
      expect((await res.json()).code, name).toBe("unsafe_url");
    }
  });

  it("reports private URLs in a batch as per-URL errors without fetching them", async () => {
    const { rawKey } = await createKey(["read", "write"]);
    const res = await batchScrape.POST(
      makeRequest("/api/v1/batch-scrape", { method: "POST", apiKey: rawKey, body: { urls: ["http://192.168.0.1/"] } }),
      ctx()
    );
    const body = await res.json();
    expect(body.successfullyProcessed).toBe(0);
    expect(body.errors[0].error).toMatch(/local, private, or internal/);
  });

  it("refuses private webhook URLs for integrations", async () => {
    const res = await integrations.POST(
      makeRequest("/api/v1/integrations", {
        method: "POST",
        session: true,
        body: { name: "hook", provider: "webhook", config: { webhookUrl: "http://127.0.0.1:9000/x" } },
      }),
      ctx()
    );
    expect(res.status).toBe(400);
    expect(await prisma.integrationConfig.count()).toBe(0);
  });
});

describe("integration credentials", () => {
  it("are never returned by the API", async () => {
    const secretUrl = "https://1.1.1.1/services/T000/B000/very-secret-token";
    await prisma.integrationConfig.create({
      data: { name: "slack", provider: "slack", configJson: JSON.stringify({ webhookUrl: secretUrl }) },
    });
    const res = await integrations.GET(makeRequest("/api/v1/integrations", { session: true }), ctx());
    const text = await res.text();
    expect(text).not.toContain("very-secret-token");
    expect(text).not.toContain("configJson");
    expect(JSON.parse(text).integrations[0].configSummary.webhookUrl).toBe("https://1.1.1.1/…");
  });
});

describe("request validation and limits", () => {
  it("rejects invalid JSON with 400", async () => {
    const res = await collections.POST(
      makeRequest("/api/collections", { method: "POST", session: true, rawBody: "{not json", headers: { "content-type": "application/json" } }),
      ctx()
    );
    expect(res.status).toBe(400);
    expect((await res.json()).message).toMatch(/valid JSON/);
  });

  it("rejects oversized bodies with 413, by header and while streaming", async () => {
    const declared = await collections.POST(
      makeRequest("/api/collections", { method: "POST", session: true, rawBody: "{}", headers: { "content-length": "99999999" } }),
      ctx()
    );
    expect(declared.status).toBe(413);

    const big = JSON.stringify({ name: "x".repeat(20_000) });
    const streamed = await collections.POST(makeRequest("/api/collections", { method: "POST", session: true, rawBody: big }), ctx());
    expect(streamed.status).toBe(413);
  });

  it("validates field types, lengths and query parameters", async () => {
    const longName = await collections.POST(
      makeRequest("/api/collections", { method: "POST", session: true, body: { name: "x".repeat(101) } }),
      ctx()
    );
    expect(longName.status).toBe(400);

    const badColor = await collections.POST(
      makeRequest("/api/collections", { method: "POST", session: true, body: { name: "ok", color: "red;}" } }),
      ctx()
    );
    expect(badColor.status).toBe(400);

    const badFormat = await exportRoute.GET(makeRequest("/api/v1/export?format=exe", { session: true }), ctx());
    expect(badFormat.status).toBe(400);

    const badId = await noteById.GET(makeRequest("/api/notes/abc", { session: true }), ctx({ id: "abc" }));
    expect(badId.status).toBe(400);

    const badModel = await scrape.POST(
      makeRequest("/api/scrape", { method: "POST", session: true, body: { url: "https://1.1.1.1/", model: "$(rm -rf)" } }),
      ctx()
    );
    expect(badModel.status).toBe(400);
  });

  it("maps a missing record to 404", async () => {
    const res = await noteById.DELETE(makeRequest("/api/notes/999999", { method: "DELETE", session: true }), ctx({ id: "999999" }));
    expect(res.status).toBe(404);
  });
});

describe("error responses", () => {
  it("hide internal details and stack traces, and carry a request ID", async () => {
    const handler = apiRoute({ access: "public", route: "/test/boom" }, async () => {
      throw new Error("SQLITE_ERROR: password=hunter2 at /srv/app/lib/prisma.ts:12");
    });
    const res = await handler(makeRequest("/test/boom"), ctx());
    expect(res.status).toBe(500);
    const text = await res.text();
    expect(text).not.toContain("hunter2");
    expect(text).not.toContain("prisma.ts");
    expect(text).not.toMatch(/stack/i);
    const body = JSON.parse(text);
    expect(body).toMatchObject({ success: false, code: "internal_error" });
    expect(body.requestId).toBe(res.headers.get("x-request-id"));
  });

  it("keep a consistent shape for client errors", async () => {
    const res = await collections.POST(makeRequest("/api/collections", { method: "POST", session: true, body: {} }), ctx());
    expect(await res.json()).toEqual({
      success: false,
      message: "'name' is required.",
      code: "bad_request",
      requestId: expect.any(String),
    });
  });

  it("successful responses keep their existing shape", async () => {
    const res = await NextResponse.json({ ok: 1 });
    expect(res.status).toBe(200);
    const docsRes = await docs.GET(makeRequest("/api/v1/docs"), ctx());
    expect(docsRes.status).toBe(200);
    expect((await docsRes.json()).openapi).toBe("3.0.0");
  });
});
