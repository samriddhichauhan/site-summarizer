import { ExtractedSmartData } from "@/types/scraper";
import { aiConfig } from "@/lib/ai/config";
import { AI_HTTP_STATUS, AiCallError, AiErrorCode } from "@/lib/ai/errors";
import { buildExtractionPrompt, runExtractionModel } from "./ai";
import { SourceIndex } from "./grounding";
import { dedupe, detectSchemaType, ExtractedRecord, Issue, SchemaType, validateRecord } from "./schemas";
import { recordsFromJsonLd } from "./structured-data";

export type { SchemaType, ExtractedRecord } from "./schemas";

export type ExtractionStatus = "success" | "empty" | "failed" | "unavailable";
export type ExtractionMethod = "structured-data" | "ai" | "none";
export type ExtractionErrorCode = AiErrorCode | "no_content";

export interface ExtractionInput {
  /** Page text the records must come from. */
  text: string;
  instruction: string;
  model?: string;
  /** Page URL, for resolving relative links. */
  baseUrl?: string;
  /** Raw HTML, used to confirm image/link URLs really are on the page. */
  html?: string;
  smartData?: ExtractedSmartData;
  timeoutMs?: number;
}

export interface ExtractionOutcome {
  status: ExtractionStatus;
  method: ExtractionMethod;
  schemaType: SchemaType;
  model: string | null;
  items: ExtractedRecord[];
  /** Items the source produced before validation. */
  candidateCount: number;
  droppedCount: number;
  duplicatesRemoved: number;
  warnings: string[];
  errorCode?: ExtractionErrorCode;
  errorMessage?: string;
}

const MAX_PROMPT_TEXT = 12_000;

const ISSUE_MESSAGES: Record<Issue, (n: number) => string> = {
  "drop:not_object": (n) => `${n} item(s) were not objects and were discarded.`,
  "drop:missing_name": (n) => `${n} item(s) had no product name and were discarded.`,
  "drop:missing_title": (n) => `${n} item(s) had no job title and were discarded.`,
  "drop:not_on_page": (n) => `${n} item(s) were discarded because they do not appear on the page.`,
  "drop:empty": (n) => `${n} item(s) had no usable values and were discarded.`,
  "clear:price": (n) => `Price removed from ${n} item(s): not a valid price or not shown on the page.`,
  "clear:rating": (n) => `Rating removed from ${n} item(s): not a valid rating or not shown on the page.`,
  "clear:image": (n) => `Image removed from ${n} item(s): not a valid image URL from the page.`,
  "clear:url": (n) => `Link removed from ${n} item(s): not a valid URL from the page.`,
  "clear:text": (n) => `${n} text field(s) set to null because the value is not on the page.`,
  "clear:salary": (n) => `Salary removed from ${n} item(s): not shown on the page.`,
  "clear:date": (n) => `Date removed from ${n} item(s): not a valid date shown on the page.`,
  "clear:number": (n) => `${n} number field(s) set to null because the value is not on the page.`,
};

function summarizeIssues(issues: Issue[]): string[] {
  const counts = new Map<Issue, number>();
  for (const i of issues) counts.set(i, (counts.get(i) ?? 0) + 1);
  return Array.from(counts, ([issue, n]) => ISSUE_MESSAGES[issue](n));
}

function validateAll(
  schemaType: SchemaType,
  raw: unknown[],
  ctx: Parameters<typeof validateRecord>[2]
): { items: ExtractedRecord[]; dropped: number; duplicates: number; issues: Issue[] } {
  const issues: Issue[] = [];
  const valid: ExtractedRecord[] = [];
  for (const candidate of raw.slice(0, 500)) {
    const result = validateRecord(schemaType, candidate, ctx);
    issues.push(...result.issues);
    if (result.record) valid.push(result.record);
  }
  const { records, duplicates } = dedupe(schemaType, valid);
  return { items: records, dropped: raw.length - valid.length, duplicates, issues };
}

/**
 * Extracts structured records from page content.
 *
 * 1. Products and jobs are first read from the page's schema.org JSON-LD.
 * 2. Otherwise the AI model is asked, and every value it returns is validated
 *    and checked against the page text; values that are not on the page are
 *    removed, and items whose main field is not on the page are discarded.
 * 3. If the model is unavailable or its output is unusable, the outcome says
 *    so with no items. Nothing is ever filled in with sample data.
 */
export async function extractStructuredData(input: ExtractionInput): Promise<ExtractionOutcome> {
  const schemaType = detectSchemaType(input.instruction);
  const model = input.model || aiConfig.chatModel();
  const base = {
    schemaType,
    candidateCount: 0,
    droppedCount: 0,
    duplicatesRemoved: 0,
  };

  const text = input.text?.trim() ?? "";
  if (!text) {
    return {
      ...base,
      status: "failed",
      method: "none",
      model: null,
      items: [],
      warnings: [],
      errorCode: "no_content",
      errorMessage: "There is no page content to extract from.",
    };
  }

  // 1. The page's own structured data.
  const fromJsonLd = recordsFromJsonLd(schemaType, input.smartData?.jsonLd);
  if (fromJsonLd.length > 0) {
    const result = validateAll(schemaType, fromJsonLd, { baseUrl: input.baseUrl });
    if (result.items.length > 0) {
      return {
        ...base,
        status: "success",
        method: "structured-data",
        model: null,
        items: result.items,
        candidateCount: fromJsonLd.length,
        droppedCount: result.dropped,
        duplicatesRemoved: result.duplicates,
        warnings: [
          "Read from the page's own schema.org structured data; the AI model was not needed.",
          ...summarizeIssues(result.issues),
        ],
      };
    }
  }

  // 2. AI extraction, grounded in the page.
  const smart = input.smartData;
  const prompt = buildExtractionPrompt({
    instruction: input.instruction,
    schemaType,
    pageText: text.slice(0, MAX_PROMPT_TEXT),
    links: smart?.links,
    images: smart?.images,
  });
  const truncated = text.length > MAX_PROMPT_TEXT;

  let raw: unknown[];
  try {
    raw = await runExtractionModel(prompt, model, input.timeoutMs);
  } catch (err) {
    const e = err instanceof AiCallError ? err : new AiCallError("ai_error", "The AI model failed to process the request.");
    const unavailable = AI_HTTP_STATUS[e.code] === 503 || e.code === "ai_timeout";
    return {
      ...base,
      status: unavailable ? "unavailable" : "failed",
      method: "ai",
      model,
      items: [],
      warnings: [],
      errorCode: e.code,
      errorMessage: e.message,
    };
  }

  const urls = [...(smart?.links ?? []).map((l) => l.href), ...(smart?.images ?? []).map((i) => i.src)];
  const source = new SourceIndex(text, { html: input.html, urls });
  const result = validateAll(schemaType, raw, { baseUrl: input.baseUrl, source });
  const warnings = summarizeIssues(result.issues);
  if (truncated) {
    warnings.unshift(`Only the first ${MAX_PROMPT_TEXT.toLocaleString("en-US")} characters of the page were analysed.`);
  }

  return {
    ...base,
    status: result.items.length > 0 ? "success" : "empty",
    method: "ai",
    model,
    items: result.items,
    candidateCount: raw.length,
    droppedCount: result.dropped,
    duplicatesRemoved: result.duplicates,
    warnings,
  };
}
