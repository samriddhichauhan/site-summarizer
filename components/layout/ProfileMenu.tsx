"use client";

import React, { useEffect, useRef, useState } from "react";
import { useAuth } from "@/components/auth/AuthGate";
import { Icon, type IconName } from "@/components/ui/Icon";
import { useTheme, type ThemePreference } from "@/components/ui/ThemeProvider";
import { goTo } from "@/lib/hooks/useView";

const THEMES: { value: ThemePreference; label: string; icon: IconName }[] = [
  { value: "light", label: "Light", icon: "sun" },
  { value: "dark", label: "Dark", icon: "moon" },
  { value: "system", label: "System", icon: "device" },
];

/** The app has one dashboard password and no user accounts, so this shows the session, not a person. */
export function ProfileMenu({ onOpenFolders }: { onOpenFolders: () => void }) {
  const [open, setOpen] = useState(false);
  const [expiresAt, setExpiresAt] = useState<string | null>(null);
  const root = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const { signOut } = useAuth();
  const { preference, setPreference } = useTheme();

  useEffect(() => {
    if (!open) return;
    function onPointerDown(e: PointerEvent) {
      if (!root.current?.contains(e.target as Node)) setOpen(false);
    }
    function onKeyDown(e: KeyboardEvent) {
      if (e.key !== "Escape") return;
      setOpen(false);
      trigger.current?.focus();
    }
    document.addEventListener("pointerdown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    fetch("/api/auth/session", { cache: "no-store" })
      .then((res) => res.json())
      .then((data) => setExpiresAt(data.expiresAt ?? null))
      .catch(() => setExpiresAt(null));
    return () => {
      document.removeEventListener("pointerdown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [open]);

  const item = "flex h-9 w-full items-center gap-2.5 rounded-lg px-2.5 text-sm text-ink-muted transition-colors hover:bg-subtle hover:text-ink";
  const run = (action: () => void) => () => {
    setOpen(false);
    action();
  };

  return (
    <div ref={root} className="relative">
      <button
        ref={trigger}
        type="button"
        onClick={() => setOpen(!open)}
        aria-expanded={open}
        aria-label="Account menu"
        title="Account"
        className="flex h-8 w-8 items-center justify-center rounded-full border border-line-strong bg-subtle text-ink-muted transition-colors hover:text-ink"
      >
        <Icon name="user" />
      </button>

      {open && (
        <div className="absolute right-0 top-full z-40 mt-2 w-64 animate-enter rounded-xl border border-line bg-surface p-1.5 shadow-popover">
          <div className="px-2.5 py-2">
            <p className="text-sm font-medium text-ink">Dashboard session</p>
            <p className="mt-0.5 text-xs text-ink-faint">
              {expiresAt
                ? `Signed in until ${new Date(expiresAt).toLocaleString("en", { dateStyle: "medium", timeStyle: "short" })}`
                : "Signed in"}
            </p>
          </div>

          <div className="my-1 border-t border-line px-1 pb-1 pt-2.5" role="group" aria-label="Theme">
            <div className="grid grid-cols-3 gap-1 rounded-lg bg-subtle p-1">
              {THEMES.map((t) => (
                <button
                  key={t.value}
                  type="button"
                  aria-pressed={preference === t.value}
                  onClick={() => setPreference(t.value)}
                  className={`flex h-7 items-center justify-center gap-1.5 rounded-md text-xs font-medium transition-colors ${
                    preference === t.value ? "bg-surface text-ink shadow-card" : "text-ink-muted hover:text-ink"
                  }`}
                >
                  <Icon name={t.icon} className="h-3.5 w-3.5" />
                  {t.label}
                </button>
              ))}
            </div>
          </div>

          <div className="border-t border-line pt-1">
            <button type="button" className={item} onClick={run(onOpenFolders)}>
              <Icon name="folder" /> Manage folders
            </button>
            <button type="button" className={item} onClick={run(() => goTo("developer"))}>
              <Icon name="key" /> API keys
            </button>
            <button type="button" className={item} onClick={run(() => void signOut())}>
              <Icon name="logout" /> Sign out
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
