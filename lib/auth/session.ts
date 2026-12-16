import { createHash, createHmac, randomBytes, timingSafeEqual } from "node:crypto";

/**
 * Dashboard sessions: a stateless, HMAC-signed cookie.
 *
 * Configuration (both required, no defaults):
 *   DASHBOARD_PASSWORD  password for the web dashboard
 *   SESSION_SECRET      at least 32 random characters used to sign cookies
 *
 * Rotating SESSION_SECRET signs everyone out.
 */

export const SESSION_COOKIE = "df_session";
export const SESSION_TTL_SECONDS = 12 * 60 * 60;
const MIN_SECRET_LENGTH = 32;

interface SessionPayload {
  v: 1;
  sid: string;
  iat: number;
  exp: number;
}

function sessionSecret(): string | null {
  const secret = process.env.SESSION_SECRET;
  return secret && secret.length >= MIN_SECRET_LENGTH ? secret : null;
}

export function isDashboardAuthConfigured(): boolean {
  return Boolean(sessionSecret() && process.env.DASHBOARD_PASSWORD);
}

function sign(body: string, secret: string): string {
  return createHmac("sha256", secret).update(body).digest("base64url");
}

function safeEqual(a: string | Buffer, b: string | Buffer): boolean {
  const ba = Buffer.isBuffer(a) ? a : Buffer.from(a);
  const bb = Buffer.isBuffer(b) ? b : Buffer.from(b);
  return ba.length === bb.length && timingSafeEqual(ba, bb);
}

export function createSessionToken(nowMs = Date.now()): string {
  const secret = sessionSecret();
  if (!secret) throw new Error("SESSION_SECRET is not configured (min 32 characters).");
  const iat = Math.floor(nowMs / 1000);
  const payload: SessionPayload = {
    v: 1,
    sid: randomBytes(16).toString("base64url"),
    iat,
    exp: iat + SESSION_TTL_SECONDS,
  };
  const body = Buffer.from(JSON.stringify(payload)).toString("base64url");
  return `${body}.${sign(body, secret)}`;
}

export function verifySessionToken(token: string | null | undefined, nowMs = Date.now()): SessionPayload | null {
  const secret = sessionSecret();
  if (!secret || !token || token.length > 1024) return null;
  const [body, signature, extra] = token.split(".");
  if (!body || !signature || extra !== undefined) return null;
  if (!safeEqual(signature, sign(body, secret))) return null;
  try {
    const payload = JSON.parse(Buffer.from(body, "base64url").toString("utf8")) as SessionPayload;
    if (payload.v !== 1 || typeof payload.exp !== "number" || typeof payload.sid !== "string") return null;
    if (payload.exp <= Math.floor(nowMs / 1000)) return null;
    return payload;
  } catch {
    return null;
  }
}

/** Constant-time password check (both sides hashed so lengths always match). */
export function verifyDashboardPassword(candidate: unknown): boolean {
  const expected = process.env.DASHBOARD_PASSWORD;
  if (!expected || typeof candidate !== "string" || candidate.length > 1024) return false;
  const a = createHash("sha256").update(candidate).digest();
  const b = createHash("sha256").update(expected).digest();
  return timingSafeEqual(a, b);
}

function cookieIsSecure(): boolean {
  if (process.env.SESSION_COOKIE_SECURE === "false") return false;
  if (process.env.SESSION_COOKIE_SECURE === "true") return true;
  return process.env.NODE_ENV === "production";
}

export function buildSessionCookie(token: string): string {
  const parts = [
    `${SESSION_COOKIE}=${token}`,
    "Path=/",
    "HttpOnly",
    "SameSite=Strict",
    `Max-Age=${SESSION_TTL_SECONDS}`,
  ];
  if (cookieIsSecure()) parts.push("Secure");
  return parts.join("; ");
}

export function buildClearedSessionCookie(): string {
  const parts = [`${SESSION_COOKIE}=`, "Path=/", "HttpOnly", "SameSite=Strict", "Max-Age=0"];
  if (cookieIsSecure()) parts.push("Secure");
  return parts.join("; ");
}

export function readCookie(req: Request, name: string): string | null {
  const header = req.headers.get("cookie");
  if (!header) return null;
  for (const part of header.split(";")) {
    const idx = part.indexOf("=");
    if (idx === -1) continue;
    if (part.slice(0, idx).trim() === name) return part.slice(idx + 1).trim();
  }
  return null;
}
