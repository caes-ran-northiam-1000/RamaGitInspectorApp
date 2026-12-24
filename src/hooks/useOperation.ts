import { useCallback } from "react";
import { cancelOperation } from "../services/git-api/repository";
import { newOpId } from "../services/git-api/client";
import { onProgress } from "../services/git-api/events";
import { useOperationStore } from "../stores/operationStore";
import { useCommand } from "./useCommand";

/**
 * Runs a network operation with live progress and cancellation.
 * `task` receives the operation id to pass to the backend command.
 * Resolves to `true` on success and `false` on failure or cancellation.
 */
export function useOperation() {
  const run = useCommand();

  return useCallback(
    async (label: string, task: (opId: string) => Promise<unknown>): Promise<boolean> => {
      const { start, appendLine, finish } = useOperationStore.getState();
      const opId = newOpId();
      start(opId, label);
      let unlisten: () => void = () => {};
      let succeeded = false;
      try {
        unlisten = await onProgress((event) => {
          if (event.op_id === opId) appendLine(opId, event.line);
        });
        await run(async () => {
          await task(opId);
          succeeded = true;
        });
      } finally {
        unlisten();
        const status = useOperationStore.getState().operations[opId]?.status;
        if (status !== "cancelled") finish(opId, succeeded ? "succeeded" : "failed");
      }
      return succeeded;
    },
    [run],
  );
}

/** Cancels a running operation. The backend kills the Git process; partial clones are removed. */
export async function cancelRunning(opId: string): Promise<boolean> {
  const cancelled = await cancelOperation(opId);
  if (cancelled) useOperationStore.getState().finish(opId, "cancelled");
  return cancelled;
}
