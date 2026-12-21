import { beforeEach, describe, expect, it } from "vitest";
import * as list from "@/app/api/notes/route";
import * as one from "@/app/api/notes/[id]/route";
import { prisma } from "@/lib/prisma";
import { ctx, makeRequest, resetContentTables } from "./helpers";

beforeEach(resetContentTables);

describe("article list size", () => {
  it("leaves the text, page data and embedding out of the list, but not out of the article", async () => {
    const note = await prisma.note.create({
      data: {
        url: "https://1.1.1.1/a", title: "A", summary: "Short", content: "Long text ".repeat(500),
        extractedData: JSON.stringify({ links: [] }), embedding: "[0.1,0.2]", wordCount: 1000, readingTime: 5,
      },
    });
    const res = await list.GET(makeRequest("/api/notes", { session: true }), ctx());
    const [item] = await res.json();
    expect(item).toMatchObject({ id: note.id, title: "A", summary: "Short" });
    expect(item).not.toHaveProperty("content");
    expect(item).not.toHaveProperty("extractedData");
    expect(item).not.toHaveProperty("embedding");

    // Searching still looks at the text.
    const found = await (await list.GET(makeRequest("/api/notes?search=Long%20text", { session: true }), ctx())).json();
    expect(found).toHaveLength(1);

    const full = await (await one.GET(makeRequest(`/api/notes/${note.id}`, { session: true }), ctx({ id: String(note.id) }))).json();
    expect(full.note.content).toContain("Long text");
    expect(full.note.extractedData).toContain("links");
  });
});
