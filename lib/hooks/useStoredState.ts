"use client";

import { useCallback, useSyncExternalStore } from "react";

const CHANGED = "dataforge:storage";

function subscribe(onChange: () => void) {
  window.addEventListener("storage", onChange); // other tabs
  window.addEventListener(CHANGED, onChange); // this tab
  return () => {
    window.removeEventListener("storage", onChange);
    window.removeEventListener(CHANGED, onChange);
  };
}

export function readStored(key: string): string | null {
  try {
    return localStorage.getItem(key);
  } catch {
    return null; // storage is blocked
  }
}

/** A string kept in localStorage. `null` removes it. Every user of the same key stays in step. */
export function useStoredState(key: string): [string | null, (value: string | null) => void] {
  const value = useSyncExternalStore(
    subscribe,
    () => readStored(key),
    () => null
  );
  const setValue = useCallback(
    (next: string | null) => {
      try {
        if (next === null) localStorage.removeItem(key);
        else localStorage.setItem(key, next);
      } catch {
        // Storage is blocked or full; the preference is not kept.
      }
      window.dispatchEvent(new Event(CHANGED));
    },
    [key]
  );
  return [value, setValue];
}
