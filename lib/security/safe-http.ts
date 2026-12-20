import http from "node:http";
import https from "node:https";
import axios, { AxiosError, type AxiosResponse } from "axios";
import { ApiError, badGateway } from "@/lib/api/errors";
import { assertPublicUrl, safeLookup, UrlSafetyError, BLOCKED_URL_MESSAGE } from "@/lib/security/url-guard";

/**
 * Outbound HTTP for user-supplied URLs.
 *
 * - Every hop of a redirect chain is re-validated (axios follows none itself).
 * - The agents use `safeLookup`, so a host that re-resolves to a private
 *   address between validation and connect is still refused.
 * - Responses are capped in size and time.
 * - Environment proxies are ignored so the address checks stay meaningful.
 */

export const DEFAULT_FETCH_TIMEOUT_MS = 25_000;
export const DEFAULT_MAX_RESPONSE_BYTES = 10 * 1024 * 1024;
export const DEFAULT_MAX_REDIRECTS = 5;

const httpAgent = new http.Agent({ lookup: safeLookup as never, keepAlive: false });
const httpsAgent = new https.Agent({ lookup: safeLookup as never, keepAlive: false });

export interface SafeFetchOptions {
  timeoutMs?: number;
  maxBytes?: number;
  maxRedirects?: number;
  headers?: Record<string, string>;
  signal?: AbortSignal;
  /** Called with each redirect target, after the address check; throw to refuse it. */
  beforeRedirect?: (url: URL) => Promise<void>;
}

/** Thrown by a beforeRedirect callback. `code` says why, e.g. "robots_disallowed". */
export class RedirectRefusedError extends ApiError {
  constructor(code: string, message: string) {
    super(422, code, message);
    this.name = "RedirectRefusedError";
  }
}

/**
 * Signal for one request: the caller's own, plus a hard limit. axios's timeout alone
 * only notices silence, so a server sending one byte at a time could hold it open.
 */
function requestSignal(options: SafeFetchOptions): AbortSignal {
  const limit = AbortSignal.timeout(options.timeoutMs ?? DEFAULT_FETCH_TIMEOUT_MS);
  return options.signal ? AbortSignal.any([options.signal, limit]) : limit;
}

export interface SafeFetchResult {
  url: string;
  status: number;
  headers: Record<string, unknown>;
  body: string;
}

/** Map low-level network errors to messages that are safe to show to clients. */
export function toFetchError(err: unknown): ApiError {
  if (err instanceof ApiError) return err;
  const e = err as AxiosError & { code?: string; cause?: { code?: string } };
  const code = e?.code || e?.cause?.code;
  const message = String(e?.message || "");

  if (code === "EBLOCKEDADDRESS" || message.includes(BLOCKED_URL_MESSAGE)) {
    return new UrlSafetyError(BLOCKED_URL_MESSAGE);
  }
  if (code === "ECONNABORTED" || code === "ETIMEDOUT" || code === "ERR_CANCELED" || /timeout/i.test(message)) {
    return new ApiError(504, "upstream_timeout", "The website took too long to respond.");
  }
  if (/maxContentLength|maxBodyLength/i.test(message)) {
    return new ApiError(422, "response_too_large", "The page is too large to fetch.");
  }
  if (code === "ENOTFOUND" || code === "EAI_AGAIN") {
    return new ApiError(422, "dns_failure", "Could not resolve the website's host name.");
  }
  if (code === "ECONNREFUSED" || code === "ECONNRESET" || code === "EHOSTUNREACH") {
    return badGateway("Could not connect to the website.");
  }
  if (code && /^(CERT_|ERR_TLS|DEPTH_ZERO|SELF_SIGNED|UNABLE_TO_VERIFY)/.test(code)) {
    return badGateway("The website's TLS certificate could not be verified.");
  }
  return badGateway("Failed to fetch the requested URL.");
}

function isRedirect(status: number) {
  return status === 301 || status === 302 || status === 303 || status === 307 || status === 308;
}

/** GET a public URL as text. Throws ApiError on unsafe targets and network failures. */
export async function safeGet(rawUrl: string, options: SafeFetchOptions = {}): Promise<SafeFetchResult> {
  const maxRedirects = options.maxRedirects ?? DEFAULT_MAX_REDIRECTS;
  const maxBytes = options.maxBytes ?? DEFAULT_MAX_RESPONSE_BYTES;
  let current = await assertPublicUrl(rawUrl);
  options.signal?.throwIfAborted();

  for (let hop = 0; hop <= maxRedirects; hop++) {
    let res: AxiosResponse<string>;
    try {
      res = await axios.get<string>(current.href, {
        timeout: options.timeoutMs ?? DEFAULT_FETCH_TIMEOUT_MS,
        headers: options.headers,
        maxRedirects: 0,
        maxContentLength: maxBytes,
        maxBodyLength: maxBytes,
        responseType: "text",
        transformResponse: (data) => data,
        validateStatus: () => true,
        httpAgent,
        httpsAgent,
        proxy: false,
        signal: requestSignal(options),
      });
    } catch (err) {
      options.signal?.throwIfAborted();
      throw toFetchError(err);
    }

    const location = res.headers?.location;
    if (isRedirect(res.status) && typeof location === "string" && location) {
      let next: URL;
      try {
        next = new URL(location, current);
      } catch {
        throw badGateway("The website returned an invalid redirect.");
      }
      current = await assertPublicUrl(next.href);
      await options.beforeRedirect?.(current);
      options.signal?.throwIfAborted();
      continue;
    }

    return {
      url: current.href,
      status: res.status,
      headers: res.headers as Record<string, unknown>,
      body: typeof res.data === "string" ? res.data : String(res.data ?? ""),
    };
  }

  throw new ApiError(422, "too_many_redirects", "The page redirected too many times.");
}

export interface SafeRawResult {
  url: string;
  status: number;
  headers: Record<string, string>;
  body: Buffer;
}

/**
 * Generic request returning raw bytes, used to serve the headless browser's
 * network traffic so that every hop is validated by this module.
 */
export async function safeRequest(
  rawUrl: string,
  options: SafeFetchOptions & { method?: string; data?: Buffer | string | null } = {}
): Promise<SafeRawResult> {
  const maxRedirects = options.maxRedirects ?? DEFAULT_MAX_REDIRECTS;
  const maxBytes = options.maxBytes ?? DEFAULT_MAX_RESPONSE_BYTES;
  let method = (options.method || "GET").toUpperCase();
  let data = options.data ?? undefined;
  let current = await assertPublicUrl(rawUrl);
  options.signal?.throwIfAborted();

  for (let hop = 0; hop <= maxRedirects; hop++) {
    let res: AxiosResponse<ArrayBuffer>;
    try {
      res = await axios.request<ArrayBuffer>({
        url: current.href,
        method,
        data: method === "GET" || method === "HEAD" ? undefined : data,
        timeout: options.timeoutMs ?? DEFAULT_FETCH_TIMEOUT_MS,
        headers: options.headers,
        maxRedirects: 0,
        maxContentLength: maxBytes,
        maxBodyLength: maxBytes,
        responseType: "arraybuffer",
        validateStatus: () => true,
        httpAgent,
        httpsAgent,
        proxy: false,
        signal: requestSignal(options),
      });
    } catch (err) {
      options.signal?.throwIfAborted();
      throw toFetchError(err);
    }

    const location = res.headers?.location;
    if (isRedirect(res.status) && typeof location === "string" && location) {
      let next: URL;
      try {
        next = new URL(location, current);
      } catch {
        throw badGateway("The website returned an invalid redirect.");
      }
      current = await assertPublicUrl(next.href);
      await options.beforeRedirect?.(current);
      options.signal?.throwIfAborted();
      if (res.status === 301 || res.status === 302 || res.status === 303) {
        method = method === "HEAD" ? "HEAD" : "GET";
        data = undefined;
      }
      continue;
    }

    const headers: Record<string, string> = {};
    for (const [k, v] of Object.entries(res.headers || {})) {
      if (v === undefined || v === null) continue;
      headers[k.toLowerCase()] = Array.isArray(v) ? v.join("\n") : String(v);
    }
    return { url: current.href, status: res.status, headers, body: Buffer.from(res.data ?? []) };
  }

  throw new ApiError(422, "too_many_redirects", "The page redirected too many times.");
}

/** POST JSON to a public URL (webhooks). Redirects are not followed. */
export async function safePostJson(
  rawUrl: string,
  payload: unknown,
  options: SafeFetchOptions = {}
): Promise<{ status: number }> {
  const url = await assertPublicUrl(rawUrl, "webhookUrl");
  let res: AxiosResponse;
  try {
    res = await axios.post(url.href, payload, {
      timeout: options.timeoutMs ?? 10_000,
      headers: { "Content-Type": "application/json", ...options.headers },
      maxRedirects: 0,
      maxContentLength: 1024 * 1024,
      maxBodyLength: 1024 * 1024,
      validateStatus: () => true,
      httpAgent,
      httpsAgent,
      proxy: false,
    });
  } catch (err) {
    throw toFetchError(err);
  }
  if (res.status < 200 || res.status >= 300) {
    throw badGateway(`The webhook endpoint responded with HTTP ${res.status}.`);
  }
  return { status: res.status };
}
