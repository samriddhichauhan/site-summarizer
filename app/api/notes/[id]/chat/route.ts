import { NextResponse } from "next/server";
import { apiRoute } from "@/lib/api/handler";
import { idParam } from "@/lib/api/validation";
import { ChatService } from "@/services/chat.service";

type Params = { id: string };

export const GET = apiRoute<Params>({ access: "session", route: "/api/notes/[id]/chat" }, async ({ params }) => {
  const messages = await ChatService.getHistory({ type: "article", id: idParam(params.id) });
  return NextResponse.json({ success: true, messages });
});

export const DELETE = apiRoute<Params>({ access: "session", route: "/api/notes/[id]/chat" }, async ({ params }) => {
  await ChatService.clearHistory({ type: "article", id: idParam(params.id) });
  return NextResponse.json({ success: true, message: "Chat history cleared." });
});
