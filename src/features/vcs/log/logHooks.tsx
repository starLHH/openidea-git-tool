import { Menu, type MenuItem } from "@/ui";
import { gitWorkbench } from "@/platform/gitWorkbench";
import { useContext, useMemo, useState, type MouseEvent as ReactMouseEvent } from "react";
import { LogIdContext } from "../logContext";
import { useGitLog } from "../logStore";
import { useVcs } from "../store";

export function useLogRepositories(allProjectRepos = false) {
  const scope = useContext(LogIdContext);
  const id = useGitLog((s) => scope ?? s.shownLog);
  const tab = useGitLog((s) => s.logTabs.find((t) => t.id === id));
  const targets = useGitLog((s) => s.filters.branchTargets);
  const roots = useVcs((s) => s.roots);
  const selected = useVcs((s) => s.repo ?? s.roots[0]);
  const repo = tab?.repo;
  const repositories = tab?.repositories;
  const selectedTargets = targets?.some((target) => target.repo)
    ? roots.filter((root) => targets.some((target) => target.repo === root))
    : [];
  const actual = repositories?.length
    ? repositories
    : repo
      ? [repo]
      : gitWorkbench && id === "log" && !allProjectRepos && selected
        ? selectedTargets.length
          ? selectedTargets
          : [selected]
        : roots;
  const key = actual.join("\0");
  // eslint-disable-next-line react-hooks/exhaustive-deps
  return useMemo(() => actual, [key]);
}

export function useReadOnlyLog() {
  const scope = useContext(LogIdContext);
  return useGitLog((s) => s.logTabs.find((t) => t.id === (scope ?? s.shownLog))?.readOnly === true);
}

/**
 * A toolbar button's dropdown, anchored to the button: a second click on it closes the menu
 * instead of reopening it, as in IDEA. Returns the opener and the element to render.
 */
export function useDropdownMenu() {
  const [menu, setMenu] = useState<{ anchor: HTMLElement; items: MenuItem[] } | null>(null);
  const open = (anchor: HTMLElement | ReactMouseEvent<HTMLElement>, items: MenuItem[]) => {
    const el = "currentTarget" in anchor ? anchor.currentTarget : anchor;
    setMenu((m) => (m?.anchor === el ? null : { anchor: el, items }));
  };
  const dropdown = menu && <Menu open anchor={menu.anchor} items={menu.items} onClose={() => setMenu(null)} />;
  return [open, dropdown] as const;
}
