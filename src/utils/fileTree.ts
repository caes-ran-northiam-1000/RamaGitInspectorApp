export interface FileTreeNode {
  name: string;
  path: string;
  isDirectory: boolean;
  children: FileTreeNode[];
}

export function buildFileTree(paths: string[]): FileTreeNode[] {
  const roots: FileTreeNode[] = [];
  const directories = new Map<string, FileTreeNode>();
  const sorted = [...new Set(paths)].sort((a, b) => a.localeCompare(b, undefined, { sensitivity: "base" }));

  for (const filePath of sorted) {
    const parts = filePath.split("/").filter(Boolean);
    if (parts.length === 0) continue;
    let parent: FileTreeNode | undefined;
    let accumulated = "";
    parts.forEach((part, index) => {
      accumulated = accumulated ? `${accumulated}/${part}` : part;
      const isDirectory = index < parts.length - 1;
      let node = directories.get(accumulated);
      if (!node) {
        node = { name: part, path: accumulated, isDirectory, children: [] };
        if (parent) parent.children.push(node);
        else roots.push(node);
        if (isDirectory) directories.set(accumulated, node);
      }
      parent = node;
    });
  }

  const sortNodes = (nodes: FileTreeNode[]) => {
    nodes.sort((a, b) => Number(b.isDirectory) - Number(a.isDirectory) || a.name.localeCompare(b.name, undefined, { sensitivity: "base" }));
    nodes.forEach((node) => sortNodes(node.children));
  };
  sortNodes(roots);
  return roots;
}

export function filterFilePaths(paths: string[], query: string): string[] {
  const needle = query.trim().toLowerCase();
  if (!needle) return paths;
  return paths.filter((path) => path.toLowerCase().includes(needle));
}
