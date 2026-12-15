import { useEffect, useMemo } from "react";
import { ContextBar } from "../components/layout/ContextBar";
import { Sidebar } from "../components/layout/Sidebar";
import { ModeSwitcher } from "../components/layout/ModeSwitcher";
import { InspectorDrawer } from "../components/layout/InspectorDrawer";
import { WorkingPanel } from "../components/panels/WorkingPanel";
import { HistoryPanel } from "../components/panels/HistoryPanel";
import { Welcome } from "../components/panels/Welcome";
import { ErrorList } from "../components/common/ErrorList";
import { GitCheckBanner } from "../components/common/GitCheckBanner";
import { CommandPalette } from "../components/command-palette/CommandPalette";
import { buildCommands } from "../components/command-palette/CommandRegistry";
import { CloneDialog } from "../components/dialogs/CloneDialog";
import { ConfirmDialog } from "../components/dialogs/ConfirmDialog";
import { InitRepoDialog } from "../components/dialogs/InitRepoDialog";
import { JournalDialog } from "../components/dialogs/JournalDialog";
import { RecoveryDialog } from "../components/dialogs/RecoveryDialog";
import { ConflictAssistant } from "../components/dialogs/ConflictAssistant";
import { RebaseDialog } from "../components/dialogs/RebaseDialog";
import { ForcePushDialog } from "../components/dialogs/ForcePushDialog";
import { ShortcutsDialog } from "../components/dialogs/ShortcutsDialog";
import { SettingsDialog } from "../components/dialogs/SettingsDialog";
import { MigrationWizard } from "../features/github/migration/MigrationWizard";
import { useDialogStore } from "../stores/dialogStore";
import { useLayoutStore } from "../stores/layoutStore";
import { useSelectionStore } from "../stores/selectionStore";
import { useShortcut } from "../hooks/useShortcut";
import { useRepoWatcher } from "../hooks/useRepoWatcher";
import { useCommand } from "../hooks/useCommand";
import { useOperation } from "../hooks/useOperation";
import { pickFolder, activateRepository } from "../services/repoActions";
import { fetchRemote, pullBranch, pushBranch } from "../services/git-api/sync";
import { watchRepository, unwatchRepository } from "../services/git-api/advanced";

/** Root layout: banner, context bar, optional sidebar and inspector, mode pane, dialog router. */
export default function App() {
  useRepoWatcher();

  const repo = useSelectionStore((s) => s.repoPath);
  const mode = useLayoutStore((s) => s.mode);
  const sidebarOpen = useLayoutStore((s) => s.sidebarOpen);
  const inspectorOpen = useLayoutStore((s) => s.inspectorOpen);
  const dialog = useDialogStore((s) => s.open);
  const show = useDialogStore((s) => s.show);
  const close = useDialogStore((s) => s.close);
  const run = useCommand();
  const operation = useOperation();
  const setMode = useLayoutStore((s) => s.setMode);
  const toggleInspector = useLayoutStore((s) => s.toggleInspector);
  const toggleSidebar = useLayoutStore((s) => s.toggleSidebar);

  // Live refresh: the Rust watcher emits repo-changed on external edits, so we watch while a repo is open.
  useEffect(() => {
    if (!repo) return;
    void watchRepository(repo).catch(() => undefined);
    return () => {
      void unwatchRepository(repo).catch(() => undefined);
    };
  }, [repo]);

  const openFolder = async () => {
    const path = await pickFolder("Open a Git repository");
    if (path) await run(() => activateRepository(path));
  };

  const commands = useMemo(
    () =>
      buildCommands({
        openRepository: openFolder,
        newRepository: () => show("init"),
        clone: () => show("clone"),
        fetch: () => { if (repo) void operation("Fetch", (opId) => fetchRemote(repo, null, false, opId)); },
        pull: () => { if (repo) void operation("Pull", (opId) => pullBranch(repo, "fast_forward_only", opId)); },
        push: () => { if (repo) void operation("Push", (opId) => pushBranch(repo, "origin", null, false, opId)); },
        workingMode: () => setMode("working"),
        historyMode: () => setMode("history"),
        toggleInspector,
        toggleSidebar,
        migrate: () => show("migration"),
        recovery: () => show("recovery"),
        journal: () => show("journal"),
        settings: () => show("settings"),
        shortcuts: () => show("shortcuts"),
      }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [repo, operation],
  );

  useShortcut("mod+o", () => void openFolder(), true);
  useShortcut("mod+k", () => show("palette"), true);
  useShortcut("mod+/", () => show("shortcuts"), true);
  useShortcut("mod+,", () => show("settings"), true);
  useShortcut("mod+1", () => setMode("working"));
  useShortcut("mod+2", () => setMode("history"));
  useShortcut("mod+i", () => toggleInspector());
  useShortcut("mod+b", () => toggleSidebar());

  const layoutClass = [!sidebarOpen && "no-sidebar", !inspectorOpen && "no-inspector"].filter(Boolean).join(" ");

  return (
    <div className="app">
      <a href="#main" className="skip-link">Skip to content</a>
      <GitCheckBanner />
      <ContextBar />
      <div className={`body ${layoutClass}`}>
        {sidebarOpen && <Sidebar />}
        <main id="main" className="main" aria-label="Repository">
          {repo ? (
            <>
              <ModeSwitcher />
              {mode === "working" ? <WorkingPanel /> : <HistoryPanel />}
            </>
          ) : (
            <Welcome />
          )}
        </main>
        {inspectorOpen && <InspectorDrawer />}
      </div>
      <ErrorList />

      {dialog === "palette" && <CommandPalette commands={commands} hasRepo={Boolean(repo)} onClose={close} />}
      {dialog === "clone" && <CloneDialog />}
      {dialog === "init" && <InitRepoDialog />}
      {dialog === "migration" && <MigrationWizard />}
      {dialog === "journal" && <JournalDialog />}
      {dialog === "recovery" && <RecoveryDialog />}
      {dialog === "conflicts" && <ConflictAssistant />}
      {dialog === "rebase" && <RebaseDialog />}
      {dialog === "force-push" && <ForcePushDialog />}
      {dialog === "shortcuts" && <ShortcutsDialog />}
      {dialog === "settings" && <SettingsDialog />}
      {dialog === "confirm" && <ConfirmDialog />}
    </div>
  );
}
