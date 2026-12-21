"use client";

import React, { useState } from "react";
import { Button } from "@/components/ui/Button";
import { Field, inputClass, Notice, textareaClass } from "@/components/ui/Field";
import { Modal } from "@/components/ui/Modal";
import { api, errorText } from "@/lib/api-client";
import type { WorkflowStepType } from "@/types/workflow";

/** In the order they run. Every later step works on what the scrape step read. */
const STEPS: { type: WorkflowStepType; name: string; about: string; ai?: boolean }[] = [
  { type: "scrape", name: "Scrape page", about: "Reads the page and its main text. Always the first step." },
  { type: "clean", name: "Clean text", about: "Removes repeated paragraphs, cookie notices and menu words." },
  { type: "extract", name: "Extract records", about: "Finds items such as products or jobs on the page.", ai: true },
  { type: "summarize", name: "Summarize", about: "Writes a summary. Without the AI model, it picks sentences from the page.", ai: true },
  { type: "embed", name: "Create embedding", about: "Turns the text into numbers for search by meaning in other tools.", ai: true },
  { type: "export", name: "Save as dataset", about: "Creates a dataset with the records, or one row with the page." },
];

export function WorkflowForm({ onClose, onCreated }: { onClose: () => void; onCreated: (id: number) => Promise<void> }) {
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [chosen, setChosen] = useState<ReadonlySet<WorkflowStepType>>(new Set(["scrape", "clean", "summarize"]));
  const [prompt, setPrompt] = useState("");
  const [datasetName, setDatasetName] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (chosen.has("extract") && !prompt.trim()) return setError("Say what the “Extract records” step should look for.");
    setSaving(true);
    setError(null);
    try {
      const nodes = STEPS.filter((s) => chosen.has(s.type)).map((s, i) => ({
        id: String(i + 1),
        type: s.type,
        name: s.name,
        config:
          s.type === "extract"
            ? { prompt: prompt.trim() }
            : s.type === "export" && datasetName.trim()
              ? { datasetName: datasetName.trim() }
              : undefined,
      }));
      const { pipeline } = await api<{ pipeline: { id: number } }>("/api/v1/workflows", {
        body: { name: name.trim(), description: description.trim() || undefined, nodes },
      });
      await onCreated(pipeline.id);
    } catch (err) {
      setError(errorText(err));
      setSaving(false);
    }
  }

  return (
    <Modal
      isOpen
      onClose={onClose}
      title="New workflow"
      description="Choose what should happen with a page. The steps run from top to bottom."
      footer={
        <>
          <Button onClick={onClose}>Cancel</Button>
          <Button type="submit" form="new-workflow" variant="primary" loading={saving} disabled={!name.trim()}>
            Create workflow
          </Button>
        </>
      }
    >
      <form id="new-workflow" onSubmit={submit} className="space-y-4">
        <Field label="Name">
          <input autoFocus value={name} maxLength={200} placeholder="e.g. Product list to dataset" onChange={(e) => setName(e.target.value)} className={inputClass} />
        </Field>
        <Field label="Description (optional)">
          <input value={description} maxLength={1000} onChange={(e) => setDescription(e.target.value)} className={inputClass} />
        </Field>
        <fieldset>
          <legend className="mb-1.5 text-[13px] font-medium text-ink">Steps</legend>
          <div className="divide-y divide-line rounded-lg border border-line">
            {STEPS.map((step) => {
              const on = chosen.has(step.type);
              return (
                <div key={step.type} className="px-4 py-3">
                  <label className="flex cursor-pointer items-start gap-3">
                    <input
                      type="checkbox"
                      checked={on}
                      disabled={step.type === "scrape"}
                      onChange={() => {
                        const next = new Set(chosen);
                        if (!next.delete(step.type)) next.add(step.type);
                        setChosen(next);
                        setError(null);
                      }}
                      className="mt-0.5 h-4 w-4 accent-accent"
                    />
                    <span>
                      <span className="block text-sm font-medium text-ink">
                        {step.name}
                        {step.ai && <span className="ml-2 text-xs font-normal text-ink-faint">Uses AI</span>}
                      </span>
                      <span className="block text-[13px] text-ink-muted">{step.about}</span>
                    </span>
                  </label>
                  {on && step.type === "extract" && (
                    <Field label="What should be extracted?" className="mt-3 pl-7">
                      <textarea
                        rows={2}
                        value={prompt}
                        maxLength={2000}
                        placeholder="Extract all products with name, price and rating"
                        onChange={(e) => setPrompt(e.target.value)}
                        className={textareaClass}
                      />
                    </Field>
                  )}
                  {on && step.type === "export" && (
                    <Field label="Dataset name (optional)" hint="Each run creates a new dataset." className="mt-3 pl-7">
                      <input value={datasetName} maxLength={200} onChange={(e) => setDatasetName(e.target.value)} className={inputClass} />
                    </Field>
                  )}
                </div>
              );
            })}
          </div>
        </fieldset>
        {error && <Notice>{error}</Notice>}
      </form>
    </Modal>
  );
}
