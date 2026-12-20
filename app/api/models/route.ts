import { NextResponse } from "next/server";
import { apiRoute } from "@/lib/api/handler";
import { AssistantService } from "@/services/assistant.service";

/** Installed models and AI configuration. `available` is false when Ollama cannot be reached. */
export const GET = apiRoute({ access: "session", route: "/api/models" }, async () => {
  return NextResponse.json({ success: true, ...(await AssistantService.status()) });
});
