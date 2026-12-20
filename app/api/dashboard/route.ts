import { NextResponse } from "next/server";
import { apiRoute } from "@/lib/api/handler";
import { DashboardService } from "@/services/dashboard.service";

/** Statistics, recent activity and recent datasets for the dashboard home page. */
export const GET = apiRoute({ access: "session", route: "/api/dashboard" }, async () => {
  return NextResponse.json({ success: true, ...(await DashboardService.getOverview()) });
});
