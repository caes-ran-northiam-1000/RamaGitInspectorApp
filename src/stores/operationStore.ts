import { create } from "zustand";
import type { Operation, OperationStatus } from "../types/operations";

const MAX_LINES = 200;

interface OperationState {
  operations: Record<string, Operation>;
  start: (id: string, label: string) => void;
  appendLine: (id: string, line: string) => void;
  finish: (id: string, status: OperationStatus) => void;
  clearFinished: () => void;
}

export const useOperationStore = create<OperationState>((set) => ({
  operations: {},
  start: (id, label) =>
    set((s) => ({
      operations: { ...s.operations, [id]: { id, label, status: "running", lines: [] } },
    })),
  appendLine: (id, line) =>
    set((s) => {
      const op = s.operations[id];
      if (!op) return s;
      const lines = [...op.lines, line].slice(-MAX_LINES);
      return { operations: { ...s.operations, [id]: { ...op, lines } } };
    }),
  finish: (id, status) =>
    set((s) => {
      const op = s.operations[id];
      if (!op) return s;
      return { operations: { ...s.operations, [id]: { ...op, status } } };
    }),
  clearFinished: () =>
    set((s) => ({
      operations: Object.fromEntries(Object.entries(s.operations).filter(([, op]) => op.status === "running")),
    })),
}));
