import { create } from "zustand";

export interface FileSelection {
  path: string;
  staged: boolean;
}

interface SelectionState {
  repoPath: string | null;
  file: FileSelection | null;
  commit: string | null;
  historyPath: string | null;
  setRepo: (repoPath: string | null) => void;
  selectFile: (file: FileSelection | null) => void;
  selectCommit: (sha: string | null) => void;
  setHistoryPath: (path: string | null) => void;
}

export const useSelectionStore = create<SelectionState>((set) => ({
  repoPath: null,
  file: null,
  commit: null,
  historyPath: null,
  setRepo: (repoPath) => set({ repoPath, file: null, commit: null, historyPath: null }),
  selectFile: (file) => set({ file }),
  selectCommit: (commit) => set({ commit }),
  setHistoryPath: (historyPath) => set({ historyPath }),
}));
