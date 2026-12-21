import { randomUUID } from "node:crypto";
import { NextResponse } from "next/server";
import { ApiError, forbidden } from "@/lib/api/errors";
import { AI_HTTP_STATUS, AiCallError } from "@/lib/ai/errors";
import { authenticateRequest, RateLimitedError, type Principal } from "@/lib/auth/authenticate";
import { clientIp, isSafeMethod } from "@/lib/api/request";
import { logger } from "@/lib/logger";
import { ApiKeyService, type ApiKeyScope } from "@/services/api-key.service";

/**
 * Access levels:
 *  - "public":  no credentials (login endpoint, API docs).
 *  - "session": dashboard only. Requires the signed-in dashboard session
 *               cookie; API keys are refused. Used for the internal dashboard
 *               API and for managing API keys and integration credentials.
 *  - "api":     developer API. Accepts the dashboard session or an API key
 *               that carries the required scope.
 */
export type RouteAccess = "public" | "session" | "api";

export interface RouteOptions {
  access: RouteAccess;
  /** Route pattern used in logs, e.g. "/api/v1/scrape". */
  route: string;
  /** Scope an API key needs. Defaults to "read" for GET/HEAD, otherwise "write". */
  scope?: ApiKeyScope;
}

export interface RouteContext<P> {
  req: Request;
  params: P;
  principal: Principal | null;
  requestId: string;
}

type NextRouteContext<P> = { params?: Promise<P> };
// `any` is required here: Next.js checks each route's context type against its own
// generated param types, and `unknown` would fail that check.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type RouteHandler = ((req: Request, ctx: NextRouteContext<any>) => Promise<Response>) & {
  [ROUTE_OPTIONS]?: RouteOptions;
};

export const ROUTE_OPTIONS = Symbol.for("dataforge.routeOptions");

/** Requests slower than this are logged as warnings (API_SLOW_MS, default 10 seconds). */
function slowRequestMs(): number {
  const configured = Number(process.env.API_SLOW_MS);
  return Number.isFinite(configured) && configured > 0 ? configured : 10_000;
}

export function getRouteOptions(handler: unknown): RouteOptions | undefined {
  return (handler as RouteHandler | undefined)?.[ROUTE_OPTIONS];
}

export function errorBody(err: ApiError, requestId: string) {
  return {
    success: false,
    message: err.message,
    code: err.code,
    requestId,
    ...(err.details !== undefined ? { details: err.details } : {}),
  };
}

function mapKnownError(err: unknown): ApiError | null {
  if (err instanceof ApiError) return err;
  if (err instanceof AiCallError) return new ApiError(AI_HTTP_STATUS[err.code], err.code, err.message);
  const code = (err as { code?: unknown })?.code;
  if (code === "P2025") return new ApiError(404, "not_found", "Resource not found.");
  if (code === "P2002") return new ApiError(409, "conflict", "A resource with this value already exists.");
  if (code === "P2003") return new ApiError(400, "bad_request", "A referenced resource does not exist.");
  return null;
}

export function toErrorResponse(err: unknown, requestId: string, route: string, method: string): Response {
  const known = mapKnownError(err);
  if (known) {
    if (known.status === 401 || known.status === 403) {
      logger.warn("api.auth_rejected", { requestId, route, method, status: known.status, code: known.code });
    } else if (known.status >= 500) {
      logger.error("api.upstream_error", { requestId, route, method, status: known.status, code: known.code });
    }
    return NextResponse.json(errorBody(known, requestId), {
      status: known.status,
      headers: { "x-request-id": requestId },
    });
  }

  // Unknown failure: full detail to the server log, nothing internal to the client.
  logger.error("api.unhandled_error", { requestId, route, method, error: err });
  const generic = new ApiError(500, "internal_error", "An unexpected error occurred. Please try again later.");
  return NextResponse.json(errorBody(generic, requestId), {
    status: 500,
    headers: { "x-request-id": requestId },
  });
}

function requiredScope(options: RouteOptions, method: string): ApiKeyScope {
  return options.scope ?? (isSafeMethod(method) ? "read" : "write");
}

function enforceAccess(options: RouteOptions, principal: Principal, method: string) {
  if (options.access === "session" && principal.type !== "session") {
    throw forbidden("This endpoint is only available to the signed-in dashboard, not to API keys.");
  }
  if (options.access === "api" && principal.type === "apiKey") {
    const scope = requiredScope(options, method);
    if (!principal.scopes.includes(scope)) {
      throw forbidden(`This API key does not have the '${scope}' scope.`);
    }
  }
}

/**
 * Cookie-authenticated state changes must come from this app's own pages.
 * SameSite=Strict already blocks most cross-site requests; this also
 * rejects any request whose Origin / Sec-Fetch-Site says it is cross-site.
 */
function assertSameOrigin(req: Request) {
  const fetchSite = req.headers.get("sec-fetch-site");
  if (fetchSite && fetchSite !== "same-origin" && fetchSite !== "none") {
    throw forbidden("Cross-site requests are not allowed.");
  }
  const origin = req.headers.get("origin");
  if (origin) {
    const host = req.headers.get("x-forwarded-host") || req.headers.get("host");
    let originHost: string | null = null;
    try {
      originHost = new URL(origin).host;
    } catch {
      originHost = null;
    }
    if (!host || originHost !== host) throw forbidden("Cross-site requests are not allowed.");
  }
}

/**
 * Wraps a route handler with authentication, authorization, CSRF protection,
 * consistent error responses, request IDs and API usage logging.
 */
export function apiRoute<P = Record<string, string>>(
  options: RouteOptions,
  handler: (ctx: RouteContext<P>) => Promise<Response> | Response
): RouteHandler {
  const wrapped: RouteHandler = async (req: Request, nextCtx: NextRouteContext<P>) => {
    const requestId = randomUUID();
    const startedAt = Date.now();
    let principal: Principal | null = null;
    let loggedKeyId: number | null = null;
    let status = 500;

    try {
      if (options.access !== "public") {
        principal = await authenticateRequest(req);
        if (principal.type === "apiKey") loggedKeyId = principal.keyId;
        enforceAccess(options, principal, req.method);
        if (principal.type === "session" && !isSafeMethod(req.method)) assertSameOrigin(req);
      }

      const params = (nextCtx?.params ? await nextCtx.params : {}) as P;
      const response = await handler({ req, params, principal, requestId });
      status = response.status;
      try {
        response.headers.set("x-request-id", requestId);
      } catch {
        // Some responses have immutable headers; the ID is optional.
      }
      return response;
    } catch (err) {
      if (err instanceof RateLimitedError) loggedKeyId = err.keyId;
      const response = toErrorResponse(err, requestId, options.route, req.method);
      status = response.status;
      return response;
    } finally {
      const durationMs = Date.now() - startedAt;
      const fields = { requestId, route: options.route, method: req.method, status, durationMs };
      if (durationMs >= slowRequestMs()) logger.warn("api.slow_request", fields);
      else logger.debug("api.request", fields);
      if (loggedKeyId !== null && status !== 429) {
        await ApiKeyService.logRequest(
          loggedKeyId,
          options.route,
          req.method,
          status,
          durationMs,
          clientIp(req)
        );
      }
    }
  };

  wrapped[ROUTE_OPTIONS] = options;
  return wrapped;
}
