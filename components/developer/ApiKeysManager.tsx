"use client";

import React, { useState } from "react";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Card, CardHeader, StateMessage } from "@/components/ui/Card";
import { useConfirm } from "@/components/ui/Confirm";
import { Field, inputClass, Notice } from "@/components/ui/Field";
import { PageHeader } from "@/components/ui/Page";
import { Skeleton } from "@/components/ui/Skeleton";
import { useToast } from "@/components/ui/Toast";
import { api, errorText } from "@/lib/api-client";
import { timeAgo } from "@/lib/format";
import { useApi } from "@/lib/hooks/useApi";
import { useCopy } from "@/lib/hooks/useCopy";
import type { ApiKeyItem, ApiLogItem } from "@/types/platform";

const RATE_LIMITS = [30, 60, 120, 300, 1000];
const when = (value: string | Date) => timeAgo(new Date(value).toISOString());

export function ApiKeysManager({ onOpenPlayground }: { onOpenPlayground: () => void }) {
  const { data, error, reload } = useApi<{ keys: ApiKeyItem[]; recentLogs: ApiLogItem[] }>("/api/v1/keys");
  const [created, setCreated] = useState<string | null>(null);
  const keys = data?.keys;
  const active = keys?.filter((k) => k.isActive) ?? [];
  const revoked = keys?.filter((k) => !k.isActive) ?? [];
  const names = new Map(keys?.map((k) => [k.id, k.name]));

  return (
    <div className="ui space-y-6">
      <PageHeader
        title="API Keys"
        description="Keys let your own programs use the /api/v1 endpoints. Keys are stored hashed, so a key is shown only once, when it is created."
        action={
          <Button icon="terminal" onClick={onOpenPlayground}>
            Try the API
          </Button>
        }
      />

      <CreateKeyForm
        onCreated={async (raw) => {
          setCreated(raw);
          await reload();
        }}
      />

      {created && <NewKey rawKey={created} onDone={() => setCreated(null)} />}

      {error && keys && (
        <Notice tone="caution" action={<Button size="sm" onClick={reload}>Try again</Button>}>
          The list could not be refreshed. {error}
        </Notice>
      )}

      <Card>
        <CardHeader title="Active keys" description={keys ? `${active.length} ${active.length === 1 ? "key" : "keys"}` : undefined} />
        {!keys ? (
          error ? (
            <StateMessage tone="error" icon="alert" title="Your API keys could not be loaded" action={<Button icon="refresh" onClick={reload}>Try again</Button>}>
              {error}
            </StateMessage>
          ) : (
            <div className="space-y-3 p-5" role="status" aria-label="Loading API keys">
              <Skeleton className="h-10 w-full" />
            </div>
          )
        ) : active.length === 0 ? (
          <StateMessage icon="key" title="No active keys">
            Create a key above to call the API from a script or another app.
          </StateMessage>
        ) : (
          <ul className="divide-y divide-line">
            {active.map((k) => (
              <KeyRow key={k.id} apiKey={k} onRevoked={reload} />
            ))}
          </ul>
        )}
        {revoked.length > 0 && (
          <details className="border-t border-line">
            <summary className="px-5 py-3 text-[13px] font-medium text-ink-muted hover:text-ink">Revoked keys ({revoked.length})</summary>
            <ul className="divide-y divide-line border-t border-line">
              {revoked.map((k) => (
                <KeyRow key={k.id} apiKey={k} onRevoked={reload} />
              ))}
            </ul>
          </details>
        )}
      </Card>

      <Card>
        <CardHeader title="Recent requests" description="The last 50 requests made with an API key" />
        {!data ? null : data.recentLogs.length === 0 ? (
          <StateMessage icon="activity" title="No requests yet" />
        ) : (
          <div className="relative overflow-x-auto">
            <table className="w-full text-left text-[13px]">
              <thead className="bg-subtle text-ink-muted">
                <tr>
                  <th scope="col" className="px-5 py-2 font-medium">Status</th>
                  <th scope="col" className="px-3 py-2 font-medium">Request</th>
                  <th scope="col" className="px-3 py-2 font-medium">Key</th>
                  <th scope="col" className="px-3 py-2 text-right font-medium">Time</th>
                  <th scope="col" className="px-5 py-2 text-right font-medium">When</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {data.recentLogs.map((log) => (
                  <tr key={log.id}>
                    <td className="px-5 py-2">
                      <Badge tone={log.statusCode < 300 ? "positive" : log.statusCode < 500 ? "caution" : "negative"}>{log.statusCode}</Badge>
                    </td>
                    <td className="whitespace-nowrap px-3 py-2 font-mono text-xs text-ink">
                      {log.method} {log.endpoint}
                    </td>
                    <td className="whitespace-nowrap px-3 py-2 text-ink-muted">{(log.apiKeyId && names.get(log.apiKeyId)) || "–"}</td>
                    <td className="whitespace-nowrap px-3 py-2 text-right tabular-nums text-ink-muted">{log.responseTimeMs} ms</td>
                    <td className="whitespace-nowrap px-5 py-2 text-right text-ink-faint">{when(log.createdAt)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>
    </div>
  );
}

function CreateKeyForm({ onCreated }: { onCreated: (rawKey: string) => Promise<void> }) {
  const [name, setName] = useState("");
  const [rateLimit, setRateLimit] = useState(60);
  const [access, setAccess] = useState<"readwrite" | "read">("read");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    setError(null);
    try {
      const { apiKey } = await api<{ apiKey: { rawKey: string } }>("/api/v1/keys", {
        body: { name: name.trim(), rateLimit, scopes: access === "read" ? ["read"] : ["read", "write"] },
      });
      setName("");
      await onCreated(apiKey.rawKey);
    } catch (err) {
      setError(errorText(err));
    } finally {
      setSaving(false);
    }
  }

  return (
    <Card>
      <form onSubmit={submit} className="space-y-3 p-5">
        <div className="grid grid-cols-1 items-end gap-3 sm:grid-cols-2 lg:grid-cols-[minmax(0,1fr)_200px_170px_auto]">
          <Field label="Key name" hint="Where the key is used, so you know what breaks when you revoke it.">
            <input value={name} maxLength={100} placeholder="e.g. Reporting script" onChange={(e) => setName(e.target.value)} className={inputClass} />
          </Field>
          <Field label="Access" hint="Read only cannot change data.">
            <select value={access} onChange={(e) => setAccess(e.target.value as typeof access)} className={inputClass}>
              <option value="read">Read only</option>
              <option value="readwrite">Read and write</option>
            </select>
          </Field>
          <Field label="Limit" hint="Requests per minute">
            <select value={rateLimit} onChange={(e) => setRateLimit(Number(e.target.value))} className={inputClass}>
              {RATE_LIMITS.map((r) => (
                <option key={r} value={r}>
                  {r} per minute
                </option>
              ))}
            </select>
          </Field>
          <Button type="submit" variant="primary" icon="key" loading={saving} disabled={!name.trim()} className="h-10! lg:mb-5.5">
            Create key
          </Button>
        </div>
        {error && <Notice>{error}</Notice>}
      </form>
    </Card>
  );
}

function NewKey({ rawKey, onDone }: { rawKey: string; onDone: () => void }) {
  const copy = useCopy();
  return (
    <div role="alert" className="space-y-3 rounded-xl border border-line bg-positive-soft p-5">
      <p className="text-sm font-medium text-positive">Copy your new key now. It will not be shown again.</p>
      <div className="flex flex-col gap-2 sm:flex-row">
        <code className="min-w-0 flex-1 select-all break-all rounded-lg border border-line bg-surface px-3 py-2.5 font-mono text-[13px] text-ink">{rawKey}</code>
        <Button variant="primary" icon="copy" onClick={() => copy(rawKey, "API key")} className="h-10!">
          Copy key
        </Button>
        <Button onClick={onDone} className="h-10!">
          Done
        </Button>
      </div>
      <p className="text-[13px] text-ink-muted">
        Send it in the <code className="font-mono">x-api-key</code> header. Keep it out of web pages and public code.
      </p>
    </div>
  );
}

function KeyRow({ apiKey: k, onRevoked }: { apiKey: ApiKeyItem; onRevoked: () => Promise<void> }) {
  const [busy, setBusy] = useState(false);
  const confirm = useConfirm();
  const { toast } = useToast();

  async function revoke() {
    const ok = await confirm({
      title: `Revoke “${k.name}”?`,
      body: "Programs that use this key stop working at once. This cannot be undone.",
      action: "Revoke key",
    });
    if (!ok) return;
    setBusy(true);
    try {
      await api(`/api/v1/keys?id=${k.id}`, { method: "DELETE" });
      toast("Key revoked.", "success");
      await onRevoked();
    } catch (err) {
      toast(errorText(err), "error");
      setBusy(false);
    }
  }

  return (
    <li className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 px-5 py-3">
      <div className="min-w-0">
        <p className="flex flex-wrap items-center gap-2 text-sm font-medium text-ink">
          {k.name}
          <Badge tone={k.scopes.includes("write") ? "accent" : "neutral"}>{k.scopes.includes("write") ? "Read and write" : "Read only"}</Badge>
        </p>
        <p className="mt-0.5 text-[13px] text-ink-faint">
          <span className="font-mono">{k.keyPrefix}…</span> · {k.rateLimit} per minute · {k.totalRequests.toLocaleString("en")} requests ·{" "}
          {k.isActive ? (k.lastUsedAt ? `last used ${when(k.lastUsedAt)}` : "never used") : `revoked ${k.revokedAt ? when(k.revokedAt) : ""}`}
        </p>
      </div>
      {k.isActive && (
        <Button size="sm" variant="danger" loading={busy} onClick={revoke}>
          Revoke
        </Button>
      )}
    </li>
  );
}
