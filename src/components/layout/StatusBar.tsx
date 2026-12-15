import { useOperationStore } from "../../stores/operationStore";

/** Shows running and recent network operations as simple text updates. */
export function StatusBar() {
  const operations = useOperationStore((s) => s.operations);
  const list = Object.values(operations);
  const running = list.filter((o) => o.status === "running");
  const recent = list.filter((o) => o.status !== "running").slice(-1);

  const getStatusText = () => {
    if (running.length === 0 && recent.length === 0) return "Ready";
    if (running.length > 0) {
      const op = running[0];
      return op.lines.length > 0 ? op.lines[op.lines.length - 1] : op.label;
    }
    if (recent.length > 0) {
      const op = recent[0];
      return `${op.label} - ${op.status}`;
    }
    return "Ready";
  };

  return (
    <footer className="status-bar" aria-live="polite">
      <span className="status-value">{getStatusText()}</span>
    </footer>
  );
}
