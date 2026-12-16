import { NextResponse } from "next/server";
import { apiRoute } from "@/lib/api/handler";
import { notFound } from "@/lib/api/errors";
import { idParam, optionalInt } from "@/lib/api/validation";
import { ProvenanceService } from "@/services/provenance.service";

/**
 * Extraction history: status, method, errors, items and the source page
 * (URL, final URL, content hash, fetch time) of each structured-extraction run.
 * ?id=N returns one run; otherwise the most recent runs.
 */
export const GET = apiRoute({ access: "api", route: "/api/v1/extractions" }, async ({ req }) => {
  const params = new URL(req.url).searchParams;
  const rawId = params.get("id");
  if (rawId !== null) {
    const extraction = await ProvenanceService.getExtraction(idParam(rawId, "id"));
    if (!extraction) throw notFound("Extraction not found.");
    return NextResponse.json({ success: true, extraction });
  }
  const limit = optionalInt(params.get("limit") ?? undefined, "limit", { min: 1, max: 100 }) ?? 20;
  const extractions = await ProvenanceService.listExtractions(limit);
  return NextResponse.json({ success: true, count: extractions.length, extractions });
});
