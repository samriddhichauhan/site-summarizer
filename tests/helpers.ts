import { createSessionToken, SESSION_COOKIE } from "@/lib/auth/session";
import { prisma } from "@/lib/prisma";
import { ApiKeyService, type ApiKeyScope } from "@/services/api-key.service";

export const BASE = "http://localhost:3000";

export function sessionCookie(): string {
  return `${SESSION_COOKIE}=${createSessionToken()}`;
}

export interface RequestOptions {
  method?: string;
  body?: unknown;
  rawBody?: string;
  session?: boolean;
  apiKey?: string;
  headers?: Record<string, string>;
}

export function makeRequest(path: string, opts: RequestOptions = {}): Request {
  const method = opts.method || "GET";
  const headers = new Headers(opts.headers);
  if (opts.session) {
    headers.set("cookie", sessionCookie());
    // What a browser sends for a same-origin fetch from the dashboard.
    if (method !== "GET") {
      if (!headers.has("origin")) headers.set("origin", BASE);
      if (!headers.has("sec-fetch-site")) headers.set("sec-fetch-site", "same-origin");
    }
  }
  if (opts.apiKey) headers.set("x-api-key", opts.apiKey);
  headers.set("host", "localhost:3000");

  let body: string | undefined;
  if (opts.rawBody !== undefined) body = opts.rawBody;
  else if (opts.body !== undefined) {
    body = JSON.stringify(opts.body);
    headers.set("content-type", "application/json");
  }
  return new Request(`${BASE}${path}`, { method, headers, body });
}

export function ctx(params: Record<string, string> = {}) {
  return { params: Promise.resolve(params) };
}

export async function createKey(scopes: ApiKeyScope[] = ["read", "write"], rateLimit = 60) {
  const { apiKey, rawKey } = await ApiKeyService.createKey({ name: "test key", rateLimit, scopes });
  return { id: apiKey.id, rawKey };
}

export async function resetAuthTables() {
  await prisma.apiLog.deleteMany();
  await prisma.apiKey.deleteMany();
  await prisma.integrationConfig.deleteMany();
}

export async function resetContentTables() {
  await prisma.extractionRecord.deleteMany();
  await prisma.scrapeRecord.deleteMany();
  await prisma.chatMessage.deleteMany();
  await prisma.note.deleteMany();
}

/** Axios-style response for mocking axios.get in scraper tests. */
export function htmlResponse(body: string, status = 200, contentType = "text/html; charset=utf-8") {
  return { status, headers: { "content-type": contentType }, data: body };
}

/** The error the Ollama client throws when the Ollama server is not running. */
export function ollamaDownError() {
  return Object.assign(new TypeError("fetch failed"), { cause: { code: "ECONNREFUSED" } });
}
