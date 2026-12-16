/**
 * In-memory brute-force protection for the dashboard login.
 * After MAX_FAILURES failed attempts within WINDOW_MS, the client is locked
 * out for LOCK_MS. State is per server process and resets on restart.
 */

const MAX_FAILURES = 5;
const WINDOW_MS = 15 * 60 * 1000;
const LOCK_MS = 15 * 60 * 1000;
const MAX_TRACKED = 10_000;

interface Entry {
  failures: number;
  windowStart: number;
  lockedUntil: number;
}

const entries = new Map<string, Entry>();

export function loginLockRemainingMs(clientKey: string, now = Date.now()): number {
  const entry = entries.get(clientKey);
  if (!entry) return 0;
  return entry.lockedUntil > now ? entry.lockedUntil - now : 0;
}

export function recordLoginFailure(clientKey: string, now = Date.now()): void {
  if (entries.size >= MAX_TRACKED && !entries.has(clientKey)) {
    const oldest = entries.keys().next().value;
    if (oldest !== undefined) entries.delete(oldest);
  }
  const entry = entries.get(clientKey);
  if (!entry || now - entry.windowStart > WINDOW_MS) {
    entries.set(clientKey, { failures: 1, windowStart: now, lockedUntil: 0 });
    return;
  }
  entry.failures += 1;
  if (entry.failures >= MAX_FAILURES) {
    entry.lockedUntil = now + LOCK_MS;
    entry.failures = 0;
    entry.windowStart = now;
  }
}

export function recordLoginSuccess(clientKey: string): void {
  entries.delete(clientKey);
}

export function resetLoginThrottle(): void {
  entries.clear();
}
