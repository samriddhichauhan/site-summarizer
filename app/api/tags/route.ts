import { NextResponse } from "next/server";
import { apiRoute } from "@/lib/api/handler";
import { optionalHexColor, readJsonBody, requiredString } from "@/lib/api/validation";
import { TagService } from "@/services/tag.service";

export const GET = apiRoute({ access: "session", route: "/api/tags" }, async () => {
  const tags = await TagService.getAll();
  return NextResponse.json({ success: true, tags });
});

export const POST = apiRoute({ access: "session", route: "/api/tags" }, async ({ req }) => {
  const body = await readJsonBody(req, { maxBytes: 4 * 1024 });
  const tag = await TagService.create({
    name: requiredString(body.name, "name", { max: 50 }),
    color: optionalHexColor(body.color),
  });
  return NextResponse.json({ success: true, tag });
});
