import { NextResponse } from "next/server";
import { apiRoute } from "@/lib/api/handler";
import { logger } from "@/lib/logger";
import { prisma } from "@/lib/prisma";
import { AssistantService } from "@/services/assistant.service";

/**
 * Health check for uptime monitors and load balancers. Public, and says only whether each part works:
 * 200 when the database answers, 503 when it does not. The AI is optional, so it never fails the check.
 */
export const GET = apiRoute({ access: "public", route: "/api/health" }, async () => {
  let database: "ok" | "error" = "ok";
  try {
    await prisma.$queryRaw`SELECT 1`;
  } catch (error) {
    database = "error";
    logger.error("health.database_failed", { error });
  }
  const ai = (await AssistantService.status()).available ? "ok" : "unavailable";
  const healthy = database === "ok";
  return NextResponse.json(
    { status: healthy ? "ok" : "error", database, ai, uptimeSeconds: Math.round(process.uptime()) },
    { status: healthy ? 200 : 503, headers: { "cache-control": "no-store" } }
  );
});
