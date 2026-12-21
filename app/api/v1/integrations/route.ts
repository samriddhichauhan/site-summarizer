import { NextResponse } from "next/server";
import { apiRoute } from "@/lib/api/handler";
import { badRequest } from "@/lib/api/errors";
import { idParam, optionalEnum, optionalObject, readJsonBody, requiredId, requiredString } from "@/lib/api/validation";
import { INTEGRATION_PROVIDERS, IntegrationService } from "@/services/integration.service";

// Integrations hold third-party credentials and send outbound requests, so
// they are managed from the signed-in dashboard only (API keys are refused).

export const GET = apiRoute({ access: "session", route: "/api/v1/integrations" }, async () => {
  const integrations = await IntegrationService.listIntegrations();
  return NextResponse.json({ success: true, integrations });
});

export const POST = apiRoute({ access: "session", route: "/api/v1/integrations" }, async ({ req }) => {
  const body = await readJsonBody(req, { maxBytes: 256 * 1024 });

  const action = optionalEnum(body.action, "action", ["trigger", "enable", "disable"] as const);
  if (action) {
    const id = requiredId(body.integrationId, "integrationId");
    if (action !== "trigger") {
      await IntegrationService.setEnabled(id, action === "enable");
      return NextResponse.json({ success: true });
    }
    // Sends a saved dataset, or the given data.
    const res =
      body.datasetId != null
        ? await IntegrationService.sendDataset(id, requiredId(body.datasetId, "datasetId"))
        : await IntegrationService.triggerWebhook(id, body.data ?? null);
    return NextResponse.json(res);
  }

  const name = requiredString(body.name, "name", { max: 100 });
  const provider = optionalEnum(body.provider, "provider", INTEGRATION_PROVIDERS);
  if (!provider) throw badRequest("'provider' is required.");
  const config = optionalObject(body.config, "config");
  if (!config) throw badRequest("'config' is required.");
  if (JSON.stringify(config).length > 8_000) throw badRequest("'config' is too large.");

  const integration = await IntegrationService.addIntegration(name, provider, config);
  return NextResponse.json({ success: true, integration });
});

export const DELETE = apiRoute({ access: "session", route: "/api/v1/integrations" }, async ({ req }) => {
  await IntegrationService.deleteIntegration(idParam(new URL(req.url).searchParams.get("id")));
  return NextResponse.json({ success: true, message: "Integration removed successfully." });
});
