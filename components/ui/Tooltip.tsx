"use client";

import React, { useState } from "react";

/** Label shown to the right of its child on hover and keyboard focus. */
export function Tooltip({ label, disabled = false, children }: { label: string; disabled?: boolean; children: React.ReactNode }) {
  const [at, setAt] = useState<{ top: number; left: number } | null>(null);

  function show(e: React.SyntheticEvent<HTMLElement>) {
    const box = e.currentTarget.getBoundingClientRect();
    setAt({ top: box.top + box.height / 2, left: box.right + 10 });
  }
  const hide = () => setAt(null);

  return (
    <span className="block" onMouseEnter={show} onMouseLeave={hide} onFocus={show} onBlur={hide} onClick={hide}>
      {children}
      {at && !disabled && (
        // Fixed, so the scrolling sidebar does not cut it off
        <span
          role="tooltip"
          style={at}
          className="pointer-events-none fixed z-50 -translate-y-1/2 whitespace-nowrap rounded-md bg-ink px-2 py-1 text-xs font-medium text-canvas shadow-popover"
        >
          {label}
        </span>
      )}
    </span>
  );
}
