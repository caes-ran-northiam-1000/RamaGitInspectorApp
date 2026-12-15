import { useEffect, useMemo, useState } from "react";
import { useSelectionStore } from "../../stores/selectionStore";
import { useDialogStore } from "../../stores/dialogStore";
import { useLog } from "../../hooks/useRepository";
import { useCommand } from "../../hooks/useCommand";
import { useDestructiveAction } from "../../hooks/useDestructiveAction";
import { rebaseInteractive } from "../../services/git-api/advanced";
import type { TodoAction, TodoStep } from "../../types/advanced";
import { Modal } from "../common/Modal";
import { EmptyState } from "../common/EmptyState";
import { t } from "../../i18n";

const ACTIONS: { value: TodoAction; label: string }[] = [
  { value: "pick", label: "Keep" },
  { value: "squash", label: "Squash into previous" },
  { value: "fixup", label: "Fixup (drop message)" },
  { value: "drop", label: "Drop" },
];

/**
 * Interactive rebase. Choose a base commit; the commits above it can be reordered,
 * squashed, fixed up or dropped. Nothing runs until the plan is confirmed, and HEAD
 * is backed up first.
 */
export function RebaseDialog() {
  const repo = useSelectionStore((s) => s.repoPath);
  const close = useDialogStore((s) => s.close);
  const run = useCommand();
  const confirm = useDestructiveAction();
  const log = useLog(repo, 60);
  const commits = useMemo(() => log.data ?? [], [log.data]);
  const bySha = useMemo(() => new Map(commits.map((c) => [c.sha, c])), [commits]);

  const [baseSha, setBaseSha] = useState<string | null>(null);
  const baseIndex = baseSha ? commits.findIndex((c) => c.sha === baseSha) : Math.min(commits.length - 1, 4);
  const effectiveBase = baseIndex >= 0 ? commits[baseIndex] : undefined;

  // Commits above the base, oldest first, which is the order a rebase replays them in.
  const editable = useMemo(() => (baseIndex > 0 ? commits.slice(0, baseIndex).reverse() : []), [commits, baseIndex]);
  const editableKey = editable.map((c) => c.sha).join(",");

  const [order, setOrder] = useState<string[]>([]);
  const [actions, setActions] = useState<Record<string, TodoAction>>({});
  useEffect(() => {
    setOrder(editable.map((c) => c.sha));
    setActions({});
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [editableKey]);

  const steps: TodoStep[] = order
    .map((sha) => bySha.get(sha))
    .filter((c): c is NonNullable<typeof c> => Boolean(c))
    .map((c) => ({ sha: c.sha, subject: c.subject, action: actions[c.sha] ?? "pick" }));

  const firstKept = steps.find((s) => s.action !== "drop");
  const problem =
    steps.length === 0
      ? "Choose a base that has commits above it."
      : firstKept && (firstKept.action === "squash" || firstKept.action === "fixup")
        ? "The first kept commit cannot be squashed or fixed up into an earlier one."
        : null;

  const move = (index: number, delta: number) => {
    const next = [...order];
    const target = index + delta;
    if (target < 0 || target >= next.length) return;
    [next[index], next[target]] = [next[target], next[index]];
    setOrder(next);
  };

  return (
    <Modal
      title={t("rebase.title")}
      onClose={close}
      footer={
        <>
          <button onClick={close}>Cancel</button>
          <button
            className="primary"
            disabled={Boolean(problem) || !effectiveBase}
            onClick={() =>
              confirm({
                title: "Rewrite these commits?",
                description:
                  "The commits above the base will be replayed in the order shown. HEAD is backed up first, so you can restore it from Recovery. Commits that were already pushed will need a force push afterwards.",
                confirmLabel: "Rewrite history",
                destructive: true,
                onConfirm: async () => {
                  await run(() => rebaseInteractive(repo!, effectiveBase!.sha, steps));
                  close();
                },
              })
            }
          >
            Review and rewrite…
          </button>
        </>
      }
    >
      {commits.length === 0 && <EmptyState>No commits to rebase.</EmptyState>}
      {commits.length > 0 && (
        <div className="form">
          <label>
            Base commit (commits above it are edited)
            <select
              aria-label="Base commit"
              value={effectiveBase?.sha ?? ""}
              onChange={(e) => setBaseSha(e.target.value)}
            >
              {commits.map((c, i) => (
                <option key={c.sha} value={c.sha}>
                  {c.short_sha} {c.subject} {i === 0 ? "(HEAD)" : ""}
                </option>
              ))}
            </select>
          </label>

          {problem && <p className="warn-text" role="alert">{problem}</p>}

          {steps.length === 0 && baseIndex === 0 && <EmptyState>HEAD is the base, so there is nothing to rewrite.</EmptyState>}

          <ol className="list" aria-label="Rebase plan, oldest first">
            {steps.map((step, index) => (
              <li key={step.sha} style={{ alignItems: "center" }}>
                <span className="mono muted" style={{ minWidth: 56 }}>{step.sha.slice(0, 7)}</span>
                <span className="grow" style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{step.subject}</span>
                <select
                  aria-label={`Action for ${step.subject}`}
                  value={step.action}
                  onChange={(e) => setActions({ ...actions, [step.sha]: e.target.value as TodoAction })}
                >
                  {ACTIONS.map((a) => (
                    <option key={a.value} value={a.value}>{a.label}</option>
                  ))}
                </select>
                <button className="link" aria-label={`Move ${step.subject} up`} disabled={index === 0} onClick={() => move(index, -1)}>▲</button>
                <button className="link" aria-label={`Move ${step.subject} down`} disabled={index === steps.length - 1} onClick={() => move(index, 1)}>▼</button>
              </li>
            ))}
          </ol>
        </div>
      )}
    </Modal>
  );
}
