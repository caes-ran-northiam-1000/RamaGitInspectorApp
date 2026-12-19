import { useSelectionStore } from "../../stores/selectionStore";

export function RepositoryTabs() {
  const tabs = useSelectionStore((state) => state.tabs);
  const active = useSelectionStore((state) => state.repoPath);
  const setRepo = useSelectionStore((state) => state.setRepo);
  const closeRepo = useSelectionStore((state) => state.closeRepo);

  if (tabs.length === 0) return null;
  return (
    <nav className="repository-tabs" aria-label="Open repositories">
      {tabs.map((tab) => (
        <div className={tab.path === active ? "repository-tab active" : "repository-tab"} key={tab.path}>
          <button
            className="repository-tab-select"
            aria-current={tab.path === active ? "page" : undefined}
            title={tab.path}
            onClick={() => setRepo(tab.path)}
          >
            <span className="repository-tab-dot" aria-hidden="true" />
            <span className="repository-tab-name">{tab.name}</span>
          </button>
          <button
            className="repository-tab-close"
            aria-label={`Close ${tab.name}`}
            title={`Close ${tab.name}`}
            onClick={() => closeRepo(tab.path)}
          >
            ×
          </button>
        </div>
      ))}
    </nav>
  );
}
