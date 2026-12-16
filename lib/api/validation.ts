import { badRequest, payloadTooLarge } from "@/lib/api/errors";

/**
 * Small, dependency-free request validation helpers. Every helper throws a
 * 400 ApiError with a message naming the offending field.
 */

export type JsonObject = Record<string, unknown>;

export const DEFAULT_MAX_BODY_BYTES = 1024 * 1024; // 1 MB
export const MAX_ID = 2_147_483_647;

/** Reads and parses a JSON object body, enforcing a byte limit while streaming. */
export async function readJsonBody(
  req: Request,
  { maxBytes = DEFAULT_MAX_BODY_BYTES, required = true }: { maxBytes?: number; required?: boolean } = {}
): Promise<JsonObject> {
  const declared = Number(req.headers.get("content-length"));
  if (Number.isFinite(declared) && declared > maxBytes) {
    throw payloadTooLarge(`Request body is too large (limit ${Math.round(maxBytes / 1024)} KB).`);
  }

  let text = "";
  if (req.body) {
    const reader = req.body.getReader();
    const chunks: Uint8Array[] = [];
    let total = 0;
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > maxBytes) {
        await reader.cancel().catch(() => undefined);
        throw payloadTooLarge(`Request body is too large (limit ${Math.round(maxBytes / 1024)} KB).`);
      }
      chunks.push(value);
    }
    text = Buffer.concat(chunks.map((c) => Buffer.from(c))).toString("utf8");
  }

  if (!text.trim()) {
    if (required) throw badRequest("A JSON request body is required.");
    return {};
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    throw badRequest("Request body must be valid JSON.");
  }
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    throw badRequest("Request body must be a JSON object.");
  }
  return parsed as JsonObject;
}

interface StringOptions {
  max?: number;
  min?: number;
  pattern?: RegExp;
  patternMessage?: string;
}

export function optionalString(value: unknown, field: string, opts: StringOptions = {}): string | undefined {
  if (value === undefined || value === null) return undefined;
  if (typeof value !== "string") throw badRequest(`'${field}' must be a string.`);
  const trimmed = value.trim();
  if (!trimmed) return undefined;
  const max = opts.max ?? 1000;
  if (trimmed.length > max) throw badRequest(`'${field}' must be at most ${max} characters.`);
  if (opts.min && trimmed.length < opts.min) throw badRequest(`'${field}' must be at least ${opts.min} characters.`);
  if (opts.pattern && !opts.pattern.test(trimmed)) {
    throw badRequest(opts.patternMessage || `'${field}' has an invalid format.`);
  }
  return trimmed;
}

export function requiredString(value: unknown, field: string, opts: StringOptions = {}): string {
  const result = optionalString(value, field, opts);
  if (result === undefined) throw badRequest(`'${field}' is required.`);
  return result;
}

export function optionalInt(
  value: unknown,
  field: string,
  { min = Number.MIN_SAFE_INTEGER, max = Number.MAX_SAFE_INTEGER }: { min?: number; max?: number } = {}
): number | undefined {
  if (value === undefined || value === null || value === "") return undefined;
  const n = typeof value === "string" && /^-?\d+$/.test(value.trim()) ? Number(value) : value;
  if (typeof n !== "number" || !Number.isInteger(n)) throw badRequest(`'${field}' must be an integer.`);
  if (n < min || n > max) throw badRequest(`'${field}' must be between ${min} and ${max}.`);
  return n;
}

export function requiredId(value: unknown, field = "id"): number {
  const id = optionalInt(value, field, { min: 1, max: MAX_ID });
  if (id === undefined) throw badRequest(`'${field}' is required.`);
  return id;
}

/** Optional ID that may also be explicitly null (e.g. "remove from collection"). */
export function optionalNullableId(value: unknown, field: string): number | null | undefined {
  if (value === null) return null;
  return optionalInt(value, field, { min: 1, max: MAX_ID });
}

export function optionalBoolean(value: unknown, field: string): boolean | undefined {
  if (value === undefined || value === null) return undefined;
  if (typeof value !== "boolean") throw badRequest(`'${field}' must be true or false.`);
  return value;
}

export function optionalEnum<T extends string>(value: unknown, field: string, allowed: readonly T[]): T | undefined {
  if (value === undefined || value === null || value === "") return undefined;
  if (typeof value !== "string" || !(allowed as readonly string[]).includes(value)) {
    throw badRequest(`'${field}' must be one of: ${allowed.join(", ")}.`);
  }
  return value as T;
}

export function optionalStringArray(
  value: unknown,
  field: string,
  { maxItems = 50, maxLength = 200 }: { maxItems?: number; maxLength?: number } = {}
): string[] | undefined {
  if (value === undefined || value === null) return undefined;
  if (!Array.isArray(value)) throw badRequest(`'${field}' must be an array of strings.`);
  if (value.length > maxItems) throw badRequest(`'${field}' may contain at most ${maxItems} items.`);
  return value.map((item, i) => {
    if (typeof item !== "string") throw badRequest(`'${field}[${i}]' must be a string.`);
    const trimmed = item.trim();
    if (trimmed.length > maxLength) throw badRequest(`'${field}[${i}]' must be at most ${maxLength} characters.`);
    return trimmed;
  });
}

export function optionalObject(value: unknown, field: string): JsonObject | undefined {
  if (value === undefined || value === null) return undefined;
  if (typeof value !== "object" || Array.isArray(value)) throw badRequest(`'${field}' must be an object.`);
  return value as JsonObject;
}

/** Ollama model names such as "phi:latest" or "library/llama3.1:8b". */
export function optionalModel(value: unknown, field = "model"): string | undefined {
  return optionalString(value, field, {
    max: 100,
    pattern: /^[A-Za-z0-9._:\/-]+$/,
    patternMessage: `'${field}' must be a valid model name.`,
  });
}

export function optionalHexColor(value: unknown, field = "color"): string | undefined {
  return optionalString(value, field, {
    max: 7,
    pattern: /^#[0-9a-fA-F]{6}$/,
    patternMessage: `'${field}' must be a hex colour like #6366f1.`,
  });
}

/** Reads a numeric ID from a dynamic route segment or query parameter. */
export function idParam(raw: string | null | undefined, field = "id"): number {
  if (raw === null || raw === undefined || !/^\d+$/.test(raw)) throw badRequest(`A valid numeric '${field}' is required.`);
  return requiredId(Number(raw), field);
}
