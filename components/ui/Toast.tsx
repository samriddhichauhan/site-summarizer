"use client";

import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import { IconButton } from "./Button";
import { Icon, type IconName } from "./Icon";

export type ToastType = "success" | "error" | "info";

interface ToastItem {
  id: number;
  message: string;
  type: ToastType;
}

type ShowToast = (message: string, type?: ToastType) => void;
const ToastContext = createContext<{ toast: ShowToast } | undefined>(undefined);

const STYLE: Record<ToastType, { icon: IconName; color: string; ms: number }> = {
  success: { icon: "check", color: "text-positive", ms: 4_000 },
  info: { icon: "alert", color: "text-ink-muted", ms: 4_000 },
  error: { icon: "alert", color: "text-negative", ms: 8_000 },
};

export function ToastProvider({ children }: { children: React.ReactNode }) {
  const [toasts, setToasts] = useState<ToastItem[]>([]);
  const nextId = useRef(0);
  const region = useRef<HTMLDivElement>(null);

  const remove = useCallback((id: number) => setToasts((all) => all.filter((t) => t.id !== id)), []);
  const toast = useCallback<ShowToast>(
    (message, type = "info") => {
      const id = nextId.current++;
      setToasts((all) => [...all.slice(-2), { id, message, type }]);
      setTimeout(() => remove(id), STYLE[type].ms);
    },
    [remove]
  );
  const context = useMemo(() => ({ toast }), [toast]);

  // Opening the popover again puts it above a dialog that was opened in the meantime.
  useEffect(() => {
    const el = region.current;
    if (!el?.showPopover) return;
    if (el.matches(":popover-open")) el.hidePopover();
    if (toasts.length > 0) el.showPopover();
  }, [toasts]);

  return (
    <ToastContext.Provider value={context}>
      {children}
      <div
        ref={region}
        popover="manual"
        role="status"
        className="ui pointer-events-none fixed inset-auto bottom-4 left-4 right-4 m-0 w-auto overflow-visible border-0 bg-transparent p-0 sm:left-auto sm:w-96"
      >
        <div className="flex flex-col gap-2">
          {toasts.map((t) => (
            <div
              key={t.id}
              className="pointer-events-auto flex items-start gap-2.5 rounded-xl border border-line bg-surface py-1.5 pl-4 pr-1.5 text-ink shadow-popover"
            >
              <span className={`py-2.5 ${STYLE[t.type].color}`}>
                <Icon name={STYLE[t.type].icon} />
              </span>
              <p className="min-w-0 flex-1 break-words py-2 text-sm leading-snug">{t.message}</p>
              <IconButton icon="close" label="Dismiss" onClick={() => remove(t.id)} />
            </div>
          ))}
        </div>
      </div>
    </ToastContext.Provider>
  );
}

export function useToast() {
  const context = useContext(ToastContext);
  if (!context) throw new Error("useToast must be used within a ToastProvider");
  return context;
}
