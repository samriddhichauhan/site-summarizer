"use client";

import React, { createContext, useCallback, useContext, useState } from "react";
import { Button } from "./Button";
import { Modal } from "./Modal";

interface ConfirmOptions {
  title: string;
  body: string;
  /** Label of the button that goes ahead, e.g. "Delete dataset". */
  action: string;
}

type Ask = (options: ConfirmOptions) => Promise<boolean>;
const ConfirmContext = createContext<Ask | undefined>(undefined);

/** Asks before something that cannot be undone. */
export function ConfirmProvider({ children }: { children: React.ReactNode }) {
  const [open, setOpen] = useState<(ConfirmOptions & { answer: (ok: boolean) => void }) | null>(null);

  const ask = useCallback<Ask>((options) => new Promise((answer) => setOpen({ ...options, answer })), []);

  function close(ok: boolean) {
    open?.answer(ok);
    setOpen(null);
  }

  return (
    <ConfirmContext.Provider value={ask}>
      {children}
      {open && (
        <Modal
          isOpen
          onClose={() => close(false)}
          title={open.title}
          maxWidth="sm"
          footer={
            <>
              <Button onClick={() => close(false)}>Cancel</Button>
              <Button variant="danger" onClick={() => close(true)}>
                {open.action}
              </Button>
            </>
          }
        >
          <p className="text-sm leading-relaxed text-ink-muted">{open.body}</p>
        </Modal>
      )}
    </ConfirmContext.Provider>
  );
}

export function useConfirm(): Ask {
  const ask = useContext(ConfirmContext);
  if (!ask) throw new Error("useConfirm must be used within a ConfirmProvider");
  return ask;
}
