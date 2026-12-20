import { prisma } from "@/lib/prisma";
import type { ChatAnswerMeta, ChatMessageItem, ChatScope } from "@/types/chat";

function parseMeta(json: string | null): ChatAnswerMeta | null {
  if (!json) return null;
  try {
    return JSON.parse(json) as ChatAnswerMeta;
  } catch {
    return null;
  }
}

function assistantScope(scope: Exclude<ChatScope, { type: "article" }>) {
  return {
    scope: scope.type,
    collectionId: scope.type === "collection" ? scope.id : null,
    datasetId: scope.type === "dataset" ? scope.id : null,
  };
}

/** Conversation history. Every scope has its own, so one topic never leaks into another. */
export class ChatService {
  static async getHistory(scope: ChatScope, last?: number): Promise<ChatMessageItem[]> {
    const page = { orderBy: { id: "desc" as const }, take: last };
    const rows =
      scope.type === "article"
        ? await prisma.chatMessage.findMany({ where: { noteId: scope.id }, ...page })
        : await prisma.assistantMessage.findMany({ where: assistantScope(scope), ...page });
    return rows.reverse().map((m) => ({
      id: m.id,
      role: m.role === "user" ? "user" : "assistant",
      content: m.content,
      createdAt: m.createdAt,
      meta: parseMeta(m.metaJson),
    }));
  }

  /** Saves a question together with its answer; failed questions are never stored. */
  static async saveExchange(scope: ChatScope, question: string, answer: string, meta: ChatAnswerMeta) {
    const pair = [
      { role: "user", content: question, metaJson: null },
      { role: "assistant", content: answer, metaJson: JSON.stringify(meta) },
    ];
    if (scope.type === "article") {
      await prisma.chatMessage.createMany({ data: pair.map((m) => ({ ...m, noteId: scope.id })) });
    } else {
      await prisma.assistantMessage.createMany({ data: pair.map((m) => ({ ...m, ...assistantScope(scope) })) });
    }
  }

  static async clearHistory(scope: ChatScope) {
    if (scope.type === "article") await prisma.chatMessage.deleteMany({ where: { noteId: scope.id } });
    else await prisma.assistantMessage.deleteMany({ where: assistantScope(scope) });
  }
}
