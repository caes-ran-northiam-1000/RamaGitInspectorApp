import { create } from "zustand";
import { useSelectionStore } from "./selectionStore";

export type Mode = "working" | "history" | "compare" | "manage" | "inspect";
const KEY = "rama.workspace-layout.v1";

function readLayout() {
  try {
    const value = JSON.parse(window.localStorage.getItem(KEY) ?? "{}") as {
      sidebarWidth?: number;
      inspectorWidth?: number;
      modeByRepo?: Record<string, string>;
    };
    const modeByRepo: Record<string, Mode> = {};
    for (const [path, mode] of Object.entries(value.modeByRepo ?? {})) {
      if (mode === "working" || mode === "history" || mode === "compare" || mode === "manage" || mode === "inspect") modeByRepo[path] = mode;
    }
    return {
      sidebarWidth: Math.min(440, Math.max(180, value.sidebarWidth ?? 260)),
      inspectorWidth: Math.min(500, Math.max(220, value.inspectorWidth ?? 300)),
      modeByRepo,
    };
  } catch {
    return { sidebarWidth: 260, inspectorWidth: 300, modeByRepo: {} as Record<string, Mode> };
  }
}
const initialLayout = readLayout();
function persistLayout(sidebarWidth: number, inspectorWidth: number, modeByRepo: Record<string, Mode>) {
  try { window.localStorage.setItem(KEY, JSON.stringify({ sidebarWidth, inspectorWidth, modeByRepo })); }
  catch { /* Optional workspace preference. */ }
}

interface LayoutState {
  mode: Mode;
  modeByRepo: Record<string, Mode>;
  inspectorOpen: boolean;
  sidebarOpen: boolean;
  sidebarWidth: number;
  inspectorWidth: number;
  setMode: (mode: Mode) => void;
  toggleInspector: () => void;
  toggleSidebar: () => void;
  setSidebarWidth: (width: number) => void;
  setInspectorWidth: (width: number) => void;
}

export const useLayoutStore = create<LayoutState>((set) => ({
  mode: "working",
  modeByRepo: initialLayout.modeByRepo,
  inspectorOpen: true,
  sidebarOpen: true,
  sidebarWidth: initialLayout.sidebarWidth,
  inspectorWidth: initialLayout.inspectorWidth,
  setMode: (mode) => set((state) => {
    const repo = useSelectionStore.getState().repoPath;
    const modeByRepo = repo ? { ...state.modeByRepo, [repo]: mode } : state.modeByRepo;
    persistLayout(state.sidebarWidth, state.inspectorWidth, modeByRepo);
    return { mode, modeByRepo };
  }),
  toggleInspector: () => set((state) => ({ inspectorOpen: !state.inspectorOpen })),
  toggleSidebar: () => set((state) => ({ sidebarOpen: !state.sidebarOpen })),
  setSidebarWidth: (width) => set((state) => {
    const sidebarWidth = Math.min(440, Math.max(180, Math.round(width)));
    persistLayout(sidebarWidth, state.inspectorWidth, state.modeByRepo);
    return { sidebarWidth };
  }),
  setInspectorWidth: (width) => set((state) => {
    const inspectorWidth = Math.min(500, Math.max(220, Math.round(width)));
    persistLayout(state.sidebarWidth, inspectorWidth, state.modeByRepo);
    return { inspectorWidth };
  }),
}));
