import { NextResponse } from "next/server";
import { apiRoute } from "@/lib/api/handler";
import { SummaryService } from "@/services/summary.service";

export const GET = apiRoute({ access: "session", route: "/api/models" }, async () => {
  const models = await SummaryService.listModels();
  return NextResponse.json({ success: true, models });
});
