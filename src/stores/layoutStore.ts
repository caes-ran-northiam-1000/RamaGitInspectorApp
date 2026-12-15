import { create } from "zustand";

export type Mode = "working" | "history";

interface LayoutState {
  mode: Mode;
  inspectorOpen: boolean;
  sidebarOpen: boolean;
  setMode: (mode: Mode) => void;
  toggleInspector: () => void;
  toggleSidebar: () => void;
}

export const useLayoutStore = create<LayoutState>((set) => ({
  mode: "working",
  inspectorOpen: true,
  sidebarOpen: true,
  setMode: (mode) => set({ mode }),
  toggleInspector: () => set((s) => ({ inspectorOpen: !s.inspectorOpen })),
  toggleSidebar: () => set((s) => ({ sidebarOpen: !s.sidebarOpen })),
}));
