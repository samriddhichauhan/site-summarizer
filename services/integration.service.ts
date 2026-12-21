import { prisma } from "@/lib/prisma";
import { badRequest, conflict, notFound, publicMessage, unprocessable } from "@/lib/api/errors";
import { assertPublicUrl } from "@/lib/security/url-guard";
import { safePostJson } from "@/lib/security/safe-http";
import { logger } from "@/lib/logger";
import { DatasetService } from "@/services/dataset.service";

export const INTEGRATION_PROVIDERS = [
  "webhook",
  "slack",
  "notion",
  "airtable",
  "googlesheets",
  "postgres",
  "mongodb",
] as const;
export type IntegrationProvider = (typeof INTEGRATION_PROVIDERS)[number];

/** The providers data can really be sent to. The others are refused instead of pretending to work. */
const WEBHOOK_PROVIDERS: IntegrationProvider[] = ["webhook", "slack"];
/** safePostJson refuses bodies over 1 MB; this leaves room for the rest of the message. */
const MAX_PAYLOAD_CHARS = 900_000;
const SLACK_PREVIEW_ROWS = 5;

/** Masks a URL so it can be shown without revealing its secret path or query. */
export function maskUrl(raw: unknown): string | null {
  if (typeof raw !== "string" || !raw) return null;
  try {
    const u = new URL(raw);
    return `${u.protocol}//${u.host}/…`;
  } catch {
    return "[invalid URL]";
  }
}

/** Public view of an integration: credentials are never returned. */
function toPublicIntegration(record: {
  id: number;
  name: string;
  provider: string;
  configJson: string;
  isEnabled: boolean;
  lastSyncAt: Date | null;
  lastError: string | null;
  lastErrorAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
}) {
  let config: Record<string, unknown> = {};
  try {
    config = JSON.parse(record.configJson);
  } catch {
    config = {};
  }
  const { configJson: _omit, ...rest } = record;
  void _omit;
  return {
    ...rest,
    configSummary: {
      webhookUrl: maskUrl(config.webhookUrl),
      fields: Object.keys(config),
    },
  };
}

export class IntegrationService {
  static async addIntegration(name: string, provider: IntegrationProvider, config: Record<string, unknown>) {
    const cleanConfig: Record<string, unknown> = { ...config };
    if (typeof cleanConfig.webhookUrl === "string" && !cleanConfig.webhookUrl.trim()) delete cleanConfig.webhookUrl;

    if (WEBHOOK_PROVIDERS.includes(provider)) {
      if (typeof cleanConfig.webhookUrl !== "string") {
        throw badRequest("A webhook URL is required for this provider.");
      }
      cleanConfig.webhookUrl = (await assertPublicUrl(cleanConfig.webhookUrl, "webhookUrl")).href;
    } else {
      throw unprocessable("Sending to this service is not supported yet. Use a webhook, for example from Zapier or Make, to reach it.");
    }

    const record = await prisma.integrationConfig.create({
      data: {
        name: name.trim(),
        provider,
        configJson: JSON.stringify(cleanConfig),
        isEnabled: true,
      },
    });
    logger.info("integration.created", { integrationId: record.id, provider });
    return toPublicIntegration(record);
  }

  static async listIntegrations() {
    const records = await prisma.integrationConfig.findMany({ orderBy: { createdAt: "desc" } });
    return records.map(toPublicIntegration);
  }

  static async setEnabled(id: number, isEnabled: boolean) {
    const { count } = await prisma.integrationConfig.updateMany({ where: { id }, data: { isEnabled } });
    if (count === 0) throw notFound("Integration not found.");
  }

  /** Sends the rows of a dataset. Slack gets a short preview, a webhook gets every row. */
  static async sendDataset(integrationId: number, datasetId: number) {
    const { name, rowCount, rows } = await DatasetService.get(datasetId);
    if (JSON.stringify(rows).length > MAX_PAYLOAD_CHARS) {
      throw unprocessable("This dataset is too large to send in one message (limit about 900 KB). Export it as a file instead.");
    }
    const integration = await prisma.integrationConfig.findUnique({ where: { id: integrationId }, select: { provider: true } });
    const sent = integration?.provider === "slack" ? rows.slice(0, SLACK_PREVIEW_ROWS) : rows;
    return this.triggerWebhook(integrationId, { dataset: { id: datasetId, name, rowCount }, rows: sent });
  }

  static async triggerWebhook(integrationId: number, data: unknown) {
    const integration = await prisma.integrationConfig.findUnique({ where: { id: integrationId } });
    if (!integration) throw notFound("Integration not found.");
    if (!integration.isEnabled) throw conflict("This integration is turned off. Turn it on to send data.");

    let config: Record<string, unknown> = {};
    try {
      config = JSON.parse(integration.configJson);
    } catch {
      throw badRequest("Integration configuration is invalid.");
    }

    if (integration.provider === "webhook" || integration.provider === "slack") {
      const webhookUrl = config.webhookUrl;
      if (typeof webhookUrl !== "string" || !webhookUrl) {
        throw badRequest("Webhook URL is missing in integration configuration.");
      }

      const payload =
        integration.provider === "slack"
          ? { text: `*DataForge AI Integration Dispatch*\n\nData Payload:\n\`\`\`${JSON.stringify(data, null, 2).slice(0, 1500)}\`\`\`` }
          : { event: "dataforge.data_collected", data, timestamp: new Date().toISOString() };

      // Re-validated at send time: DNS may have changed since the URL was saved.
      try {
        await safePostJson(webhookUrl, payload, { timeoutMs: 10000 });
      } catch (error) {
        await prisma.integrationConfig.updateMany({
          where: { id: integration.id },
          data: { lastError: publicMessage(error, "The message could not be delivered."), lastErrorAt: new Date() },
        });
        throw error;
      }

      await prisma.integrationConfig.update({
        where: { id: integration.id },
        data: { lastSyncAt: new Date(), lastError: null, lastErrorAt: null },
      });

      return { success: true, message: `Delivered to ${integration.name}.` };
    }

    throw unprocessable("Sending to this service is not supported yet. Nothing was sent.");
  }

  static async deleteIntegration(id: number) {
    const { count } = await prisma.integrationConfig.deleteMany({ where: { id } });
    if (count === 0) throw notFound("Integration not found.");
  }
}
