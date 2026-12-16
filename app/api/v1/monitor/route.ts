import { NextResponse } from "next/server";
import { apiRoute } from "@/lib/api/handler";
import { badRequest } from "@/lib/api/errors";
import { idParam, optionalInt, optionalString, readJsonBody, requiredId } from "@/lib/api/validation";
import { MonitoringService } from "@/services/monitoring.service";

export const GET = apiRoute({ access: "api", route: "/api/v1/monitor" }, async () => {
  const sites = await MonitoringService.listMonitoredSites();
  return NextResponse.json({ success: true, sites });
});

export const POST = apiRoute({ access: "api", route: "/api/v1/monitor" }, async ({ req }) => {
  const body = await readJsonBody(req, { maxBytes: 16 * 1024 });

  if (body.action === "check") {
    const checkRes = await MonitoringService.checkSiteChanges(requiredId(body.siteId, "siteId"));
    return NextResponse.json({ success: true, data: checkRes });
  }
  if (body.action !== undefined) throw badRequest("'action' must be 'check' or omitted.");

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
