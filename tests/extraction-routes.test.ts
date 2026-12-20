import { afterEach, beforeEach, describe, expect, it, vi, type MockInstance } from "vitest";

// No real browser in tests: the browser fallback reports that it could not help.
vi.mock("@/lib/playwright", () => ({
  scrapeUrlAdvanced: vi.fn(async () => ({ success: false, error: "browser unavailable", fetchMethod: "static" })),
}));

import axios from "axios";
import { Ollama } from "ollama";
import { prisma } from "@/lib/prisma";
import { scrapeUrlAdvanced } from "@/lib/playwright";
import * as extractStructured from "@/app/api/v1/extract-structured/route";
import * as extractions from "@/app/api/v1/extractions/route";
import * as scrape from "@/app/api/scrape/route";
import * as batchScrape from "@/app/api/v1/batch-scrape/route";
import { ctx, htmlResponse, makeRequest, ollamaDownError, resetContentTables } from "./helpers";

const ARTICLE_HTML = `<html><head><title>How Solar Panels Work</title></head><body><article>
<h1>How Solar Panels Work</h1>
<p>Solar panels convert sunlight into electricity using photovoltaic cells made of silicon semiconductors.</p>
<p>When photons hit the cells they knock electrons loose, creating a flow of direct current that an inverter turns into alternating current.</p>
<p>Efficiency has improved from around six percent in the 1950s to more than twenty-two percent for modern commercial panels.</p>
</article></body></html>`;

const LISTING_HTML = `<html><head><title>Outdoor Gear</title></head><body><main><ul>
<li><a href="/p/trail">Trail Runner 2 Shoes</a> $129.95</li>
<li><a href="/p/summit">Summit Backpack 40L</a> $89.00</li>
</ul></main></body></html>`;

const JSONLD_HTML = `<html><head><title>Trail Runner 2</title>
<script type="application/ld+json">{"@context":"https://schema.org","@type":"Product","name":"Trail Runner 2 Shoes",
"offers":{"@type":"Offer","price":"129.95","priceCurrency":"USD"}}</script></head>
<body><main><h1>Trail Runner 2 Shoes</h1><p>Lightweight trail shoe with a grippy outsole. Price: $129.95</p></main></body></html>`;

const PAGES: Record<string, ReturnType<typeof htmlResponse>> = {
  "http://1.1.1.1/article": htmlResponse(ARTICLE_HTML),
  "http://1.1.1.1/article?utm_source=newsletter": htmlResponse(ARTICLE_HTML),
  "http://1.1.1.1/products": htmlResponse(LISTING_HTML),
  "http://1.1.1.1/product-jsonld": htmlResponse(JSONLD_HTML),
  "http://1.1.1.1/empty": htmlResponse("<html><body><div id='app'></div><script>boot()</script></body></html>"),
  "http://1.1.1.1/blocked": htmlResponse("<html><body>Access denied</body></html>", 403),
};

const FABRICATED = ["49.99", "Tech Corp", "120,000", "via.placeholder.com", "Sample Product"];

// eslint-disable-next-line @typescript-eslint/no-explicit-any
let chat: MockInstance<(...args: any[]) => any>;

beforeEach(async () => {
  await resetContentTables();
  vi.spyOn(axios, "get").mockImplementation((async (url: string) => PAGES[url] ?? htmlResponse("missing", 404)) as never);
  chat = vi.spyOn(Ollama.prototype, "chat") as never;
  vi.spyOn(Ollama.prototype, "embed").mockRejectedValue(ollamaDownError());
});
afterEach(() => vi.restoreAllMocks());

const extract = (body: Record<string, unknown>) =>
  extractStructured.POST(makeRequest("/api/v1/extract-structured", { method: "POST", session: true, body }), ctx());

describe("POST /api/v1/extract-structured", () => {
  it("returns 503 with no data when Ollama is unavailable, and records the failure", async () => {
    chat.mockRejectedValue(ollamaDownError());
    const res = await extract({ url: "http://1.1.1.1/products", prompt: "Extract all products with name and price" });
    expect(res.status).toBe(503);
    const text = await res.text();
    for (const f of FABRICATED) expect(text).not.toContain(f);
    const body = JSON.parse(text);
    expect(body).toMatchObject({ success: false, code: "ai_unavailable" });
    expect(body.message).toMatch(/not reachable.*No data was extracted/);
    expect(body.data).toBeUndefined();
    expect(body.details.extraction).toMatchObject({ status: "unavailable", method: "ai" });

    const record = await prisma.extractionRecord.findUniqueOrThrow({ where: { id: body.details.extraction.id } });
    expect(record).toMatchObject({
      status: "unavailable",
      errorCode: "ai_unavailable",
      sourceUrl: "http://1.1.1.1/products",
      itemCount: 0,
      itemsJson: "[]",
      schemaType: "product",
    });
    expect(record.completedAt).not.toBeNull();
    const scrapeRecord = await prisma.scrapeRecord.findUniqueOrThrow({ where: { id: record.scrapeRecordId! } });
    expect(scrapeRecord).toMatchObject({ status: "success", fetchMethod: "static", httpStatus: 200 });
    expect(scrapeRecord.rawText).toContain("Summit Backpack 40L $89.00");
    expect(scrapeRecord.contentHash).toMatch(/^[a-f0-9]{64}$/);
  });

  it("uses the page's structured data when Ollama is unavailable", async () => {
    chat.mockRejectedValue(ollamaDownError());
    const res = await extract({ url: "http://1.1.1.1/product-jsonld", prompt: "Extract products with price" });
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body).toMatchObject({
      success: true,
      status: "success",
      itemsCount: 1,
      extraction: { method: "structured-data", model: null },
      source: { url: "http://1.1.1.1/product-jsonld", finalUrl: "http://1.1.1.1/product-jsonld", fetchMethod: "static" },
    });
    expect(body.data[0]).toMatchObject({ name: "Trail Runner 2 Shoes", price: 129.95, currency: "USD" });
    expect(chat).not.toHaveBeenCalled();
  });

  it("returns 502 for malformed model output and stores the failed run", async () => {
    chat.mockResolvedValue({ message: { content: "Here are the products: Trail Runner 2 Shoes ($129.95)" } });
    const res = await extract({ url: "http://1.1.1.1/products", prompt: "Extract products" });
    expect(res.status).toBe(502);
    const body = await res.json();
    expect(body.code).toBe("ai_invalid_output");
    expect(await prisma.extractionRecord.findFirstOrThrow()).toMatchObject({ status: "failed", errorCode: "ai_invalid_output" });
  });

  it("returns validated, page-grounded records with their source", async () => {
    chat.mockResolvedValue({
      message: {
        content: JSON.stringify({
          items: [
            { name: "Trail Runner 2 Shoes", price: "$129.95", url: "/p/trail" },
            { name: "Summit Backpack 40L", price: "$89.00", rating: "4.9/5" },
            { name: "Invented Tent", price: "$300" },
          ],
        }),
      },
    });
    const res = await extract({ url: "http://1.1.1.1/products", prompt: "Extract products" });
    const body = await res.json();
    expect(res.status).toBe(200);
    expect(body.data).toHaveLength(2);
    expect(body.data[0]).toMatchObject({ name: "Trail Runner 2 Shoes", price: 129.95, url: "http://1.1.1.1/p/trail" });
    expect(body.data[1]).toMatchObject({ name: "Summit Backpack 40L", price: 89, rating: null });
    expect(body.extraction).toMatchObject({ method: "ai", droppedCount: 1, candidateCount: 3 });
    expect(body.warnings.join(" ")).toMatch(/do not appear on the page/);
    expect(body.source.scrapeId).toEqual(expect.any(Number));
  });

  it("reports an empty page as an error instead of extracting from it", async () => {
    const res = await extract({ url: "http://1.1.1.1/empty", prompt: "Extract products" });
    expect(res.status).toBe(422);
    const body = await res.json();
    expect(body.code).toBe("empty_content");
    expect(scrapeUrlAdvanced).toHaveBeenCalled(); // the browser fallback was tried first
    expect(chat).not.toHaveBeenCalled();
    const record = await prisma.scrapeRecord.findUniqueOrThrow({ where: { id: body.details.scrapeId } });
    expect(record).toMatchObject({ status: "failed", errorCode: "empty_content", url: "http://1.1.1.1/empty" });
    expect(await prisma.extractionRecord.count()).toBe(0);
  });

  it("reports blocked websites with their own error code", async () => {
    const res = await extract({ url: "http://1.1.1.1/blocked", prompt: "Extract products" });
    expect(res.status).toBe(422);
    expect(await res.json()).toMatchObject({ code: "blocked", details: { httpStatus: 403 } });
  });

  it("supports provided content and empty results", async () => {
    chat.mockResolvedValue({ message: { content: '{"items": []}' } });
    const res = await extract({ content: "We are a small bakery in Lyon. Open daily.", prompt: "Extract products" });
    const body = await res.json();
    expect(res.status).toBe(200);
    expect(body).toMatchObject({ status: "empty", itemsCount: 0, data: [], source: { providedContent: true, scrapeId: null } });
    expect(body.message).toBe("No matching items were found on the page.");

    const missing = await extract({ prompt: "Extract products" });
    expect(missing.status).toBe(400);
  });
});

describe("GET /api/v1/extractions", () => {
  it("lists runs and returns one run with its source", async () => {
    chat.mockRejectedValue(ollamaDownError());
    const res = await extract({ url: "http://1.1.1.1/product-jsonld", prompt: "Extract products" });
    const { extraction } = await res.json();

    const list = await (await extractions.GET(makeRequest("/api/v1/extractions?limit=5", { session: true }), ctx())).json();
    expect(list.count).toBe(1);
    const one = await (await extractions.GET(makeRequest(`/api/v1/extractions?id=${extraction.id}`, { session: true }), ctx())).json();
    expect(one.extraction).toMatchObject({
      id: extraction.id,
      status: "success",
      method: "structured-data",
      items: [expect.objectContaining({ name: "Trail Runner 2 Shoes" })],
      source: { url: "http://1.1.1.1/product-jsonld", contentHash: expect.any(String), scrapeId: expect.any(Number) },
    });
    const notFound = await extractions.GET(makeRequest("/api/v1/extractions?id=999999", { session: true }), ctx());
    expect(notFound.status).toBe(404);
  });
});

describe("POST /api/scrape", () => {
  const scrapeReq = (url: string, extra: Record<string, unknown> = {}) =>
    scrape.POST(makeRequest("/api/scrape", { method: "POST", session: true, body: { url, ...extra } }), ctx());

  it("saves the article with an honest extractive summary and full provenance when Ollama is down", async () => {
    chat.mockRejectedValue(ollamaDownError());
    const res = await scrapeReq("http://1.1.1.1/article");
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body).toMatchObject({ success: true, cached: false, isFallback: true, summaryMethod: "extractive" });
    expect(body.message).toMatch(/could not be used.*sentences taken directly from the page/);
    expect(body.note).toMatchObject({
      summaryMethod: "extractive",
      finalUrl: "http://1.1.1.1/article",
      contentHash: expect.stringMatching(/^[a-f0-9]{64}$/),
      difficulty: null,
    });
    expect(body.note.scrapedAt).toBeTruthy();
    expect(body.note.summary).not.toContain("Review article content for further details.");

    const record = await prisma.scrapeRecord.findUniqueOrThrow({ where: { id: body.scrapeId } });
    expect(record.noteId).toBe(body.note.id);
  });

  it("detects the same content under another URL instead of saving a duplicate", async () => {
    chat.mockRejectedValue(ollamaDownError());
    const first = await (await scrapeReq("http://1.1.1.1/article")).json();
    const second = await (await scrapeReq("http://1.1.1.1/article?utm_source=newsletter")).json();
    expect(second).toMatchObject({
      success: true,
      duplicate: true,
      duplicateOf: { id: first.note.id, url: "http://1.1.1.1/article" },
    });
    expect(await prisma.note.count()).toBe(1);
    // The second fetch is still recorded and traced to the existing note.
    const records = await prisma.scrapeRecord.findMany({ orderBy: { id: "asc" } });
    expect(records.map((r) => r.noteId)).toEqual([first.note.id, first.note.id]);
  });

  it("fails clearly for empty pages instead of saving placeholder content", async () => {
    const res = await scrapeReq("http://1.1.1.1/empty");
    expect(res.status).toBe(422);
    expect((await res.json()).code).toBe("empty_content");
    expect(await prisma.note.count()).toBe(0);
  });
});

describe("POST /api/v1/batch-scrape", () => {
  it("reports failures with codes and duplicates separately", async () => {
    chat.mockRejectedValue(ollamaDownError());
    const res = await batchScrape.POST(
      makeRequest("/api/v1/batch-scrape", {
        method: "POST",
        session: true,
        body: { urls: ["http://1.1.1.1/article", "http://1.1.1.1/blocked", "http://1.1.1.1/empty"] },
      }),
      ctx()
    );
    const body = await res.json();
    expect(body).toMatchObject({ totalRequested: 3, successfullyProcessed: 1, failedCount: 2 });
    expect(body.errors).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ url: "http://1.1.1.1/blocked", code: "blocked", scrapeId: expect.any(Number) }),
        expect.objectContaining({ url: "http://1.1.1.1/empty", code: "empty_content" }),
      ])
    );

    const again = await batchScrape.POST(
      makeRequest("/api/v1/batch-scrape", {
        method: "POST",
        session: true,
        body: { urls: ["http://1.1.1.1/article?utm_source=newsletter"] },
      }),
      ctx()
    );
    const dup = await again.json();
    expect(dup).toMatchObject({ successfullyProcessed: 1, duplicateCount: 1 });
    expect(dup.duplicates[0]).toMatchObject({ url: "http://1.1.1.1/article?utm_source=newsletter", existingUrl: "http://1.1.1.1/article" });
    expect(await prisma.note.count()).toBe(1);
  });
});
