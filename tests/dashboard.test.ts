import { beforeEach, describe, expect, it } from "vitest";
import * as dashboard from "@/app/api/dashboard/route";
import { prisma } from "@/lib/prisma";
import type { DashboardData } from "@/types/dashboard";
import { ctx, makeRequest, resetContentTables } from "./helpers";

async function load(): Promise<DashboardData> {
  const res = await dashboard.GET(makeRequest("/api/dashboard", { session: true }), ctx());
  expect(res.status).toBe(200);
  return res.json();
}

const note = (url: string, createdAt = new Date()) =>
  prisma.note.create({
    data: { url, title: `Title of ${url}`, content: "text", summary: "s", wordCount: 120, readingTime: 1, createdAt },
  });

async function reset() {
  await resetContentTables();
  await prisma.datasetRecord.deleteMany();
  await prisma.crawlJobRecord.deleteMany();
  await prisma.workflowPipeline.deleteMany();
  await prisma.monitoredSite.deleteMany();
}

beforeEach(reset);

describe("GET /api/dashboard", () => {
  it("reports zeros and empty lists when nothing has been collected", async () => {
    const { stats, activity, datasets } = await load();
    expect(Object.values(stats).every((n) => n === 0)).toBe(true);
    expect(activity).toEqual([]);
    expect(datasets).toEqual([]);
  });

  it("counts each scraped page once, whether or not it is saved as an article", async () => {
    const saved = await note("https://a.example/1");
    await prisma.scrapeRecord.createMany({
      data: [
        { url: "https://a.example/1", status: "success", noteId: saved.id },
        { url: "https://a.example/1", status: "success" }, // same page again, not linked
        { url: "https://b.example/api", status: "success" },
        { url: "https://b.example/api", status: "success" },
        { url: "https://c.example/down", status: "failed", errorMessage: "Blocked" },
      ],
    });
    const { stats } = await load();
    expect(stats).toMatchObject({ scrapedPages: 2, savedArticles: 1, activityLast7Days: 5 });
  });

  it("counts datasets, records, workflows and monitored sites", async () => {
    await prisma.datasetRecord.create({ data: { name: "Set", rowCount: 2, dataJson: "[]" } });
    await prisma.extractionRecord.createMany({
      data: [
        { instruction: "products", schemaType: "product", method: "ai", status: "success", itemCount: 7 },
        { instruction: "jobs", schemaType: "job", method: "none", status: "failed" },
      ],
    });
    await prisma.workflowPipeline.createMany({
      data: [
        { name: "on", nodesJson: "[]", edgesJson: "[]" },
        { name: "off", nodesJson: "[]", edgesJson: "[]", isActive: false },
      ],
    });
    await prisma.monitoredSite.create({ data: { url: "https://m.example", name: "M", status: "alert" } });
    expect((await load()).stats).toMatchObject({
      datasets: 1,
      datasetRows: 2,
      extractedRecords: 7,
      extractionRuns: 2,
      activeWorkflows: 1,
      totalWorkflows: 2,
      monitoredSites: 1,
      sitesChanged: 1,
    });
  });

  it("lists newest activity first, with failures and without listing a saved page twice", async () => {
    const old = await note("https://www.old.example/post", new Date(Date.now() - 60_000));
    const saved = await note("https://new.example/post");
    await prisma.scrapeRecord.create({
      data: { url: saved.url, title: "New post", status: "success", noteId: saved.id, createdAt: new Date(Date.now() - 30_000) },
    });
    await prisma.scrapeRecord.create({ data: { url: "https://x.example/", status: "failed", errorMessage: "Blocked" } });

    const { activity } = await load();
    expect(activity.map((a) => [a.title, a.domain, a.status, a.noteId])).toEqual([
      ["https://x.example/", "x.example", "failed", null],
      ["New post", "new.example", "completed", saved.id],
      [old.title, "old.example", "completed", old.id],
    ]);
    expect(activity[0].detail).toBe("Blocked");
  });

  it("does not show a crawl as running after it stopped reporting", async () => {
    const job = (jobId: string, updatedAt: Date) => ({
      jobId, seedUrl: "https://c.example", domain: "c.example", status: "crawling", visitedCount: 1, updatedAt,
    });
    await prisma.crawlJobRecord.create({ data: job("live", new Date()) });
    await prisma.crawlJobRecord.create({ data: job("dead", new Date(Date.now() - 60 * 60_000)) });
    expect((await load()).activity.map((a) => a.status).sort()).toEqual(["interrupted", "running"]);
  });

  it("names the websites a dataset came from and never sends its rows", async () => {
    const rows = [{ url: "https://www.a.example/1" }, { url: "https://a.example/2" }, { sourceUrl: "https://b.example" }, { url: "javascript:alert(1)" }];
    await prisma.datasetRecord.create({ data: { name: "Mixed", rowCount: 4, dataJson: JSON.stringify(rows) } });
    await prisma.datasetRecord.create({ data: { name: "Broken", rowCount: 0, dataJson: "not json" } });
    const { datasets } = await load();
    expect(datasets.find((d) => d.name === "Mixed")?.sources).toEqual(["a.example", "b.example"]);
    expect(datasets.find((d) => d.name === "Broken")?.sources).toEqual([]);
    expect(datasets[0]).not.toHaveProperty("dataJson");
  });
});
