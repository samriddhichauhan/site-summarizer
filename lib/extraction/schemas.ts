import { createHash } from "node:crypto";
import { SourceIndex } from "./grounding";
import {
  cleanText,
  nameOf,
  parseAvailability,
  parseCount,
  parseCurrency,
  parseDate,
  parseEmploymentType,
  parseHttpUrl,
  parsePrice,
  parseRating,
  parseSalary,
} from "./normalize";

export type SchemaType = "product" | "job" | "generic";

export interface ProductRecord {
  name: string;
  price: number | null;
  currency: string | null;
  priceText: string | null;
  rating: number | null;
  ratingCount: number | null;
  image: string | null;
  url: string | null;
  brand: string | null;
  availability: string | null;
  sku: string | null;
}

export interface JobRecord {
  title: string;
  company: string | null;
  location: string | null;
  remote: boolean | null;
  salaryText: string | null;
  salaryMin: number | null;
  salaryMax: number | null;
  salaryCurrency: string | null;
  salaryPeriod: string | null;
  employmentType: string | null;
  datePosted: string | null;
  url: string | null;
}

export type GenericRecord = Record<string, unknown>;
export type ExtractedRecord = ProductRecord | JobRecord | GenericRecord;

/**
 * Issue codes recorded while validating. "drop:*" means the whole record was
 * rejected; "clear:*" means one field was set to null.
 */
export type Issue =
  | "drop:not_object"
  | "drop:missing_name"
  | "drop:missing_title"
  | "drop:not_on_page"
  | "drop:empty"
  | "clear:price"
  | "clear:rating"
  | "clear:image"
  | "clear:url"
  | "clear:text"
  | "clear:salary"
  | "clear:date"
  | "clear:number";

export interface ValidationContext {
  baseUrl?: string;
  /** When set, every value must be found on the page (used for AI output). */
  source?: SourceIndex;
}

export interface ValidationResult<T> {
  record: T | null;
  issues: Issue[];
}

export function detectSchemaType(instruction: string): SchemaType {
  const text = instruction.toLowerCase();
  if (/\b(jobs?|careers?|vacanc(y|ies)|job (openings?|postings?|listings?|ads?)|open (roles|positions)|hiring)\b/.test(text)) {
    return "job";
  }
  if (/\b(products?|items? for sale|shop items?|store items?|catalog(ue)?|skus?)\b/.test(text)) return "product";
  return "generic";
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === "object" && !Array.isArray(value);
}

/** A text field that must be on the page when grounding is on. */
function groundedText(value: unknown, ctx: ValidationContext, issues: Issue[], max = 300): string | null {
  const text = cleanText(nameOf(value), max);
  if (!text) return null;
  if (ctx.source && !ctx.source.hasText(text)) {
    issues.push("clear:text");
    return null;
  }
  return text;
}

function groundedUrl(value: unknown, ctx: ValidationContext, issues: Issue[], code: "clear:image" | "clear:url"): string | null {
  const url = parseHttpUrl(value, ctx.baseUrl);
  if (!url) {
    if (value !== null && value !== undefined && value !== "") issues.push(code);
    return null;
  }
  if (ctx.source && !ctx.source.hasUrl(url)) {
    issues.push(code);
    return null;
  }
  return url;
}

export function validateProduct(raw: unknown, ctx: ValidationContext): ValidationResult<ProductRecord> {
  const issues: Issue[] = [];
  if (!isPlainObject(raw)) return { record: null, issues: ["drop:not_object"] };

  const name = cleanText(nameOf(raw.name ?? raw.title ?? raw.productName ?? raw.product), 300);
  if (!name) return { record: null, issues: ["drop:missing_name"] };
  if (ctx.source && !ctx.source.hasText(name)) return { record: null, issues: ["drop:not_on_page"] };

  let price = parsePrice(raw.price ?? raw.salePrice ?? raw.offerPrice ?? raw.cost, raw.currency ?? raw.priceCurrency);
  if (price && ctx.source && !ctx.source.hasText(price.text) && !ctx.source.hasNumber(price.amount)) {
    issues.push("clear:price");
    price = null;
  } else if (!price && raw.price !== undefined && raw.price !== null && raw.price !== "") {
    issues.push("clear:price");
  }

  let rating = parseRating(raw.rating ?? raw.ratingValue ?? raw.stars, raw.bestRating);
  if (rating && ctx.source && !ctx.source.hasText(rating.text) && !ctx.source.hasNumber(parseFloat(rating.text))) {
    issues.push("clear:rating");
    rating = null;
  }

  let ratingCount = parseCount(raw.ratingCount ?? raw.reviewCount ?? raw.reviews);
  if (ratingCount !== null && ctx.source && !ctx.source.hasNumber(ratingCount)) {
    issues.push("clear:number");
    ratingCount = null;
  }

  return {
    record: {
      name,
      price: price?.amount ?? null,
      currency: price ? price.currency ?? parseCurrency(raw.currency ?? raw.priceCurrency) : null,
      priceText: price?.text ?? null,
      rating: rating?.rating ?? null,
      ratingCount,
      image: groundedUrl(raw.image ?? raw.imageUrl ?? raw.image_url ?? raw.img, ctx, issues, "clear:image"),
      url: groundedUrl(raw.url ?? raw.link ?? raw.productUrl ?? raw.href, ctx, issues, "clear:url"),
      brand: groundedText(raw.brand ?? raw.manufacturer, ctx, issues, 150),
      availability: ctx.source
        ? (() => {
            const text = cleanText(raw.availability, 100);
            return text && ctx.source!.hasText(text) ? parseAvailability(text) : null;
          })()
        : parseAvailability(raw.availability),
      sku: groundedText(raw.sku ?? raw.mpn ?? raw.productId, ctx, issues, 100),
    },
    issues,
  };
}

export function validateJob(raw: unknown, ctx: ValidationContext): ValidationResult<JobRecord> {
  const issues: Issue[] = [];
  if (!isPlainObject(raw)) return { record: null, issues: ["drop:not_object"] };

  const title = cleanText(raw.title ?? raw.jobTitle ?? raw.position ?? raw.role ?? raw.name, 300);
  if (!title) return { record: null, issues: ["drop:missing_title"] };
  if (ctx.source && !ctx.source.hasText(title)) return { record: null, issues: ["drop:not_on_page"] };

  const location = groundedText(raw.location ?? raw.jobLocation ?? raw.city, ctx, issues, 200);

  let salary = parseSalary(raw.salary ?? raw.pay ?? raw.compensation ?? raw.salaryRange, raw.salaryCurrency ?? raw.currency);
  if (salary && ctx.source) {
    const numbersOnPage = [salary.min, salary.max].every((n) => n === null || ctx.source!.hasNumber(n));
    if (!ctx.source.hasText(salary.text) && !numbersOnPage) {
      issues.push("clear:salary");
      salary = null;
    }
  }

  let datePosted = parseDate(raw.datePosted ?? raw.posted ?? raw.date);
  if (datePosted && ctx.source) {
    const rawDate = cleanText(raw.datePosted ?? raw.posted ?? raw.date, 60);
    if (!rawDate || !ctx.source.hasText(rawDate)) {
      issues.push("clear:date");
      datePosted = null;
    }
  }

  let remote: boolean | null = typeof raw.remote === "boolean" ? raw.remote : null;
  if (remote === null && location && /\bremote\b/i.test(location)) remote = true;
  if (remote === true && ctx.source && !ctx.source.hasText("remote")) remote = null;

  const employmentRaw = cleanText(raw.employmentType ?? raw.type ?? raw.jobType, 100);
  const employmentType =
    employmentRaw && (!ctx.source || ctx.source.hasText(employmentRaw)) ? parseEmploymentType(employmentRaw) : null;

  return {
    record: {
      title,
      company: groundedText(raw.company ?? raw.companyName ?? raw.employer ?? raw.hiringOrganization, ctx, issues, 200),
      location,
      remote,
      salaryText: salary?.text ?? null,
      salaryMin: salary?.min ?? null,
      salaryMax: salary?.max ?? null,
      salaryCurrency: salary?.currency ?? null,
      salaryPeriod: salary?.period ?? null,
      employmentType,
      datePosted,
      url: groundedUrl(raw.url ?? raw.link ?? raw.applyUrl ?? raw.href, ctx, issues, "clear:url"),
    },
    issues,
  };
}

const MAX_GENERIC_KEYS = 40;

function sanitizeKey(key: string): string | null {
  const k = key.trim().slice(0, 64);
  return /^[\p{L}_][\p{L}\p{N} _.-]*$/u.test(k) ? k : null;
}

function validateGenericValue(value: unknown, ctx: ValidationContext, issues: Issue[], depth: number): unknown {
  if (typeof value === "boolean") return value;
  if (typeof value === "number") {
    if (!Number.isFinite(value)) return null;
    if (ctx.source && !ctx.source.hasNumber(value)) {
      issues.push("clear:number");
      return null;
    }
    return value;
  }
  if (typeof value === "string") {
    if (/^https?:\/\//i.test(value.trim())) return groundedUrl(value, ctx, issues, "clear:url");
    return groundedText(value, ctx, issues, 2_000);
  }
  if (Array.isArray(value)) {
    const items = value
      .slice(0, 50)
      .map((v) => (isPlainObject(v) || Array.isArray(v) ? null : validateGenericValue(v, ctx, issues, depth + 1)))
      .filter((v) => v !== null);
    return items.length ? items : null;
  }
  if (isPlainObject(value) && depth < 2) {
    const nested = validateGeneric(value, ctx, depth + 1);
    issues.push(...nested.issues.filter((i) => i.startsWith("clear:")));
    return nested.record;
  }
  return null;
}

export function validateGeneric(raw: unknown, ctx: ValidationContext, depth = 0): ValidationResult<GenericRecord> {
  if (typeof raw === "string") raw = { text: raw };
  if (!isPlainObject(raw)) return { record: null, issues: ["drop:not_object"] };
  const issues: Issue[] = [];
  const record: GenericRecord = {};
  let kept = 0;
  for (const [rawKey, value] of Object.entries(raw).slice(0, MAX_GENERIC_KEYS)) {
    const key = sanitizeKey(rawKey);
    if (!key) continue;
    const clean = validateGenericValue(value, ctx, issues, depth);
    record[key] = clean ?? null;
    if (clean !== null && clean !== undefined) kept++;
  }
  if (kept === 0) return { record: null, issues: ctx.source && issues.length ? ["drop:not_on_page"] : ["drop:empty"] };
  return { record, issues };
}

export function validateRecord(type: SchemaType, raw: unknown, ctx: ValidationContext): ValidationResult<ExtractedRecord> {
  if (type === "product") return validateProduct(raw, ctx);
  if (type === "job") return validateJob(raw, ctx);
  return validateGeneric(raw, ctx);
}

function key(text: unknown): string {
  return typeof text === "string" ? text.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim() : "";
}

function stableStringify(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(stableStringify).join(",")}]`;
  if (isPlainObject(value)) {
    return `{${Object.keys(value)
      .sort()
      .map((k) => `${JSON.stringify(k)}:${stableStringify(value[k])}`)
      .join(",")}}`;
  }
  return JSON.stringify(typeof value === "string" ? key(value) : value);
}

/** Identity of a record for duplicate detection. */
export function fingerprint(type: SchemaType, record: ExtractedRecord): string {
  let basis: string;
  if (type === "product") {
    const p = record as ProductRecord;
    basis = p.url ? `url:${p.url}` : `p:${key(p.name)}|${p.price ?? ""}|${p.currency ?? ""}|${key(p.sku)}`;
  } else if (type === "job") {
    const j = record as JobRecord;
    basis = j.url ? `url:${j.url}` : `j:${key(j.title)}|${key(j.company)}|${key(j.location)}`;
  } else {
    basis = stableStringify(record);
  }
  return createHash("sha256").update(basis).digest("hex").slice(0, 16);
}

export function dedupe<T extends ExtractedRecord>(type: SchemaType, records: T[]): { records: T[]; duplicates: number } {
  const seen = new Set<string>();
  const out: T[] = [];
  for (const r of records) {
    const fp = fingerprint(type, r);
    if (seen.has(fp)) continue;
    seen.add(fp);
    out.push(r);
  }
  return { records: out, duplicates: records.length - out.length };
}
