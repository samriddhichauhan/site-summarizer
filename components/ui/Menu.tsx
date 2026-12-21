"use client";

import React, { useEffect, useRef, useState } from "react";
import { Button } from "./Button";
import type { IconName } from "./Icon";

/** A button that opens a small panel. The panel closes on Escape, on a click outside and, unless keepOpen, on a choice. */
export function Menu({
  label,
  icon,
  disabled,
  keepOpen = false,
  align = "right",
  children,
}: {
  label: string;
  icon?: IconName;
  disabled?: boolean;
  keepOpen?: boolean;
  align?: "left" | "right";
  children: React.ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    function onPointerDown(e: PointerEvent) {
      if (!root.current?.contains(e.target as Node)) setOpen(false);
    }
    function onKeyDown(e: KeyboardEvent) {
      if (e.key !== "Escape") return;
      setOpen(false);
      root.current?.querySelector("button")?.focus();
    }
    document.addEventListener("pointerdown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [open]);

  return (
    <div ref={root} className="relative">
      <Button icon={icon} disabled={disabled} aria-expanded={open} onClick={() => setOpen(!open)}>
        {label}
      </Button>
      {open && (
        <div
          onClick={keepOpen ? undefined : () => setOpen(false)}
          className={`absolute top-full z-30 mt-2 max-h-80 w-64 max-w-[calc(100vw-2rem)] animate-enter overflow-y-auto rounded-xl border border-line bg-surface p-1.5 shadow-popover ${
            align === "right" ? "right-0" : "left-0"
          }`}
        >
          {children}
        </div>
      )}
    </div>
  );
}

export function MenuItem({ title, hint, onClick }: { title: string; hint?: string; onClick: () => void }) {
  return (
    <button type="button" onClick={onClick} className="block w-full rounded-lg px-2.5 py-2 text-left transition-colors hover:bg-subtle">
      <span className="block text-sm text-ink">{title}</span>
      {hint && <span className="block text-xs text-ink-faint">{hint}</span>}
    </button>
  );
}
