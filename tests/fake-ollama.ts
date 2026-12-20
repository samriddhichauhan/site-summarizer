import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";

export interface ChatCall {
  model: string;
  stream: boolean;
  messages: { role: string; content: string }[];
}

/**
 * A real HTTP server that speaks the Ollama API, so tests cover the actual
 * network calls. Embeddings are word counts over a tiny vocabulary.
 */
export class FakeOllama {
  models = ["phi:latest", "nomic-embed-text:latest"];
  chatCalls: ChatCall[] = [];
  embedCalls: { model: string; input: string[] }[] = [];
  aborted = 0;
  /** Writes the reply to /api/chat. */
  onChat: (res: ServerResponse, call: ChatCall) => void = (res) => FakeOllama.reply(res, ["Hello."]);
  onEmbed: ((res: ServerResponse) => void) | null = null;

  static readonly VOCABULARY = ["solar", "panel", "silicon", "coffee", "bean", "roast"];

  private server = createServer((req, res) => void this.handle(req, res));

  async start(): Promise<string> {
    await new Promise<void>((resolve) => this.server.listen(0, "127.0.0.1", resolve));
    return `http://127.0.0.1:${(this.server.address() as AddressInfo).port}`;
  }

  async stop() {
    this.server.closeAllConnections();
    await new Promise((resolve) => this.server.close(resolve));
  }

  static line(res: ServerResponse, value: unknown) {
    res.write(`${JSON.stringify(value)}\n`);
  }

  static reply(res: ServerResponse, parts: string[], doneReason = "stop") {
    for (const content of parts) FakeOllama.line(res, { message: { role: "assistant", content }, done: false });
    FakeOllama.line(res, { message: { role: "assistant", content: "" }, done: true, done_reason: doneReason });
    res.end();
  }

  private async handle(req: IncomingMessage, res: ServerResponse) {
    let raw = "";
    for await (const chunk of req) raw += chunk;
    const body = raw ? JSON.parse(raw) : {};
    const json = (status: number, value: unknown) => {
      res.writeHead(status, { "content-type": "application/json" });
      res.end(JSON.stringify(value));
    };

    if (req.url === "/api/tags") return json(200, { models: this.models.map((name) => ({ name, details: {} })) });
    if (req.url === "/api/embed") {
      this.embedCalls.push(body);
      if (this.onEmbed) return this.onEmbed(res);
      const embeddings = body.input.map((text: string) => {
        const counts = FakeOllama.VOCABULARY.map((w) => text.split(w).length - 1);
        return [...counts, 0.01]; // never all zero
      });
      return json(200, { embeddings });
    }
    if (req.url === "/api/chat") {
      this.chatCalls.push(body);
      res.on("close", () => {
        if (!res.writableFinished) this.aborted++;
      });
      return this.onChat(res, body);
    }
    json(404, { error: "not found" });
  }
}
