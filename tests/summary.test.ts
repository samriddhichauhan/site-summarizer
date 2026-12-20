import { afterEach, beforeEach, describe, expect, it, vi, type MockInstance } from "vitest";

import { Ollama } from "ollama";
import { generateAISummary } from "@/lib/ollama";
import { ollamaDownError } from "./helpers";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
let chat: MockInstance<(...args: any[]) => any>;

const CONTENT = [
  "Solar panels convert sunlight into electricity using photovoltaic cells made of silicon.",
  "When photons hit the cells they knock electrons loose and create a direct current.",
  "An inverter then turns that direct current into alternating current for the home.",
  "Panel efficiency has improved from six percent in the 1950s to over twenty-two percent today.",
  "Installing panels facing south usually gives the best yield in the northern hemisphere.",
].join(" ");

// Filler text the old fallback inserted when it had nothing real to say.
const FILLER = ["Review article content for further details.", "Read full article for detailed breakdown", "Overview not provided.", "No TLDR generated."];

beforeEach(() => {
  chat = vi.spyOn(Ollama.prototype, "chat") as never;
});
afterEach(() => vi.restoreAllMocks());

describe("generateAISummary", () => {
  it("falls back to sentences from the page, clearly marked, when Ollama is down", async () => {
    chat.mockRejectedValue(ollamaDownError());
    const result = await generateAISummary(CONTENT, "How Solar Panels Work");
    expect(result).toMatchObject({ isFallback: true, summaryMethod: "extractive" });
    expect(result.aiError).toMatch(/not reachable/);
    expect(result.modelUsed).toMatch(/Offline Fallback/);
    expect(result.structured.difficulty).toBeNull();
    expect(result.structured.takeaways).toEqual([]);
    for (const f of FILLER) expect(result.summaryText).not.toContain(f);
    // Every summary sentence is taken verbatim from the page.
    expect(CONTENT).toContain(result.structured.tldr);
    for (const p of result.structured.keyPoints) expect(CONTENT).toContain(p);
    expect(result.structured.keywords).not.toContain("Web");
  });

  it("keeps the model's prose but leaves structured fields empty when it does not return JSON", async () => {
    chat.mockResolvedValue({ message: { content: "Solar panels turn light into power. They are getting more efficient." } });
    const result = await generateAISummary(CONTENT, "Solar");
    expect(result).toMatchObject({ isFallback: false, summaryMethod: "ai-unstructured" });
    expect(result.structured).toMatchObject({ keyPoints: [], takeaways: [], keywords: [], difficulty: null });
    expect(result.structured.tldr).toBe("Solar panels turn light into power.");
  });

  it("uses the model's structured JSON and drops invalid fields", async () => {
    chat.mockResolvedValue({
      message: {
        content: JSON.stringify({
          tldr: "Panels turn sunlight into electricity.",
          overview: "Photovoltaic cells generate current that an inverter converts.",
          keyPoints: ["Photons free electrons", 42, ""],
          takeaways: ["Face panels south"],
          keywords: ["solar", "photovoltaic"],
          difficulty: "Expert",
        }),
      },
    });
    const result = await generateAISummary(CONTENT, "Solar");
    expect(result.summaryMethod).toBe("ai");
    expect(result.structured.keyPoints).toEqual(["Photons free electrons"]);
    expect(result.structured.difficulty).toBeNull();
  });

  it("does not call the model for empty content", async () => {
    const result = await generateAISummary("   ", "Empty");
    expect(result).toMatchObject({ summaryMethod: "none", summaryText: "" });
    expect(chat).not.toHaveBeenCalled();
  });
});
