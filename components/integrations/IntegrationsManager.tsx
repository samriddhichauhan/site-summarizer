"use client";

import React, { useState } from "react";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Card, CardHeader, StateMessage } from "@/components/ui/Card";
import { useConfirm } from "@/components/ui/Confirm";
import { Field, inputClass, Notice } from "@/components/ui/Field";
import { Modal } from "@/components/ui/Modal";
import { PageHeader } from "@/components/ui/Page";
import { Skeleton } from "@/components/ui/Skeleton";
import { useToast } from "@/components/ui/Toast";
import { api, errorText } from "@/lib/api-client";
import { timeAgo } from "@/lib/format";
import { useApi } from "@/lib/hooks/useApi";
import type { DatasetSummary } from "@/types/dataset";
import type { IntegrationConfigItem } from "@/types/platform";

const PROVIDERS = {
  webhook: { label: "Webhook", hint: "Sends JSON to any address, for example a Zapier, Make or n8n webhook, or your own server." },
  slack: { label: "Slack", hint: "Posts a message to a channel through a Slack incoming webhook." },
} as const;
type Provider = keyof typeof PROVIDERS;

/** Other services can be reached through a webhook from an automation tool. */
const NOT_BUILT_IN = ["Notion", "Airtable", "Google Sheets", "PostgreSQL", "MongoDB"];

type Integration = IntegrationConfigItem & { lastError?: string | null; lastErrorAt?: string | null };
const when = (value: string | Date) => timeAgo(new Date(value).toISOString());

export function IntegrationsManager() {
  const { data, error, reload } = useApi<{ integrations: Integration[] }>("/api/v1/integrations");
  const items = data?.integrations;

  return (
    <div className="ui space-y-6">
      <PageHeader
        title="Integrations"
        description="Send datasets and test messages to other services. Addresses are kept on the server and shown shortened."
      />

      <AddIntegrationForm onAdded={reload} />

      {error && items && (
        <Notice tone="caution" action={<Button size="sm" onClick={reload}>Try again</Button>}>
          The list could not be refreshed. {error}
        </Notice>
      )}

      <Card>
        <CardHeader title="Connections" />
        {!items ? (
          error ? (
            <StateMessage tone="error" icon="alert" title="Your integrations could not be loaded" action={<Button icon="refresh" onClick={reload}>Try again</Button>}>
              {error}
            </StateMessage>
          ) : (
            <div className="space-y-3 p-5" role="status" aria-label="Loading integrations">
              <Skeleton className="h-12 w-full" />
            </div>
          )
        ) : items.length === 0 ? (
          <StateMessage icon="plug" title="No connections yet">
            Add a webhook or a Slack channel above.
          </StateMessage>
        ) : (
          <ul className="divide-y divide-line">
            {items.map((item) => (
              <IntegrationRow key={item.id} item={item} onChanged={reload} />
            ))}
          </ul>
        )}
      </Card>

      <p className="text-[13px] leading-relaxed text-ink-faint">
        {NOT_BUILT_IN.join(", ")} have no direct connection yet. You can reach them with a webhook from an automation tool such as Zapier,
        Make or n8n.
      </p>
    </div>
  );
}

function AddIntegrationForm({ onAdded }: { onAdded: () => Promise<void> }) {
  const [name, setName] = useState("");
  const [provider, setProvider] = useState<Provider>("webhook");
  const [url, setUrl] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const { toast } = useToast();

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    setError(null);
    try {
      await api("/api/v1/integrations", { body: { name: name.trim(), provider, config: { webhookUrl: url.trim() } } });
      setName("");
      setUrl("");
      toast("Connection added. Send a test message to check it.", "success");
      await onAdded();
    } catch (err) {
      setError(errorText(err));
    } finally {
      setSaving(false);
    }
  }

  return (
    <Card>
      <form onSubmit={submit} className="space-y-3 p-5">
        <div className="grid grid-cols-1 items-start gap-3 sm:grid-cols-2 lg:grid-cols-[minmax(0,1fr)_160px_minmax(0,1.5fr)_auto]">
          <Field label="Name">
            <input value={name} maxLength={100} placeholder="e.g. Sales channel" onChange={(e) => setName(e.target.value)} className={inputClass} />
          </Field>
          <Field label="Service">
            <select value={provider} onChange={(e) => setProvider(e.target.value as Provider)} className={inputClass}>
              {Object.entries(PROVIDERS).map(([value, p]) => (
                <option key={value} value={value}>
                  {p.label}
                </option>
              ))}
            </select>
          </Field>
          <Field label="Webhook address" hint={PROVIDERS[provider].hint}>
            <input
              type="url"
              spellCheck={false}
              autoComplete="off"
              placeholder="https://hooks.example.com/…"
              value={url}
              onChange={(e) => setUrl(e.target.value)}
              className={`${inputClass} font-mono text-[13px]!`}
            />
          </Field>
          <Button type="submit" variant="primary" icon="plus" loading={saving} disabled={!name.trim() || !url.trim()} className="h-10! lg:mt-6.5">
            Add connection
          </Button>
        </div>
        {error && <Notice>{error}</Notice>}
      </form>
    </Card>
  );
}

function IntegrationRow({ item, onChanged }: { item: Integration; onChanged: () => Promise<void> }) {
  const [busy, setBusy] = useState(false);
  const [sending, setSending] = useState(false);
  const confirm = useConfirm();
  const { toast } = useToast();
  const label = item.provider in PROVIDERS ? PROVIDERS[item.provider as Provider].label : item.provider;
  const supported = item.provider in PROVIDERS;
  const failedLast = Boolean(item.lastErrorAt && (!item.lastSyncAt || new Date(item.lastErrorAt) > new Date(item.lastSyncAt)));

  async function run(action: () => Promise<unknown>, success?: string) {
    setBusy(true);
    try {
      await action();
      if (success) toast(success, "success");
    } catch (err) {
      toast(errorText(err), "error");
    } finally {
      setBusy(false);
      await onChanged(); // failures are recorded on the connection too
    }
  }

  const test = () =>
    run(
      () => api("/api/v1/integrations", { body: { action: "trigger", integrationId: item.id, data: { test: true, message: "Test message from DataForge AI" } } }),
      `Test message delivered to ${item.name}.`
    );

  async function remove() {
    const ok = await confirm({ title: `Remove “${item.name}”?`, body: "Its address is deleted from the server.", action: "Remove connection" });
    if (ok) await run(() => api(`/api/v1/integrations?id=${item.id}`, { method: "DELETE" }), "Connection removed.");
  }

  const status = !supported
    ? { label: "Not supported", tone: "neutral" as const }
    : !item.isEnabled
      ? { label: "Off", tone: "neutral" as const }
      : failedLast
        ? { label: "Last delivery failed", tone: "negative" as const }
        : item.lastSyncAt
          ? { label: "Working", tone: "positive" as const }
          : { label: "Not tested yet", tone: "caution" as const };

  return (
    <li className="space-y-3 px-5 py-4">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="min-w-0">
          <p className="flex flex-wrap items-center gap-2 text-sm font-medium text-ink">
            {item.name}
            <Badge tone={status.tone}>{status.label}</Badge>
          </p>
          <p className="mt-0.5 break-all text-[13px] text-ink-faint">
            {label}
            {item.configSummary?.webhookUrl && <> · {item.configSummary.webhookUrl}</>}
            {item.lastSyncAt && <> · last delivered {when(item.lastSyncAt)}</>}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          {supported && item.isEnabled && (
            <>
              <Button size="sm" icon="send" disabled={busy} onClick={test}>
                Send test
              </Button>
              <Button size="sm" icon="database" disabled={busy} onClick={() => setSending(true)}>
                Send dataset
              </Button>
            </>
          )}
          {supported && (
            <Button
              size="sm"
              disabled={busy}
              onClick={() =>
                run(() => api("/api/v1/integrations", { body: { action: item.isEnabled ? "disable" : "enable", integrationId: item.id } }))
              }
            >
              {item.isEnabled ? "Turn off" : "Turn on"}
            </Button>
          )}
          <Button size="sm" variant="danger" icon="trash" disabled={busy} onClick={remove} aria-label={`Remove ${item.name}`}>
            Remove
          </Button>
        </div>
      </div>
      {failedLast && item.lastError && <Notice>{`The last delivery failed: ${item.lastError}`}</Notice>}
      {!supported && <Notice tone="neutral">This connection was added before only webhooks and Slack could be used. Nothing can be sent to it.</Notice>}
      {sending && (
        <SendDatasetModal
          integration={item}
          onClose={() => setSending(false)}
          onSent={async () => {
            setSending(false);
            await onChanged();
          }}
        />
      )}
    </li>
  );
}

function SendDatasetModal({ integration, onClose, onSent }: { integration: Integration; onClose: () => void; onSent: () => Promise<void> }) {
  const { data, error: loadError } = useApi<{ datasets: DatasetSummary[] }>("/api/v1/datasets");
  const [datasetId, setDatasetId] = useState("");
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const { toast } = useToast();
  const datasets = data?.datasets;
  const chosen = datasetId || (datasets?.[0] ? String(datasets[0].id) : "");

  async function send() {
    setSending(true);
    setError(null);
    try {
      const answer = await api<{ message: string }>("/api/v1/integrations", {
        body: { action: "trigger", integrationId: integration.id, datasetId: Number(chosen) },
      });
      toast(answer.message, "success");
      await onSent();
    } catch (err) {
      setError(errorText(err));
      setSending(false);
    }
  }

  return (
    <Modal
      isOpen
      onClose={onClose}
      title={`Send a dataset to ${integration.name}`}
      description={integration.provider === "slack" ? "Slack gets the first 5 rows as a preview." : "The webhook gets every row as JSON."}
      footer={
        <>
          <Button onClick={onClose}>Cancel</Button>
          <Button variant="primary" icon="send" loading={sending} disabled={!chosen} onClick={send}>
            Send
          </Button>
        </>
      }
    >
      {loadError ? (
        <Notice>{loadError}</Notice>
      ) : !datasets ? (
        <Skeleton className="h-10 w-full" />
      ) : datasets.length === 0 ? (
        <p className="text-sm text-ink-muted">There are no datasets yet. Create one in the Dataset Studio.</p>
      ) : (
        <Field label="Dataset">
          <select value={chosen} onChange={(e) => setDatasetId(e.target.value)} className={inputClass}>
            {datasets.map((d) => (
              <option key={d.id} value={d.id}>
                {d.name} ({d.rowCount} rows)
              </option>
            ))}
          </select>
        </Field>
      )}
      {error && <Notice className="mt-4">{error}</Notice>}
    </Modal>
  );
}
