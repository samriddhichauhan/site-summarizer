export interface ScrapeOptions {
  timeoutMs?: number;
  /** Set by the caller that did the fetch, so parse results carry it. */
  fetchMethod?: "static" | "browser";
  customHeaders?: Record<string, string>;
  /** Stops the work and every request it makes. The scrape then rejects. */
  signal?: AbortSignal;
  /** Called before a redirect is followed; throw RedirectRefusedError to refuse it. */
  beforeRedirect?: (url: URL) => Promise<void>;
  /** Return the addresses the page links to (ScrapeResult.pageLinks). */
  collectLinks?: boolean;
  /**
   * When a page is also rendered in a browser. "any-failure" (default) also retries pages that
   * refused the request; "no-text" only renders pages that need JavaScript to show their text.
   */
  browserFallback?: "any-failure" | "no-text";
}

export interface ExtractedHeading {
  level: number;
  text: string;
}

export interface ExtractedImage {
  src: string;
  alt: string;
}

export interface ExtractedTable {
  headers: string[];
  rows: string[][];
}

export interface ExtractedLink {
  href: string;
  text: string;
  isExternal: boolean;
}

export interface ExtractedSocialLink {
  platform: string;
  url: string;
}

export interface ExtractedCodeBlock {
  language?: string;
  code: string;
}

export interface ExtractedFAQ {
  question: string;
  answer: string;
}

export interface ExtractedSmartData {
  title: string;
  description: string;
  author?: string;
  publishedDate?: string;
  headings: ExtractedHeading[];
  tables: ExtractedTable[];
  images: ExtractedImage[];
  links: ExtractedLink[];
  metadata: Record<string, string>;
  jsonLd: Record<string, unknown>[];
  emails: string[];
  phoneNumbers: string[];
  socialLinks: ExtractedSocialLink[];
  codeBlocks: ExtractedCodeBlock[];
  faqs: ExtractedFAQ[];
}

export interface ExtractedArticle {
  title: string;
  content: string;
  /** Readable main text (article body), cleaned. */
  textContent: string;
  /** Visible text of the whole page minus boilerplate. Used for listing extraction. */
  pageText?: string;
  /** SHA-256 of textContent, for duplicate detection. */
  contentHash?: string;
  excerpt?: string;
  byline?: string;
  domainName: string;
  articleImage?: string;
  wordCount: number;
  readingTime: number;
  smartData?: ExtractedSmartData;
}

export type ScrapeErrorCode =
  | "blocked"
  | "not_found"
  | "http_error"
  | "timeout"
  | "unsupported_content"
  | "empty_content"
  | "parse_failed"
  | "fetch_failed";

export interface ScrapeResult {
  success: boolean;
  article?: ExtractedArticle;
  /** Client-safe message when success is false. */
  error?: string;
  errorCode?: ScrapeErrorCode;
  httpStatus?: number;
  contentType?: string;
  /** URL the content was read from, after redirects. */
  finalUrl?: string;
  fetchMethod?: "static" | "browser";
  /** True when the same request may work later (timeout, overload, connection problem). */
  temporary?: boolean;
  /** How long the website asked to wait before the next request. */
  retryAfterMs?: number;
  /** Set with ScrapeOptions.collectLinks, also when the page has no readable text. */
  pageLinks?: string[];
  /** Non-fatal notes about content quality (e.g. "little readable text"). */
  warnings?: string[];
  /** ScrapeRecord id when the attempt was recorded. */
  scrapeId?: number;
  /** ISO time the page was fetched. */
  fetchedAt?: string;
}
