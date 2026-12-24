
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { repoKey } from "../../hooks/useRepository";
import { useCommand } from "../../hooks/useCommand";
import { useDestructiveAction } from "../../hooks/useDestructiveAction";
import { commitLog } from "../../services/git-api/history";
import * as advanced from "../../services/git-api/advanced";
import { EmptyState } from "../common/EmptyState";

export function BisectPanel({ repo }: { repo: string }) {
  const command = useCommand();
  const confirm = useDestructiveAction();
  const client = useQueryClient();
  const [bad, setBad] = useState("");
  const [good, setGood] = useState("");
  const state = useQuery({ queryKey: repoKey(repo, "bisect"), queryFn: () => advanced.bisectStatus(repo), refetchInterval: 5000 });
  const commits = useQuery({
    queryKey: repoKey(repo, "bisect-candidates"),
    queryFn: () => commitLog({ repo, limit: 250, skip: 0, signatures: false, grep: null, author: null, path: null, pickaxe: null, since: null, until: null }),
  });
  const refresh = async () => {
    await Promise.all([
      client.invalidateQueries({ queryKey: [repo] }),
      client.invalidateQueries({ queryKey: repoKey(repo, "bisect") }),
    ]);
  };
  const start = async () => {
    if (!good || !bad || good === bad) return;
    const result = await command(async () => {
      await advanced.bisectStart(repo, bad, good);
      return true;
    });
    if (result) await refresh();
  };
  const mark = async (value: "good" | "bad" | "skip") => {
    const result = await command(async () => {
      await advanced.bisectMark(repo, value);
      return true;
    });
    if (result) await refresh();
  };
  const reset = () => confirm({
    title: "Reset the bisect investigation?",
    description: "Git will leave bisect mode and return to the original branch or revision. The investigation log remains available in the repository's Git metadata until it is reset.",
    confirmLabel: "Reset bisect",
    onConfirm: async () => { await command(() => advanced.bisectReset(repo)); await refresh(); },
  });
  const rows = commits.data ?? [];
  const active = state.data?.active;

  return (
    <div className="history-panel panel bisect-panel">
      <div className="history-panel-header">
        <div><h2>Regression Bisect</h2><p className="muted">Use Git's binary-search investigation to identify the first bad commit.</p></div>
        <button onClick={() => void state.refetch()}>Refresh status</button>
      </div>
      {state.isError && <p className="github-inline-error" role="alert">Could not read the bisect state. Check the repository and Git version.</p>}
      {active ? (
        <>
          <div className="management-info-grid">
            <div><span className="muted">Status</span><strong>Investigation active</strong></div>
            <div><span className="muted">Current candidate</span><strong className="mono">{state.data?.current_commit?.slice(0, 12) ?? "Unknown"}</strong></div>
            <div><span className="muted">Initial bad anchor</span><strong className="mono">{state.data?.bad_commit_anchor?.slice(0, 12) ?? "Pending"}</strong></div>
          </div>
          <div className="management-card">
            <h4>Test this revision</h4>
            <p className="muted">Run your test or reproduce the regression against the checked-out candidate, then record the result.</p>
            <div className="form-row">
              <button className="primary" onClick={() => void mark("good")}>Mark good</button>
              <button className="danger" onClick={() => void mark("bad")}>Mark bad</button>
              <button onClick={() => void mark("skip")}>Skip revision</button>
              <button onClick={reset}>Reset investigation</button>
            </div>
          </div>
          {state.data?.log && <div className="management-card"><h4>Bisect log</h4><pre className="bisect-log">{state.data.log}</pre></div>}
        </>
      ) : (
        <div className="management-card">
          <h4>Start a regression investigation</h4>
          <p className="muted">Choose a known bad commit and an earlier known good commit. Git checks out each candidate as you mark it.</p>
          {commits.isLoading && <p className="muted">Loading commit history…</p>}
          {rows.length < 2 ? <EmptyState>At least two commits are required to start a bisect.</EmptyState> : (
            <>
              <label className="form-field"><span>Known bad commit</span><select value={bad} onChange={(e) => setBad(e.target.value)}><option value="">Choose bad revision…</option>{rows.map((item) => <option value={item.sha} key={item.sha}>{item.sha.slice(0, 8)} · {item.subject}</option>)}</select></label>
              <label className="form-field"><span>Known good commit</span><select value={good} onChange={(e) => setGood(e.target.value)}><option value="">Choose good revision…</option>{rows.map((item) => <option value={item.sha} key={item.sha}>{item.sha.slice(0, 8)} · {item.subject}</option>)}</select></label>
              <button className="primary" disabled={!bad || !good || bad === good} onClick={() => void start()}>Start bisect</button>
            </>
          )}
        </div>
      )}
      <p className="muted small">Bisect uses native Git metadata. The current worktree may be checked out at intermediate commits until you reset the investigation.</p>
    </div>
  );
}
