"use client";

import React, { useEffect, useRef, useState } from "react";
import { IconButton } from "@/components/ui/Button";
import { Icon } from "@/components/ui/Icon";
import { useTheme } from "@/components/ui/ThemeProvider";
import { useStoredState } from "@/lib/hooks/useStoredState";
import { groupOf, VIEWS, type ViewId } from "@/lib/navigation";
import { ProfileMenu } from "./ProfileMenu";
import { Sidebar } from "./Sidebar";

interface AppShellProps {
  view: ViewId;
  selectedModel: string;
  onModelChange: (model: string) => void;
  onOpenSearch: () => void;
  onOpenFolders: () => void;
  onOpenPlayground: () => void;
  children: React.ReactNode;
}

/** Sidebar, top bar and content area around every page. */
export function AppShell({ view, selectedModel, onModelChange, onOpenSearch, onOpenFolders, onOpenPlayground, children }: AppShellProps) {
  const [sidebar, setSidebar] = useStoredState("dataforge-sidebar");
  const [menuOpen, setMenuOpen] = useState(false);
  const menu = useRef<HTMLDialogElement>(null);
  const { theme, toggleTheme } = useTheme();
  const collapsed = sidebar === "collapsed";

  useEffect(() => {
    window.scrollTo(0, 0);
  }, [view]);

  useEffect(() => {
    if (!menuOpen) return;
    const dialog = menu.current;
    dialog?.showModal(); // keeps focus inside and closes on Escape
    const desktop = window.matchMedia("(min-width: 64rem)");
    const close = () => setMenuOpen(false);
    desktop.addEventListener("change", close);
    return () => {
      desktop.removeEventListener("change", close);
      dialog?.close();
    };
  }, [menuOpen]);

  const nav = { view, selectedModel, onModelChange, onOpenPlayground };

  return (
    <div className="flex min-h-screen bg-canvas text-ink">
      <aside
        className={`ui sticky top-0 hidden h-screen shrink-0 border-r border-line bg-surface transition-[width] duration-200 lg:block ${
          collapsed ? "w-16" : "w-60"
        }`}
      >
        <Sidebar {...nav} collapsed={collapsed} />
      </aside>

      {menuOpen && (
        <dialog
          ref={menu}
          aria-label="Menu"
          onClose={() => setMenuOpen(false)}
          onClick={(e) => e.target === e.currentTarget && setMenuOpen(false)}
          className="ui m-0 h-dvh max-h-none w-72 max-w-[85vw] animate-drawer border-r border-line bg-surface text-ink shadow-popover backdrop:bg-scrim"
        >
          <Sidebar {...nav} onNavigate={() => setMenuOpen(false)} />
          <IconButton icon="close" label="Close menu" onClick={() => setMenuOpen(false)} className="absolute right-2 top-2.5" />
        </dialog>
      )}

      <div className="flex min-w-0 flex-1 flex-col">
        <header className="ui sticky top-0 z-30 flex h-14 items-center gap-2 border-b border-line bg-canvas/90 px-3 backdrop-blur sm:px-5">
          <IconButton icon="menu" label="Open menu" onClick={() => setMenuOpen(true)} className="lg:hidden" />
          <div className="hidden lg:block">
            <IconButton
              icon="panel"
              label={collapsed ? "Expand sidebar" : "Collapse sidebar"}
              aria-expanded={!collapsed}
              onClick={() => setSidebar(collapsed ? null : "collapsed")}
            />
          </div>

          <nav aria-label="Breadcrumb" className="min-w-0 flex-1">
            <ol className="flex items-center gap-1.5 text-sm">
              <li className="hidden items-center gap-1.5 text-ink-faint sm:flex">
                {groupOf(view)}
                <Icon name="chevronRight" className="h-3.5 w-3.5" />
              </li>
              <li aria-current="page" className="truncate font-medium text-ink">
                {VIEWS[view].label}
              </li>
            </ol>
          </nav>

          <button
            type="button"
            onClick={onOpenSearch}
            className="hidden h-9 w-64 items-center gap-2 rounded-lg border border-line bg-surface px-3 text-[13px] text-ink-faint transition-colors hover:border-line-strong hover:text-ink-muted md:flex"
          >
            <Icon name="search" />
            <span className="flex-1 text-left">Search</span>
            <kbd className="rounded border border-line px-1.5 font-sans text-[11px]">Ctrl K</kbd>
          </button>
          <IconButton icon="search" label="Search" onClick={onOpenSearch} className="md:hidden" />
          <IconButton
            icon={theme === "dark" ? "sun" : "moon"}
            label={theme === "dark" ? "Switch to light mode" : "Switch to dark mode"}
            onClick={toggleTheme}
          />
          <ProfileMenu onOpenFolders={onOpenFolders} />
        </header>

        <main className="mx-auto w-full max-w-7xl flex-1 px-4 py-6 sm:px-6 lg:py-8">{children}</main>
      </div>
    </div>
  );
}
