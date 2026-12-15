import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useErrorStore } from "../../stores/errorStore";
import { useSelectionStore } from "../../stores/selectionStore";
import { journalRecent } from "../../services/git-api/repository";
import { gitEnvironment } from "../../services/git-api/advanced";
import { buildDiagnostics, suggestionsFor } from "../../utils/errorCopy";
import { APP_VERSION } from "../../app/version";
import { t } from "../../i18n";

/** Shows backend failures in plain language. Raw Git output appears only under "Details". */
export function ErrorList() {
  const items = useErrorStore((s) => s.items);
  const dismiss = useErrorStore((s) => s.dismiss);
  const repo = useSelectionStore((s) => s.repoPath);
  const [copied, setCopied] = useState<number | null>(null);
  const git = useQuery({ queryKey: ["git-environment"], queryFn: gitEnvironment, staleTime: Infinity, retry: false });
  if (items.length === 0) return null;

  const copyDiagnostics = async (itemId: number) => {
    const item = items.find((i) => i.id === itemId);
    let journal: Awaited<ReturnType<typeof journalRecent>> = [];
    try {
      journal = await journalRecent(50);
    } catch {
      // The journal is optional; the report still works without it.
    }
    const text = buildDiagnostics({
      appVersion: APP_VERSION,
      platform: typeof navigator !== "undefined" ? navigator.platform : "unknown",
      gitVersion: git.data?.version ?? null,
      error: item,
      journal,
    });
    try {
      await navigator.clipboard.writeText(text);
      setCopied(itemId);
    } catch {
      setCopied(null);
    }
    void repo;
  };

  return (
    <div className="error-list" role="alert" aria-live="assertive">
      {items.map((item) => {
        const actions = suggestionsFor(item);
        return (
          <section className="error-card" key={item.id}>
            <h4>{item.message}</h4>
            {actions.length > 0 && (
              <>
                <p className="muted" style={{ margin: "4px 0 0" }}>What to try:</p>
                <ul>
                  {actions.map((action) => (
                    <li key={action}>{action}</li>
                  ))}
                </ul>
              </>
            )}
            {item.details && (
              <details>
                <summary className="muted">Details</summary>
                <pre className="mono" style={{ whiteSpace: "pre-wrap" }}>{item.details}</pre>
              </details>
            )}
            <div style={{ display: "flex", justifyContent: "flex-end", gap: 6, marginTop: 6 }}>
              <button onClick={() => void copyDiagnostics(item.id)}>
                {copied === item.id ? t("action.copied") : t("action.copyDiagnostics")}
              </button>
              <button onClick={() => dismiss(item.id)}>Dismiss</button>
            </div>
          </section>
        );
      })}
    </div>
  );
}
