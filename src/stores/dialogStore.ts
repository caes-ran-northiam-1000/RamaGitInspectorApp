import { create } from "zustand";

export type DialogKind =
  | "palette"
  | "clone"
  | "migration"
  | "journal"
  | "recovery"
  | "confirm"
  | "init"
  | "conflicts"
  | "rebase"
  | "force-push"
  | "shortcuts"
  | "settings";

export interface ConfirmRequest {
  title: string;
  description: string;
  confirmLabel: string;
  /** When set, the user must type this text to enable the confirm button. */
  typeToConfirm?: string;
  destructive?: boolean;
  onConfirm: () => void | Promise<void>;
}

interface DialogState {
  open: DialogKind | null;
  confirm: ConfirmRequest | null;
  show: (kind: DialogKind) => void;
  close: () => void;
  confirmAction: (request: ConfirmRequest) => void;
}

export const useDialogStore = create<DialogState>((set) => ({
  open: null,
  confirm: null,
  show: (kind) => set({ open: kind }),
  close: () => set({ open: null, confirm: null }),
  confirmAction: (request) => set({ open: "confirm", confirm: request }),
}));
