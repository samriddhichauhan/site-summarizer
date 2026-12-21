import { beforeAll, describe, expect, it } from "vitest";
import { readdirSync, statSync } from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { getRouteOptions, type RouteAccess } from "@/lib/api/handler";
import { createKey, ctx, makeRequest, resetAuthTables } from "./helpers";

/**
 * The authoritative access policy for every API route. A route file that is
 * not listed here, or whose handlers do not match, fails this test, so new
 * endpoints cannot be added without an explicit access decision.
 */
const POLICY: Record<string, Partial<Record<string, RouteAccess>>> = {
  // Intentionally public
  "/api/auth/session": { GET: "public", POST: "public", DELETE: "public" },
  "/api/v1/docs": { GET: "public" },

  // Dashboard only (signed-in session; API keys refused)
  "/api/scrape": { POST: "session" },
  "/api/chat": { POST: "session" },
  "/api/assistant": { GET: "session", POST: "session", DELETE: "session" },
  "/api/assistant/scopes": { GET: "session" },
  "/api/notes": { GET: "session" },
  "/api/notes/[id]": { GET: "session", PATCH: "session", DELETE: "session" },
  "/api/notes/[id]/chat": { GET: "session", DELETE: "session" },
  "/api/delete-note": { POST: "session" },
  "/api/collections": { GET: "session", POST: "session" },
  "/api/collections/[id]": { PATCH: "session", DELETE: "session" },
  "/api/tags": { GET: "session", POST: "session" },
  "/api/models": { GET: "session" },
  "/api/dashboard": { GET: "session" },
  "/api/v1/keys": { GET: "session", POST: "session", DELETE: "session" },
  "/api/v1/integrations": { GET: "session", POST: "session", DELETE: "session" },

  // Developer API (session or scoped API key)
  "/api/v1/scrape": { POST: "api" },
  "/api/v1/batch-scrape": { POST: "api" },
  "/api/v1/clean": { GET: "api", POST: "api", DELETE: "api" },
  "/api/v1/embed": { POST: "api" },
  "/api/v1/crawl": { GET: "api", POST: "api" },
  "/api/v1/crawl/[jobId]": { GET: "api", POST: "api" },
  "/api/v1/crawl/[jobId]/pages": { GET: "api" },
  "/api/v1/extract": { POST: "api" },
  "/api/v1/extract-structured": { POST: "api" },
  "/api/v1/extractions": { GET: "api" },
  "/api/v1/export": { GET: "api" },
  "/api/health": { GET: "public" },
  "/api/v1/datasets": { GET: "api", POST: "api" },
  "/api/v1/datasets/[id]": { GET: "api", PATCH: "api", DELETE: "api" },
  "/api/v1/workflows": { GET: "api", POST: "api", DELETE: "api" },
  "/api/v1/monitor": { GET: "api", POST: "api", DELETE: "api" },
};

const METHODS = ["GET", "POST", "PUT", "PATCH", "DELETE", "HEAD", "OPTIONS"];
const API_DIR = path.resolve(__dirname, "..", "app", "api");

function findRouteFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const full = path.join(dir, name);
    if (statSync(full).isDirectory()) return findRouteFiles(full);
    return name === "route.ts" ? [full] : [];
  });
}

function routePath(file: string): string {
  const rel = path.relative(path.resolve(__dirname, "..", "app"), path.dirname(file));
  return "/" + rel.split(path.sep).join("/");
}

type Loaded = { route: string; method: string; handler: (req: Request, c: unknown) => Promise<Response> };
const handlers: Loaded[] = [];

beforeAll(async () => {
  for (const file of findRouteFiles(API_DIR)) {
    const mod = await import(pathToFileURL(file).href);
    for (const method of METHODS) {
      if (typeof mod[method] === "function") handlers.push({ route: routePath(file), method, handler: mod[method] });
    }
  }
});

describe("route access policy", () => {
  it("covers exactly the route files on disk", () => {
    const onDisk = new Set(handlers.map((h) => h.route));
    expect([...onDisk].sort()).toEqual(Object.keys(POLICY).sort());
  });

  it("wraps every exported handler with the declared access level", () => {
    expect(handlers.length).toBeGreaterThan(40);
    for (const { route, method, handler } of handlers) {
      const options = getRouteOptions(handler);
      expect(options, `${method} ${route} is not wrapped with apiRoute()`).toBeDefined();
      expect(options!.access, `${method} ${route}`).toBe(POLICY[route]?.[method]);
    }
  });

  it("exports no handler that the policy does not list", () => {
    for (const { route, method } of handlers) {
      expect(POLICY[route]?.[method], `${method} ${route} missing from POLICY`).toBeDefined();
    }
  });
});

describe("authentication enforcement", () => {
  beforeAll(resetAuthTables);

  const params = { id: "1", jobId: "crawl_1_abc" };

  it("rejects every non-public endpoint without credentials (no dev-mode bypass)", async () => {
    for (const { route, method, handler } of handlers) {
      if (getRouteOptions(handler)!.access === "public") continue;
      const res = await handler(makeRequest(route.replace("[id]", "1").replace("[jobId]", "crawl_1_abc"), { method }), ctx(params));
      expect(res.status, `${method} ${route}`).toBe(401);
      const body = await res.json();
      expect(body).toMatchObject({ success: false, code: "unauthorized" });
    }
  });

  it("rejects an invalid API key even when a valid session cookie is present", async () => {
    for (const { route, method, handler } of handlers) {
      if (getRouteOptions(handler)!.access === "public") continue;
      const res = await handler(
        makeRequest(route, { method, session: true, apiKey: `df_live_${"f".repeat(48)}` }),
        ctx(params)
      );
      expect(res.status, `${method} ${route}`).toBe(401);
    }
  });

  it("refuses API keys on dashboard-only endpoints, including key management", async () => {
    const { rawKey } = await createKey(["read", "write"]);
    for (const { route, method, handler } of handlers) {
      if (getRouteOptions(handler)!.access !== "session") continue;
      const res = await handler(makeRequest(route, { method, apiKey: rawKey }), ctx(params));
      expect(res.status, `${method} ${route}`).toBe(403);
    }
  });

  it("refuses read-only keys on write operations", async () => {
    const { rawKey } = await createKey(["read"], 1000);
    for (const { route, method, handler } of handlers) {
      if (getRouteOptions(handler)!.access !== "api") continue;
      if (method === "GET" || route === "/api/v1/embed") continue; // read operations
      const res = await handler(makeRequest(route, { method, apiKey: rawKey, body: {} }), ctx(params));
      expect(res.status, `${method} ${route}`).toBe(403);
      expect((await res.json()).message).toMatch(/'write' scope/);
    }
  });

  it("rejects a session cookie signed with the wrong secret", async () => {
    const forged = "eyJ2IjoxLCJzaWQiOiJ4IiwiaWF0IjoxLCJleHAiOjk5OTk5OTk5OTl9.AAAA";
    const notes = handlers.find((h) => h.route === "/api/notes" && h.method === "GET")!;
    const res = await notes.handler(makeRequest("/api/notes", { headers: { cookie: `df_session=${forged}` } }), ctx());
    expect(res.status).toBe(401);
  });
});
