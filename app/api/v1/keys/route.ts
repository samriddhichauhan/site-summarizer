import { NextResponse } from "next/server";
import { apiRoute } from "@/lib/api/handler";
import { badRequest } from "@/lib/api/errors";
import { idParam, optionalInt, optionalStringArray, readJsonBody, requiredString } from "@/lib/api/validation";
import { API_KEY_SCOPES, ApiKeyService, type ApiKeyScope } from "@/services/api-key.service";

// API keys can only be managed from the signed-in dashboard. An API key can
// never list, create or revoke keys, so a leaked key cannot mint new ones.

export const GET = apiRoute({ access: "session", route: "/api/v1/keys" }, async () => {
  const keys = await ApiKeyService.listKeys();
  const logs = await ApiKeyService.getLogs(50);
  return NextResponse.json({ success: true, keys, recentLogs: logs });
});

export const POST = apiRoute({ access: "session", route: "/api/v1/keys" }, async ({ req }) => {
  const body = await readJsonBody(req, { maxBytes: 4 * 1024 });
  const name = requiredString(body.name, "name", { max: 100 });
  const rateLimit = optionalInt(body.rateLimit, "rateLimit", { min: 10, max: 1000 }) ?? 60;
  const scopeInput = optionalStringArray(body.scopes, "scopes", { maxItems: 5, maxLength: 20 });
  if (scopeInput) {
    const invalid = scopeInput.filter((s) => !(API_KEY_SCOPES as readonly string[]).includes(s));
    if (invalid.length || scopeInput.length === 0) {
      throw badRequest(`'scopes' must be a non-empty list of: ${API_KEY_SCOPES.join(", ")}.`);
    }
  }

  const { apiKey, rawKey } = await ApiKeyService.createKey({
    name,
    rateLimit,
    scopes: scopeInput as ApiKeyScope[] | undefined,
  });

  const response = NextResponse.json({
    success: true,
    message: "API key generated. Copy it now: it will not be shown again.",
    apiKey: { ...apiKey, rawKey },
  });
  response.headers.set("Cache-Control", "no-store");
  return response;
});

export const DELETE = apiRoute({ access: "session", route: "/api/v1/keys" }, async ({ req }) => {
  await ApiKeyService.revokeKey(idParam(new URL(req.url).searchParams.get("id")));
  return NextResponse.json({ success: true, message: "API key revoked successfully." });
});
