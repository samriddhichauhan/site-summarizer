import { afterEach, beforeEach, describe, expect, it, type MockInstance, vi } from "vitest";
import axios from "axios";
import { Ollama } from "ollama";
import * as datasets from "@/app/api/v1/datasets/route";
import * as dataset from "@/app/api/v1/datasets/[id]/route";
import * as integrations from "@/app/api/v1/integrations/route";
import * as monitor from "@/app/api/v1/monitor/route";
import * as workflows from "@/app/api/v1/workflows/route";
import * as dashboard from "@/app/api/dashboard/route";
import { prisma } from "@/lib/prisma";
import { MonitoringService } from "@/services/monitoring.service";
import { ScraperService } from "@/services/scraper.service";
import { WorkflowService } from "@/services/workflow.service";
import type { ScrapeResult } from "@/types/scraper";
import type { WorkflowRunDetail } from "@/types/workflow";
import { createKey, ctx, makeRequest, ollamaDownError, resetAuthTables, resetContentTables } from "./helpers";

const session = (path: string, method = "GET", body?: unknown) => makeRequest(path, { method, body, session: true });

function page(text: string, title = "A page"): ScrapeResult {
  return {
    success: true,
    finalUrl: "https://1.1.1.1/page",
    fetchedAt: new Date().toISOString(),
    article: { title, content: text, textContent: text, pageText: text, domainName: "1.1.1.1", wordCount: text.split(/\s+/).length, readingTime: 1 },
  };
}
const failure: ScrapeResult = { success: false, error: "The website refused the request (HTTP 403).", errorCode: "blocked" };

let scrape: MockInstance<typeof ScraperService.processUrl>;

beforeEach(async () => {
  await resetAuthTables();
  await resetContentTables();
  await prisma.datasetRecord.deleteMany();
  await prisma.workflowPipeline.deleteMany();
  await prisma.monitoredSite.deleteMany();
  await prisma.collection.deleteMany();
  scrape = vi.spyOn(ScraperService, "processUrl").mockResolvedValue(page("First line\nSecond line"));
  vi.spyOn(Ollama.prototype, "chat").mockRejectedValue(ollamaDownError());
  vi.spyOn(Ollama.prototype, "list").mockRejectedValue(ollamaDownError());
  vi.spyOn(Ollama.prototype, "embed").mockRejectedValue(ollamaDownError());
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe("datasets API", () => {
  async function create(rows: unknown[], name = "Prices") {
    const res = await datasets.POST(session("/api/v1/datasets", "POST", { name, rows }), ctx());
    expect(res.status).toBe(200);
    return (await res.json()).dataset;
  }

  it("creates, lists, reads and deletes a dataset", async () => {
    const made = await create([{ name: "Tea", price: 2 }, { name: "Coffee", price: 3 }]);
    expect(made.rowCount).toBe(2);

    const list = await (await datasets.GET(session("/api/v1/datasets"), ctx())).json();
    expect(list.datasets).toEqual([expect.objectContaining({ id: made.id, name: "Prices", rowCount: 2 })]);
    expect(list.datasets[0].rows).toBeUndefined(); // the list stays small

    const read = await (await dataset.GET(session(`/api/v1/datasets/${made.id}`), ctx({ id: String(made.id) }))).json();
    expect(read.dataset.rows).toEqual([{ name: "Tea", price: 2 }, { name: "Coffee", price: 3 }]);

    expect((await dataset.DELETE(session(`/api/v1/datasets/${made.id}`, "DELETE"), ctx({ id: String(made.id) }))).status).toBe(200);
    expect((await dataset.GET(session(`/api/v1/datasets/${made.id}`), ctx({ id: String(made.id) }))).status).toBe(404);
  });

  it("saves edited rows and refuses to overwrite a newer version", async () => {
    const made = await create([{ a: 1 }]);
    const params = ctx({ id: String(made.id) });
    const saved = await dataset.PATCH(session(`/api/v1/datasets/${made.id}`, "PATCH", { rows: [{ a: 1 }, { a: 2 }], updatedAt: made.updatedAt }), params);
    expect(saved.status).toBe(200);
    const after = (await saved.json()).dataset;
    expect(after.rowCount).toBe(2);
    expect(after.updatedAt).not.toBe(made.updatedAt);

    // A second editor still has the first version.
    const stale = await dataset.PATCH(session(`/api/v1/datasets/${made.id}`, "PATCH", { rows: [], updatedAt: made.updatedAt }), params);
    expect(stale.status).toBe(409);
    expect((await prisma.datasetRecord.findUniqueOrThrow({ where: { id: made.id } })).rowCount).toBe(2);

    const renamed = await dataset.PATCH(session(`/api/v1/datasets/${made.id}`, "PATCH", { name: "Renamed", updatedAt: after.updatedAt }), params);
    expect((await renamed.json()).dataset.name).toBe("Renamed");
  });

  it("rejects rows that are not records", async () => {
    for (const rows of [["text"], [[1, 2]], "not a list", Array.from({ length: 10_001 }, () => ({}))]) {
      const res = await datasets.POST(session("/api/v1/datasets", "POST", { name: "Bad", rows }), ctx());
      expect(res.status).toBe(400);
    }
    expect(await prisma.datasetRecord.count()).toBe(0);
  });

  it("builds a dataset from all, or from chosen, saved articles", async () => {
    const note = (url: string) =>
      prisma.note.create({ data: { url, title: url, content: "Text", summary: "Sum", keywords: '["k"]', wordCount: 1, readingTime: 1 } });
    const [a] = await Promise.all([note("https://1.1.1.1/a"), note("https://1.1.1.1/b")]);

    const all = await datasets.POST(session("/api/v1/datasets", "POST", { name: "All", source: "articles" }), ctx());
    expect((await all.json()).dataset.rowCount).toBe(2);

    const chosen = await datasets.POST(session("/api/v1/datasets", "POST", { name: "One", source: "articles", articleIds: [a.id] }), ctx());
    const { rows } = (await chosen.json()).dataset;
    expect(rows).toEqual([expect.objectContaining({ url: "https://1.1.1.1/a", keywords: ["k"], summary: "Sum" })]);
  });

  it("allows read-only API keys to read but not to change datasets", async () => {
    const made = await create([{ a: 1 }]);
    const { rawKey } = await createKey(["read"]);
    expect((await datasets.GET(makeRequest("/api/v1/datasets", { apiKey: rawKey }), ctx())).status).toBe(200);
    const res = await dataset.PATCH(
      makeRequest(`/api/v1/datasets/${made.id}`, { method: "PATCH", apiKey: rawKey, body: { name: "x" } }),
      ctx({ id: String(made.id) })
    );
    expect(res.status).toBe(403);
  });
});

describe("workflows", () => {
  async function pipeline(nodes: { type: string; name: string; config?: object }[]) {
    const res = await workflows.POST(
      session("/api/v1/workflows", "POST", { name: "Flow", nodes: nodes.map((n, i) => ({ id: String(i + 1), ...n })) }),
      ctx()
    );
    expect(res.status).toBe(200);
    return (await res.json()).pipeline.id as number;
  }

  async function execute(pipelineId: number) {
    const res = await workflows.POST(session("/api/v1/workflows", "POST", { action: "execute", pipelineId, url: "https://1.1.1.1/page" }), ctx());
    return res.json();
  }

  it("runs every step, records its result and saves the dataset", async () => {
    const id = await pipeline([
      { type: "scrape", name: "Scrape" },
      { type: "clean", name: "Clean" },
      { type: "export", name: "Save", config: { datasetName: "From flow" } },
    ]);
    const result = await execute(id);
    expect(result.success).toBe(true);
    expect(result.steps.map((s: { status: string }) => s.status)).toEqual(["success", "success", "success"]);
    expect(result.output.dataset).toMatchObject({ name: "From flow", rowCount: 1 });
    expect(await prisma.datasetRecord.count()).toBe(1);
  });

  it("marks a summary without the AI model as a warning instead of a success", async () => {
    const id = await pipeline([
      { type: "scrape", name: "Scrape" },
      { type: "summarize", name: "Summarize" },
    ]);
    const result = await execute(id);
    expect(result.success).toBe(true);
    expect(result.steps[1]).toMatchObject({ status: "warning" });
    expect(result.steps[1].message).toContain("could not be used");
  });

  it("fails clearly when a step cannot work, and skips the steps after it", async () => {
    const id = await pipeline([
      { type: "scrape", name: "Scrape" },
      { type: "embed", name: "Embed" },
      { type: "export", name: "Save" },
    ]);
    const result = await execute(id);
    expect(result.success).toBe(false);
    expect(result.steps.map((s: { status: string }) => s.status)).toEqual(["success", "failed", "skipped"]);
    expect(result.error).toMatch(/^Embed: /);
    expect(await prisma.datasetRecord.count()).toBe(0);
  });

  it("reports a page that cannot be read", async () => {
    scrape.mockResolvedValue(failure);
    const id = await pipeline([{ type: "scrape", name: "Scrape" }]);
    const result = await execute(id);
    expect(result.success).toBe(false);
    expect(result.steps[0]).toMatchObject({ status: "failed", message: failure.error });
  });

  it("refuses an extract step without an instruction when it runs", async () => {
    const id = await pipeline([
      { type: "scrape", name: "Scrape" },
      { type: "extract", name: "Extract" },
    ]);
    const result = await execute(id);
    expect(result.steps[1]).toMatchObject({ status: "failed", message: "This step does not say what to extract." });
  });

  it("starts a run in the background, which can be followed until it ends", async () => {
    let finish!: (r: ScrapeResult) => void;
    scrape.mockReturnValue(new Promise<ScrapeResult>((resolve) => (finish = resolve)));
    const id = await pipeline([{ type: "scrape", name: "Scrape" }]);
    const res = await workflows.POST(
      session("/api/v1/workflows", "POST", { action: "execute", background: true, pipelineId: id, url: "https://1.1.1.1/page" }),
      ctx()
    );
    const { run } = await res.json();
    expect(run.status).toBe("running");

    const follow = async (): Promise<WorkflowRunDetail> =>
      (await (await workflows.GET(session(`/api/v1/workflows?runId=${run.id}`), ctx())).json()).run;
    await vi.waitFor(async () => expect((await follow()).steps[0].status).toBe("running"));
    finish(page("Done"));
    await vi.waitFor(async () => expect((await follow()).status).toBe("success"));
    expect((await follow()).output).toMatchObject({ title: "A page" });
  });

  it("closes runs that a server stop cut off", async () => {
    const id = await pipeline([{ type: "scrape", name: "Scrape" }]);
    const steps = [{ id: "1", type: "scrape", name: "Scrape", status: "running", message: null, startedAt: null, finishedAt: null }];
    const open = await prisma.workflowExecution.create({ data: { pipelineId: id, status: "running", stepsJson: JSON.stringify(steps) } });
    await WorkflowService.closeInterruptedRuns();
    const run = await WorkflowService.getRun(open.id);
    expect(run.status).toBe("failed");
    expect(run.steps[0]).toMatchObject({ status: "failed", message: "The server stopped during this step." });
  });
});

describe("site monitor", () => {
  async function add(frequencyHours = 24) {
    const res = await monitor.POST(session("/api/v1/monitor", "POST", { url: "https://1.1.1.1/page", frequencyHours }), ctx());
    return (await res.json()).site;
  }
  const act = (siteId: number, action: string) => monitor.POST(session("/api/v1/monitor", "POST", { action, siteId }), ctx());

  it("shows what changed and keeps the alert until it is reviewed", async () => {
    const site = await add();
    expect((await act(site.id, "check")).status).toBe(200);
    scrape.mockResolvedValue(page("First line\nA new line"));
    const changed = await (await act(site.id, "check")).json();
    expect(changed.data.hasChanges).toBe(true);
    expect(changed.data.snapshot).toMatchObject({ result: "changed", added: ["A new line"], removed: ["Second line"] });
    expect(changed.data.site.unreviewedChange).toBe(true);

    // The same text again does not hide the change nobody looked at.
    await act(site.id, "check");
    const [listed] = (await (await monitor.GET(session("/api/v1/monitor"), ctx())).json()).sites;
    expect(listed.unreviewedChange).toBe(true);
    expect(listed.checks.map((c: { result: string }) => c.result)).toEqual(["unchanged", "changed", "unchanged"]);

    const reviewed = await (await act(site.id, "acknowledge")).json();
    expect(reviewed.site.unreviewedChange).toBe(false);
  });

  it("records failed checks with their reason", async () => {
    const site = await add();
    scrape.mockResolvedValue(failure);
    const res = await act(site.id, "check");
    expect(res.status).toBe(422);
    const [listed] = (await (await monitor.GET(session("/api/v1/monitor"), ctx())).json()).sites;
    expect(listed.lastError).toBe(failure.error);
    expect(listed.checks[0]).toMatchObject({ result: "failed", error: failure.error });

    scrape.mockResolvedValue(page("Back again"));
    await act(site.id, "check");
    const [after] = (await (await monitor.GET(session("/api/v1/monitor"), ctx())).json()).sites;
    expect(after.lastError).toBeNull();
  });

  it("checks due pages on schedule and skips paused ones", async () => {
    const due = await add(1);
    const other = await monitor.POST(session("/api/v1/monitor", "POST", { url: "https://1.0.0.1/", frequencyHours: 1 }), ctx());
    const paused = (await other.json()).site;
    await act(paused.id, "pause");

    expect(await MonitoringService.checkDueSites()).toBe(1);
    expect(scrape).toHaveBeenCalledWith(due.url);
    expect(await MonitoringService.checkDueSites()).toBe(0); // not due again for an hour
    expect(await MonitoringService.checkDueSites(new Date(Date.now() + 2 * 3_600_000))).toBe(1);

    const resumed = await (await act(paused.id, "resume")).json();
    expect(resumed.site).toMatchObject({ paused: false });
  });
});

describe("integrations", () => {
  const add = async (provider: string, webhookUrl = "https://1.1.1.1/hook") =>
    integrations.POST(session("/api/v1/integrations", "POST", { name: "Hook", provider, config: { webhookUrl } }), ctx());

  it("refuses services it cannot really send to, instead of pretending", async () => {
    const res = await add("notion");
    expect(res.status).toBe(422);
    expect(await prisma.integrationConfig.count()).toBe(0);
  });

  it("records a failed delivery and clears it after a good one", async () => {
    const { integration } = await (await add("webhook")).json();
    const trigger = () => integrations.POST(session("/api/v1/integrations", "POST", { action: "trigger", integrationId: integration.id, data: { a: 1 } }), ctx());

    const post = vi.spyOn(axios, "post").mockResolvedValueOnce({ status: 500, headers: {}, data: "" } as never);
    expect((await trigger()).status).toBe(502);
    let [listed] = (await (await integrations.GET(session("/api/v1/integrations"), ctx())).json()).integrations;
    expect(listed.lastError).toContain("HTTP 500");

    post.mockResolvedValueOnce({ status: 200, headers: {}, data: "" } as never);
    expect((await trigger()).status).toBe(200);
    [listed] = (await (await integrations.GET(session("/api/v1/integrations"), ctx())).json()).integrations;
    expect(listed.lastError).toBeNull();
    expect(listed.lastSyncAt).not.toBeNull();
  });

  it("sends a dataset, and nothing while turned off", async () => {
    const { integration } = await (await add("webhook")).json();
    const made = await prisma.datasetRecord.create({ data: { name: "Set", rowCount: 1, dataJson: '[{"a":1}]' } });
    const post = vi.spyOn(axios, "post").mockResolvedValue({ status: 200, headers: {}, data: "" } as never);
    const send = () =>
      integrations.POST(session("/api/v1/integrations", "POST", { action: "trigger", integrationId: integration.id, datasetId: made.id }), ctx());

    expect((await send()).status).toBe(200);
    expect(post.mock.calls[0][1]).toMatchObject({ data: { dataset: { id: made.id, name: "Set" }, rows: [{ a: 1 }] } });

    await integrations.POST(session("/api/v1/integrations", "POST", { action: "disable", integrationId: integration.id }), ctx());
    expect((await send()).status).toBe(409);
    expect(post).toHaveBeenCalledTimes(1);
  });
});

describe("dashboard crawl numbers", () => {
  it("counts crawls, visited pages and running crawls", async () => {
    await prisma.crawlJobRecord.deleteMany();
    const job = (jobId: string, status: string, visitedCount: number) => ({ jobId, seedUrl: "https://1.1.1.1", domain: "1.1.1.1", status, visitedCount });
    await prisma.crawlJobRecord.createMany({ data: [job("a", "completed", 5), job("b", "crawling", 2)] });
    const { stats } = await (await dashboard.GET(session("/api/dashboard"), ctx())).json();
    expect(stats).toMatchObject({ crawls: 2, crawledPages: 7, activeCrawls: 1 });
    await prisma.crawlJobRecord.deleteMany();
  });
});
