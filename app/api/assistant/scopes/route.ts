import { NextResponse } from "next/server";
import { apiRoute } from "@/lib/api/handler";
import { AssistantService } from "@/services/assistant.service";

/** What the AI Assistant can be asked about: folders, articles and datasets (names only). */
export const GET = apiRoute({ access: "session", route: "/api/assistant/scopes" }, async () => {
  const scopes = await AssistantService.scopeOptions();
  return NextResponse.json({ success: true, scopes });
});
