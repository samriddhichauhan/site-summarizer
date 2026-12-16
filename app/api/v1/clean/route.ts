import { NextResponse } from "next/server";
import { apiRoute } from "@/lib/api/handler";
import { badRequest } from "@/lib/api/errors";
import { idParam, optionalBoolean, optionalObject, optionalString, readJsonBody } from "@/lib/api/validation";
import { CleanerService } from "@/services/cleaner.service";
import type { DatasetCleaningOptions } from "@/types/platform";

const MAX_ROWS = 10_000;
const CLEANING_OPTION_KEYS: (keyof DatasetCleaningOptions)[] = [
  "removeNavigation",
  "removeAds",
  "removeCookieBanners",
  "removeDuplicateParagraphs",
  "removeBrokenHtml",
  "removeScripts",
  "cleanWhitespace",
  "removeInvalidRows",
];

function parseCleaningOptions(value: unknown): DatasetCleaningOptions {
  const raw = optionalObject(value, "options") || {};
  const options: DatasetCleaningOptions = {};
  for (const key of CLEANING_OPTION_KEYS) {
    const v = optionalBoolean(raw[key], `options.${key}`);
    if (v !== undefined) options[key] = v;
  }
  return options;
}

export const POST = apiRoute({ access: "api", route: "/api/v1/clean" }, async ({ req }) => {
  const body = await readJsonBody(req, { maxBytes: 5 * 1024 * 1024 });
  const options = parseCleaningOptions(body.options);

  if (body.text !== undefined) {
    if (typeof body.text !== "string") throw badRequest("'text' must be a string.");
    const cleanedText = CleanerService.cleanRawText(body.text, options);
    return NextResponse.json({
      success: true,
      type: "text",
      originalLength: body.text.length,
      cleanedLength: cleanedText.length,
      cleanedText,
    });
  }

  if (Array.isArray(body.rows)) {
    if (body.rows.length > MAX_ROWS) throw badRequest(`'rows' may contain at most ${MAX_ROWS} items.`);
    const result = CleanerService.cleanDatasetRows(body.rows, options);

    const saveDataset = optionalBoolean(body.saveDataset, "saveDataset") === true;
    const datasetName = optionalString(body.datasetName, "datasetName", { max: 200 });
    let savedRecord = null;
    if (saveDataset) {
      if (!datasetName) throw badRequest("'datasetName' is required when 'saveDataset' is true.");
      savedRecord = await CleanerService.saveCleanedDataset(
        datasetName,
        result.cleanedRows,
        "json",
        result.report.qualityScore
      );
    }

    return NextResponse.json({
      success: true,
      type: "dataset",
      report: result.report,
      cleanedRows: result.cleanedRows,
      savedDataset: savedRecord,
    });
  }

  throw badRequest("Either 'rows' array or 'text' string is required for cleaning.");
});

export const GET = apiRoute({ access: "api", route: "/api/v1/clean" }, async () => {
  const datasets = await CleanerService.listDatasets();
  return NextResponse.json({ success: true, datasets });
});

export const DELETE = apiRoute({ access: "api", route: "/api/v1/clean" }, async ({ req }) => {
  const id = idParam(new URL(req.url).searchParams.get("id"));
  await CleanerService.deleteDataset(id);
  return NextResponse.json({ success: true, message: "Dataset deleted successfully." });
});
