import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useDialogStore } from "../../../stores/dialogStore";
import { useSelectionStore } from "../../../stores/selectionStore";
import { useLayoutStore } from "../../../stores/layoutStore";
import { useCommand } from "../../../hooks/useCommand";
import { useOperation } from "../../../hooks/useOperation";
import * as gh from "../../../services/git-api/github";
import { listBranches, listTags } from "../../../services/git-api/refs";
import { Modal } from "../../../components/common/Modal";
import { EmptyState } from "../../../components/common/EmptyState";
import { validateName } from "./validation";
import { MigrationSummary, type MigrationDecisions } from "./MigrationSummary";
import type { MigrationPlan, RemoteStrategy, VerifyReport } from "../../../types/github";

type Step = "account" | "owner" | "repository" | "strategy" | "plan" | "done";
const STEPS: { id: Step; label: string }[] = [
  { id: "account", label: "Account" },
  { id: "owner", label: "Owner" },
  { id: "repository", label: "Repository" },
  { id: "strategy", label: "Remote" },
  { id: "plan", label: "Plan & push" },
  { id: "done", label: "Verify" },
];

/**
 * Guided migration: sign in, choose owner, create an EMPTY repository, choose the remote
 * strategy, review a read-only plan, then push and verify. Divergent destinations are blocked.
 */
export function MigrationWizard() {
  const close = useDialogStore((s) => s.close);
  const repo = useSelectionStore((s) => s.repoPath);
  const setMode = useLayoutStore((s) => s.setMode);
  const run = useCommand();
  const operation = useOperation();
  const queryClient = useQueryClient();

  const [step, setStep] = useState<Step>("account");
  const [owner, setOwner] = useState<{ login: string; isOrg: boolean } | null>(null);
  const [repoName, setRepoName] = useState("");
  const [isPrivate, setIsPrivate] = useState(true);
  const [description, setDescription] = useState("");
  const [created, setCreated] = useState<string | null>(null);
  const [strategyKind, setStrategyKind] = useState<"replace_origin" | "rename_origin" | "add_named">("rename_origin");
  const [backupName, setBackupName] = useState("old-origin");
  const [backupPrevious, setBackupPrevious] = useState(true);
  const [useSsh, setUseSsh] = useState(false);
  const [includeTags, setIncludeTags] = useState(true);
  const [plan, setPlan] = useState<MigrationPlan | null>(null);
  const [result, setResult] = useState<{ remote: string; pushed: number; verify: VerifyReport } | null>(null);

  const account = useQuery({ queryKey: ["github", "oauth", "account"], queryFn: gh.githubCheckAuth, retry: false });
  const branches = useQuery({ queryKey: ["repo", repo ?? "", "branches"], queryFn: () => listBranches(repo!), enabled: Boolean(repo) });
  const tags = useQuery({ queryKey: ["repo", repo ?? "", "tags"], queryFn: () => listTags(repo!), enabled: Boolean(repo) });

  if (!repo) {
    return <Modal title="Connect to GitHub" onClose={close} footer={<button onClick={close}>Close</button>}><EmptyState>Open a local repository first.</EmptyState></Modal>;
  }

  const strategy: RemoteStrategy =
    strategyKind === "rename_origin"
      ? { kind: "rename_origin", backup_name: backupName.trim() }
      : strategyKind === "add_named"
        ? { kind: "add_named", name: backupName.trim() }
        : { kind: "replace_origin" };

  const decisions: MigrationDecisions = {
    account: account.data?.login,
    owner: owner?.login,
    repoName: created ? repoName : undefined,
    visibility: created ? (isPrivate ? "private" : "public") : undefined,
    strategy: step !== "account" && step !== "owner" && step !== "repository" ? strategyKind : undefined,
    backupPrevious: strategyKind === "replace_origin" ? undefined : backupPrevious,
    refs: plan?.refs.length,
  };

  const target = owner && created ? { owner: owner.login, repo_name: repoName.trim(), use_ssh: useSsh } : null;
  const refsForPush = [
    ...(branches.data?.filter((b) => !b.is_remote).map((b) => b.full_name) ?? []),
    ...(includeTags ? tags.data?.map((t) => `refs/tags/${t.name}`) ?? [] : []),
  ];

  return (
    <Modal title="Connect or migrate to GitHub" onClose={close} footer={<button onClick={close}>Close</button>}>
      <nav className="steps" aria-label="Migration steps">
        {STEPS.map((s, i) => (
          <span key={s.id} className={s.id === step ? "current" : STEPS.findIndex((x) => x.id === step) > i ? "done" : undefined}>
            {i + 1}. {s.label}
          </span>
        ))}
      </nav>
      <div style={{ display: "grid", gridTemplateColumns: "1fr 200px", gap: 16 }}>
        <div className="form">
          {step === "account" && (
            <>
              {account.isLoading ? (
                <EmptyState>Checking the saved GitHub Keychain session…</EmptyState>
              ) : account.isError ? (
                <>
                  <p role="alert">The GitHub session could not be checked.</p>
                  <button onClick={() => void account.refetch()}>Retry</button>
                </>
              ) : account.data ? (
                <>
                  <p>Signed in as <strong>{account.data.login}</strong> using the OAuth session stored in macOS Keychain.</p>
                  <div className="actions" style={{ justifyContent: "flex-start" }}>
                    <button className="primary" onClick={() => setStep("owner")}>Continue</button>
                  </div>
                </>
              ) : (
                <>
                  <p>Connect your GitHub account before migrating. The access token is managed by the Rust backend and stored in macOS Keychain.</p>
                  <p className="muted">Open the GitHub workspace, complete Device Flow, then reopen this migration wizard.</p>
                  <div className="actions" style={{ justifyContent: "flex-start" }}>
                    <button className="primary" onClick={() => { close(); setMode("github"); }}>Open GitHub workspace</button>
                  </div>
                </>
              )}
            </>
          )}

          {step === "owner" && (
            <>
              <p>Create the repository under your authenticated personal account:</p>
              {account.data && (
                <div style={{ display: "grid", gap: 6 }}>
                  <label style={{ display: "flex", gap: 8, alignItems: "center" }}>
                    <input
                      type="radio"
                      name="owner"
                      checked={owner?.login === account.data.login}
                      onChange={() => setOwner({ login: account.data!.login, isOrg: false })}
                    />
                    {account.data.login} <span className="muted">personal account</span>
                  </label>
                </div>
              )}
              <p className="muted">Organization repository creation is not included in this migration flow; your GitHub account's organization permissions remain unchanged.</p>
              <div className="actions" style={{ justifyContent: "flex-start" }}>
                <button className="primary" disabled={!owner} onClick={() => setStep("repository")}>Continue</button>
              </div>
            </>
          )}

          {step === "repository" && (
            <>
              <label>Repository name
                <input aria-label="Repository name" value={repoName} onChange={(e) => setRepoName(e.target.value)} />
              </label>
              {validateName(repoName) && <p className="muted">{validateName(repoName)}</p>}
              <label>Description (optional)
                <input aria-label="Description" value={description} onChange={(e) => setDescription(e.target.value)} />
              </label>
              <label style={{ display: "flex", gap: 6, alignItems: "center" }}>
                <input type="checkbox" checked={isPrivate} onChange={(e) => setIsPrivate(e.target.checked)} /> Private repository
              </label>
              <p className="muted" style={{ margin: 0 }}>
                The repository is created <strong>empty</strong>: no README, .gitignore or license. This keeps your history unchanged.
              </p>
              <div className="actions" style={{ justifyContent: "flex-start" }}>
                <button
                  className="primary"
                  disabled={!owner || Boolean(validateName(repoName)) || Boolean(created)}
                  onClick={async () => {
                    const repoCreated = await run(() => gh.githubCreateRepo(repoName.trim(), description.trim(), isPrivate));
                    if (repoCreated) {
                      setCreated(repoCreated.full_name);
                      void queryClient.invalidateQueries({ queryKey: ["github", "oauth"] });
                    }
                  }}
                >
                  {created ? `Created ${created}` : "Create empty repository"}
                </button>
                <button disabled={!created} onClick={() => setStep("strategy")}>Continue</button>
              </div>
            </>
          )}

          {step === "strategy" && (
            <>
              <fieldset style={{ border: "none", padding: 0, display: "grid", gap: 6 }}>
                <legend className="muted">How should the local remote be configured?</legend>
                <label style={{ display: "flex", gap: 6 }}><input type="radio" name="strategy" checked={strategyKind === "rename_origin"} onChange={() => setStrategyKind("rename_origin")} /> Rename current origin to a backup, then add GitHub as origin (recommended)</label>
                <label style={{ display: "flex", gap: 6 }}><input type="radio" name="strategy" checked={strategyKind === "replace_origin"} onChange={() => setStrategyKind("replace_origin")} /> Replace origin's URL with GitHub</label>
                <label style={{ display: "flex", gap: 6 }}><input type="radio" name="strategy" checked={strategyKind === "add_named"} onChange={() => setStrategyKind("add_named")} /> Keep origin and add GitHub under another name</label>
              </fieldset>
              {strategyKind !== "replace_origin" && (
                <label>{strategyKind === "rename_origin" ? "Backup name for the old origin" : "Remote name for GitHub"}
                  <input aria-label="Remote name" value={backupName} onChange={(e) => setBackupName(e.target.value)} />
                </label>
              )}
              <label style={{ display: "flex", gap: 6 }}>
                <input type="checkbox" checked={backupPrevious} onChange={(e) => setBackupPrevious(e.target.checked)} /> Keep a note of the previous URL in local config (credentials removed)
              </label>
              <label style={{ display: "flex", gap: 6 }}>
                <input type="checkbox" checked={useSsh} onChange={(e) => setUseSsh(e.target.checked)} /> Use SSH (git@github.com) instead of HTTPS
              </label>
              <label style={{ display: "flex", gap: 6 }}>
                <input type="checkbox" checked={includeTags} onChange={(e) => setIncludeTags(e.target.checked)} /> Include tags
              </label>
              <div className="actions" style={{ justifyContent: "flex-start" }}>
                <button className="primary" onClick={async () => {
                  const target2 = { owner: owner!.login, repo_name: repoName.trim(), use_ssh: useSsh };
                  const planned = await run(() => gh.migrationPlan(repo, target2, strategy, refsForPush));
                  if (planned) { setPlan(planned); setStep("plan"); }
                }} disabled={strategyKind !== "replace_origin" && !backupName.trim()}>Review plan</button>
              </div>
            </>
          )}

          {step === "plan" && plan && (
            <>
              <p className="muted" style={{ margin: 0 }}>Read-only plan. Nothing has been pushed yet.</p>
              <p className="mono" style={{ margin: 0 }}>{plan.target_url}</p>
              {plan.blockers.map((b: string) => (
                <div key={b} className="error-card" style={{ position: "static" }}><h4>Blocked</h4><p style={{ margin: 0 }}>{b}</p></div>
              ))}
              <ul className="list mono" style={{ fontSize: 12 }}>
                {plan.refs.map((r) => (
                  <li key={r.name}>
                    <span className="grow">{r.name}</span>
                    <span className="badge">{r.action.action === "skip" ? `skip: ${r.action.reason}` : r.action.action.replace("_", " ")}</span>
                  </li>
                ))}
              </ul>
              <div className="actions" style={{ justifyContent: "flex-start" }}>
                <button className="primary" disabled={plan.blockers.length > 0 || !target} onClick={async () => {
                  let outcome: typeof result = null;
                  const ok = await operation("Migrate to GitHub", async (opId) => {
                    outcome = await gh.migrate(repo, { target: target!, strategy, backup_previous: backupPrevious, refs: refsForPush, op_id: opId });
                  });
                  if (ok && outcome) { setResult(outcome); setStep("done"); }
                }}>Push to GitHub</button>
              </div>
            </>
          )}

          {step === "done" && result && (
            <>
              {result.verify.ok ? (
                <p>Pushed {result.pushed} ref(s) to <strong>{result.remote}</strong>. Verification passed: every ref matches locally.</p>
              ) : (
                <div className="error-card" style={{ position: "static" }}>
                  <h4>Verification found differences</h4>
                  <ul>{result.verify.mismatches.map((m) => <li key={m}>{m}</li>)}</ul>
                </div>
              )}
            </>
          )}
        </div>
        <MigrationSummary decisions={decisions} />
      </div>
    </Modal>
  );
}
