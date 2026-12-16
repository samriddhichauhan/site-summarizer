import { NextResponse } from "next/server";
import { apiRoute } from "@/lib/api/handler";
import { idParam, optionalHexColor, optionalString, readJsonBody } from "@/lib/api/validation";
import { CollectionService } from "@/services/collection.service";

type Params = { id: string };

export const PATCH = apiRoute<Params>({ access: "session", route: "/api/collections/[id]" }, async ({ req, params }) => {
  const collectionId = idParam(params.id);
  const body = await readJsonBody(req, { maxBytes: 8 * 1024 });
  const collection = await CollectionService.update(collectionId, {
    name: optionalString(body.name, "name", { max: 100 }),
    color: optionalHexColor(body.color),
    icon: optionalString(body.icon, "icon", { max: 40 }),
    description:
      body.description === undefined ? undefined : optionalString(body.description, "description", { max: 500 }) ?? "",
  });
  return NextResponse.json({ success: true, collection });
});

export const DELETE = apiRoute<Params>({ access: "session", route: "/api/collections/[id]" }, async ({ params }) => {
  await CollectionService.delete(idParam(params.id));
  return NextResponse.json({ success: true, message: "Collection deleted." });
});
