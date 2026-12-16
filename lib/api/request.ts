/** Request metadata helpers shared by auth, logging and throttling. */

/**
 * Client IP. Forwarded headers can be forged by any client, so they are only
 * trusted when TRUST_PROXY=true (i.e. the app runs behind a reverse proxy that
 * overwrites them). Otherwise all clients share one bucket.
 */
export function clientIp(req: Request): string {
  if (process.env.TRUST_PROXY === "true") {
    const forwarded = req.headers.get("x-forwarded-for");
    if (forwarded) return forwarded.split(",")[0].trim().slice(0, 64);
    const realIp = req.headers.get("x-real-ip");
    if (realIp) return realIp.trim().slice(0, 64);
  }
  return "direct";
}

export function isSafeMethod(method: string): boolean {
  return method === "GET" || method === "HEAD" || method === "OPTIONS";
}
