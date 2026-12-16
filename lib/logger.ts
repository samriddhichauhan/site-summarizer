/**
 * Minimal structured server logger that never writes secrets.
 *
 * - Object keys that look sensitive (password, secret, token, api key, cookie,
 *   authorization...) are replaced with "[redacted]".
 * - Any DataForge API key found inside a string is cut down to its public prefix.
 */

type Level = "debug" | "info" | "warn" | "error";

const LEVEL_ORDER: Record<Level | "silent", number> = {
  debug: 10,
  info: 20,
  warn: 30,
  error: 40,
  silent: 100,
};

const SENSITIVE_KEY =
  /pass(word)?|secret|token|authorization|cookie|api[-_]?key|^key$|keyhash|rawkey|webhookurl|credential/i;
const API_KEY_PATTERN = /df_live_[A-Za-z0-9]{4,}/g;

function maskApiKeys(text: string): string {
  return text.replace(API_KEY_PATTERN, (match) => `${match.slice(0, 16)}...[redacted]`);
}

export function redact(value: unknown, depth = 0): unknown {
  if (depth > 6) return "[truncated]";
  if (typeof value === "string") return maskApiKeys(value);
  if (value instanceof Error) {
    return {
      name: value.name,
      message: maskApiKeys(value.message),
      code: (value as { code?: unknown }).code,
      stack: value.stack ? maskApiKeys(value.stack) : undefined,
    };
  }
  if (Array.isArray(value)) return value.slice(0, 50).map((v) => redact(v, depth + 1));
  if (value && typeof value === "object") {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      out[k] = SENSITIVE_KEY.test(k) ? "[redacted]" : redact(v, depth + 1);
    }
    return out;
  }
  return value;
}

function currentLevel(): number {
  const configured = (process.env.LOG_LEVEL || "info").toLowerCase() as Level | "silent";
  return LEVEL_ORDER[configured] ?? LEVEL_ORDER.info;
}

function write(level: Level, event: string, fields: Record<string, unknown> = {}) {
  if (LEVEL_ORDER[level] < currentLevel()) return;
  const line = JSON.stringify({
    ts: new Date().toISOString(),
    level,
    event,
    ...(redact(fields) as Record<string, unknown>),
  });
  if (level === "error") console.error(line);
  else if (level === "warn") console.warn(line);
  else console.log(line);
}

export const logger = {
  debug: (event: string, fields?: Record<string, unknown>) => write("debug", event, fields),
  info: (event: string, fields?: Record<string, unknown>) => write("info", event, fields),
  warn: (event: string, fields?: Record<string, unknown>) => write("warn", event, fields),
  error: (event: string, fields?: Record<string, unknown>) => write("error", event, fields),
};
