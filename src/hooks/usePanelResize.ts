import { useCallback, useEffect, useRef, useState } from "react";
import { useLayoutStore } from "../stores/layoutStore";

export function usePanelResize(target: "sidebar" | "inspector" | "syncPanel") {
  const [isResizing, setIsResizing] = useState(false);
  const startX = useRef(0);
  const startWidth = useRef(0);
  // Read every store selector unconditionally; choose the active panel after hooks run.
  const sidebarWidth = useLayoutStore((state) => state.sidebarWidth);
  const inspectorWidth = useLayoutStore((state) => state.inspectorWidth);
  const syncPanelWidth = useLayoutStore((state) => state.syncPanelWidth);
  const setSidebarWidth = useLayoutStore((state) => state.setSidebarWidth);
  const setInspectorWidth = useLayoutStore((state) => state.setInspectorWidth);
  const setSyncPanelWidth = useLayoutStore((state) => state.setSyncPanelWidth);

  const currentWidth = target === "sidebar"
    ? sidebarWidth
    : target === "inspector"
      ? inspectorWidth
      : syncPanelWidth;

  const setWidth = useCallback((width: number) => {
    if (target === "sidebar") {
      setSidebarWidth(width);
    } else if (target === "inspector") {
      setInspectorWidth(width);
    } else {
      setSyncPanelWidth(width);
    }
  }, [target, setSidebarWidth, setInspectorWidth, setSyncPanelWidth]);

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
