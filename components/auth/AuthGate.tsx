"use client";

import React, { createContext, useCallback, useContext, useEffect, useState } from "react";
import { Button } from "@/components/ui/Button";
import { Field, inputClass, Notice } from "@/components/ui/Field";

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
    return (
      <div role="status" className="ui flex min-h-screen items-center justify-center bg-canvas text-sm text-ink-muted">
        Loading…
      </div>
    );
  }

  if (status === "signedOut") {
    return (
      <div className="ui flex min-h-screen items-center justify-center bg-canvas p-4">
        <form onSubmit={signIn} className="w-full max-w-sm space-y-5 rounded-xl border border-line bg-surface p-6 shadow-card">
          <div>
            <p className="text-[13px] font-medium text-accent-ink">DataForge AI</p>
            <h1 className="mt-1 text-xl font-semibold tracking-tight text-ink">Sign in to the dashboard</h1>
          </div>

          {!configured && (
            <Notice tone="caution">
              Sign-in is not configured on the server. Set DASHBOARD_PASSWORD and SESSION_SECRET in .env, then restart the server.
            </Notice>
          )}

          <Field label="Password">
            <input
              type="password"
              autoComplete="current-password"
              autoFocus
              value={password}
              aria-invalid={Boolean(error)}
              onChange={(e) => setPassword(e.target.value)}
              className={inputClass}
            />
          </Field>

          {error && <Notice>{error}</Notice>}

          <Button type="submit" variant="primary" size="lg" loading={submitting} disabled={!password} className="w-full">
            {submitting ? "Signing in…" : "Sign in"}
          </Button>
        </form>
      </div>
    );
  }

  return <AuthContext.Provider value={{ signOut }}>{children}</AuthContext.Provider>;
}
