import { useEffect, useMemo, lazy, Suspense, useState, useCallback, type CSSProperties } from "react";
import { ContextBar } from "../components/layout/ContextBar";
import { InspectorDrawer } from "../components/layout/InspectorDrawer";
import { RepositoryTabs } from "../components/layout/RepositoryTabs";
import { StatusBar } from "../components/layout/StatusBar";
import { WorkingPanel } from "../components/panels/WorkingPanel";
import { OverviewPanel } from "../components/panels/OverviewPanel";
import { OperationsPanel } from "../components/panels/OperationsPanel";
import { WorkspaceNavigation } from "../components/layout/WorkspaceNavigation";
import { OperationBanner } from "../components/panels/OperationBanner";
import { HistoryPanel } from "../components/panels/HistoryPanel";
import { ComparePanel } from "../components/panels/ComparePanel";
import { ManagementPanel } from "../components/panels/ManagementPanel";
import { InspectPanel } from "../components/panels/InspectPanel";
import { GitHubPanel } from "../components/panels/GitHubPanel";
import { Welcome } from "../components/panels/Welcome";
import { SyncPanel } from "../components/panels/SyncPanel";
import { ErrorList } from "../components/common/ErrorList";
import { GitCheckBanner } from "../components/common/GitCheckBanner";
import { ToastContainer } from "../components/common/ToastNotification";
import { ErrorBoundary } from "../components/common/ErrorBoundary";
import { CommandPalette, type PaletteSearchItem } from "../components/command-palette/CommandPalette";
import { buildCommands } from "../components/command-palette/CommandRegistry";
import { useEnhancedCommands } from "../components/command-palette/EnhancedCommandPalette";
import { useDialogStore } from "../stores/dialogStore";
import { useLayoutStore } from "../stores/layoutStore";
import { useSelectionStore } from "../stores/selectionStore";
import { useShortcut } from "../hooks/useShortcut";
import { useRepoWatcher } from "../hooks/useRepoWatcher";
import { useCommand } from "../hooks/useCommand";
import { useOperation } from "../hooks/useOperation";
import { useBranches, useLog, useStashes, useTags } from "../hooks/useRepository";
import { useRepositoryFiles } from "../hooks/useRepositoryFiles";
import { pickFolder, activateRepository } from "../services/repoActions";
import { fetchRemote, pullBranch, pushBranch } from "../services/git-api/sync";
import { watchRepository, unwatchRepository } from "../services/git-api/advanced";
import { applyStash, checkoutBranch } from "../services/git-api/refs";
import "../styles/workspace.css";
import "../styles/master.css";

const CloneDialog = lazy(() => import("../components/dialogs/CloneDialog").then((module) => ({ default: module.CloneDialog })));
const ConfirmDialog = lazy(() => import("../components/dialogs/ConfirmDialog").then((module) => ({ default: module.ConfirmDialog })));
const InitRepoDialog = lazy(() => import("../components/dialogs/InitRepoDialog").then((module) => ({ default: module.InitRepoDialog })));
const JournalDialog = lazy(() => import("../components/dialogs/JournalDialog").then((module) => ({ default: module.JournalDialog })));
const RecoveryDialog = lazy(() => import("../components/dialogs/RecoveryDialog").then((module) => ({ default: module.RecoveryDialog })));
const ConflictAssistant = lazy(() => import("../components/dialogs/ConflictAssistant").then((module) => ({ default: module.ConflictAssistant })));
const RebaseDialog = lazy(() => import("../components/dialogs/RebaseDialog").then((module) => ({ default: module.RebaseDialog })));
const ForcePushDialog = lazy(() => import("../components/dialogs/ForcePushDialog").then((module) => ({ default: module.ForcePushDialog })));
const ShortcutsDialog = lazy(() => import("../components/dialogs/ShortcutsDialog").then((module) => ({ default: module.ShortcutsDialog })));
const SettingsDialog = lazy(() => import("../components/dialogs/SettingsDialog").then((module) => ({ default: module.SettingsDialog })));
const MigrationWizard = lazy(() => import("../features/github/migration/MigrationWizard").then((module) => ({ default: module.MigrationWizard })));
const CreateRepoDialog = lazy(() => import("../components/dialogs/CreateRepoDialog").then((module) => ({ default: module.CreateRepoDialog })));
const ConnectRepoDialog = lazy(() => import("../components/dialogs/ConnectRepoDialog").then((module) => ({ default: module.ConnectRepoDialog })));

export default function App() {
  useRepoWatcher();

  const repo = useSelectionStore((state) => state.repoPath);
  const selectFile = useSelectionStore((state) => state.selectFile);
  const selectCommit = useSelectionStore((state) => state.selectCommit);
  const mode = useLayoutStore((state) => state.mode);
  const sidebarOpen = useLayoutStore((state) => state.sidebarOpen);
  const inspectorOpen = useLayoutStore((state) => state.inspectorOpen);
  const inspectorWidth = useLayoutStore((state) => state.inspectorWidth);
  const dialog = useDialogStore((state) => state.open);
  const show = useDialogStore((state) => state.show);
  const close = useDialogStore((state) => state.close);
  const run = useCommand();
  const operation = useOperation();
  const setMode = useLayoutStore((state) => state.setMode);
  const toggleInspector = useLayoutStore((state) => state.toggleInspector);
  const toggleSidebar = useLayoutStore((state) => state.toggleSidebar);
  const [isInitializing, setIsInitializing] = useState(false);

  const branches = useBranches(repo);
  const tags = useTags(repo);
  const stashes = useStashes(repo);
  const commits = useLog(repo, 300);
  const files = useRepositoryFiles(repo);

  const isLoading = isInitializing;

  useEffect(() => {
    if (!repo) return;
    setIsInitializing(true);
    setMode(useLayoutStore.getState().modeByRepo[repo] ?? "overview");
    watchRepository(repo)
      .catch((err) => {
        console.error("Failed to watch repository:", err);
      })
      .finally(() => setIsInitializing(false));
    return () => { void unwatchRepository(repo).catch(() => undefined); };
  }, [repo, setMode]);

  const openFolder = useCallback(async () => {
    const path = await pickFolder("Open a Git repository");
    if (path) await run(() => activateRepository(path));
  }, [run]);

  const commandHandlers = useMemo(() => ({
    openRepository: openFolder,
    newRepository: () => show("init"),
    clone: () => show("clone"),
    fetch: () => { if (repo) void operation("Fetch", (opId) => fetchRemote(repo, null, false, opId)); },
    pull: () => { if (repo) void operation("Pull", (opId) => pullBranch(repo, "fast_forward_only", opId)); },
    push: () => { if (repo) void operation("Push", (opId) => pushBranch(repo, "origin", null, false, opId)); },
    workingMode: () => setMode("working"),
    historyMode: () => setMode("history"),
    compareMode: () => setMode("compare"),
    manageMode: () => setMode("manage"),
    inspectMode: () => setMode("inspect"),
    reviewMode: () => setMode("working"),
    githubMode: () => setMode("github"),
    createRepo: () => show("create-repo"),
    interactiveRebase: () => show("rebase"),
    toggleInspector,
    toggleSidebar,
    migrate: () => show("migration"),
    recovery: () => setMode("recovery"),
    journal: () => setMode("activity"),
    settings: () => show("settings"),
    shortcuts: () => show("shortcuts"),
  }),
  [repo, operation, setMode, toggleInspector, toggleSidebar, openFolder, show]);

  const commands = useMemo(() => buildCommands(commandHandlers), [commandHandlers]);
  const { filteredCommands } = useEnhancedCommands(commandHandlers);

  const searchItems = useMemo<PaletteSearchItem[]>(() => {
    if (!repo) return [];
    const items: PaletteSearchItem[] = [];
    for (const branch of branches.data ?? []) {
      items.push({
        id: `branch:${branch.full_name}`,
        label: branch.name,
        category: branch.is_remote ? "Remote branch" : "Branch",
        description: branch.is_current ? "Current" : branch.upstream ?? undefined,
        run: () => { void run(() => checkoutBranch(repo, branch.name, branch.is_remote)); },
      });
    }
    for (const tag of tags.data ?? []) {
      items.push({
        id: `tag:${tag.name}`, label: tag.name, category: "Tag",
        description: tag.subject || tag.oid.slice(0, 8),
        run: () => { selectCommit(tag.name); setMode("history"); },
      });
    }
    for (const stash of stashes.data ?? []) {
      items.push({
        id: `stash:${stash.index}`, label: stash.subject || stash.name, category: "Stash",
        description: "Apply and keep stash",
        run: () => { void run(() => applyStash(repo, stash.index, false)); },
      });
    }
    for (const commit of (commits.data ?? []).slice(0, 300)) {
      items.push({
        id: `commit:${commit.sha}`, label: commit.subject, category: "Commit",
        description: commit.short_sha,
        run: () => { selectCommit(commit.sha); setMode("history"); },
      });
    }
    for (const path of (files.data ?? []).slice(0, 5000)) {
      items.push({
        id: `file:${path}`, label: path, category: "File",
        run: () => { selectFile({ path, staged: false }); setMode("working"); },
      });
    }
    return items;
  }, [repo, branches.data, tags.data, stashes.data, commits.data, files.data, run, selectCommit, selectFile, setMode]);

  useShortcut("mod+o", () => void openFolder(), true);
  useShortcut("mod+k", () => show("palette"), true);
  useShortcut("mod+/", () => show("shortcuts"), true);
  useShortcut("mod+,", () => show("settings"), true);
  useShortcut("mod+1", () => setMode("working"));
  useShortcut("mod+2", () => setMode("history"));
  useShortcut("mod+3", () => setMode("compare"));
  useShortcut("mod+4", () => setMode("manage"));
  useShortcut("mod+5", () => setMode("inspect"));
  useShortcut("mod+6", () => setMode("recovery"));
  useShortcut("mod+7", () => setMode("github"));
  useShortcut("mod+i", () => toggleInspector());
  useShortcut("mod+b", () => toggleSidebar());

  const syncPanelOpen = useLayoutStore((s) => s.syncPanelOpen);

  return (
    <ErrorBoundary>
      <div className="app workspace-app master-app">
        <a href="#main" className="skip-link">Skip to content</a>
        <GitCheckBanner />
        <ContextBar />
        <RepositoryTabs />
        <div className={"master-body" + (sidebarOpen ? "" : " nav-collapsed") + (inspectorOpen ? " inspector-open" : "") + (syncPanelOpen ? " sync-open" : "")} style={{ "--inspector-width": inspectorWidth + "px" } as CSSProperties}>
          <WorkspaceNavigation mode={mode} hasRepository={Boolean(repo)} />
          <main id="main" className="main master-main" aria-label="Repository workspace">
            {repo ? (
              <>
                {isLoading && <div className="panel master-loading" role="status"><p className="muted">Loading repository…</p></div>}
                {!isLoading && (
                  <>
                    <OperationBanner />
                    {mode === "overview" && <OverviewPanel />}
                    {(mode === "working" || mode === "review") && <WorkingPanel />}
                    {mode === "history" && <HistoryPanel />}
                    {mode === "compare" && <ComparePanel />}
                    {mode === "manage" && <ManagementPanel />}
                    {mode === "inspect" && <InspectPanel />}
                    {mode === "github" && <GitHubPanel />}
                    {mode === "recovery" && <OperationsPanel view="recovery" />}
                    {mode === "activity" && <OperationsPanel view="activity" />}
                  </>
                )}
              </>
            ) : (
              mode === "github" ? <GitHubPanel /> : mode === "activity" ? <OperationsPanel view="activity" /> : <Welcome />
            )}
          </main>
          <InspectorDrawer />
          <SyncPanel />
        </div>
        <ErrorList />
        <ToastContainer />
        <StatusBar />
        <ErrorList />
        <ToastContainer />
        <StatusBar />
        <Suspense fallback={<div className="modal-backdrop"><div className="modal" role="status">Loading workspace…</div></div>}>
          {dialog === "palette" && (
            <CommandPalette
              commands={commands}
              suggestions={filteredCommands.suggestions}
              recent={filteredCommands.recent}
              searchItems={searchItems}
              hasRepo={Boolean(repo)}
              onClose={close}
            />
          )}
          {dialog === "clone" && <CloneDialog />}
          {dialog === "init" && <InitRepoDialog />}
          {dialog === "migration" && <MigrationWizard />}
          {dialog === "create-repo" && <CreateRepoDialog />}
          {dialog === "connect-repo" && <ConnectRepoDialog />}
          {dialog === "journal" && <JournalDialog />}
          {dialog === "recovery" && <RecoveryDialog />}
          {dialog === "conflicts" && <ConflictAssistant />}
          {dialog === "rebase" && <RebaseDialog />}
          {dialog === "force-push" && <ForcePushDialog />}
          {dialog === "shortcuts" && <ShortcutsDialog />}
          {dialog === "settings" && <SettingsDialog />}
          {dialog === "confirm" && <ConfirmDialog />}
        </Suspense>
      </div>
    </ErrorBoundary>
  );
}
