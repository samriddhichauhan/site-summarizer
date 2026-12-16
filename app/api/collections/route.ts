import { NextResponse } from "next/server";
import { apiRoute } from "@/lib/api/handler";
import { optionalHexColor, optionalString, readJsonBody, requiredString } from "@/lib/api/validation";
import { CollectionService } from "@/services/collection.service";

export const GET = apiRoute({ access: "session", route: "/api/collections" }, async () => {
  const collections = await CollectionService.getAll();
  return NextResponse.json({ success: true, collections });
});

export const POST = apiRoute({ access: "session", route: "/api/collections" }, async ({ req }) => {
  const body = await readJsonBody(req, { maxBytes: 8 * 1024 });
  const collection = await CollectionService.create({
    name: requiredString(body.name, "name", { max: 100 }),
    color: optionalHexColor(body.color),
    icon: optionalString(body.icon, "icon", { max: 40 }),
    description: optionalString(body.description, "description", { max: 500 }),
  });
  return NextResponse.json({ success: true, collection });
});
