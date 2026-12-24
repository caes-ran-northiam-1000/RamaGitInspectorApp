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
  | "settings"
  | "create-repo"
  | "connect-repo";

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
  syncMode: "fetch" | "pull" | "push" | null;
  show: (kind: DialogKind) => void;
  close: () => void;
  confirmAction: (request: ConfirmRequest) => void;
  setSyncMode: (mode: "fetch" | "pull" | "push" | null) => void;
}

export const useDialogStore = create<DialogState>((set) => ({
  open: null,
  confirm: null,
  syncMode: null,
  show: (kind) => set({ open: kind }),
  close: () => set({ open: null, confirm: null, syncMode: null }),
  confirmAction: (request) => set({ open: "confirm", confirm: request }),
  setSyncMode: (mode) => set({ syncMode: mode }),
}));
