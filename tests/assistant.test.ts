import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import * as assistant from "@/app/api/assistant/route";
import * as scopes from "@/app/api/assistant/scopes/route";
import * as chat from "@/app/api/chat/route";
import * as embed from "@/app/api/v1/embed/route";
import * as models from "@/app/api/models/route";
import * as noteChat from "@/app/api/notes/[id]/chat/route";
import { readChatStream } from "@/lib/ai/read-chat-stream";
import { prisma } from "@/lib/prisma";
import { NoteService } from "@/services/note.service";
import type { ChatStreamEvent } from "@/types/chat";
import { FakeOllama } from "./fake-ollama";
import { ctx, makeRequest, resetContentTables } from "./helpers";

const SOLAR = "Solar panels turn sunlight into power. A solar panel is made of silicon cells.[12] Panels last 25 years.";
const COFFEE = "Coffee beans are roasted before brewing. A dark roast gives coffee a bitter taste.";

let ollama: FakeOllama;
let solarId: number;
let coffeeId: number;

async function addNote(title: string, content: string, collectionId?: number) {
  const note = await prisma.note.create({
    data: { url: `https://example.com/${title}`, title, summary: "", content, collectionId },
  });
  return note.id;
}

beforeEach(async () => {
  await resetContentTables();
  await prisma.assistantMessage.deleteMany();
  await prisma.datasetRecord.deleteMany();
  await prisma.collection.deleteMany();
  ollama = new FakeOllama();
  vi.stubEnv("OLLAMA_HOST", await ollama.start());
  vi.stubEnv("OLLAMA_MODEL", "phi:latest");
  vi.stubEnv("OLLAMA_EMBED_MODEL", "nomic-embed-text");
  solarId = await addNote("Solar", SOLAR);
  coffeeId = await addNote("Coffee", COFFEE);
});

afterEach(async () => {
  vi.unstubAllEnvs();
  await ollama.stop();
});

const post = (body: unknown, route = assistant.POST) =>
  route(makeRequest("/api/assistant", { method: "POST", session: true, body }), ctx());

async function events(res: Response): Promise<ChatStreamEvent[]> {
  expect(res.status).toBe(200);
  return (await res.text()).trim().split("\n").map((l) => JSON.parse(l));
}

async function answer(body: unknown, route = assistant.POST) {
  const last = (await events(await post(body, route))).at(-1)!;
  if (last.type !== "done") throw new Error(`expected an answer, got ${JSON.stringify(last)}`);
  return last;
}

const prompt = (i = -1) => ollama.chatCalls.at(i)!.messages.at(-1)!.content;

describe("asking about saved articles", () => {
  it("streams the model's own words, with the matching article as source", async () => {
    ollama.onChat = (res) => FakeOllama.reply(res, ["Panels use ", "silicon [1]", " and last long [7]."]);
    const all = await events(await post({ message: "What is a solar panel made of?" }));

    expect(ollama.chatCalls).toHaveLength(1);
    expect(ollama.chatCalls[0]).toMatchObject({ model: "phi:latest", stream: true });
    expect(all.filter((e) => e.type === "token").map((e) => e.text)).toEqual([
      "Panels use ",
      "silicon [1]",
      " and last long [7].",
    ]);
    // [7] matches no source, so it is removed.
    expect(all.at(-1)).toMatchObject({
      type: "done",
      content: "Panels use silicon [1] and last long.",
      meta: { model: "phi:latest", method: "semantic", sources: [{ n: 1, id: solarId, title: "Solar", cited: true }] },
    });
  });

  it("gives the model only the related article, without the page's own reference marks", async () => {
    await answer({ message: "What is a solar panel made of?" });
    expect(prompt()).toContain("made of silicon cells. Panels");
    expect(prompt()).not.toContain("Coffee");
  });

  it("embeds each article once, and again only after its text changed", async () => {
    await answer({ message: "How is a coffee bean roasted?" });
    const documents = () => ollama.embedCalls.flatMap((c) => c.input).filter((t) => t.startsWith("search_document"));
    expect(documents()).toHaveLength(2);
    await answer({ message: "Which coffee is bitter?" });
    expect(documents()).toHaveLength(2);
    await prisma.note.update({ where: { id: coffeeId }, data: { content: `${COFFEE} New.` } });
    await answer({ message: "Which coffee is bitter?" });
    expect(documents()).toHaveLength(3);
    // The embedding model only understands lower case.
    expect(documents().every((t) => t === t.toLowerCase())).toBe(true);
  });

  it("falls back to keyword search and says so when the embedding model is missing or broken", async () => {
    ollama.models = ["phi:latest"];
    const missing = await answer({ message: "How are coffee beans roasted?" });
    expect(ollama.embedCalls).toHaveLength(0);
    expect(missing.meta).toMatchObject({ method: "keyword", sources: [{ id: coffeeId }] });
    expect(missing.meta.notices.join()).toMatch(/keywords only/);

    ollama.models.push("nomic-embed-text:latest");
    ollama.onEmbed = (res) => res.writeHead(200, { "content-type": "application/json" }).end('{"embeddings":[]}');
    const broken = await answer({ message: "How are coffee beans roasted?" });
    expect(broken.meta.method).toBe("keyword");
  });

  it("marks no source as cited when the answer cites none", async () => {
    const { meta } = await answer({ message: "What is a solar panel made of?" });
    expect(meta.sources.every((s) => !s.cited)).toBe(true);
  });

  it("uses article overviews for questions about the whole library", async () => {
    const { meta } = await answer({ message: "Give me an overview of the topics covered by my saved articles." });
    expect(meta.method).toBe("overview");
    expect(meta.sources.map((s) => s.title).sort()).toEqual(["Coffee", "Solar"]);
  });
});

describe("keeping contexts apart", () => {
  it("answers a folder question only from that folder, with its own history", async () => {
    const folder = await prisma.collection.create({ data: { name: "Drinks" } });
    await prisma.note.update({ where: { id: coffeeId }, data: { collectionId: folder.id } });
    await answer({ message: "What is a solar panel made of?" });
    await answer({ message: "What is a solar panel made of?", scope: "collection", scopeId: folder.id });

    const sent = JSON.stringify(ollama.chatCalls[1].messages);
    expect(sent).not.toContain("silicon");
    expect(sent).not.toContain("Hello."); // the answer given in the library conversation
    expect(await prisma.assistantMessage.count({ where: { collectionId: folder.id } })).toBe(2);
    await prisma.collection.delete({ where: { id: folder.id } });
    expect(await prisma.assistantMessage.count()).toBe(2);
  });

  it("answers article questions only from that article", async () => {
    const { meta } = await answer({ noteId: coffeeId, message: "What is a solar panel?" }, chat.POST);
    expect(meta).toMatchObject({ method: "full-text", sources: [{ id: coffeeId, cited: true }] });
    expect(prompt()).not.toContain("silicon");
  });

  it("does not add the previous question to the search unless the new one refers to it", async () => {
    await answer({ message: "What is a solar panel made of?" });
    const unrelated = await answer({ message: "How is coffee roasted?" });
    expect(unrelated.meta.sources.map((s) => s.id)).toEqual([coffeeId]);
    const followUp = await answer({ message: "Why is it bitter?" });
    expect(followUp.meta.sources.map((s) => s.id)).toEqual([coffeeId]);
  });

  it("uses only the opening and relevant passages of a long article", async () => {
    const filler = Array.from({ length: 200 }, (_, i) => `Sentence ${i} talks about nothing in particular at all.`);
    const id = await addNote("Long", `${filler.join(" ")} The coffee roast secret is 42 degrees. ${filler.join(" ")}`);
    const { meta } = await answer({ noteId: id, message: "What is the coffee roast secret?" }, chat.POST);
    expect(prompt()).toContain("42 degrees");
    expect(prompt().length).toBeLessThan(6000);
    expect(meta.notices.join()).toMatch(/article is long/);
  });
});

describe("asking about a dataset", () => {
  const rows = [
    { product: "Tent", price: 300 },
    { product: "Stove", price: null },
    { product: "Tent", price: 300 },
  ];

  it("gives the model computed statistics and rows of that dataset only", async () => {
    const dataset = await prisma.datasetRecord.create({ data: { name: "Gear", rowCount: 3, dataJson: JSON.stringify(rows) } });
    const { meta } = await answer({ message: "Any missing prices?", scope: "dataset", scopeId: dataset.id });
    expect(prompt()).toContain("Exact duplicate rows: 1");
    expect(prompt()).toContain("- price: number, 1 missing, 1 distinct, min 300, max 300, mean 300");
    expect(prompt()).toContain("Row 2: product: Stove");
    expect(prompt()).not.toContain("silicon");
    expect(meta).toMatchObject({ method: "dataset", sources: [{ type: "dataset", id: dataset.id }] });
  });

  it("refuses a dataset without usable rows", async () => {
    const dataset = await prisma.datasetRecord.create({ data: { name: "Bad", dataJson: "{oops" } });
    const res = await post({ message: "Hi", scope: "dataset", scopeId: dataset.id });
    expect(res.status).toBe(422);
    expect(ollama.chatCalls).toHaveLength(0);
  });
});

describe("when the model fails", () => {
  const question = { message: "What is a solar panel made of?" };

  async function expectFailure(code: string) {
    const all = await events(await post(question));
    expect(all.at(-1)).toMatchObject({ type: "error", code });
    expect(all.some((e) => e.type === "done")).toBe(false);
    expect(await prisma.assistantMessage.count()).toBe(0);
  }

  it("returns 503 when Ollama is not running", async () => {
    await ollama.stop();
    const res = await post(question);
    expect(res.status).toBe(503);
    expect(await res.json()).toMatchObject({ success: false, code: "ai_unavailable" });
    ollama = new FakeOllama();
    await ollama.start();
  });

  it("returns 503 with the install command when the chosen model is not installed", async () => {
    const res = await post({ ...question, model: "missing:1b" });
    expect(res.status).toBe(503);
    expect(await res.json()).toMatchObject({ code: "ai_model_missing", message: expect.stringContaining("ollama pull missing:1b") });
    expect(ollama.chatCalls).toHaveLength(0);
  });

  it("reports an empty answer", async () => {
    ollama.onChat = (res) => FakeOllama.reply(res, ["", " \n"]);
    await expectFailure("ai_invalid_output");
  });

  it("reports an answer that breaks off halfway", async () => {
    ollama.onChat = (res) => {
      FakeOllama.line(res, { message: { role: "assistant", content: "Panels are" }, done: false });
      res.end();
    };
    await expectFailure("ai_error");
  });

  it("reports an error sent in the middle of an answer", async () => {
    ollama.onChat = (res) => {
      FakeOllama.line(res, { message: { role: "assistant", content: "Panels are" }, done: false });
      FakeOllama.line(res, { error: "model runner crashed" });
      res.end();
    };
    await expectFailure("ai_error");
  });

  it("explains when there is not enough memory", async () => {
    ollama.onChat = (res) =>
      res
        .writeHead(500, { "content-type": "application/json" })
        .end('{"error":"model requires more system memory (5.5 GiB) than is available (1.0 GiB)"}');
    await expectFailure("ai_insufficient_memory");
  });

  it("gives up when the model stays silent, and stops the model", async () => {
    vi.stubEnv("AI_CHAT_TIMEOUT_MS", "1000");
    ollama.onChat = () => undefined;
    await expectFailure("ai_timeout");
    await vi.waitFor(() => expect(ollama.aborted).toBe(1));
  });

  it("stops the model, saves nothing and keeps working when the user cancels", async () => {
    ollama.onChat = (res) => FakeOllama.line(res, { message: { role: "assistant", content: "Pan" }, done: false });
    const reader = (await post(question)).body!.getReader();
    for (;;) {
      const { value, done } = await reader.read();
      if (done || new TextDecoder().decode(value).includes('"token"')) break;
    }
    await reader.cancel(); // what happens when the browser disconnects
    await vi.waitFor(() => expect(ollama.aborted).toBe(1));
    expect(await prisma.assistantMessage.count()).toBe(0);

    // Indexing is paused during an answer; it must continue after a cancelled one.
    await prisma.note.update({ where: { id: solarId }, data: { content: `${SOLAR} Changed.` } });
    ollama.onChat = (res) => FakeOllama.reply(res, ["Silicon [1]"]);
    expect((await answer(question)).meta.notices).toEqual([]);
  });

  it("says when the answer was cut off", async () => {
    ollama.onChat = (res) => FakeOllama.reply(res, ["Panels"], "length");
    expect((await answer(question)).meta.notices.join()).toMatch(/cut off/);
  });

  it("returns an error, not a made-up vector, from the embedding API", async () => {
    ollama.models = [];
    ollama.onEmbed = (res) =>
      res.writeHead(404, { "content-type": "application/json" }).end('{"error":"model not found, try pulling it first"}');
    const res = await embed.POST(makeRequest("/api/v1/embed", { method: "POST", session: true, body: { text: "hi" } }), ctx());
    expect(res.status).toBe(503);
    const body = await res.json();
    expect(body.code).toBe("ai_model_missing");
    expect(body.embedding).toBeUndefined();
  });
});

describe("validation and history", () => {
  it("rejects bad requests before calling the model", async () => {
    expect((await post({ message: "" })).status).toBe(400);
    expect((await post({ message: "x", scope: "everything" })).status).toBe(400);
    expect((await post({ message: "x", scope: "article" })).status).toBe(400);
    expect((await post({ message: "x", scope: "article", scopeId: 999999 })).status).toBe(404);
    await prisma.note.deleteMany();
    expect((await post({ message: "x" })).status).toBe(422);
    expect(ollama.chatCalls).toHaveLength(0);
  });

  it("stores, returns and clears a conversation; articles share it with the reader", async () => {
    await answer({ message: "What is it?", scope: "article", scopeId: solarId });
    const history = await noteChat.GET(makeRequest("/", { session: true }), ctx({ id: String(solarId) }));
    expect((await history.json()).messages).toMatchObject([
      { role: "user", content: "What is it?", meta: null },
      { role: "assistant", content: "Hello.", meta: { model: "phi:latest", sources: [{ id: solarId }] } },
    ]);

    const url = `/api/assistant?scope=article&scopeId=${solarId}`;
    await assistant.DELETE(makeRequest(url, { method: "DELETE", session: true }), ctx());
    expect((await (await assistant.GET(makeRequest(url, { session: true }), ctx())).json()).messages).toEqual([]);
  });

  it("lists scopes and installed models", async () => {
    const list = await (await scopes.GET(makeRequest("/", { session: true }), ctx())).json();
    expect(list.scopes).toMatchObject({ articleCount: 2, collections: [], datasets: [] });

    const up = await (await models.GET(makeRequest("/", { session: true }), ctx())).json();
    expect(up).toMatchObject({ available: true, defaultModelInstalled: true, embedModelInstalled: true });
    expect(up.models.map((m: { kind: string }) => m.kind)).toEqual(["chat", "embedding"]);

    vi.stubEnv("OLLAMA_HOST", "http://127.0.0.1:1");
    const down = await (await models.GET(makeRequest("/", { session: true }), ctx())).json();
    expect(down).toMatchObject({ success: true, available: false, models: [], defaultModel: "phi:latest" });
  });
});

describe("dashboard search", () => {
  it("finds notes by meaning, half-typed words, and by keyword without embeddings", async () => {
    const search = async (q: string) =>
      (await NoteService.getAllNotes({ search: q, isSemantic: true })).map((n) => n.title);
    expect(await search("solar panel")).toEqual(["Solar"]);
    expect(await search("coff")).toEqual(["Coffee"]);
    await vi.waitFor(async () => expect(await prisma.noteChunk.count()).toBe(2));
    expect(await search("coffee roast")).toEqual(["Coffee"]);
    vi.stubEnv("OLLAMA_HOST", "http://127.0.0.1:1");
    expect(await search("solar panel")).toEqual(["Solar"]);
  });
});

describe("readChatStream (browser side)", () => {
  const stream = (chunks: string[]) =>
    new Response(new ReadableStream({
      start(c) {
        chunks.forEach((x) => c.enqueue(new TextEncoder().encode(x)));
        c.close();
      },
    }));

  it("joins events split across network chunks", async () => {
    const seen: ChatStreamEvent[] = [];
    const done = JSON.stringify({ type: "done", content: "Hi", meta: { sources: [] } });
    const result = await readChatStream(
      stream(['{"type":"tok', 'en","text":"H"}\n{"type":"token","text":"i"}\n', done.slice(0, 9), `${done.slice(9)}\n`]),
      (e) => seen.push(e)
    );
    expect(seen).toHaveLength(2);
    expect(result.content).toBe("Hi");
  });

  it("throws on error events, refused requests and incomplete streams", async () => {
    const none = () => undefined;
    await expect(readChatStream(stream(['{"type":"error","code":"x","message":"Broken"}\n']), none)).rejects.toThrow("Broken");
    await expect(readChatStream(stream(['{"type":"token","text":"a"}\n']), none)).rejects.toThrow(/before the answer was complete/);
    await expect(readChatStream(Response.json({ message: "No model" }, { status: 503 }), none)).rejects.toThrow("No model");
  });
});
