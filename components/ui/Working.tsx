"use client";

import React, { useEffect, useState } from "react";

/** Shown while a single long request runs: what happens, and for how long already. */
export function Working({ children }: { children: React.ReactNode }) {
  const [seconds, setSeconds] = useState(0);
  useEffect(() => {
    const start = Date.now();
    const timer = setInterval(() => setSeconds(Math.floor((Date.now() - start) / 1000)), 1_000);
    return () => clearInterval(timer);
  }, []);
  return (
    <div className="flex items-center gap-3 rounded-xl bg-accent-soft px-4 py-3 text-[13px] text-accent-ink">
      <span className="h-4 w-4 shrink-0 animate-spin rounded-full border-2 border-current border-t-transparent" aria-hidden="true" />
      <span role="status" className="min-w-0 flex-1">
        {children}
      </span>
      <span className="tabular-nums" aria-hidden="true">
        {seconds} s
      </span>
    </div>
  );
}
