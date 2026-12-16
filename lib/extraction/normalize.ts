/**
 * Field parsers for extracted records. Each returns null when the input does
 * not contain a usable value; none of them ever substitutes a default.
 */

const PLACEHOLDERS = new Set([
  "", "-", "--", "n/a", "na", "none", "null", "undefined", "unknown", "nil",
  "not specified", "not available", "not provided", "not listed", "not mentioned", "tbd", "...",
]);

/** Trimmed, whitespace-collapsed string, or null for empty/placeholder values. */
export function cleanText(value: unknown, max = 500): string | null {
  if (typeof value === "number" && Number.isFinite(value)) return String(value);
  if (typeof value !== "string") return null;
  const text = value.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();
  if (PLACEHOLDERS.has(text.toLowerCase())) return null;
  return text.length > max ? `${text.slice(0, max - 1)}…` : text;
}

/** Reads `value.name` when a field is an object (schema.org style), else the value itself. */
export function nameOf(value: unknown): unknown {
  if (Array.isArray(value)) return nameOf(value[0]);
  if (value && typeof value === "object" && "name" in value) return (value as { name: unknown }).name;
  return value;
}

const CURRENCY_SYMBOLS: [RegExp, string][] = [
  [/R\$/, "BRL"],
  [/C\$|CA\$/, "CAD"],
  [/A\$|AU\$/, "AUD"],
  [/NZ\$/, "NZD"],
  [/HK\$/, "HKD"],
  [/US\$/, "USD"],
  [/\$/, "USD"],
  [/€/, "EUR"],
  [/£/, "GBP"],
  [/¥|円/, "JPY"],
  [/₹|\bRs\.?(?=\s?\d)/, "INR"],
  [/₩/, "KRW"],
  [/₽/, "RUB"],
  [/₺/, "TRY"],
  [/₪/, "ILS"],
  [/₫/, "VND"],
  [/₱/, "PHP"],
  [/zł/, "PLN"],
];
const CURRENCY_CODES = new Set([
  "USD", "EUR", "GBP", "JPY", "INR", "CAD", "AUD", "NZD", "CHF", "CNY", "HKD", "SGD", "SEK", "NOK", "DKK",
  "PLN", "CZK", "HUF", "BRL", "MXN", "ZAR", "KRW", "RUB", "TRY", "ILS", "AED", "SAR", "THB", "VND", "PHP", "IDR", "MYR",
]);

export function parseCurrency(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const code = value.toUpperCase().match(/\b[A-Z]{3}\b/g)?.find((c) => CURRENCY_CODES.has(c));
  if (code) return code;
  for (const [re, iso] of CURRENCY_SYMBOLS) if (re.test(value)) return iso;
  return null;
}

/** Parses "1,299.99", "1.299,99", "1 299", "12.5k". Returns null for anything else. */
export function parseNumber(value: unknown): number | null {
  if (typeof value === "number") return Number.isFinite(value) ? value : null;
  if (typeof value !== "string") return null;
  const match = value.match(/\d[\d.,\s  ']*\d|\d/);
  if (!match) return null;
  let token = match[0].replace(/[\s  ']/g, "");
  const lastComma = token.lastIndexOf(",");
  const lastDot = token.lastIndexOf(".");
  if (lastComma !== -1 && lastDot !== -1) {
    // Whichever separator comes last is the decimal point.
    token = lastComma > lastDot ? token.replace(/\./g, "").replace(",", ".") : token.replace(/,/g, "");
  } else if (lastComma !== -1) {
    const decimals = token.length - lastComma - 1;
    token = decimals === 2 && token.split(",").length === 2 ? token.replace(",", ".") : token.replace(/,/g, "");
  } else if (lastDot !== -1 && token.split(".").length > 2) {
    token = token.replace(/\./g, "");
  }
  let n = Number(token);
  if (!Number.isFinite(n)) return null;
  const after = value.slice((match.index ?? 0) + match[0].length);
  if (/^\s*k\b/i.test(after)) n *= 1_000;
  else if (/^\s*(m|mm)\b/i.test(after)) n *= 1_000_000;
  return n;
}

export interface ParsedPrice {
  amount: number;
  currency: string | null;
  text: string;
}

export function parsePrice(value: unknown, currencyHint?: unknown): ParsedPrice | null {
  if (value === null || value === undefined || value === "") return null;
  const text = typeof value === "number" ? String(value) : cleanText(value, 100);
  if (!text) return null;
  if (/^(free|gratis)$/i.test(text)) return { amount: 0, currency: parseCurrency(currencyHint), text };
  const amount = parseNumber(text);
  if (amount === null || amount < 0 || amount > 1e9) return null;
  return { amount: Math.round(amount * 100) / 100, currency: parseCurrency(text) ?? parseCurrency(currencyHint), text };
}

/** Ratings are returned on a 0–5 scale; "8/10" becomes 4. Out-of-range values are rejected. */
export function parseRating(value: unknown, bestRating?: unknown): { rating: number; text: string } | null {
  if (value === null || value === undefined || value === "") return null;
  const text = typeof value === "number" ? String(value) : cleanText(value, 60);
  if (!text) return null;
  const rating = parseNumber(text);
  if (rating === null) return null;
  const scaleMatch = text.match(/(?:\/|out of|of)\s*(\d+(?:\.\d+)?)/i);
  const scale = scaleMatch ? Number(scaleMatch[1]) : parseNumber(bestRating) ?? 5;
  if (!scale || rating < 0 || rating > scale) return null;
  return { rating: Math.round(((rating * 5) / scale) * 100) / 100, text };
}

export function parseCount(value: unknown): number | null {
  const n = parseNumber(value);
  return n !== null && Number.isInteger(n) && n >= 0 && n < 1e10 ? n : null;
}

/** Absolute http(s) URL resolved against the page URL; anything else is null. */
export function parseHttpUrl(value: unknown, base?: string): string | null {
  const raw = Array.isArray(value) ? value[0] : value;
  const candidate =
    raw && typeof raw === "object" && "url" in raw ? (raw as { url: unknown }).url : raw;
  if (typeof candidate !== "string" || !candidate.trim()) return null;
  try {
    const url = new URL(candidate.trim(), base);
    return url.protocol === "http:" || url.protocol === "https:" ? url.href : null;
  } catch {
    return null;
  }
}

/** ISO date (YYYY-MM-DD) for parseable absolute dates between 1990 and two years from now. */
export function parseDate(value: unknown): string | null {
  if (typeof value !== "string" || !value.trim()) return null;
  const text = value.trim();
  const time = Date.parse(text);
  if (Number.isNaN(time)) return null;
  // Keep the calendar date as written: an ISO prefix is taken literally, and other
  // formats ("March 14, 2026") are read in local time, so no time-zone shift occurs.
  const iso = text.match(/^(\d{4})-(\d{2})-(\d{2})/);
  const d = new Date(time);
  const [year, month, day] = iso
    ? [Number(iso[1]), Number(iso[2]), Number(iso[3])]
    : [d.getFullYear(), d.getMonth() + 1, d.getDate()];
  if (year < 1990 || year > new Date().getFullYear() + 2) return null;
  return `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
}

const AVAILABILITY: [RegExp, string][] = [
  [/out ?of ?stock|sold ?out|unavailable/i, "OutOfStock"],
  [/pre-?order/i, "PreOrder"],
  [/back-?order/i, "BackOrder"],
  [/limited/i, "LimitedAvailability"],
  [/discontinued/i, "Discontinued"],
  [/in ?stock|available/i, "InStock"],
];

export function parseAvailability(value: unknown): string | null {
  const text = cleanText(value, 100);
  if (!text) return null;
  for (const [re, label] of AVAILABILITY) if (re.test(text)) return label;
  return null;
}

const EMPLOYMENT_TYPES: [RegExp, string][] = [
  [/full[\s_-]?time/i, "Full-time"],
  [/part[\s_-]?time/i, "Part-time"],
  [/contract(or)?|freelance/i, "Contract"],
  [/temporary|temp\b/i, "Temporary"],
  [/intern(ship)?/i, "Internship"],
  [/volunteer/i, "Volunteer"],
  [/per[\s_-]?diem/i, "Per diem"],
];

export function parseEmploymentType(value: unknown): string | null {
  const text = Array.isArray(value) ? value.map((v) => cleanText(v)).filter(Boolean).join(", ") : cleanText(value, 100);
  if (!text) return null;
  const found = EMPLOYMENT_TYPES.filter(([re]) => re.test(text)).map(([, label]) => label);
  return found.length ? Array.from(new Set(found)).join(", ") : null;
}

export interface ParsedSalary {
  min: number | null;
  max: number | null;
  currency: string | null;
  period: "hour" | "day" | "week" | "month" | "year" | null;
  text: string;
}

function parsePeriod(text: string): ParsedSalary["period"] {
  if (/\b(hour|hourly|hr)\b|\/\s?h\b/i.test(text)) return "hour";
  if (/\b(day|daily)\b/i.test(text)) return "day";
  if (/\b(week|weekly|wk)\b/i.test(text)) return "week";
  if (/\b(month|monthly|mo)\b/i.test(text)) return "month";
  if (/\b(year|yearly|annual|annually|annum|yr|p\.?a\.?)\b/i.test(text)) return "year";
  return null;
}

/** "$120,000 - $150,000 a year", "£40k–£50k", "$25/hr". Returns null when no number is present. */
export function parseSalary(value: unknown, currencyHint?: unknown): ParsedSalary | null {
  const text = cleanText(value, 200);
  if (!text) return null;
  const parts = text.split(/\s*(?:-|–|—|to)\s*(?=[^\d]{0,4}\d)/i).slice(0, 2);
  const numbers = parts.map((p) => parseNumber(p)).filter((n): n is number => n !== null && n > 0 && n < 1e8);
  if (numbers.length === 0) return null;
  // "40-50k": the suffix on the upper bound applies to both.
  if (numbers.length === 2 && numbers[1] >= 1000 && numbers[0] < 1000 && /k\b/i.test(parts[1])) numbers[0] *= 1000;
  const [a, b] = numbers;
  return {
    min: b !== undefined ? Math.min(a, b) : a,
    max: b !== undefined ? Math.max(a, b) : null,
    currency: parseCurrency(text) ?? parseCurrency(currencyHint),
    period: parsePeriod(text),
    text,
  };
}
