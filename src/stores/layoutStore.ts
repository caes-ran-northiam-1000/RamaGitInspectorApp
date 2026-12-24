import { create } from "zustand";
import { useSelectionStore } from "./selectionStore";

export type Mode = "overview" | "working" | "history" | "compare" | "manage" | "inspect" | "github" | "recovery" | "activity" | "review";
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
      if (mode === "review") modeByRepo[path] = "working";
      else if (mode === "overview" || mode === "working" || mode === "history" || mode === "compare" || mode === "manage" || mode === "inspect" || mode === "github" || mode === "recovery" || mode === "activity") modeByRepo[path] = mode;
    }
    const minSidebar = Math.round(window.innerWidth * 0.3);
    const maxSidebar = Math.round(window.innerWidth * 0.6);
    const minInspector = Math.round(window.innerWidth * 0.3);
    const maxInspector = Math.round(window.innerWidth * 0.6);
    return {
      sidebarWidth: Math.min(maxSidebar, Math.max(minSidebar, value.sidebarWidth ?? Math.round(window.innerWidth * 0.4))),
      inspectorWidth: Math.min(maxInspector, Math.max(minInspector, value.inspectorWidth ?? Math.round(window.innerWidth * 0.4))),
      modeByRepo,
    };
  } catch {
    return { 
      sidebarWidth: Math.round(window.innerWidth * 0.4), 
      inspectorWidth: Math.round(window.innerWidth * 0.4), 
      modeByRepo: {} as Record<string, Mode> 
    };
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
  syncPanelOpen: boolean;
  sidebarWidth: number;
  inspectorWidth: number;
  syncPanelWidth: number;
  setMode: (mode: Mode) => void;
  toggleInspector: () => void;
  toggleSidebar: () => void;
  setSidebarWidth: (width: number) => void;
  setInspectorWidth: (width: number) => void;
  setSyncPanelOpen: (open: boolean) => void;
  setSyncPanelWidth: (width: number) => void;
}

export const useLayoutStore = create<LayoutState>((set) => ({
  mode: "overview",
  modeByRepo: initialLayout.modeByRepo,
  inspectorOpen: false,
  sidebarOpen: true,
  syncPanelOpen: false,
  sidebarWidth: Math.round(window.innerWidth * 0.4),
  inspectorWidth: Math.round(window.innerWidth * 0.4),
  syncPanelWidth: Math.round(window.innerWidth * 0.45),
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
  setSyncPanelOpen: (open) => set({ syncPanelOpen: open }),
  setSyncPanelWidth: (width) => set({ syncPanelWidth: Math.round(width) }),
}));
