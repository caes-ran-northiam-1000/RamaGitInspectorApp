import { useLayoutStore } from "../../stores/layoutStore";

type ResizeTarget = "sidebar" | "inspector";

export function ResizeHandle({ target }: { target: ResizeTarget }) {
  const sidebarWidth = useLayoutStore((state) => state.sidebarWidth);
  const inspectorWidth = useLayoutStore((state) => state.inspectorWidth);
  const setSidebarWidth = useLayoutStore((state) => state.setSidebarWidth);
  const setInspectorWidth = useLayoutStore((state) => state.setInspectorWidth);
  const value = target === "sidebar" ? sidebarWidth : inspectorWidth;

  const resize = (clientX: number) => {
    if (target === "sidebar") setSidebarWidth(clientX);
    else setInspectorWidth(window.innerWidth - clientX);
  };

  return (
    <div
      className={`resize-handle resize-${target}`}
      role="separator"
      aria-orientation="vertical"
      aria-label={target === "sidebar" ? "Resize repository sidebar" : "Resize repository inspector"}
      aria-valuemin={target === "sidebar" ? 180 : 220}
      aria-valuemax={target === "sidebar" ? 440 : 500}
      aria-valuenow={value}
      tabIndex={0}
      onPointerDown={(event) => {
        event.currentTarget.setPointerCapture(event.pointerId);
        resize(event.clientX);
      }}
      onPointerMove={(event) => {
        if (event.buttons === 1) resize(event.clientX);
      }}
      onPointerUp={(event) => event.currentTarget.releasePointerCapture(event.pointerId)}
      onDoubleClick={() => target === "sidebar" ? setSidebarWidth(260) : setInspectorWidth(300)}
      onKeyDown={(event) => {
        if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") return;
        event.preventDefault();
        const delta = event.key === "ArrowRight" ? 12 : -12;
        if (target === "sidebar") setSidebarWidth(sidebarWidth + delta);
        else setInspectorWidth(inspectorWidth - delta);
      }}
    />
  );
}
