"use client";

import React from "react";
import { Icon } from "@/components/ui/Icon";
import { Tooltip } from "@/components/ui/Tooltip";
import { useStoredState } from "@/lib/hooks/useStoredState";
import { NAV_GROUPS, VIEWS, type NavItem, type ViewId } from "@/lib/navigation";
import { ModelSelector } from "./ModelSelector";

interface SidebarProps {
  view: ViewId;
  /** Icons only. */
  collapsed?: boolean;
  selectedModel: string;
  onModelChange: (model: string) => void;
  onOpenPlayground: () => void;
  /** Called after any item is chosen, so the mobile menu can close. */
  onNavigate?: () => void;
}

export function Sidebar({ view, collapsed = false, selectedModel, onModelChange, onOpenPlayground, onNavigate }: SidebarProps) {
  const [closedRaw, setClosedRaw] = useStoredState("dataforge-nav-closed");
  const closed = new Set((closedRaw ?? "").split("|").filter(Boolean));

  function toggleGroup(label: string) {
    const next = new Set(closed);
    if (!next.delete(label)) next.add(label);
    setClosedRaw([...next].join("|") || null);
  }

  function renderItem(item: NavItem) {
    const { label, icon } = item === "playground" ? ({ label: "API Playground", icon: "terminal" } as const) : VIEWS[item];
    const active = item === view;
    const className = `relative flex h-9 w-full items-center gap-3 rounded-lg text-sm transition-colors ${
      collapsed ? "justify-center" : "px-2.5"
    } ${active ? "bg-accent-soft font-medium text-accent-ink" : "text-ink-muted hover:bg-subtle hover:text-ink"}`;
    const content = (
      <>
        {active && <span className="absolute inset-y-2 left-0 w-0.5 rounded-full bg-accent" aria-hidden="true" />}
        <Icon name={icon} className="h-[18px] w-[18px]" />
        <span className={collapsed ? "sr-only" : "truncate"}>{label}</span>
      </>
    );
    return (
      <li key={item}>
        <Tooltip label={label} disabled={!collapsed}>
          {item === "playground" ? (
            <button
              type="button"
              className={className}
              onClick={() => {
                onNavigate?.();
                onOpenPlayground();
              }}
            >
              {content}
            </button>
          ) : (
            <a href={`#${item}`} className={className} aria-current={active ? "page" : undefined} onClick={onNavigate}>
              {content}
            </a>
          )}
        </Tooltip>
      </li>
    );
  }

  return (
    <div className="flex h-full flex-col">
      <a
        href="#overview"
        onClick={onNavigate}
        aria-label="DataForge AI, go to overview"
        className={`flex h-14 shrink-0 items-center gap-2.5 border-b border-line ${collapsed ? "justify-center" : "px-4"}`}
      >
        <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-accent text-on-accent">
          <Icon name="layers" className="h-4 w-4" />
        </span>
        {!collapsed && <span className="text-[15px] font-semibold tracking-tight text-ink">DataForge AI</span>}
      </a>

      <nav aria-label="Main" className="flex-1 overflow-y-auto px-3 py-3">
        {NAV_GROUPS.map((group, i) => {
          const isClosed = !collapsed && closed.has(group.label);
          // A closed section still shows the open page, so you can see where you are.
          const items = isClosed ? group.items.filter((item) => item === view) : group.items;
          return (
            <div key={group.label} className={i === 0 ? "" : collapsed ? "mt-2 border-t border-line pt-2" : "mt-4"}>
              {!collapsed && (
                <button
                  type="button"
                  onClick={() => toggleGroup(group.label)}
                  aria-expanded={!isClosed}
                  className="group mb-1 flex h-6 w-full items-center justify-between rounded px-2.5 text-xs font-medium text-ink-faint hover:text-ink"
                >
                  {group.label}
                  <Icon name="chevronDown" className={`h-3.5 w-3.5 transition-transform ${isClosed ? "-rotate-90" : ""}`} />
                </button>
              )}
              <ul className="space-y-0.5" aria-label={group.label}>
                {items.map(renderItem)}
              </ul>
            </div>
          );
        })}
      </nav>

      <div className="shrink-0 border-t border-line p-3">
        <ModelSelector collapsed={collapsed} selectedModel={selectedModel} onModelChange={onModelChange} />
      </div>
    </div>
  );
}
