import { create } from "zustand";
import { useEffect } from "react";

export type ToastType = "success" | "error" | "warning" | "progress";

export interface Toast {
  id: string;
  type: ToastType;
  message: string;
  duration?: number;
  action?: { label: string; onClick: () => void };
  progress?: { current: number; total: number; label?: string };
  cancelable?: boolean;
  onCancel?: () => void;
}

interface ToastState {
  toasts: Toast[];
  addToast: (toast: Omit<Toast, "id">) => string;
  removeToast: (id: string) => void;
  clearToasts: () => void;
}

export const useToastStore = create<ToastState>((set) => ({
  toasts: [],
  addToast: (toast) => {
    const id = `toast-${Date.now()}-${Math.random().toString(36).slice(2)}`;
    const newToast: Toast = { ...toast, id };
    set((state) => ({ toasts: [...state.toasts, newToast] }));

    if (toast.type !== "error" && toast.type !== "progress" && (toast.duration ?? 3000) > 0) {
      setTimeout(() => {
        set((state) => ({ toasts: state.toasts.filter((t) => t.id !== id) }));
      }, toast.duration ?? 3000);
    }

    return id;
  },
  removeToast: (id) => set((state) => ({ toasts: state.toasts.filter((t) => t.id !== id) })),
  clearToasts: () => set({ toasts: [] }),
}));

export function ToastContainer() {
  const toasts = useToastStore((state) => state.toasts);
  const removeToast = useToastStore((state) => state.removeToast);

  return (
    <div className="toast-container" role="alert" aria-live="polite">
      {toasts.map((toast) => (
        <div key={toast.id} className={`toast toast-${toast.type}`}>
          <div className="toast-content">
            {toast.type === "success" && <span className="toast-icon">✓</span>}
            {toast.type === "error" && <span className="toast-icon">✕</span>}
            {toast.type === "warning" && <span className="toast-icon">⚠</span>}
            {toast.type === "progress" && <span className="toast-icon">⟳</span>}
            <span className="toast-message">{toast.message}</span>
            {toast.progress && (
              <div className="toast-progress">
                <span className="toast-progress-label">
                  {toast.progress.label || `${toast.progress.current}/${toast.progress.total}`}
                </span>
                <div className="toast-progress-bar">
                  <div
                    className="toast-progress-fill"
                    style={{ width: `${(toast.progress.current / toast.progress.total) * 100}%` }}
                  />
                </div>
              </div>
            )}
          </div>
          <div className="toast-actions">
            {toast.action && (
              <button className="toast-action" onClick={toast.action.onClick}>
                {toast.action.label}
              </button>
            )}
            {toast.cancelable && toast.onCancel && (
              <button className="toast-cancel" onClick={() => { toast.onCancel?.(); removeToast(toast.id); }}>
                Cancel
              </button>
            )}
            <button className="toast-close" onClick={() => removeToast(toast.id)} aria-label="Close toast">
              ✕
            </button>
          </div>
        </div>
      ))}
    </div>
  );
}

export function useToast() {
  const addToast = useToastStore((state) => state.addToast);
  const removeToast = useToastStore((state) => state.removeToast);

  return {
    success: (message: string, duration?: number) => addToast({ type: "success", message, duration }),
    error: (message: string, action?: { label: string; onClick: () => void }) =>
      addToast({ type: "error", message, duration: 0, action }),
    warning: (message: string, duration?: number) => addToast({ type: "warning", message, duration }),
    progress: (message: string, progress: { current: number; total: number; label?: string }, onCancel?: () => void) =>
      addToast({ type: "progress", message, progress, cancelable: true, onCancel, duration: 0 }),
    dismiss: (id: string) => removeToast(id),
  };
}
