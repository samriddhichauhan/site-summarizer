import React from "react";

/** Input, select and textarea look. Add a height (inputClass has one). */
const fieldClass = "w-full rounded-lg border border-line-strong bg-canvas px-3 text-sm text-ink placeholder:text-ink-faint disabled:opacity-60";
export const inputClass = `h-10 ${fieldClass}`;
export const textareaClass = `py-2.5 leading-relaxed ${fieldClass}`;

/** A labelled form control. */
export function Field({ label, hint, className = "", children }: { label: string; hint?: string; className?: string; children: React.ReactNode }) {
  return (
    <label className={`block ${className}`}>
      <span className="mb-1.5 block text-[13px] font-medium text-ink">{label}</span>
      {children}
      {hint && <span className="mt-1.5 block text-xs text-ink-faint">{hint}</span>}
    </label>
  );
}

/** Message in a form or above a list: what went wrong, or what to know. */
export function Notice({
  tone = "negative",
  className = "",
  action,
  children,
}: {
  tone?: "negative" | "caution" | "positive" | "neutral";
  className?: string;
  action?: React.ReactNode;
  children: React.ReactNode;
}) {
  const colors = {
    negative: "bg-negative-soft text-negative",
    caution: "bg-caution-soft text-caution",
    positive: "bg-positive-soft text-positive",
    neutral: "bg-subtle text-ink-muted",
  };
  return (
    <div
      role={tone === "negative" ? "alert" : "status"}
      className={`flex flex-wrap items-center justify-between gap-x-4 gap-y-2 rounded-xl px-4 py-2.5 text-[13px] leading-relaxed ${colors[tone]} ${className}`}
    >
      <div className="min-w-0 flex-1 break-words">{children}</div>
      {action}
    </div>
  );
}
