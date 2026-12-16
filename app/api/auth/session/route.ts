import { NextResponse } from "next/server";
import { apiRoute } from "@/lib/api/handler";
import { ApiError, serviceUnavailable, unauthorized } from "@/lib/api/errors";
import { readJsonBody } from "@/lib/api/validation";
import { clientIp } from "@/lib/api/request";
import { logger } from "@/lib/logger";
import {
  buildClearedSessionCookie,
  buildSessionCookie,
  createSessionToken,
  isDashboardAuthConfigured,
  readCookie,
  SESSION_COOKIE,
  verifyDashboardPassword,
  verifySessionToken,
} from "@/lib/auth/session";
import { loginLockRemainingMs, recordLoginFailure, recordLoginSuccess } from "@/lib/auth/login-throttle";

/** Dashboard session status. Public: tells the UI whether to show the login screen. */
export const GET = apiRoute({ access: "public", route: "/api/auth/session" }, async ({ req }) => {
  const session = verifySessionToken(readCookie(req, SESSION_COOKIE));
  return NextResponse.json({
    success: true,
    authenticated: Boolean(session),
    configured: isDashboardAuthConfigured(),
    expiresAt: session ? new Date(session.exp * 1000).toISOString() : null,
  });
});

/** Sign in with the dashboard password. Sets an HttpOnly session cookie. */
export const POST = apiRoute({ access: "public", route: "/api/auth/session" }, async ({ req }) => {
  if (!isDashboardAuthConfigured()) {
    logger.error("auth.not_configured", { hint: "Set DASHBOARD_PASSWORD and SESSION_SECRET (32+ chars)." });
    throw serviceUnavailable(
      "Dashboard sign-in is not configured. Set DASHBOARD_PASSWORD and SESSION_SECRET on the server."
    );
  }

  const ip = clientIp(req);
  const lockedMs = loginLockRemainingMs(ip);
  if (lockedMs > 0) {
    const minutes = Math.ceil(lockedMs / 60000);
    throw new ApiError(429, "rate_limited", `Too many failed sign-in attempts. Try again in ${minutes} minute(s).`);
  }

  const body = await readJsonBody(req, { maxBytes: 4 * 1024 });
  if (!verifyDashboardPassword(body.password)) {
    recordLoginFailure(ip);
    logger.warn("auth.login_failed", { ip });
    throw unauthorized("Incorrect password.");
  }

  recordLoginSuccess(ip);
  logger.info("auth.login_succeeded", { ip });
  const response = NextResponse.json({ success: true, authenticated: true });
  response.headers.append("Set-Cookie", buildSessionCookie(createSessionToken()));
  return response;
});

/** Sign out. */
export const DELETE = apiRoute({ access: "public", route: "/api/auth/session" }, async () => {
  const response = NextResponse.json({ success: true, authenticated: false });
  response.headers.append("Set-Cookie", buildClearedSessionCookie());
  return response;
});
