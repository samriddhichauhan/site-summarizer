"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { api, errorText } from "@/lib/api-client";

/**
 * Loads JSON from the app's API. `data` is null until the first answer; after a failed
 * refresh the last data stays and `error` is set. With `pollMs` it loads again regularly.
 */
export function useApi<T>(url: string, pollMs?: number) {
  const [state, setState] = useState<{ url: string; data: T | null; error: string | null }>({ url, data: null, error: null });
  const latest = useRef(url);
  useEffect(() => {
    latest.current = url;
  }, [url]);

  const reload = useCallback(
    async (signal?: AbortSignal) => {
      const isCurrent = () => !signal?.aborted && latest.current === url;
      try {
        const data = await api<T>(url, { signal });
        if (isCurrent()) setState({ url, data, error: null });
      } catch (error) {
        if (isCurrent()) setState((s) => ({ url, data: s.url === url ? s.data : null, error: errorText(error) }));
      }
    },
    [url]
  );

  useEffect(() => {
    const abort = new AbortController();
    void Promise.resolve().then(() => reload(abort.signal));
    return () => abort.abort();
  }, [reload]);

  useEffect(() => {
    if (!pollMs) return;
    const timer = setInterval(() => {
      if (!document.hidden) void reload();
    }, pollMs);
    return () => clearInterval(timer);
  }, [pollMs, reload]);

  const current = state.url === url;
  return { data: current ? state.data : null, error: current ? state.error : null, reload: useCallback(() => reload(), [reload]) };
}
