import { useQuery, useQueryClient } from "@tanstack/react-query";
import { recentRepositories, removeRecent, setRecentPinned } from "../../services/git-api/repository";
import { pickFolder, activateRepository } from "../../services/repoActions";
import { useCommand } from "../../hooks/useCommand";
import { useDialogStore } from "../../stores/dialogStore";
import { EmptyState } from "../common/EmptyState";
import { baseName } from "../../utils/format";
import { t } from "../../i18n";

/** Shown when no repository is open. Everything here works without GitHub. */
export function Welcome() {
  const run = useCommand();
  const show = useDialogStore((s) => s.show);
  const queryClient = useQueryClient();
  const recent = useQuery({ queryKey: ["recent"], queryFn: recentRepositories });

  const openPath = (path: string) => void run(() => activateRepository(path));
  const refresh = () => void queryClient.invalidateQueries({ queryKey: ["recent"] });

  return (
    <div className="welcome">
      <div className="card">
        <h1 style={{ margin: 0, fontSize: 22 }}>{t("app.name")}</h1>
        <p className="muted" style={{ margin: 0 }}>{t("welcome.intro")}</p>
        <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
          <button className="primary" onClick={async () => {
            const path = await pickFolder("Open a Git repository");
            if (path) openPath(path);
          }}>Open repository…</button>
          <button onClick={() => show("init")}>New repository…</button>
          <button onClick={() => show("clone")}>Clone…</button>
        </div>
        <section aria-label="About GitHub" className="muted" style={{ fontSize: 13 }}>
          <p style={{ margin: 0 }}>{t("welcome.github")}</p>
          <p style={{ margin: "4px 0 0" }}>{t("welcome.emptyRepo")}</p>
        </section>

        <section aria-label="Recent repositories">
          <h2 className="section-title">Recent</h2>
          {recent.data?.length === 0 && <EmptyState>No recent repositories yet.</EmptyState>}
          <ul className="list">
            {recent.data?.map((item) => (
              <li key={item.path} title={item.path}>
                <button className="link grow" style={{ textAlign: "left" }} onClick={() => openPath(item.path)}>
                  {item.pinned ? "📌 " : ""}{item.name || baseName(item.path)}
                </button>
                <span className="muted mono" style={{ fontSize: 12 }}>{baseName(item.path)}</span>
                <button className="link" onClick={() => void run(() => setRecentPinned(item.path, !item.pinned)).then(refresh)}>
                  {item.pinned ? "Unpin" : "Pin"}
                </button>
                <button className="link danger" onClick={() => void run(() => removeRecent(item.path)).then(refresh)}>Remove</button>
              </li>
            ))}
          </ul>
        </section>
      </div>
    </div>
  );
}
