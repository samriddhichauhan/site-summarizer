"use client";

import React, { createContext, useCallback, useContext, useEffect, useState } from "react";

interface AuthContextValue {
  signOut: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue>({ signOut: async () => undefined });

export function useAuth() {
  return useContext(AuthContext);
}

type Status = "checking" | "signedOut" | "signedIn";

/**
 * Shows a sign-in screen until the dashboard session cookie is valid.
 * Also watches same-origin API calls: a 401 means the session expired, so the
 * sign-in screen comes back instead of every panel failing silently.
 */
export function AuthGate({ children }: { children: React.ReactNode }) {
  const [status, setStatus] = useState<Status>("checking");
  const [configured, setConfigured] = useState(true);
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    let cancelled = false;
    fetch("/api/auth/session", { cache: "no-store" })
      .then((res) => res.json())
      .then((data) => {
        if (cancelled) return;
        setConfigured(data.configured !== false);
        setStatus(data.authenticated ? "signedIn" : "signedOut");
      })
      .catch(() => {
        if (!cancelled) setStatus("signedOut");
      });
    return () => {
      cancelled = true;
    };
  }, []);

  // Detect an expired session from any dashboard API call.
  useEffect(() => {
    const originalFetch = window.fetch;
    window.fetch = async (input, init) => {
      const response = await originalFetch(input, init);
      if (response.status === 401) {
        const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
        const sameOriginApi = url.startsWith("/api/") || url.startsWith(`${window.location.origin}/api/`);
        const usedApiKey = new Headers(init?.headers).has("x-api-key") || init?.credentials === "omit";
        if (sameOriginApi && !url.includes("/api/auth/session") && !usedApiKey) {
          setStatus("signedOut");
        }
      }
      return response;
    };
    return () => {
      window.fetch = originalFetch;
    };
  }, []);

  async function signIn(e: React.FormEvent) {
    e.preventDefault();
    if (!password) return;
    setSubmitting(true);
    setError(null);
    try {
      const res = await fetch("/api/auth/session", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ password }),
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok && data.success) {
        setPassword("");
        setStatus("signedIn");
      } else {
        setError(data.message || "Sign-in failed.");
      }
    } catch {
      setError("Could not reach the server.");
    } finally {
      setSubmitting(false);
    }
  }

  const signOut = useCallback(async () => {
    try {
      await fetch("/api/auth/session", { method: "DELETE" });
    } finally {
      setStatus("signedOut");
    }
  }, []);

  if (status === "checking") {
    return <div className="flex min-h-screen items-center justify-center text-xs text-white/40">Loading...</div>;
  }

  if (status === "signedOut") {
    return (
      <div className="flex min-h-screen items-center justify-center p-4">
        <form
          onSubmit={signIn}
          className="w-full max-w-sm space-y-4 rounded-3xl border border-white/10 bg-[#0f1117] p-6 shadow-xl"
        >
          <div>
            <span className="text-[10px] font-bold uppercase tracking-wider text-indigo-400">DataForge AI</span>
            <h1 className="mt-0.5 text-lg font-bold text-white">Sign in to the dashboard</h1>
          </div>

          {!configured && (
            <p className="rounded-xl border border-amber-500/30 bg-amber-500/10 p-3 text-xs text-amber-300">
              Sign-in is not configured on the server. Set DASHBOARD_PASSWORD and SESSION_SECRET in .env, then
              restart the server.
            </p>
          )}

          <input
            type="password"
            autoComplete="current-password"
            autoFocus
            placeholder="Dashboard password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            className="h-11 w-full rounded-2xl border border-white/10 bg-black/40 px-4 text-sm text-white placeholder:text-white/30 outline-none focus:border-indigo-500"
          />

          {error && <p className="text-xs text-red-400">{error}</p>}

          <button
            type="submit"
            disabled={!password || submitting}
            className="h-11 w-full rounded-2xl bg-indigo-600 text-xs font-bold text-white transition hover:bg-indigo-500 disabled:opacity-40"
          >
            {submitting ? "Signing in..." : "Sign in"}
          </button>
        </form>
      </div>
    );
  }

  return <AuthContext.Provider value={{ signOut }}>{children}</AuthContext.Provider>;
}
