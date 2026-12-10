export interface FileTreeNode {
  name: string;
  path: string;
  isDirectory: boolean;
  children: FileTreeNode[];
}

/** Shared tree model for skill files and verified local task files.
 * A trailing slash explicitly represents an empty directory on disk.
 */
export function buildFileTree(paths: readonly string[], { directorySuffix = false, pinnedPath }: { directorySuffix?: boolean; pinnedPath?: string } = {}): FileTreeNode[] {
  const root: FileTreeNode[] = [];
  const nodes = new Map<string, FileTreeNode>();
  for (const path of paths) {
    const parts = path.replace(/\/$/, "").split("/");
    let siblings = root;
    let prefix = "";
    for (let i = 0; i < parts.length; i++) {
      const name = parts[i]!;
      const isDirectory = path.endsWith("/") || i < parts.length - 1;
      const key = `${prefix}${name}${isDirectory ? "/" : ""}`;
      let node = nodes.get(key);
      if (!node) {
        node = { name, path: isDirectory && !directorySuffix ? key.slice(0, -1) : key, isDirectory, children: [] };
        nodes.set(key, node);
        siblings.push(node);
      }
      siblings = node.children;
      prefix = key;
    }
  }
  const sort = (items: FileTreeNode[]): FileTreeNode[] => {
    items.sort((a, b) => {
      if (pinnedPath && a.path === pinnedPath) return -1;
      if (pinnedPath && b.path === pinnedPath) return 1;
      return Number(b.isDirectory) - Number(a.isDirectory) || a.name.localeCompare(b.name);
    });
    for (const item of items) sort(item.children);
    return items;
  };
  return sort(root);
}
