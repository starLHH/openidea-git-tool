import { getAction } from "@/platform/actions";
import { canOpenWithSystemApp, canRevealInFileManager } from "@/platform/fileManager";
import { gitWorkbench } from "@/platform/gitWorkbench";
import type { MenuItem } from "@/ui";

/** Commands for the working-tree location of the clicked row. */
export function pathOpenMenu(path: string, directory: string, isDirectory = false): MenuItem[] {
  if (!gitWorkbench || !path || !directory) return [];
  const items: MenuItem[] = [];
  if (isDirectory ? canOpenWithSystemApp() : canRevealInFileManager()) {
    items.push({
      kind: "action",
      action: isDirectory ? "project.openFolderInFileManager" : "project.revealInFinder",
      arg: path,
      label: "Open in Explorer",
    });
  }
  if (getAction("terminal.openAt")) {
    const cwd = /^[A-Za-z]:$/.test(directory) ? `${directory}/` : directory;
    items.push({
      kind: "action",
      action: "terminal.openAt",
      arg: cwd,
      label: "Open in Terminal",
      icon: "terminal",
    });
  }
  return items;
}
