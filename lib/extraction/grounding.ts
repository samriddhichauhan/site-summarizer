/**
 * Checks that values returned by the AI model actually occur in the page they
 * were supposedly extracted from. Anything the model cannot point to on the
 * page is treated as invented and removed.
 */

function normalize(text: string): string {
  return text
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[’‘`´]/g, "'")
    .replace(/[“”]/g, '"')
    .replace(/[–—]/g, "-")
    .replace(/&amp;/g, "&")
    .replace(/\s+/g, " ")
    .trim();
}

/** Digits with thousands separators removed: "1,299.00" -> "1299.00". */
function digitsOnly(text: string): string {
  return text.replace(/(\d)[,\s  '](?=\d)/g, "$1");
}

const STOPWORDS = new Set(["the", "and", "for", "with", "from", "that", "this", "are", "was", "you", "your", "our", "has", "have"]);

export class SourceIndex {
  private readonly text: string;
  private readonly digits: string;
  private readonly words: Set<string>;
  private readonly urls: Set<string>;
  private readonly rawHtml: string;

  constructor(text: string, opts: { html?: string; urls?: Iterable<string> } = {}) {
    this.text = normalize(text);
    this.digits = digitsOnly(this.text);
    this.words = new Set(this.text.match(/[\p{L}\p{N}]+/gu) ?? []);
    this.urls = new Set(opts.urls ?? []);
    this.rawHtml = opts.html ?? "";
  }

  /**
   * True when the value appears on the page. Short values must match exactly
   * (after normalization); longer ones may differ slightly (e.g. a truncated
   * description) as long as almost all of their words are on the page.
   */
  hasText(value: string): boolean {
    const v = normalize(value);
    if (!v) return false;
    if (this.text.includes(v)) return true;
    if (v.length < 25) return false;
    const words = (v.match(/[\p{L}\p{N}]+/gu) ?? []).filter((w) => w.length > 2 && !STOPWORDS.has(w));
    if (words.length < 3) return false;
    const found = words.filter((w) => this.words.has(w)).length;
    return found / words.length >= 0.85;
  }

  /** True when the number is written on the page in any common format. */
  hasNumber(n: number): boolean {
    if (!Number.isFinite(n)) return false;
    const candidates = new Set<string>([
      String(n),
      n.toFixed(2),
      n.toFixed(2).replace(".", ","),
      String(n).replace(".", ","),
    ]);
    if (n >= 1000 && n % 1000 === 0) candidates.add(`${n / 1000}k`);
    if (n >= 1000 && n % 100 === 0) candidates.add(`${n / 1000}k`.replace(/\.0k$/, "k"));
    for (const c of candidates) {
      const re = new RegExp(`(^|[^\\d.,])${c.replace(/[.]/g, "\\.")}(?![\\d])`);
      if (re.test(this.digits)) return true;
    }
    return false;
  }

  /** True when the URL is one of the page's links/images or appears in its HTML. */
  hasUrl(url: string): boolean {
    if (this.urls.has(url)) return true;
    if (!this.rawHtml) return false;
    if (this.rawHtml.includes(url)) return true;
    try {
      const u = new URL(url);
      const path = `${u.pathname}${u.search}`;
      return path.length > 1 && this.rawHtml.includes(path);
    } catch {
      return false;
    }
  }
}
