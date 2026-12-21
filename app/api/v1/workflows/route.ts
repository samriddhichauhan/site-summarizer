import { NextResponse } from "next/server";
import { apiRoute } from "@/lib/api/handler";
import { badRequest } from "@/lib/api/errors";
import {
  idParam,
  optionalBoolean,
  optionalEnum,
  optionalModel,
  optionalObject,
  optionalString,
  readJsonBody,
  requiredId,
  requiredString,
} from "@/lib/api/validation";
import { assertPublicUrl } from "@/lib/security/url-guard";
import { WorkflowService } from "@/services/workflow.service";
import { WORKFLOW_STEP_TYPES, type WorkflowStep } from "@/types/workflow";

const MAX_NODES = 20;

function parseNodes(value: unknown): WorkflowStep[] {
  if (!Array.isArray(value)) throw badRequest("Pipeline name and nodes array are required.");
  if (value.length === 0 || value.length > MAX_NODES) {
    throw badRequest(`A pipeline needs between 1 and ${MAX_NODES} nodes.`);
  }
  return value.map((raw, i) => {
    const node = optionalObject(raw, `nodes[${i}]`);
    if (!node) throw badRequest(`'nodes[${i}]' must be an object.`);
    const type = optionalEnum(node.type, `nodes[${i}].type`, WORKFLOW_STEP_TYPES);
    if (!type) throw badRequest(`'nodes[${i}].type' is required.`);
    return {
      id: requiredString(String(node.id ?? i + 1), `nodes[${i}].id`, { max: 64 }),
      type,
      name: requiredString(node.name, `nodes[${i}].name`, { max: 200 }),
      config: optionalObject(node.config, `nodes[${i}].config`),
    };
  });
}

/** Workflows with their latest runs, or one run with its result (?runId=). */
export const GET = apiRoute({ access: "api", route: "/api/v1/workflows" }, async ({ req }) => {
  const runId = new URL(req.url).searchParams.get("runId");
  if (runId !== null) return NextResponse.json({ success: true, run: await WorkflowService.getRun(idParam(runId, "runId")) });
  return NextResponse.json({ success: true, pipelines: await WorkflowService.listWorkflows() });
});

export const POST = apiRoute({ access: "api", route: "/api/v1/workflows" }, async ({ req }) => {
  const body = await readJsonBody(req, { maxBytes: 64 * 1024 });

  if (body.action === "execute") {
    const pipelineId = requiredId(body.pipelineId, "pipelineId");
    const url = (await assertPublicUrl(body.url)).href;
    const background = optionalBoolean(body.background, "background") === true;
    const { runId, finished } = await WorkflowService.startRun(pipelineId, { url, model: optionalModel(body.model) });
    // With `background` the caller follows the run with ?runId=; otherwise this waits for the result.
    if (background) return NextResponse.json({ success: true, run: await WorkflowService.getRun(runId) });
    const run = await finished;
    return NextResponse.json({
      success: run.status === "success",
      executionId: run.id,
      steps: run.steps,
      logs: run.logs,
      ...(run.status === "success" ? { output: run.output } : { error: run.errorMessage }),
    });
  }

  if (body.action !== undefined) throw badRequest("'action' must be 'execute' or omitted.");

  const name = requiredString(body.name, "name", { max: 200 });
  const description = optionalString(body.description, "description", { max: 1_000 });
  const pipeline = await WorkflowService.createPipeline(name, description, parseNodes(body.nodes));
  return NextResponse.json({ success: true, pipeline });
});

export const DELETE = apiRoute({ access: "api", route: "/api/v1/workflows" }, async ({ req }) => {
  await WorkflowService.deletePipeline(idParam(new URL(req.url).searchParams.get("id")));
  return NextResponse.json({ success: true, message: "Pipeline deleted successfully." });
});
