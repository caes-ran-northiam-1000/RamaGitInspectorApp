import { useMemo, useState } from "react";
import { useRepositoryFiles } from "../../hooks/useRepositoryFiles";
import { useSelectionStore } from "../../stores/selectionStore";
import { useLayoutStore } from "../../stores/layoutStore";
import { buildFileTree, filterFilePaths, type FileTreeNode } from "../../utils/fileTree";
import { EmptyState } from "../common/EmptyState";

function TreeNode({ node, selected, onSelect, depth = 0 }: {
  node: FileTreeNode;
  selected: string | null;
  onSelect: (path: string) => void;
  depth?: number;
}) {
  const [expanded, setExpanded] = useState(depth < 1);
  return (
    <div>
      <button
        className={node.isDirectory ? "file-tree-row directory" : "file-tree-row"}
        style={{ paddingLeft: 8 + depth * 14 }}
        aria-expanded={node.isDirectory ? expanded : undefined}
        aria-current={!node.isDirectory && selected === node.path ? "true" : undefined}
        onClick={() => node.isDirectory ? setExpanded((value) => !value) : onSelect(node.path)}
        title={node.path}
      >
        <span className="file-tree-icon" aria-hidden="true">{node.isDirectory ? (expanded ? "▾" : "▸") : "·"}</span>
        <span>{node.name}</span>
      </button>
      {node.isDirectory && expanded && node.children.map((child) => (
        <TreeNode key={child.path} node={child} selected={selected} onSelect={onSelect} depth={depth + 1} />
      ))}
    </div>
  );
}

export function FileExplorer() {
  const repo = useSelectionStore((state) => state.repoPath);
  const file = useSelectionStore((state) => state.file);
  const selectFile = useSelectionStore((state) => state.selectFile);
  const setMode = useLayoutStore((state) => state.setMode);
  const files = useRepositoryFiles(repo);
  const [query, setQuery] = useState("");
  const filtered = useMemo(() => filterFilePaths(files.data ?? [], query), [files.data, query]);
  const tree = useMemo(() => buildFileTree(filtered), [filtered]);

  return (
    <section className="file-explorer" aria-label="Repository files">
      <div className="file-explorer-heading">
        <h3 className="section-title">Files</h3>
        <button className="link" onClick={() => void files.refetch()} title="Refresh file tree">↻</button>
      </div>
      <input
        className="file-explorer-search"
        aria-label="Filter repository files"
        placeholder="Filter files…"
        value={query}
        onChange={(event) => setQuery(event.target.value)}
      />
      <div className="file-explorer-tree">
        {files.isLoading && <p className="muted">Indexing files…</p>}
        {files.error && <EmptyState>Could not read the repository file list.</EmptyState>}
        {files.data?.length === 0 && <EmptyState>No tracked or unignored files.</EmptyState>}
        {filtered.length === 0 && files.data && files.data.length > 0 && <EmptyState>No matching files.</EmptyState>}
        {tree.map((node) => (
          <TreeNode
            key={node.path}
            node={node}
            selected={file?.path ?? null}
            onSelect={(path) => { selectFile({ path, staged: false }); setMode("working"); }}
          />
        ))}
      </div>
      <div className="file-explorer-footer">{filtered.length.toLocaleString()} files</div>
    </section>
  );
}
