import { createHash, randomBytes } from "node:crypto";
import { prisma } from "@/lib/prisma";
import { badRequest, notFound } from "@/lib/api/errors";
import { logger } from "@/lib/logger";

export const API_KEY_PREFIX = "df_live_";
export const API_KEY_SCOPES = ["read", "write"] as const;
export type ApiKeyScope = (typeof API_KEY_SCOPES)[number];

const RAW_KEY_PATTERN = /^df_live_[a-f0-9]{32,64}$/;
const DISPLAY_PREFIX_LENGTH = API_KEY_PREFIX.length + 8;

/** Fields that may leave the server. Never includes the hash or the raw key. */
const publicKeySelect = {
  id: true,
  name: true,
  keyPrefix: true,
  scopes: true,
  rateLimit: true,
  totalRequests: true,
  isActive: true,
  lastUsedAt: true,
  revokedAt: true,
  createdAt: true,
} as const;

export interface AuthenticatedKey {
  id: number;
  keyPrefix: string;
  scopes: ApiKeyScope[];
  rateLimit: number;
}

export type KeyAuthResult =
  | { status: "valid"; key: AuthenticatedKey }
  | { status: "rate_limited"; key: AuthenticatedKey }
  | { status: "invalid" };

export function parseScopes(value: string | null | undefined): ApiKeyScope[] {
  return (value || "")
    .split(",")
    .map((s) => s.trim())
    .filter((s): s is ApiKeyScope => (API_KEY_SCOPES as readonly string[]).includes(s));
}

export class ApiKeyService {
  static generateRawKey(): string {
    return `${API_KEY_PREFIX}${randomBytes(24).toString("hex")}`;
  }

  static hashKey(rawKey: string): string {
    return createHash("sha256").update(rawKey).digest("hex");
  }

  static displayPrefix(rawKey: string): string {
    return rawKey.slice(0, DISPLAY_PREFIX_LENGTH);
  }

  /** Creates a key. The raw key is returned here once and never again. */
  static async createKey(input: { name: string; rateLimit?: number; scopes?: ApiKeyScope[] }) {
    const name = input.name.trim();
    if (!name) throw badRequest("Key name is required.");
    const scopes = Array.from(new Set(input.scopes && input.scopes.length ? input.scopes : API_KEY_SCOPES));
    const rateLimit = Math.max(10, Math.min(1000, Math.round(input.rateLimit ?? 60)));

    const rawKey = this.generateRawKey();
    const apiKey = await prisma.apiKey.create({
      data: {
        name,
        keyHash: this.hashKey(rawKey),
        keyPrefix: this.displayPrefix(rawKey),
        scopes: scopes.join(","),
        rateLimit,
      },
      select: publicKeySelect,
    });

    logger.info("api_key.created", { keyId: apiKey.id, keyPrefix: apiKey.keyPrefix, scopes });
    return { apiKey, rawKey };
  }

  static async listKeys() {
    return await prisma.apiKey.findMany({
      orderBy: { createdAt: "desc" },
      select: { ...publicKeySelect, _count: { select: { logs: true } } },
    });
  }

  static async revokeKey(id: number) {
    const existing = await prisma.apiKey.findUnique({ where: { id }, select: { id: true, isActive: true } });
    if (!existing) throw notFound("API key not found.");
    const updated = await prisma.apiKey.update({
      where: { id },
      data: { isActive: false, revokedAt: existing.isActive ? new Date() : undefined },
      select: publicKeySelect,
    });
    logger.info("api_key.revoked", { keyId: id, keyPrefix: updated.keyPrefix });
    return updated;
  }

  /**
   * Validates a presented key and applies its per-minute rate limit.
   * There is no bypass: a missing or malformed key is simply invalid.
   */
  static async authenticate(rawKey: string | null | undefined): Promise<KeyAuthResult> {
    if (!rawKey || !RAW_KEY_PATTERN.test(rawKey)) return { status: "invalid" };

    const record = await prisma.apiKey.findUnique({
      where: { keyHash: this.hashKey(rawKey) },
      select: { id: true, keyPrefix: true, scopes: true, rateLimit: true, isActive: true },
    });
    if (!record || !record.isActive) return { status: "invalid" };

    const key: AuthenticatedKey = {
      id: record.id,
      keyPrefix: record.keyPrefix,
      scopes: parseScopes(record.scopes),
      rateLimit: record.rateLimit,
    };

    const recentCalls = await prisma.apiLog.count({
      where: { apiKeyId: record.id, createdAt: { gte: new Date(Date.now() - 60_000) } },
    });
    if (recentCalls >= record.rateLimit) return { status: "rate_limited", key };

    await prisma.apiKey.update({
      where: { id: record.id },
      data: { totalRequests: { increment: 1 }, lastUsedAt: new Date() },
    });
    return { status: "valid", key };
  }

  static async logRequest(
    apiKeyId: number | null,
    endpoint: string,
    method: string,
    statusCode: number,
    responseTimeMs: number,
    ipAddress?: string
  ) {
    try {
      await prisma.apiLog.create({
        data: { apiKeyId, endpoint, method, statusCode, responseTimeMs, ipAddress: ipAddress || null },
      });
    } catch (err) {
      logger.warn("api_log.write_failed", { error: err });
    }
  }

  static async getLogs(limit = 50) {
    return await prisma.apiLog.findMany({
      take: limit,
      orderBy: { createdAt: "desc" },
      include: { apiKey: { select: { id: true, name: true, keyPrefix: true } } },
    });
  }
}
