import { useEffect } from "react";
import { matchesShortcut } from "../utils/shortcuts";

/** Calls `handler` when the shortcut is pressed, unless focus is in a text field and `allowInInputs` is false. */
export function useShortcut(combo: string, handler: (event: KeyboardEvent) => void, allowInInputs = false) {
  useEffect(() => {
    const listener = (event: KeyboardEvent) => {
      if (!matchesShortcut(event, combo)) return;
      const target = event.target as HTMLElement | null;
      const inField = target?.tagName === "INPUT" || target?.tagName === "TEXTAREA" || target?.isContentEditable;
      if (inField && !allowInInputs) return;
      event.preventDefault();
      handler(event);
    };
    window.addEventListener("keydown", listener);
    return () => window.removeEventListener("keydown", listener);
  }, [combo, handler, allowInInputs]);
}
