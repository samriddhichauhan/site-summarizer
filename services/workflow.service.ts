import type { WorkflowExecution, WorkflowPipeline } from "@prisma/client";
import { embedTexts } from "@/lib/ai/client";
import { ApiError, notFound, publicMessage, unprocessable } from "@/lib/api/errors";
import { AiCallError } from "@/lib/ai/errors";
import { extractStructuredData } from "@/lib/extraction";
import { logger } from "@/lib/logger";
import { prisma } from "@/lib/prisma";
import { extractDomain } from "@/lib/utils";
import { CleanerService } from "@/services/cleaner.service";
import { DatasetService } from "@/services/dataset.service";
import { ProvenanceService } from "@/services/provenance.service";
import { ScraperService } from "@/services/scraper.service";
import { SummaryService } from "@/services/summary.service";
import type { ScrapeResult } from "@/types/scraper";
import type { Workflow, WorkflowRun, WorkflowRunDetail, WorkflowStep, WorkflowStepResult } from "@/types/workflow";

const RUNS_LISTED = 10;
const MAX_EMBED_CHARS = 8_000;

interface RunInput {
  url: string;
  model?: string;
}

/** What the steps hand to each other. `output` is stored and returned as the run's result. */
interface RunState {
  input: RunInput;
  workflowName: string;
  scrape: ScrapeResult | null;
  text: string;
  output: Record<string, unknown>;
}

type StepOutcome = { message: string; warning?: boolean };

function parseJson<T>(json: string | null, fallback: T): T {
  if (!json) return fallback;
  try {
    return JSON.parse(json) as T;
  } catch {
    return fallback;
  }
}

function requireText(state: RunState): string {
  if (!state.text.trim()) throw unprocessable("This step needs the text of a page. Add a scrape step before it.");
  return state.text;
}

const plural = (n: number, word: string) => `${n.toLocaleString("en")} ${word}${n === 1 ? "" : "s"}`;

const STEPS: Record<WorkflowStep["type"], (state: RunState, step: WorkflowStep) => Promise<StepOutcome>> = {
  async scrape(state) {
    const scrape = await ScraperService.processUrl(state.input.url);
    if (!scrape.success || !scrape.article) throw unprocessable(scrape.error || "The page could not be read.");
    const { article } = scrape;
    state.scrape = scrape;
    state.text = article.textContent;
    Object.assign(state.output, {
      source: {
        finalUrl: scrape.finalUrl ?? null,
        fetchedAt: scrape.fetchedAt ?? null,
        contentHash: article.contentHash ?? null,
        scrapeId: scrape.scrapeId ?? null,
      },
      article,
      title: article.title,
      content: article.textContent,
    });
    return { message: `Read “${article.title}” (${plural(article.wordCount, "word")}).` };
  },

  async clean(state) {
    const before = requireText(state);
    state.text = CleanerService.cleanRawText(before);
    state.output.content = state.text;
    const removed = before.length - state.text.length;
    return { message: removed > 0 ? `Removed ${plural(removed, "character")} of repeated or boilerplate text.` : "Nothing had to be removed." };
  },

  async extract(state, step) {
    const instruction = typeof step.config?.prompt === "string" ? step.config.prompt.trim() : "";
    if (!instruction) throw unprocessable("This step does not say what to extract.");
    const article = state.scrape?.article;
    const startedAt = new Date();
    const outcome = await extractStructuredData({
      text: article?.pageText || requireText(state),
      instruction,
      model: state.input.model,
      baseUrl: state.scrape?.finalUrl ?? state.input.url,
      smartData: article?.smartData,
    });
    await ProvenanceService.recordExtraction({
      scrapeRecordId: state.scrape?.scrapeId,
      sourceUrl: state.input.url,
      instruction,
      outcome,
      startedAt,
    });
    if (outcome.status === "failed" || outcome.status === "unavailable") {
      throw unprocessable(outcome.errorMessage ?? "The records could not be extracted.");
    }
    state.output.records = outcome.items;
    if (outcome.items.length === 0) return { message: "No matching records were found on the page.", warning: true };
    return { message: `Extracted ${plural(outcome.items.length, "record")}.` };
  },

  async summarize(state) {
    const result = await SummaryService.summarize(requireText(state), String(state.output.title ?? "Untitled"), {
      model: state.input.model,
    });
    Object.assign(state.output, {
      summary: result.summaryText,
      tldr: result.structured.tldr,
      summaryMethod: result.summaryMethod,
    });
    if (result.summaryMethod === "extractive" || result.summaryMethod === "none") {
      return {
        message: `The AI model could not be used${result.aiError ? ` (${result.aiError.replace(/\.$/, "")})` : ""}. The summary is made of sentences from the page.`,
        warning: true,
      };
    }
    return { message: `Summary written by ${result.modelUsed}.` };
  },

  async embed(state) {
    const text = requireText(state);
    const { model, vectors } = await embedTexts([text.slice(0, MAX_EMBED_CHARS)], { kind: "document" });
    state.output.embedding = { model, dimensions: vectors[0].length, vector: vectors[0] };
    const part = text.length > MAX_EMBED_CHARS ? ` from the first ${plural(MAX_EMBED_CHARS, "character")}` : "";
    return { message: `Created an embedding of ${vectors[0].length} numbers with ${model}${part}.` };
  },

  async export(state, step) {
    const records = state.output.records;
    const source = state.scrape?.finalUrl ?? state.input.url;
    const extracted = Array.isArray(records) && records.length > 0;
    const rows = extracted
      ? records.map((r: Record<string, unknown>) => ({ ...r, sourceUrl: source }))
      : [
          {
            title: state.output.title ?? null,
            url: source,
            ...(state.output.summary === undefined ? {} : { summary: state.output.summary, tldr: state.output.tldr ?? null }),
            content: requireText(state),
          },
        ];
    const named = typeof step.config?.datasetName === "string" ? step.config.datasetName.trim() : "";
    const name = named || `${state.workflowName} – ${extractDomain(state.input.url)}`;
    const dataset = await DatasetService.create({ name, description: `Created by the workflow “${state.workflowName}”`, rows });
    state.output.dataset = { id: dataset.id, name: dataset.name, rowCount: dataset.rowCount };
    return { message: `Saved ${plural(rows.length, "row")} as the dataset “${dataset.name}”.` };
  },
};

function toRun(x: Omit<WorkflowExecution, "outputData">): WorkflowRun {
  return {
    id: x.id,
    pipelineId: x.pipelineId,
    status: x.status as WorkflowRun["status"],
    targetUrl: x.targetUrl,
    errorMessage: x.errorMessage,
    steps: parseJson<WorkflowStepResult[]>(x.stepsJson, []),
    logs: parseJson<string[]>(x.logsJson, []),
    startedAt: x.startedAt.toISOString(),
    completedAt: x.completedAt?.toISOString() ?? null,
  };
}

export class WorkflowService {
  static async createPipeline(name: string, description: string | undefined, nodes: WorkflowStep[]) {
    return await prisma.workflowPipeline.create({
      data: {
        name: name.trim(),
        description: description?.trim(),
        nodesJson: JSON.stringify(nodes),
        edgesJson: JSON.stringify([]),
        isActive: true,
      },
    });
  }

  static async listWorkflows(): Promise<Workflow[]> {
    const pipelines = await prisma.workflowPipeline.findMany({
      orderBy: { createdAt: "desc" },
      include: { executions: { take: RUNS_LISTED, orderBy: { id: "desc" }, omit: { outputData: true } } },
    });
    return pipelines.map((p) => ({
      id: p.id,
      name: p.name,
      description: p.description,
      steps: parseJson<WorkflowStep[]>(p.nodesJson, []),
      createdAt: p.createdAt.toISOString(),
      runs: p.executions.map(toRun),
    }));
  }

  static async getRun(id: number): Promise<WorkflowRunDetail> {
    const run = await prisma.workflowExecution.findUnique({ where: { id } });
    if (!run) throw notFound("Workflow run not found.");
    return { ...toRun(run), output: parseJson(run.outputData, null) };
  }

  /** Starts a run. `finished` resolves with the result; it never rejects because of a failing step. */
  static async startRun(pipelineId: number, input: RunInput): Promise<{ runId: number; finished: Promise<WorkflowRunDetail> }> {
    const pipeline = await prisma.workflowPipeline.findUnique({ where: { id: pipelineId } });
    if (!pipeline) throw notFound("Pipeline not found.");
    const steps = parseJson<WorkflowStep[]>(pipeline.nodesJson, []);
    const results = steps.map(({ id, type, name }): WorkflowStepResult => ({
      id, type, name, status: "pending", message: null, startedAt: null, finishedAt: null,
    }));
    const { id: runId } = await prisma.workflowExecution.create({
      data: { pipelineId, status: "running", targetUrl: input.url, stepsJson: JSON.stringify(results), logsJson: "[]" },
    });
    return { runId, finished: this.run(runId, pipeline, steps, results, input) };
  }

  private static async run(
    runId: number,
    pipeline: WorkflowPipeline,
    steps: WorkflowStep[],
    results: WorkflowStepResult[],
    input: RunInput
  ): Promise<WorkflowRunDetail> {
    const state: RunState = { input, workflowName: pipeline.name, scrape: null, text: "", output: { url: input.url } };
    const logs: string[] = [];
    const log = (line: string) => logs.push(`${new Date().toISOString()} ${line}`);
    const save = (data: object = {}) =>
      prisma.workflowExecution.update({
        where: { id: runId },
        data: { stepsJson: JSON.stringify(results), logsJson: JSON.stringify(logs), ...data },
      });

    log(`Started “${pipeline.name}” for ${input.url}`);
    let failure: string | null = steps.length === 0 ? "This workflow has no steps." : null;
    try {
      for (const [i, step] of steps.entries()) {
        const result = results[i];
        if (failure) {
          result.status = "skipped";
          result.message = "Not run because an earlier step failed.";
          continue;
        }
        result.status = "running";
        result.startedAt = new Date().toISOString();
        log(`${step.name}: started`);
        await save();
        try {
          const outcome = await STEPS[step.type](state, step);
          result.status = outcome.warning ? "warning" : "success";
          result.message = outcome.message;
        } catch (error) {
          // Only client-safe messages are stored, because runs are shown to the user.
          const known = error instanceof ApiError || error instanceof AiCallError;
          if (!known) logger.error("workflow.step_failed", { pipelineId: pipeline.id, runId, step: step.type, error });
          result.status = "failed";
          result.message = known ? error.message : publicMessage(error, "The step failed unexpectedly.");
          failure = `${step.name}: ${result.message}`;
        }
        result.finishedAt = new Date().toISOString();
        log(`${step.name}: ${result.message}`);
      }
      log(failure ? "Stopped because of an error" : "Finished");
      await save({
        status: failure ? "failed" : "success",
        errorMessage: failure,
        completedAt: new Date(),
        outputData: failure ? null : JSON.stringify(state.output),
      });
    } catch (error) {
      logger.error("workflow.run_failed", { pipelineId: pipeline.id, runId, error });
      await prisma.workflowExecution
        .updateMany({ where: { id: runId }, data: { status: "failed", errorMessage: "The run could not be saved.", completedAt: new Date() } })
        .catch(() => undefined);
    }
    return this.getRun(runId);
  }

  /** Runs do not survive a server stop. Called at startup, so they are not shown as running forever. */
  static async closeInterruptedRuns(): Promise<void> {
    const open = await prisma.workflowExecution.findMany({ where: { status: "running" }, select: { id: true, stepsJson: true } });
    for (const run of open) {
      const steps = parseJson<WorkflowStepResult[]>(run.stepsJson, []).map((s) =>
        s.status === "running"
          ? { ...s, status: "failed" as const, message: "The server stopped during this step." }
          : s.status === "pending"
            ? { ...s, status: "skipped" as const }
            : s
      );
      await prisma.workflowExecution.updateMany({
        where: { id: run.id, status: "running" },
        data: {
          status: "failed",
          errorMessage: "The server stopped during this run. Start it again.",
          stepsJson: JSON.stringify(steps),
          completedAt: new Date(),
        },
      });
    }
  }

  static async deletePipeline(id: number) {
    const { count } = await prisma.workflowPipeline.deleteMany({ where: { id } });
    if (count === 0) throw notFound("Pipeline not found.");
  }
}
