import { useEffect, useRef, useState } from "react";
import { useLayoutStore } from "../stores/layoutStore";

export function usePanelResize(target: "sidebar" | "inspector" | "syncPanel") {
  const [isResizing, setIsResizing] = useState(false);
  const startX = useRef(0);
  const startWidth = useRef(0);
  const setWidth = target === "sidebar"
    ? useLayoutStore((s) => s.setSidebarWidth)
    : target === "inspector"
    ? useLayoutStore((s) => s.setInspectorWidth)
    : useLayoutStore((s) => s.setSyncPanelWidth);
  const currentWidth = target === "sidebar"
    ? useLayoutStore((s) => s.sidebarWidth)
    : target === "inspector"
    ? useLayoutStore((s) => s.inspectorWidth)
    : useLayoutStore((s) => s.syncPanelWidth);

  const handleMouseDown = (e: React.MouseEvent) => {
    e.preventDefault();
    setIsResizing(true);
    startX.current = e.clientX;
    startWidth.current = currentWidth;
  };

  useEffect(() => {
    if (!isResizing) return;

    const minPanel = Math.round(window.innerWidth * 0.3);
    const maxPanel = Math.round(window.innerWidth * 0.6);

    const handleMouseMove = (e: MouseEvent) => {
      const diff = target === "sidebar"
        ? e.clientX - startX.current
        : startX.current - e.clientX;
      const newWidth = Math.max(minPanel, Math.min(maxPanel, startWidth.current + diff));
      setWidth(newWidth);
    };

    const handleMouseUp = () => {
      setIsResizing(false);
    };

    document.addEventListener("mousemove", handleMouseMove);
    document.addEventListener("mouseup", handleMouseUp);

    return () => {
      document.removeEventListener("mousemove", handleMouseMove);
      document.removeEventListener("mouseup", handleMouseUp);
    };
  }, [isResizing, target, setWidth]);

  return { isResizing, handleMouseDown };
}
