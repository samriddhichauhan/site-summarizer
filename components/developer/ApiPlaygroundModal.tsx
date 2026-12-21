"use client";

import React, { useState } from "react";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Field, inputClass, Notice, textareaClass } from "@/components/ui/Field";
import { Modal } from "@/components/ui/Modal";
import { useCopy } from "@/lib/hooks/useCopy";

type Method = "GET" | "POST" | "PATCH" | "DELETE";

/** Endpoints an API key may call, with an example body. Key and integration management need the dashboard session. */
const ENDPOINTS: { path: string; methods: Method[]; body?: object; note?: string }[] = [
  { path: "/api/v1/scrape", methods: ["POST"], body: { url: "https://example.com" } },
  { path: "/api/v1/extract-structured", methods: ["POST"], body: { url: "https://example.com", prompt: "Extract product titles and prices" } },
  { path: "/api/v1/crawl", methods: ["GET", "POST"], body: { url: "https://example.com", maxPages: 10, maxDepth: 2 } },
  { path: "/api/v1/datasets", methods: ["GET", "POST"], body: { name: "My dataset", rows: [{ name: "Coffee", price: 3.5 }] } },
  { path: "/api/v1/datasets/1", methods: ["GET", "PATCH", "DELETE"], body: { name: "New name" }, note: "Replace 1 with the id of a dataset." },
  { path: "/api/v1/extractions", methods: ["GET"] },
  { path: "/api/v1/clean", methods: ["POST"], body: { text: "Hello   world!\n\nHello   world!" } },
  { path: "/api/v1/embed", methods: ["POST"], body: { text: "Web data platform" } },
  { path: "/api/v1/workflows", methods: ["GET"] },
  { path: "/api/v1/monitor", methods: ["GET", "POST"], body: { url: "https://example.com", frequencyHours: 24 } },
  { path: "/api/v1/export?format=csv", methods: ["GET"] },
];

export function ApiPlaygroundModal({ isOpen, onClose }: { isOpen: boolean; onClose: () => void }) {
  const [endpoint, setEndpoint] = useState(ENDPOINTS[0]);
  const [method, setMethod] = useState<Method>("POST");
  const [apiKey, setApiKey] = useState("");
  const [showKey, setShowKey] = useState(false);
  const [body, setBody] = useState(JSON.stringify(ENDPOINTS[0].body, null, 2));
  const [response, setResponse] = useState<{ status: number; text: string; ms: number } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const copy = useCopy();
  const hasBody = method === "POST" || method === "PATCH";

  function choose(path: string) {
    const next = ENDPOINTS.find((e) => e.path === path) ?? ENDPOINTS[0];
    setEndpoint(next);
    setMethod(next.methods[0]);
    setBody(next.body ? JSON.stringify(next.body, null, 2) : "");
    setResponse(null);
    setError(null);
  }

  async function send() {
    setError(null);
    if (hasBody && body.trim()) {
      try {
        JSON.parse(body);
      } catch {
        return setError("The request body is not valid JSON.");
      }
    }
    setLoading(true);
    setResponse(null);
    const started = performance.now();
    try {
      // Only the key is sent, never the dashboard session cookie, so this shows what another program would get.
      const res = await fetch(endpoint.path, {
        method,
        credentials: "omit",
        headers: { "Content-Type": "application/json", ...(apiKey.trim() ? { "x-api-key": apiKey.trim() } : {}) },
        body: hasBody && body.trim() ? body : undefined,
      });
      const raw = await res.text();
      let text = raw;
      try {
        text = JSON.stringify(JSON.parse(raw), null, 2);
      } catch {
        // Not JSON, e.g. an export file.
      }
      setResponse({ status: res.status, text: text.slice(0, 200_000), ms: Math.round(performance.now() - started) });
    } catch {
      setError("The request could not be sent. Check that the app is running.");
    } finally {
      setLoading(false);
    }
  }

  const origin = typeof window === "undefined" ? "" : window.location.origin;
  const curl = [
    `curl -X ${method} "${origin}${endpoint.path}"`,
    `  -H "x-api-key: ${apiKey.trim() ? "YOUR_KEY" : "df_live_..."}"`,
    ...(hasBody && body.trim() ? [`  -H "Content-Type: application/json"`, `  -d '${body.replace(/\s*\n\s*/g, " ").replace(/'/g, "'\\''")}'`] : []),
  ].join(" \\\n");

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      title="API playground"
      description="Send a request with an API key, exactly as another program would."
      maxWidth="xl"
    >
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <div className="min-w-0 space-y-4">
          <div className="grid grid-cols-[110px_minmax(0,1fr)] gap-2">
            <Field label="Method">
              <select value={method} onChange={(e) => setMethod(e.target.value as Method)} className={inputClass}>
                {endpoint.methods.map((m) => (
                  <option key={m}>{m}</option>
                ))}
              </select>
            </Field>
            <Field label="Endpoint">
              <select value={endpoint.path} onChange={(e) => choose(e.target.value)} className={`${inputClass} font-mono text-[13px]!`}>
                {ENDPOINTS.map((e) => (
                  <option key={e.path}>{e.path}</option>
                ))}
              </select>
            </Field>
          </div>
          {endpoint.note && <p className="text-[13px] text-ink-muted">{endpoint.note}</p>}
          <Field label="API key" hint="Create one on the API Keys page. It is only kept in this window.">
            <div className="flex gap-2">
              <input
                type={showKey ? "text" : "password"}
                autoComplete="off"
                spellCheck={false}
                placeholder="df_live_..."
                value={apiKey}
                onChange={(e) => setApiKey(e.target.value)}
                className={`${inputClass} font-mono text-[13px]!`}
              />
              <Button onClick={() => setShowKey(!showKey)} className="h-10!">
                {showKey ? "Hide" : "Show"}
              </Button>
            </div>
          </Field>
          {hasBody && (
            <Field label="Request body (JSON)">
              <textarea rows={8} spellCheck={false} value={body} onChange={(e) => setBody(e.target.value)} className={`${textareaClass} font-mono text-[13px]!`} />
            </Field>
          )}
          {error && <Notice>{error}</Notice>}
          <Button variant="primary" icon="send" loading={loading} onClick={send} className="w-full">
            Send request
          </Button>
          <div>
            <div className="mb-1.5 flex items-center justify-between">
              <span className="text-[13px] font-medium text-ink">cURL</span>
              <Button size="sm" variant="ghost" icon="copy" onClick={() => copy(curl, "cURL command")}>
                Copy
              </Button>
            </div>
            <pre className="overflow-x-auto rounded-lg border border-line bg-subtle p-3 font-mono text-xs leading-relaxed text-ink">{curl}</pre>
          </div>
        </div>

        <div className="flex min-h-80 min-w-0 flex-col rounded-lg border border-line">
          <div className="flex items-center justify-between border-b border-line px-4 py-2.5">
            <span className="text-[13px] font-medium text-ink">Response</span>
            {response && (
              <span className="flex items-center gap-2 text-xs text-ink-faint">
                {response.ms} ms
                <Badge tone={response.status < 300 ? "positive" : response.status < 500 ? "caution" : "negative"}>HTTP {response.status}</Badge>
              </span>
            )}
          </div>
          <pre className="max-h-[60dvh] min-h-0 flex-1 overflow-auto whitespace-pre-wrap break-words p-4 font-mono text-xs leading-relaxed text-ink">
            {response ? response.text || "(empty response)" : <span className="font-sans text-ink-faint">The answer appears here.</span>}
          </pre>
        </div>
      </div>
    </Modal>
  );
}
