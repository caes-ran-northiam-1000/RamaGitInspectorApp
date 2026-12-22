import { create } from "zustand";

export interface FileSelection {
  path: string;
  staged: boolean;
}

export interface RepositoryTab {
  path: string;
  name: string;
  file: FileSelection | null;
  commit: string | null;
  historyPath: string | null;
}

interface SelectionState {
  repoPath: string | null;
  tabs: RepositoryTab[];
  file: FileSelection | null;
  commit: string | null;
  historyPath: string | null;
  setRepo: (repoPath: string | null, name?: string) => void;
  closeRepo: (repoPath: string) => void;
  selectFile: (file: FileSelection | null) => void;
  selectCommit: (sha: string | null) => void;
  setHistoryPath: (path: string | null) => void;
}

const repoName = (path: string) => path.split(/[\\/]/).filter(Boolean).at(-1) ?? path;
const saveCurrent = (state: SelectionState): RepositoryTab[] => state.repoPath
  ? state.tabs.map((tab) => tab.path === state.repoPath
      ? { ...tab, file: state.file, commit: state.commit, historyPath: state.historyPath }
      : tab)
  : state.tabs;

export const useSelectionStore = create<SelectionState>((set, get) => ({
  repoPath: null,
  tabs: [],
  file: null,
  commit: null,
  historyPath: null,
  setRepo: (repoPath, name) => {
    const state = get();
    if (!repoPath) {
      set({ tabs: saveCurrent(state), repoPath: null, file: null, commit: null, historyPath: null });
      return;
    }
    let tabs = saveCurrent(state);
    const existing = tabs.find((tab) => tab.path === repoPath);
    if (existing) {
      tabs = tabs.map((tab) => tab.path === repoPath ? { ...tab, name: name || tab.name } : tab);
    } else {
      tabs = [...tabs, { path: repoPath, name: name || repoName(repoPath), file: null, commit: null, historyPath: null }];
    }
    const target = tabs.find((tab) => tab.path === repoPath)!;
    set({ tabs, repoPath, file: target.file, commit: target.commit, historyPath: target.historyPath });
  },
  closeRepo: (repoPath) => {
    const state = get();
    const tabs = saveCurrent(state).filter((tab) => tab.path !== repoPath);
    if (state.repoPath !== repoPath) {
      set({ tabs });
      return;
    }
    const next = tabs[Math.min(state.tabs.findIndex((tab) => tab.path === repoPath), tabs.length - 1)] ?? null;
    set({
      tabs,
      repoPath: next?.path ?? null,
      file: next?.file ?? null,
      commit: next?.commit ?? null,
      historyPath: next?.historyPath ?? null,
    });
  },
  selectFile: (file) => set((state) => ({
    file,
    tabs: saveCurrent({ ...state, file }),
  })),
  selectCommit: (commit) => set((state) => ({
    commit,
    tabs: saveCurrent({ ...state, commit }),
  })),
  setHistoryPath: (historyPath) => set((state) => ({
    historyPath,
    tabs: saveCurrent({ ...state, historyPath }),
  })),
}));
