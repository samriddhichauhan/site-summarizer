import { afterEach, describe, expect, it } from "vitest";
import {
  buildSessionCookie,
  createSessionToken,
  isDashboardAuthConfigured,
  SESSION_TTL_SECONDS,
  verifyDashboardPassword,
  verifySessionToken,
} from "@/lib/auth/session";
import {
  loginLockRemainingMs,
  recordLoginFailure,
  recordLoginSuccess,
  resetLoginThrottle,
} from "@/lib/auth/login-throttle";

const ORIGINAL_SECRET = process.env.SESSION_SECRET;
const ORIGINAL_ENV = process.env.NODE_ENV;

afterEach(() => {
  process.env.SESSION_SECRET = ORIGINAL_SECRET;
  (process.env as Record<string, string | undefined>).NODE_ENV = ORIGINAL_ENV;
  resetLoginThrottle();
});

describe("session tokens", () => {
  it("round-trips a valid token", () => {
    const token = createSessionToken();
    expect(verifySessionToken(token)).toMatchObject({ v: 1 });
  });

  it("rejects tampered payloads and signatures", () => {
    const token = createSessionToken();
    const [body, sig] = token.split(".");
    const forgedBody = Buffer.from(JSON.stringify({ v: 1, sid: "x", iat: 0, exp: 9_999_999_999 })).toString("base64url");
    expect(verifySessionToken(`${forgedBody}.${sig}`)).toBeNull();
    const flipped = (sig[0] === "A" ? "B" : "A") + sig.slice(1);
    expect(verifySessionToken(`${body}.${flipped}`)).toBeNull();
    expect(verifySessionToken(`${body}`)).toBeNull();
    expect(verifySessionToken("")).toBeNull();
    expect(verifySessionToken(null)).toBeNull();
  });

  it("rejects expired tokens", () => {
    const issued = Date.now() - (SESSION_TTL_SECONDS + 5) * 1000;
    expect(verifySessionToken(createSessionToken(issued))).toBeNull();
  });

  it("rejects tokens signed with a different secret", () => {
    const token = createSessionToken();
    process.env.SESSION_SECRET = "another-secret-another-secret-another-secret";
    expect(verifySessionToken(token)).toBeNull();
  });

  it("refuses to work with a missing or short secret", () => {
    process.env.SESSION_SECRET = "too-short";
    expect(isDashboardAuthConfigured()).toBe(false);
    expect(() => createSessionToken()).toThrow();
    expect(verifySessionToken("a.b")).toBeNull();
  });
});

describe("dashboard password", () => {
  it("accepts only the exact password", () => {
    expect(verifyDashboardPassword("correct horse battery staple")).toBe(true);
    expect(verifyDashboardPassword("correct horse battery stapl")).toBe(false);
    expect(verifyDashboardPassword("")).toBe(false);
    expect(verifyDashboardPassword(undefined)).toBe(false);
    expect(verifyDashboardPassword({})).toBe(false);
  });
});

describe("session cookie flags", () => {
  it("is HttpOnly and SameSite=Strict, and Secure in production", () => {
    const dev = buildSessionCookie("t");
    expect(dev).toContain("HttpOnly");
    expect(dev).toContain("SameSite=Strict");
    expect(dev).not.toContain("Secure");
    (process.env as Record<string, string>).NODE_ENV = "production";
    expect(buildSessionCookie("t")).toContain("Secure");
  });
});

describe("login throttle", () => {
  it("locks out after 5 failures and clears on success", () => {
    for (let i = 0; i < 4; i++) recordLoginFailure("ip-a");
    expect(loginLockRemainingMs("ip-a")).toBe(0);
    recordLoginFailure("ip-a");
    expect(loginLockRemainingMs("ip-a")).toBeGreaterThan(0);
    expect(loginLockRemainingMs("ip-b")).toBe(0);
    recordLoginSuccess("ip-a");
    expect(loginLockRemainingMs("ip-a")).toBe(0);
  });
});
