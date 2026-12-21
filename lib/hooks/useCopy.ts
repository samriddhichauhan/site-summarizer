"use client";

import { useToast } from "@/components/ui/Toast";

/** Copies text and says whether it worked. */
export function useCopy() {
  const { toast } = useToast();
  return async (text: string, what: string) => {
    try {
      await navigator.clipboard.writeText(text);
      toast(`${what} copied.`, "success");
    } catch {
      toast("The browser did not allow copying.", "error");
    }
  };
}
