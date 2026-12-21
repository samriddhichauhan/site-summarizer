import { NextResponse } from "next/server";
import { badRequest } from "@/lib/api/errors";
import { apiRoute } from "@/lib/api/handler";
import { idParam, optionalString, readJsonBody, requiredString } from "@/lib/api/validation";
import { checkRows, DatasetService } from "@/services/dataset.service";

type Params = { id: string };

export const GET = apiRoute<Params>({ access: "api", route: "/api/v1/datasets/[id]" }, async ({ params }) => {
  return NextResponse.json({ success: true, dataset: await DatasetService.get(idParam(params.id)) });
});

/** Saves a name, description or rows. Send the `updatedAt` you loaded to avoid overwriting a newer version (409). */
export const PATCH = apiRoute<Params>({ access: "api", route: "/api/v1/datasets/[id]" }, async ({ req, params }) => {
  const id = idParam(params.id);
  const body = await readJsonBody(req, { maxBytes: 5 * 1024 * 1024 });
  const updatedAt = optionalString(body.updatedAt, "updatedAt", { max: 40 });
  if (updatedAt && Number.isNaN(Date.parse(updatedAt))) throw badRequest("'updatedAt' must be a date.");
  const dataset = await DatasetService.update(id, {
    name: body.name === undefined ? undefined : requiredString(body.name, "name", { max: 200 }),
    description: optionalString(body.description, "description", { max: 1_000 }),
    rows: body.rows === undefined ? undefined : checkRows(body.rows),
    updatedAt,
  });
  return NextResponse.json({ success: true, dataset });
});

export const DELETE = apiRoute<Params>({ access: "api", route: "/api/v1/datasets/[id]" }, async ({ params }) => {
  await DatasetService.remove(idParam(params.id));
  return NextResponse.json({ success: true, message: "Dataset deleted." });
});
