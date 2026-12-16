import { afterEach, describe, expect, it, vi } from "vitest";
import axios from "axios";
import { looksBlocked, parseHtmlContent, scrapeUrl } from "@/lib/scraper";
import { extractPageText, normalizeText } from "@/lib/html-cleaner";
import { htmlResponse } from "./helpers";

afterEach(() => vi.restoreAllMocks());

const ARTICLE = `
<p>Solar panels convert sunlight into electricity using photovoltaic cells made of silicon semiconductors.</p>
<p>When photons hit the cells they knock electrons loose, creating a flow of direct current that an inverter turns into alternating current.</p>
<p>Efficiency has improved from around six percent in the 1950s to more than twenty-two percent for modern commercial panels.</p>`;

const NOISY_PAGE = `<!doctype html><html><head><title>How Solar Panels Work</title>
<script>window.tracking = "TRACKING_SCRIPT";</script><style>.x{color:red}</style></head>
<body>
  <nav><a href="/">Home</a> <a href="/shop">NAV_LINK_SHOP</a></nav>
  <div id="cookie-banner">COOKIE_BANNER We use cookies. Accept all?</div>
  <div class="ad-slot">ADVERT_TEXT Buy now!</div>
  <div class="newsletter-signup">NEWSLETTER_TEXT Subscribe to our newsletter</div>
  <div style="display: none">HIDDEN_TEXT</div>
  <main><article><h1>How Solar Panels Work</h1>${ARTICLE}</article></main>
  <aside class="sidebar">SIDEBAR_TEXT Popular posts</aside>
  <div class="share-buttons">SHARE_TEXT Share on X</div>
  <footer>FOOTER_TEXT © 2026</footer>
</body></html>`;

const NOISE_MARKERS = ["TRACKING_SCRIPT", "COOKIE_BANNER", "ADVERT_TEXT", "NEWSLETTER_TEXT", "HIDDEN_TEXT", "SIDEBAR_TEXT", "SHARE_TEXT", "FOOTER_TEXT", "NAV_LINK_SHOP"];

describe("HTML cleaning", () => {
  it("removes navigation, banners, ads, hidden and share elements but keeps the content", () => {
    const pageText = extractPageText(NOISY_PAGE);
    for (const marker of NOISE_MARKERS) expect(pageText).not.toContain(marker);
    expect(pageText).toContain("photovoltaic cells");
    expect(pageText).toContain("twenty-two percent");

    const result = parseHtmlContent(NOISY_PAGE, "https://solar.example.com/how");
    expect(result.success).toBe(true);
    for (const marker of NOISE_MARKERS) expect(result.article!.textContent).not.toContain(marker);
    expect(result.article!.textContent).toContain("inverter");
    expect(result.article!.title).toBe("How Solar Panels Work");
  });

  it("does not remove elements whose class merely contains 'ad' as part of a word", () => {
    const html = `<html><body><div class="header-reader loaded">KEEP_ME ${"word ".repeat(20)}</div></body></html>`;
    expect(extractPageText(html)).toContain("KEEP_ME");
  });

  it("keeps listing items on separate lines and drops repeated lines", () => {
    const html = `<html><body><ul><li>Item A <b>$10</b></li><li>Item B $20</li></ul><p>Same line</p><p>Same line</p></body></html>`;
    expect(extractPageText(html)).toBe("Item A $10\nItem B $20\nSame line");
    expect(normalizeText("a​ b  c\n\n\n\nd")).toBe("a b c\n\nd");
  });
});

describe("parseHtmlContent", () => {
  it("fails on empty and text-less pages instead of inventing content", () => {
    for (const html of [
      "",
      "   ",
      "<html><head><title>App</title></head><body><div id='root'></div><script>render()</script></body></html>",
      "<html><body><img src='/a.png'><img src='/b.png'><a href='/x'>x</a></body></html>",
    ]) {
      const result = parseHtmlContent(html, "https://app.example.com/");
      expect(result.success).toBe(false);
      expect(result.errorCode).toBe("empty_content");
      expect(JSON.stringify(result)).not.toMatch(/Interactive visual portfolio|animation gallery/);
    }
  });

  it("uses the page's visible text for non-article pages and records a content hash", () => {
    const html = `<html><head><title>Catalog</title></head><body><ul>
      <li>Trail Runner 2 Shoes - $129.95</li><li>Summit Backpack 40L - $89.00</li><li>Camp Stove Mini - $39.50</li>
    </ul></body></html>`;
    const result = parseHtmlContent(html, "https://shop.example.com/catalog");
    expect(result.success).toBe(true);
    expect(result.article!.textContent).toContain("Summit Backpack 40L - $89.00");
    expect(result.article!.contentHash).toMatch(/^[a-f0-9]{64}$/);
    expect(result.warnings).toContain("The page has very little readable text.");
    const again = parseHtmlContent(html, "https://shop.example.com/catalog?utm_source=x");
    expect(again.article!.contentHash).toBe(result.article!.contentHash);
  });

  it("copes with malformed HTML", () => {
    const html = `<html><head><title>Broken</title><body><div><p>${ARTICLE.replace(/<\/p>/g, "")}<table><tr><td>cell</div></span></html>`;
    const result = parseHtmlContent(html, "https://broken.example.com/");
    expect(result.success).toBe(true);
    expect(result.article!.textContent).toContain("photovoltaic");
  });
});

describe("scrapeUrl failure handling", () => {
  const mockGet = (res: unknown) => vi.spyOn(axios, "get").mockResolvedValue(res as never);

  it("classifies blocked responses", async () => {
    mockGet(htmlResponse("<html><body>Forbidden</body></html>", 403));
    expect(await scrapeUrl("http://1.1.1.1/a")).toMatchObject({ success: false, errorCode: "blocked", httpStatus: 403 });

    mockGet(htmlResponse("Too many requests", 429));
    expect((await scrapeUrl("http://1.1.1.1/b")).errorCode).toBe("blocked");

    mockGet(
      htmlResponse(
        `<html><head><title>Just a moment...</title></head><body><div id="challenge-platform"></div><noscript>Enable JavaScript and cookies to continue</noscript></body></html>`,
        200
      )
    );
    const challenge = await scrapeUrl("http://1.1.1.1/c");
    expect(challenge).toMatchObject({ success: false, errorCode: "blocked" });
    expect(challenge.article).toBeUndefined();
  });

  it("does not mistake an article that mentions captchas for a block page", () => {
    const html = `<html><head><title>How CAPTCHA works</title></head><body>${"<p>A captcha is a challenge-response test used in computing to determine whether the user is human. </p>".repeat(40)}</body></html>`;
    expect(looksBlocked(200, html)).toBe(false);
  });

  it("classifies missing pages, server errors, non-HTML and empty bodies", async () => {
    mockGet(htmlResponse("<html><body>Not here</body></html>", 404));
    expect((await scrapeUrl("http://1.1.1.1/missing")).errorCode).toBe("not_found");

    mockGet(htmlResponse("oops", 500));
    expect(await scrapeUrl("http://1.1.1.1/err")).toMatchObject({ errorCode: "http_error", error: "The website responded with HTTP 500." });

    mockGet(htmlResponse("%PDF-1.7 ...", 200, "application/pdf"));
    expect(await scrapeUrl("http://1.1.1.1/file.pdf")).toMatchObject({ errorCode: "unsupported_content", contentType: "application/pdf" });

    mockGet(htmlResponse("   ", 200));
    expect((await scrapeUrl("http://1.1.1.1/empty")).errorCode).toBe("empty_content");
  });

  it("classifies timeouts and connection failures without leaking internals", async () => {
    vi.spyOn(axios, "get").mockRejectedValue(Object.assign(new Error("timeout of 25000ms exceeded"), { code: "ECONNABORTED" }));
    expect(await scrapeUrl("http://1.1.1.1/slow")).toMatchObject({ success: false, errorCode: "timeout" });

    vi.spyOn(axios, "get").mockRejectedValue(Object.assign(new Error("connect ECONNREFUSED 1.1.1.1:80"), { code: "ECONNREFUSED" }));
    const refused = await scrapeUrl("http://1.1.1.1/down");
    expect(refused.errorCode).toBe("fetch_failed");
    expect(refused.error).not.toContain("1.1.1.1:80");
  });

  it("returns the final URL after redirects and the fetch method", async () => {
    vi.spyOn(axios, "get")
      .mockResolvedValueOnce({ status: 301, headers: { location: "/final" }, data: "" } as never)
      .mockResolvedValueOnce(htmlResponse(`<html><head><title>T</title></head><body><article>${ARTICLE}</article></body></html>`) as never);
    const result = await scrapeUrl("http://1.1.1.1/start");
    expect(result).toMatchObject({ success: true, finalUrl: "http://1.1.1.1/final", fetchMethod: "static", httpStatus: 200 });
    expect(result.fetchedAt).toMatch(/^\d{4}-\d{2}-\d{2}T/);
  });
});
