import { NextResponse } from "next/server";
import { apiRoute } from "@/lib/api/handler";
import { badRequest } from "@/lib/api/errors";
import {
  idParam,
  optionalEnum,
  optionalModel,
  optionalObject,
  optionalString,
  readJsonBody,
  requiredId,
  requiredString,
} from "@/lib/api/validation";
import { assertPublicUrl } from "@/lib/security/url-guard";
import { WorkflowService, type WorkflowStepNode } from "@/services/workflow.service";

const NODE_TYPES = ["scrape", "clean", "extract", "summarize", "embed", "export"] as const;
const MAX_NODES = 20;

function parseNodes(value: unknown): WorkflowStepNode[] {
  if (!Array.isArray(value)) throw badRequest("Pipeline name and nodes array are required.");
  if (value.length === 0 || value.length > MAX_NODES) {
    throw badRequest(`A pipeline needs between 1 and ${MAX_NODES} nodes.`);
  }
  return value.map((raw, i) => {
    const node = optionalObject(raw, `nodes[${i}]`);
    if (!node) throw badRequest(`'nodes[${i}]' must be an object.`);
    const type = optionalEnum(node.type, `nodes[${i}].type`, NODE_TYPES);
    if (!type) throw badRequest(`'nodes[${i}].type' is required.`);
    return {
      id: requiredString(String(node.id ?? i + 1), `nodes[${i}].id`, { max: 64 }),
      type,
      name: requiredString(node.name, `nodes[${i}].name`, { max: 200 }),
      config: optionalObject(node.config, `nodes[${i}].config`),
    };
  });
}

export const GET = apiRoute({ access: "api", route: "/api/v1/workflows" }, async () => {
  const pipelines = await WorkflowService.listPipelines();
  return NextResponse.json({ success: true, pipelines });
});

export const POST = apiRoute({ access: "api", route: "/api/v1/workflows" }, async ({ req }) => {
  const body = await readJsonBody(req, { maxBytes: 64 * 1024 });

  if (body.action === "execute") {
    const pipelineId = requiredId(body.pipelineId, "pipelineId");
    await assertPublicUrl(body.url);
    const execRes = await WorkflowService.executePipeline(pipelineId, {
      url: (body.url as string).trim(),
      model: optionalModel(body.model),
    });
    return NextResponse.json(execRes);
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
