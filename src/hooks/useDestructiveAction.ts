import { useCallback } from "react";
import { useDialogStore, type ConfirmRequest } from "../stores/dialogStore";

/** Opens the shared confirmation dialog. The action runs only after the user confirms. */
export function useDestructiveAction() {
  const confirmAction = useDialogStore((s) => s.confirmAction);
  return useCallback((request: ConfirmRequest) => confirmAction({ destructive: true, ...request }), [confirmAction]);
}
