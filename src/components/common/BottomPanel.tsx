import { useEffect, useId, useRef, type ReactNode } from "react";

interface BottomPanelProps {
  title: string;
  onClose: () => void;
  children: ReactNode;
}

/** Bottom popover panel that slides up from the bottom, occupying full width and 60% height. */
export function BottomPanel({ title, onClose, children }: BottomPanelProps) {
  const titleId = useId();
  const panelRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const previous = document.activeElement as HTMLElement | null;
    panelRef.current?.querySelector<HTMLElement>("input, textarea, button")?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("keydown", onKey);
      previous?.focus?.();
    };
  }, [onClose]);

  return (
    <div className="bottom-panel-backdrop" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div
        className="bottom-panel"
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        ref={panelRef}
      >
        <div className="bottom-panel-header">
          <h2 id={titleId}>{title}</h2>
          <button onClick={onClose} aria-label="Close" className="close-button">×</button>
        </div>
        <div className="bottom-panel-content">{children}</div>
      </div>
    </div>
  );
}
