"use client";

import { useCallback, useState, type Dispatch, type SetStateAction } from "react";

const panelState = new Map<string, unknown>();

/** Drops cached panel drafts and errors when the operator signs out. */
export function clearPanelState(): void {
  panelState.clear();
}

/**
 * State that survives unmounting a lazily loaded tab. The panel DOM is removed
 * when inactive, while its draft/error state is kept in this module cache.
 */
export function usePanelState<T>(
  key: string,
  initial: T | (() => T),
): [T, Dispatch<SetStateAction<T>>] {
  const [value, setValue] = useState<T>(() => {
    if (panelState.has(key)) return panelState.get(key) as T;
    const next = typeof initial === "function" ? (initial as () => T)() : initial;
    panelState.set(key, next);
    return next;
  });
  const set = useCallback(
    (update: SetStateAction<T>) => {
      setValue((current) => {
        const next =
          typeof update === "function" ? (update as (previous: T) => T)(current) : update;
        panelState.set(key, next);
        return next;
      });
    },
    [key],
  );
  return [value, set];
}
