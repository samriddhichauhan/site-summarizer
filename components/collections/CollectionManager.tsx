"use client";

import React, { useState } from "react";
import { Button, IconButton } from "@/components/ui/Button";
import { StateMessage } from "@/components/ui/Card";
import { useConfirm } from "@/components/ui/Confirm";
import { inputClass, Notice } from "@/components/ui/Field";
import { Modal } from "@/components/ui/Modal";
import { api, errorText } from "@/lib/api-client";
import type { Collection } from "@/types/collection";

const DEFAULT_COLOR = "#6366f1";

export function CollectionManager({ onClose, collections, onChanged }: { onClose: () => void; collections: Collection[]; onChanged: () => Promise<void> }) {
  const [name, setName] = useState("");
  const [color, setColor] = useState(DEFAULT_COLOR);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const confirm = useConfirm();

  async function run(action: () => Promise<unknown>) {
    setBusy(true);
    setError(null);
    try {
      await action();
      await onChanged();
      return true;
    } catch (err) {
      setError(errorText(err));
      return false;
    } finally {
      setBusy(false);
    }
  }

  async function create(e: React.FormEvent) {
    e.preventDefault();
    if (await run(() => api("/api/collections", { body: { name: name.trim(), color } }))) setName("");
  }

  async function remove(c: Collection) {
    const ok = await confirm({
      title: `Delete the folder “${c.name}”?`,
      body: "The articles in it are kept, but will no longer be in a folder. The assistant conversation about this folder is deleted.",
      action: "Delete folder",
    });
    if (ok) await run(() => api(`/api/collections/${c.id}`, { method: "DELETE" }));
  }

  return (
    <Modal isOpen onClose={onClose} title="Folders" description="Group articles, then filter them or ask the assistant about one folder.">
      <form onSubmit={create} className="flex gap-2">
        <input aria-label="Folder name" placeholder="New folder name" value={name} maxLength={100} onChange={(e) => setName(e.target.value)} className={inputClass} />
        <input
          type="color"
          aria-label="Folder color"
          value={color}
          onChange={(e) => setColor(e.target.value)}
          className="h-10 w-11 shrink-0 cursor-pointer rounded-lg border border-line-strong bg-canvas p-1"
        />
        <Button type="submit" variant="primary" disabled={!name.trim() || busy} className="h-10!">
          Add
        </Button>
      </form>
      {error && <Notice className="mt-3">{error}</Notice>}
      {collections.length === 0 ? (
        <StateMessage icon="folder" title="No folders yet" />
      ) : (
        <ul className="mt-4 divide-y divide-line rounded-lg border border-line">
          {collections.map((c) => (
            <li key={c.id} className="flex items-center gap-3 py-1.5 pl-4 pr-1.5">
              <span className="h-3 w-3 shrink-0 rounded-full" style={{ backgroundColor: c.color || DEFAULT_COLOR }} aria-hidden="true" />
              <span className="min-w-0 flex-1 truncate text-sm text-ink">{c.name}</span>
              <span className="text-[13px] text-ink-faint">
                {c._count?.notes ?? 0} {c._count?.notes === 1 ? "article" : "articles"}
              </span>
              <IconButton icon="trash" label={`Delete folder ${c.name}`} disabled={busy} onClick={() => remove(c)} />
            </li>
          ))}
        </ul>
      )}
    </Modal>
  );
}
