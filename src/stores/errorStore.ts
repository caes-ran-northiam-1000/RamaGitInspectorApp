import { create } from "zustand";
import type { CoreError } from "../types/errors";

export interface ErrorItem extends CoreError {
  id: number;
}

interface ErrorState {
  items: ErrorItem[];
  push: (error: CoreError) => void;
  dismiss: (id: number) => void;
}

let nextId = 1;

export const useErrorStore = create<ErrorState>((set) => ({
  items: [],
  push: (error) => set((s) => ({ items: [...s.items, { ...error, id: nextId++ }].slice(-5) })),
  dismiss: (id) => set((s) => ({ items: s.items.filter((i) => i.id !== id) })),
}));
