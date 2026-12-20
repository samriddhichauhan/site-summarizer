"use client";

import { useSyncExternalStore } from "react";
import { parseView, type ViewId } from "@/lib/navigation";

function subscribe(onChange: () => void) {
  window.addEventListener("hashchange", onChange);
  return () => window.removeEventListener("hashchange", onChange);
}

/** The open page is kept in the address (#articles), so reload, Back and links work. */
export function useView(): ViewId {
  return useSyncExternalStore(
    subscribe,
    () => parseView(window.location.hash),
    () => "overview"
  );
}

export function goTo(view: ViewId) {
  window.location.hash = view;
}
