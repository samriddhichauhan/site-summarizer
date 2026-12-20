import { afterEach, beforeEach, describe, expect, it, vi, type MockInstance } from "vitest";

import { Ollama } from "ollama";
import { extractStructuredData } from "@/lib/extraction";
import { parseModelJson } from "@/lib/extraction/json";
import { detectSchemaType } from "@/lib/extraction/schemas";
import {
  cleanText,
  parseDate,
  parseHttpUrl,
  parsePrice,
  parseRating,
  parseSalary,
} from "@/lib/extraction/normalize";
import type { ExtractedSmartData } from "@/types/scraper";
import { ollamaDownError } from "./helpers";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
let chat: MockInstance<(...args: any[]) => any>;
const reply = (content: string) => ({ message: { role: "assistant", content } });

// The values the old fallback invented. None of them may ever appear again.
const FABRICATED = ["49.99", "99.00", "4.8/5", "Tech Corp", "AI Solutions", "120,000", "130,000", "via.placeholder.com", "lead@example.com", "Sample Product"];
function expectNoFabricatedValues(value: unknown) {
  const text = JSON.stringify(value);
  for (const f of FABRICATED) expect(text).not.toContain(f);
}

const PRODUCT_PAGE = `Outdoor Gear Shop
Trail Runner 2 Shoes
$129.95
Rated 4.6 out of 5 (312 reviews)
Summit Backpack 40L
€89,00
In stock
Camp Stove Mini
Sold out`;

function smartData(partial: Partial<ExtractedSmartData> = {}): ExtractedSmartData {
  return {
    title: "Shop",
    description: "",
    headings: [],
    tables: [],
    images: [],
    links: [],
    metadata: {},
    jsonLd: [],
    emails: [],
    phoneNumbers: [],
    socialLinks: [],
    codeBlocks: [],
    faqs: [],
    ...partial,
  };
}

beforeEach(() => {
  chat = vi.spyOn(Ollama.prototype, "chat") as never;
});
afterEach(() => vi.restoreAllMocks());

describe("field parsing", () => {
  it("parses prices in common formats without guessing", () => {
    expect(parsePrice("$1,299.00")).toMatchObject({ amount: 1299, currency: "USD" });
    expect(parsePrice("€89,00")).toMatchObject({ amount: 89, currency: "EUR" });
    expect(parsePrice("1.299,50 EUR")).toMatchObject({ amount: 1299.5, currency: "EUR" });
    expect(parsePrice("£12")).toMatchObject({ amount: 12, currency: "GBP" });
    expect(parsePrice("₹2,499")).toMatchObject({ amount: 2499, currency: "INR" });
    expect(parsePrice("19.99", "CAD")).toMatchObject({ amount: 19.99, currency: "CAD" });
    expect(parsePrice("19.99")).toMatchObject({ amount: 19.99, currency: null });
    expect(parsePrice("Call for price")).toBeNull();
    expect(parsePrice("")).toBeNull();
    expect(parsePrice(null)).toBeNull();
    expect(parsePrice("-5")).toMatchObject({ amount: 5 }); // the sign is not part of the number token
  });

  it("parses ratings onto a 0-5 scale and rejects impossible ones", () => {
    expect(parseRating("4.5 out of 5")?.rating).toBe(4.5);
    expect(parseRating("8/10")?.rating).toBe(4);
    expect(parseRating(4.2)?.rating).toBe(4.2);
    expect(parseRating("7")).toBeNull(); // more than 5 with no scale given
    expect(parseRating("great")).toBeNull();
  });

  it("parses salary ranges, units and periods", () => {
    expect(parseSalary("$120,000 - $150,000 a year")).toMatchObject({ min: 120000, max: 150000, currency: "USD", period: "year" });
    expect(parseSalary("£40k–£50k")).toMatchObject({ min: 40000, max: 50000, currency: "GBP" });
    expect(parseSalary("40-50k per annum")).toMatchObject({ min: 40000, max: 50000, period: "year" });
    expect(parseSalary("$25/hr")).toMatchObject({ min: 25, max: null, period: "hour" });
    expect(parseSalary("Competitive")).toBeNull();
  });

  it("accepts only real dates and http(s) URLs", () => {
    expect(parseDate("2026-03-14")).toBe("2026-03-14");
    expect(parseDate("March 14, 2026")).toBe("2026-03-14");
    expect(parseDate("3 days ago")).toBeNull();
    expect(parseDate("1850-01-01")).toBeNull();
    expect(parseHttpUrl("/img/a.png", "https://shop.example.com/list")).toBe("https://shop.example.com/img/a.png");
    expect(parseHttpUrl("javascript:alert(1)", "https://x.example")).toBeNull();
    expect(parseHttpUrl("data:image/png;base64,AAA")).toBeNull();
  });

  it("treats placeholder strings as missing", () => {
    for (const p of ["N/A", "null", "unknown", "Not specified", "  ", "-"]) expect(cleanText(p)).toBeNull();
    expect(cleanText("  Trail  Runner ")).toBe("Trail Runner");
  });
});

describe("schema type detection", () => {
  it.each([
    ["Extract all products with name, price, rating, and image URL", "product"],
    ["Extract all job listings with title, company, salary, and location", "job"],
    ["List the open positions and careers", "job"],
    ["Extract team members with name, role, email, and photo", "generic"],
    ["Extract all pricing plans with tier name, monthly price, and key features", "generic"],
    ["Extract all frequently asked questions and answers", "generic"],
  ])("%s -> %s", (instruction, type) => {
    expect(detectSchemaType(instruction)).toBe(type);
  });
});

describe("model output parsing", () => {
  it("reads JSON from fenced blocks and surrounding prose", () => {
    expect(parseModelJson('```json\n{"items":[]}\n```')).toEqual({ items: [] });
    expect(parseModelJson('Here you go: [{"a":1},{"a":2}] Hope that helps!')).toEqual([{ a: 1 }, { a: 2 }]);
  });

  it("returns undefined for malformed or missing JSON instead of guessing", () => {
    expect(parseModelJson("")).toBeUndefined();
    expect(parseModelJson("Sure! The products are Trail Runner and Summit Backpack.")).toBeUndefined();
    expect(parseModelJson('{"items":[{"name":"Trail Runner 2 Shoes"')).toBeUndefined();
  });
});

describe("extractStructuredData when Ollama is unavailable", () => {
  it("returns an explicit unavailable result with no records", async () => {
    chat.mockRejectedValue(ollamaDownError());
    for (const instruction of [
      "Extract all products with name, price, rating, and image URL",
      "Extract all job listings with title, company, salary, and location",
      "Extract team members with name, role, email",
      "Extract all pricing plans",
    ]) {
      const outcome = await extractStructuredData({ text: PRODUCT_PAGE, instruction });
      expect(outcome.status).toBe("unavailable");
      expect(outcome.errorCode).toBe("ai_unavailable");
      expect(outcome.items).toEqual([]);
      expect(outcome.errorMessage).toMatch(/not reachable/);
      expectNoFabricatedValues(outcome);
    }
  });

  it("reports a missing model and a timeout distinctly", async () => {
    chat.mockRejectedValue(Object.assign(new Error('model "llama9" not found, try pulling it first'), { status_code: 404 }));
    const missing = await extractStructuredData({ text: PRODUCT_PAGE, instruction: "Extract products", model: "llama9" });
    expect(missing).toMatchObject({ status: "unavailable", errorCode: "ai_model_missing", items: [] });

    chat.mockImplementation(() => new Promise(() => undefined));
    const slow = await extractStructuredData({ text: PRODUCT_PAGE, instruction: "Extract products", timeoutMs: 20 });
    expect(slow).toMatchObject({ status: "unavailable", errorCode: "ai_timeout", items: [] });
  });

  it("still returns real records from the page's own schema.org data", async () => {
    chat.mockRejectedValue(ollamaDownError());
    const jsonLd = [
      {
        "@context": "https://schema.org",
        "@graph": [
          {
            "@type": "Product",
            name: "Trail Runner 2 Shoes",
            image: ["/img/trail.jpg"],
            sku: "TR2-42",
            brand: { "@type": "Brand", name: "PeakCo" },
            offers: { "@type": "Offer", price: "129.95", priceCurrency: "USD", availability: "https://schema.org/InStock", url: "/p/trail-runner-2" },
            aggregateRating: { "@type": "AggregateRating", ratingValue: 4.6, reviewCount: 312 },
          },
          { "@type": "Product", name: "Summit Backpack 40L", offers: { "@type": "Offer", price: 89, priceCurrency: "EUR" } },
          { "@type": "Organization", name: "Outdoor Gear Shop" },
        ],
      },
    ];
    const outcome = await extractStructuredData({
      text: PRODUCT_PAGE,
      instruction: "Extract all products with name, price, rating, and image URL",
      baseUrl: "https://shop.example.com/catalog",
      smartData: smartData({ jsonLd }),
    });
    expect(chat).not.toHaveBeenCalled();
    expect(outcome).toMatchObject({ status: "success", method: "structured-data", model: null });
    expect(outcome.items).toEqual([
      {
        name: "Trail Runner 2 Shoes",
        price: 129.95,
        currency: "USD",
        priceText: "129.95",
        rating: 4.6,
        ratingCount: 312,
        image: "https://shop.example.com/img/trail.jpg",
        url: "https://shop.example.com/p/trail-runner-2",
        brand: "PeakCo",
        availability: "InStock",
        sku: "TR2-42",
      },
      {
        name: "Summit Backpack 40L",
        price: 89,
        currency: "EUR",
        priceText: "89",
        rating: null,
        ratingCount: null,
        image: null,
        url: null,
        brand: null,
        availability: null,
        sku: null,
      },
    ]);
  });

  it("reads job postings from schema.org JobPosting data", async () => {
    chat.mockRejectedValue(ollamaDownError());
    const jsonLd = [
      {
        "@type": "JobPosting",
        title: "Data Engineer",
        hiringOrganization: { "@type": "Organization", name: "Riverline Analytics" },
        jobLocation: { "@type": "Place", address: { addressLocality: "Austin", addressRegion: "TX", addressCountry: "US" } },
        baseSalary: { "@type": "MonetaryAmount", currency: "USD", value: { minValue: 95000, maxValue: 120000, unitText: "YEAR" } },
        employmentType: "FULL_TIME",
        datePosted: "2026-11-02",
        url: "https://jobs.example.com/de-1",
      },
    ];
    const outcome = await extractStructuredData({
      text: "Careers at Riverline Analytics. Data Engineer, Austin TX.",
      instruction: "Extract all job listings",
      smartData: smartData({ jsonLd }),
    });
    expect(outcome.method).toBe("structured-data");
    expect(outcome.items[0]).toEqual({
      title: "Data Engineer",
      company: "Riverline Analytics",
      location: "Austin, TX, US",
      remote: null,
      salaryText: "USD 95000 - USD 120000 per year",
      salaryMin: 95000,
      salaryMax: 120000,
      salaryCurrency: "USD",
      salaryPeriod: "year",
      employmentType: "Full-time",
      datePosted: "2026-11-02",
      url: "https://jobs.example.com/de-1",
    });
  });
});

describe("extractStructuredData with malformed model output", () => {
  it.each([
    ["prose instead of JSON", "Sure! I found Trail Runner 2 Shoes for $129.95 and a backpack."],
    ["truncated JSON", '{"items":[{"name":"Trail Runner 2 Shoes","price":"$129.95"'],
    ["empty reply", ""],
  ])("fails honestly on %s", async (_label, content) => {
    chat.mockResolvedValue(reply(content));
    const outcome = await extractStructuredData({ text: PRODUCT_PAGE, instruction: "Extract products" });
    expect(outcome).toMatchObject({ status: "failed", errorCode: "ai_invalid_output", items: [] });
  });

  it("discards non-object items instead of coercing them into products", async () => {
    chat.mockResolvedValue(reply('{"items":[1, 2, "three"]}'));
    const outcome = await extractStructuredData({ text: PRODUCT_PAGE, instruction: "Extract products" });
    expect(outcome.status).toBe("empty");
    expect(outcome.items).toEqual([]);
    expect(outcome.droppedCount).toBe(3);
    expect(outcome.warnings.join(" ")).toMatch(/not objects/);
  });
});

describe("extractStructuredData validation of AI output", () => {
  it("drops invented items and clears invented field values", async () => {
    chat.mockResolvedValue(
      reply(
        JSON.stringify({
          items: [
            { name: "Trail Runner 2 Shoes", price: "$129.95", rating: "4.6 out of 5", ratingCount: 312, image: null, url: null },
            { name: "Summit Backpack 40L", price: "$49.99", rating: "4.8/5", image: "https://via.placeholder.com/150" },
            { name: "Sample Product Item", price: "$99.00" },
            { name: "Camp Stove Mini", price: null, availability: "Sold out" },
          ],
        })
      )
    );
    const outcome = await extractStructuredData({ text: PRODUCT_PAGE, instruction: "Extract all products with price" });
    expect(outcome.status).toBe("success");
    expect(outcome.method).toBe("ai");
    expect(outcome.items.map((i) => (i as { name: string }).name)).toEqual([
      "Trail Runner 2 Shoes",
      "Summit Backpack 40L",
      "Camp Stove Mini",
    ]);
    const [runner, backpack, stove] = outcome.items as Record<string, unknown>[];
    expect(runner).toMatchObject({ price: 129.95, currency: "USD", rating: 4.6, ratingCount: 312 });
    // $49.99, 4.8/5 and the placeholder image are not on the page.
    expect(backpack).toMatchObject({ price: null, priceText: null, rating: null, image: null });
    expect(stove).toMatchObject({ price: null, availability: "OutOfStock" });
    expect(outcome.droppedCount).toBe(1);
    expect(outcome.warnings.join(" ")).toMatch(/do not appear on the page/);
    expectNoFabricatedValues(outcome.items);
  });

  it("leaves missing fields null instead of inventing them", async () => {
    chat.mockResolvedValue(reply('{"items":[{"title":"Data Engineer"}]}'));
    const outcome = await extractStructuredData({
      text: "Open roles: Data Engineer (Austin). Apply today.",
      instruction: "Extract all job listings with title, company, salary",
    });
    expect(outcome.items).toEqual([
      {
        title: "Data Engineer",
        company: null,
        location: null,
        remote: null,
        salaryText: null,
        salaryMin: null,
        salaryMax: null,
        salaryCurrency: null,
        salaryPeriod: null,
        employmentType: null,
        datePosted: null,
        url: null,
      },
    ]);
  });

  it("keeps only links and images that are on the page", async () => {
    chat.mockResolvedValue(
      reply(
        JSON.stringify({
          items: [
            { name: "Trail Runner 2 Shoes", url: "/p/trail", image: "/img/trail.jpg" },
            { name: "Summit Backpack 40L", url: "javascript:alert(1)", image: "https://cdn.other.example/x.jpg" },
          ],
        })
      )
    );
    const outcome = await extractStructuredData({
      text: PRODUCT_PAGE,
      instruction: "Extract products",
      baseUrl: "https://shop.example.com/",
      smartData: smartData({
        links: [{ href: "https://shop.example.com/p/trail", text: "Trail Runner 2 Shoes", isExternal: false }],
        images: [{ src: "https://shop.example.com/img/trail.jpg", alt: "Trail Runner" }],
      }),
    });
    const [a, b] = outcome.items as Record<string, unknown>[];
    expect(a).toMatchObject({ url: "https://shop.example.com/p/trail", image: "https://shop.example.com/img/trail.jpg" });
    expect(b).toMatchObject({ url: null, image: null });
  });

  it("removes duplicate records", async () => {
    chat.mockResolvedValue(
      reply(
        JSON.stringify({
          items: [
            { name: "Trail Runner 2 Shoes", price: "$129.95" },
            { name: "trail runner 2 shoes", price: "129.95 USD" },
            { name: "Summit Backpack 40L", price: "€89,00" },
            { name: "Summit Backpack 40L", price: "€89,00" },
          ],
        })
      )
    );
    const outcome = await extractStructuredData({ text: PRODUCT_PAGE, instruction: "Extract products" });
    expect(outcome.items).toHaveLength(2);
    expect(outcome.duplicatesRemoved).toBe(2);
  });

  it("grounds generic records too", async () => {
    chat.mockResolvedValue(
      reply(
        JSON.stringify({
          items: [
            { question: "Do you ship abroad?", answer: "Yes, to 40 countries." },
            { question: "Can I pay with crypto?", answer: "Of course!" },
          ],
        })
      )
    );
    const outcome = await extractStructuredData({
      text: "FAQ\nDo you ship abroad?\nYes, to 40 countries.\nHow long is delivery?\n3-5 days.",
      instruction: "Extract all frequently asked questions and answers",
    });
    expect(outcome.items).toEqual([{ question: "Do you ship abroad?", answer: "Yes, to 40 countries." }]);
    expect(outcome.droppedCount).toBe(1);
  });

  it("returns an empty result, not samples, when the page has no matching items", async () => {
    chat.mockResolvedValue(reply('{"items": []}'));
    const outcome = await extractStructuredData({ text: "About us. We are a small bakery.", instruction: "Extract products" });
    expect(outcome).toMatchObject({ status: "empty", items: [], method: "ai" });
  });

  it("refuses to run on empty content", async () => {
    const outcome = await extractStructuredData({ text: "   \n ", instruction: "Extract products" });
    expect(outcome).toMatchObject({ status: "failed", errorCode: "no_content", items: [] });
    expect(chat).not.toHaveBeenCalled();
  });
});
