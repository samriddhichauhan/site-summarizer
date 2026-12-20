"use client";

import React, { createContext, useContext, useEffect, useSyncExternalStore } from "react";
import { useStoredState } from "@/lib/hooks/useStoredState";
import { LIGHT_QUERY, THEME_STORAGE_KEY } from "./theme-script";

type Theme = "dark" | "light";
export type ThemePreference = Theme | "system";

interface ThemeContextType {
  theme: Theme;
  preference: ThemePreference;
  toggleTheme: () => void;
  setPreference: (preference: ThemePreference) => void;
}

const ThemeContext = createContext<ThemeContextType | undefined>(undefined);

function subscribeToSystem(onChange: () => void) {
  const query = window.matchMedia(LIGHT_QUERY);
  query.addEventListener("change", onChange);
  return () => query.removeEventListener("change", onChange);
}

export function ThemeProvider({ children }: { children: React.ReactNode }) {
  const [stored, setStored] = useStoredState(THEME_STORAGE_KEY);
  const systemTheme = useSyncExternalStore<Theme | null>(
    subscribeToSystem,
    () => (window.matchMedia(LIGHT_QUERY).matches ? "light" : "dark"),
    () => null // unknown until hydrated; THEME_SCRIPT has already set the class
  );
  const preference: ThemePreference = stored === "light" || stored === "dark" ? stored : "system";
  const resolved = preference === "system" ? systemTheme : preference;
  const theme = resolved ?? "dark";

  useEffect(() => {
    if (!resolved) return;
    const root = document.documentElement.classList;
    root.toggle("light", resolved === "light");
    root.toggle("dark", resolved === "dark");
  }, [resolved]);

  const setPreference = (next: ThemePreference) => setStored(next === "system" ? null : next);
  const toggleTheme = () => setPreference(theme === "dark" ? "light" : "dark");

  return (
    <ThemeContext.Provider value={{ theme, preference, toggleTheme, setPreference }}>{children}</ThemeContext.Provider>
  );
}

export function useTheme() {
  const context = useContext(ThemeContext);
  if (!context) {
    throw new Error("useTheme must be used within a ThemeProvider");
  }
  return context;
}
