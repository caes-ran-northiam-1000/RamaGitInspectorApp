export interface MigrationDecisions {
  account?: string;
  owner?: string;
  repoName?: string;
  visibility?: "private" | "public";
  strategy?: string;
  backupPrevious?: boolean;
  refs?: number;
}

/** Sidebar of decisions made so far, so the consequences are visible before the final step. */
export function MigrationSummary({ decisions }: { decisions: MigrationDecisions }) {
  const rows: [string, string | undefined][] = [
    ["Signed in as", decisions.account],
    ["Owner", decisions.owner],
    ["Repository", decisions.repoName && decisions.owner ? `${decisions.owner}/${decisions.repoName}` : decisions.repoName],
    ["Visibility", decisions.visibility],
    ["Remote strategy", decisions.strategy],
    ["Backup previous URL", decisions.backupPrevious === undefined ? undefined : decisions.backupPrevious ? "yes" : "no"],
    ["Refs to push", decisions.refs === undefined ? undefined : String(decisions.refs)],
  ];
  return (
    <aside aria-label="Migration summary" style={{ borderLeft: "1px solid var(--border)", paddingLeft: 12 }}>
      <h3 className="section-title">Decisions so far</h3>
      <dl style={{ margin: 0, display: "grid", gap: 6 }}>
        {rows.map(([label, value]) => (
          <div key={label}>
            <dt className="muted" style={{ fontSize: 12 }}>{label}</dt>
            <dd style={{ margin: 0 }}>{value ?? "—"}</dd>
          </div>
        ))}
      </dl>
    </aside>
  );
}
