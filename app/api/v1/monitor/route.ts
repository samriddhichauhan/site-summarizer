import { NextResponse } from "next/server";
import { apiRoute } from "@/lib/api/handler";
import { idParam, optionalEnum, optionalInt, optionalString, readJsonBody, requiredId } from "@/lib/api/validation";
import { MonitoringService } from "@/services/monitoring.service";

const ACTIONS = ["check", "pause", "resume", "acknowledge"] as const;

export const GET = apiRoute({ access: "api", route: "/api/v1/monitor" }, async () => {
  const sites = await MonitoringService.listMonitoredSites();
  return NextResponse.json({ success: true, sites });
});

/** Adds a page, or with `action` checks it, pauses or resumes its checks, or marks its change as reviewed. */
export const POST = apiRoute({ access: "api", route: "/api/v1/monitor" }, async ({ req }) => {
  const body = await readJsonBody(req, { maxBytes: 16 * 1024 });
  const action = optionalEnum(body.action, "action", ACTIONS);

  if (action) {
    const siteId = requiredId(body.siteId, "siteId");
    if (action === "check") return NextResponse.json({ success: true, data: await MonitoringService.checkSiteChanges(siteId) });
    return NextResponse.json({ success: true, site: await MonitoringService.control(siteId, action) });
  }

  // The URL is validated (including the SSRF checks) inside addMonitoredSite.
  const site = await MonitoringService.addMonitoredSite(
    body.url as string,
    optionalString(body.name, "name", { max: 200 }),
    optionalInt(body.frequencyHours, "frequencyHours", { min: 1, max: 720 }) ?? 24
  );
  return NextResponse.json({ success: true, site });
});

export const DELETE = apiRoute({ access: "api", route: "/api/v1/monitor" }, async ({ req }) => {
  await MonitoringService.deleteMonitoredSite(idParam(new URL(req.url).searchParams.get("id")));
  return NextResponse.json({ success: true, message: "Monitored site removed." });
});
