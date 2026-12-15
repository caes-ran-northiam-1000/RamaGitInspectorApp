import { useCallback } from "react";
import { isCoreError, type CoreError } from "../types/errors";
import { ApiError } from "../services/git-api/client";
import { useErrorStore } from "../stores/errorStore";

/**
 * Runs a backend command and routes failures to the global error list.
 * Returns `undefined` on failure so callers can stop without a try/catch.
 */
export function useCommand() {
  const pushError = useErrorStore((s) => s.push);
  return useCallback(
    async <T,>(fn: () => Promise<T>): Promise<T | undefined> => {
      try {
        return await fn();
      } catch (error) {
        const core: CoreError =
          error instanceof ApiError
            ? error.core
            : isCoreError(error)
              ? error
              : { kind: "unknown", message: "Something unexpected went wrong.", details: String(error), suggested_actions: [], recoverable: true };
        // A user-requested cancel is not an error; the operation tray already shows it.
        if (core.kind !== "cancelled") pushError(core);
        return undefined;
      }
    },
    [pushError],
  );
}
