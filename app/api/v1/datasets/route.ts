import { NextResponse } from "next/server";
import { badRequest, unprocessable } from "@/lib/api/errors";
import { apiRoute } from "@/lib/api/handler";
import { MAX_ID, optionalEnum, optionalInt, optionalString, readJsonBody, requiredId, requiredString } from "@/lib/api/validation";
import { checkRows, DatasetService } from "@/services/dataset.service";

/** Saved datasets without their rows. */
export const GET = apiRoute({ access: "api", route: "/api/v1/datasets" }, async () => {
  return NextResponse.json({ success: true, datasets: await DatasetService.list() });
});

const MAX_ARTICLE_IDS = 500;

function parseArticleIds(value: unknown): number[] | undefined {
  if (value === undefined) return undefined;
  if (!Array.isArray(value) || value.length > MAX_ARTICLE_IDS) throw badRequest(`'articleIds' must be a list of at most ${MAX_ARTICLE_IDS} ids.`);
  return value.map((id) => requiredId(id, "articleIds"));
}

/**
 * Creates a dataset from `rows`, or from saved articles with `source: "articles"`
 * (all, those in `collectionId`, or those in `articleIds`).
 */
export const POST = apiRoute({ access: "api", route: "/api/v1/datasets" }, async ({ req }) => {
  const body = await readJsonBody(req, { maxBytes: 5 * 1024 * 1024 });
  const name = requiredString(body.name, "name", { max: 200 });
  const description = optionalString(body.description, "description", { max: 1_000 });
  const source = optionalEnum(body.source, "source", ["rows", "articles"] as const) ?? "rows";
  const rows =
    source === "articles"
      ? await DatasetService.articleRows({
          collectionId: optionalInt(body.collectionId, "collectionId", { min: 1, max: MAX_ID }),
          ids: parseArticleIds(body.articleIds),
        })
      : checkRows(body.rows);
  if (source === "articles" && rows.length === 0) throw unprocessable("There are no saved articles to build a dataset from.");
  return NextResponse.json({ success: true, dataset: await DatasetService.create({ name, description, rows }) });
});
