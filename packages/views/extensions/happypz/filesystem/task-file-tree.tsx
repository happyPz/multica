"use client";

import { useMemo } from "react";
import { ChevronRight, Copy, Folder, FolderOpen, FolderPlus, FilePlus, MoreHorizontal, Pencil, Trash2 } from "@multica/ui/icons";
import { Collapsible, CollapsibleContent } from "@multica/ui/components/ui/collapsible";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from "@multica/ui/components/ui/dropdown-menu";
import { cn } from "@multica/ui/lib/utils";
import { useT } from "../../../i18n";
import { fileIcon } from "../../../editor/utils/file-icon";
import { buildFileTree, type FileTreeNode } from "../../../editor/utils/file-tree";
import { shouldOpenRowMenu, useRowMenu } from "../../../common/point-menu";

export type TaskTreeCommand = "reveal" | "copy_path" | "copy_relative" | "create_file" | "create_folder" | "rename" | "trash";

interface TreeProps {
  selected: string;
  expanded: ReadonlySet<string>;
  searching: boolean;
  onToggle: (path: string) => void;
  onSelect: (path: string) => void;
  onCommand: (command: TaskTreeCommand, path: string) => void;
  disabled?: boolean;
}

function TreeRow({ node, depth, ...props }: TreeProps & { node: FileTreeNode; depth: number }) {
  const { t } = useT("happypz");
  const rowMenu = useRowMenu();
  const open = node.isDirectory && (props.searching || props.expanded.has(node.path));
  const Icon = node.isDirectory ? (open ? FolderOpen : Folder) : fileIcon("", node.name);
  const command = (action: TaskTreeCommand) => props.onCommand(action, node.path);
  return <div>
    <div className={cn("group/row relative flex items-center rounded-md", props.selected === node.path ? "bg-surface-selected" : "hover:bg-surface-hover")} onContextMenu={(event) => { if (!props.disabled && shouldOpenRowMenu(event)) rowMenu.openAtPointer(event); }}>
      <button type="button" onClick={() => { props.onSelect(node.path); if (node.isDirectory && !props.searching) props.onToggle(node.path); }} aria-expanded={node.isDirectory ? open : undefined} aria-pressed={props.selected === node.path} className="flex h-8 min-w-0 flex-1 items-center gap-1.5 rounded-md pr-1 text-left text-caption text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring" style={{ paddingLeft: 6 + depth * 12 }}>
        {node.isDirectory ? <ChevronRight className={cn("size-3 shrink-0 text-muted-foreground transition-transform duration-150 ease-ui-out motion-reduce:transition-none", open && "rotate-90")} /> : <span className="size-3 shrink-0" />}
        <Icon className="size-4 shrink-0 text-muted-foreground" />
        <span className="truncate" title={node.name}>{node.name}</span>
      </button>
      <DropdownMenu open={rowMenu.menu.open} onOpenChange={rowMenu.onOpenChange}>
        <DropdownMenuTrigger render={<button type="button" disabled={props.disabled} aria-label={t(($) => $.workdir_files.actions)} className="mr-1 flex size-6 shrink-0 items-center justify-center rounded-sm text-muted-foreground opacity-0 group-hover/row:opacity-100 focus-visible:opacity-100 aria-expanded:opacity-100 hover:bg-surface-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"><MoreHorizontal className="size-4" /></button>} />
        <DropdownMenuContent align={rowMenu.menu.point ? "start" : "end"} anchor={rowMenu.anchor}>
          <DropdownMenuItem onClick={() => command("reveal")}><FolderOpen />{t(($) => $.workdir_files.reveal)}</DropdownMenuItem>
          <DropdownMenuItem onClick={() => command("copy_path")}><Copy />{t(($) => $.workdir_files.copy_path)}</DropdownMenuItem>
          <DropdownMenuItem onClick={() => command("copy_relative")}><Copy />{t(($) => $.workdir_files.copy_relative)}</DropdownMenuItem>
          <DropdownMenuSeparator />
          {node.isDirectory && <>
            <DropdownMenuItem onClick={() => command("create_file")}><FilePlus />{t(($) => $.workdir_files.new_file)}</DropdownMenuItem>
            <DropdownMenuItem onClick={() => command("create_folder")}><FolderPlus />{t(($) => $.workdir_files.new_folder)}</DropdownMenuItem>
          </>}
          <DropdownMenuItem onClick={() => command("rename")}><Pencil />{t(($) => $.workdir_files.rename)}</DropdownMenuItem>
          <DropdownMenuItem variant="destructive" onClick={() => command("trash")}><Trash2 />{t(($) => $.workdir_files.trash)}</DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
    </div>
    {node.isDirectory && <Collapsible open={open}><CollapsibleContent>{node.children.map((child) => <TreeRow key={child.path} node={child} depth={depth + 1} {...props} />)}</CollapsibleContent></Collapsible>}
  </div>;
}

export function TaskFileTree({ paths, ...props }: TreeProps & { paths: readonly string[] }) {
  const tree = useMemo(() => buildFileTree(paths, { directorySuffix: true }), [paths]);
  return <div>{tree.map((node) => <TreeRow key={node.path} node={node} depth={0} {...props} />)}</div>;
}
