import { prisma } from "@/lib/prisma";
import { badRequest, notFound } from "@/lib/api/errors";
import { assertPublicUrl } from "@/lib/security/url-guard";
import { safePostJson } from "@/lib/security/safe-http";
import { logger } from "@/lib/logger";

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

const WEBHOOK_PROVIDERS: IntegrationProvider[] = ["webhook", "slack"];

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
    } else if (cleanConfig.webhookUrl !== undefined) {
      cleanConfig.webhookUrl = (await assertPublicUrl(cleanConfig.webhookUrl, "webhookUrl")).href;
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

  static async triggerWebhook(integrationId: number, data: unknown) {
    const integration = await prisma.integrationConfig.findUnique({ where: { id: integrationId } });
    if (!integration || !integration.isEnabled) {
      throw notFound("Integration not found or disabled.");
    }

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
      await safePostJson(webhookUrl, payload, { timeoutMs: 10000 });

      await prisma.integrationConfig.update({
        where: { id: integration.id },
        data: { lastSyncAt: new Date() },
      });

      return { success: true, message: `Successfully dispatched payload to ${integration.provider}.` };
    }

    return { success: true, message: `Integration ${integration.name} simulated payload sync.` };
  }

  static async deleteIntegration(id: number) {
    return await prisma.integrationConfig.delete({ where: { id } });
  }
}
