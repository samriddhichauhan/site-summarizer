import React from "react";

const TONES = {
  neutral: "bg-subtle text-ink-muted",
  accent: "bg-accent-soft text-accent-ink",
  positive: "bg-positive-soft text-positive",
  caution: "bg-caution-soft text-caution",
  negative: "bg-negative-soft text-negative",
};

export type BadgeTone = keyof typeof TONES;

export function Badge({ tone = "neutral", pulse = false, children }: { tone?: BadgeTone; pulse?: boolean; children: React.ReactNode }) {
  return (
    <span className={`inline-flex items-center gap-1.5 whitespace-nowrap rounded-full px-2 py-0.5 text-xs font-medium ${TONES[tone]}`}>
      <span className={`h-1.5 w-1.5 rounded-full bg-current ${pulse ? "animate-pulse" : ""}`} aria-hidden="true" />
      {children}
    </span>
  );
}
