import { ApiKeyService, type ApiKeyScope } from "@/services/api-key.service";
import { ApiError, unauthorized } from "@/lib/api/errors";
import { readCookie, SESSION_COOKIE, verifySessionToken } from "@/lib/auth/session";

export type Principal =
  | { type: "session"; sessionId: string }
  | { type: "apiKey"; keyId: number; keyPrefix: string; scopes: ApiKeyScope[] };

/** Raw API key from `x-api-key` or `Authorization: Bearer <key>`. */
export function readPresentedApiKey(req: Request): string | null {
  const header = req.headers.get("x-api-key");
  if (header && header.trim()) return header.trim();
  const authorization = req.headers.get("authorization");
  if (authorization && /^bearer\s+/i.test(authorization)) {
    const token = authorization.replace(/^bearer\s+/i, "").trim();
    return token || null;
  }
  return null;
}

export class RateLimitedError extends ApiError {
  readonly keyId: number;
  constructor(keyId: number) {
    super(429, "rate_limited", "Rate limit exceeded for this API key. Please slow down.");
    this.keyId = keyId;
  }
}

/**
 * Identifies the caller. An API key, when presented, always wins and must be
 * valid (a bad key is rejected even if a session cookie is also present).
 * Throws 401 when no valid credential is supplied. There is no dev bypass.
 */
export async function authenticateRequest(req: Request): Promise<Principal> {
  const presentedKey = readPresentedApiKey(req);
  if (presentedKey) {
    const result = await ApiKeyService.authenticate(presentedKey);
    if (result.status === "invalid") throw unauthorized("Invalid or revoked API key.");
    if (result.status === "rate_limited") throw new RateLimitedError(result.key.id);
    return { type: "apiKey", keyId: result.key.id, keyPrefix: result.key.keyPrefix, scopes: result.key.scopes };
  }

  const session = verifySessionToken(readCookie(req, SESSION_COOKIE));
  if (session) return { type: "session", sessionId: session.sid };

  throw unauthorized(
    "Authentication required. Sign in to the dashboard, or send an API key in the 'x-api-key' header."
  );
}
