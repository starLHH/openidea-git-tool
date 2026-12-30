import type { Page } from "@playwright/test";
import type { LogQuery } from "../src/bindings";
import { expect, ipcCalls, stubDesktop, test } from "./fixtures";

async function openGitLog(page: Page, toolWindow = true, linkedRefs = ["origin/dev", "topic", "release"]) {
  await page.evaluate(async () => {
    const startupModule = "/src/platform/startupReadiness.ts";
    const { featuresReady } = await import(/* @vite-ignore */ startupModule);
    await featuresReady();
  });
  await stubDesktop(page);
  const options = { toolWindow, linkedRefs };
  await page.evaluate(async ({ toolWindow, linkedRefs }) => {
    const primary = "/dev/acme-api";
    const linked = "/dev/acme-web";
    const tip = "1".repeat(40);
    const h = window.__ipc.handlers;
    h.vcs_roots = () =>
      [
        { root: primary, head: "main" },
        { root: linked, head: "release" },
      ].map((repo) => ({
        ...repo,
        kind: "git",
        hasRemotes: true,
        branchRoot: repo.root,
        operation: null,
        headCommit: tip,
      }));
    h.vcs_branch_info = ({ repo }) => ({
      head: repo === linked ? "release" : "main",
      headCommit: tip,
      upstream: null,
      ahead: 0,
      behind: 0,
      operation: null,
    });
    const refs = (repo: unknown) => (repo === linked ? linkedRefs : ["origin/other"]);
    h.vcs_branches = ({ repo }) =>
      refs(repo).map((name) => ({
        name,
        commit: tip,
        remote: name.startsWith("origin/"),
        current: name === "release",
        upstream: null,
        ahead: 0,
        behind: 0,
        lastCommitMs: 0,
      }));
    h.vcs_log = ({ repo }) => {
      const summary = repo === linked ? "Linked repository commit" : "Primary repository commit";
      return [
        {
          id: tip,
          shortId: tip.slice(0, 8),
          parents: [],
          refs: refs(repo),
          author: "A",
          email: "a@example.com",
          timeMs: 0,
          summary,
          message: summary,
        },
      ];
    };
    h.vcs_log_refs = () => ({});
    h.vcs_log_details_batch = ({ revisions }) =>
      (revisions as string[]).map(() => ({
        message: "Linked repository commit",
        containingBranches: [],
        signature: "N",
        signer: "",
        key: "",
        fingerprint: "",
      }));
    h.vcs_commit_files = () => [];
    h.vcs_config_get = () => null;
    h.vcs_tags = () => [];
    h.vcs_status = () =>
      toolWindow
        ? []
        : [
            { path: "/dev/acme-api/README.md", relPath: "README.md", staged: null, unstaged: "modified" },
            { path: "/dev/acme-web/package.json", relPath: "package.json", staged: "modified", unstaged: null },
            { path: "/dev/acme-web/new.txt", relPath: "new.txt", staged: null, unstaged: "untracked" },
          ];
    h.vcs_checkout = () => ({ kind: "done" });
    h.vcs_create_branch = () => ({ checkout: { kind: "done" }, created: { tip: "1111111", previousTip: null } });
    const vcsModule = "/src/features/vcs/store.ts";
    const { useVcs, refreshNow } = await import(/* @vite-ignore */ vcsModule);
    useVcs.setState({ available: true, root: primary, repo: primary });
    await refreshNow();
    const contextModule = "/src/platform/context.ts";
    const { setContext } = await import(/* @vite-ignore */ contextModule);
    setContext("vcsAvailable", true);
    const actionsModule = "/src/platform/actions.ts";
    const { executeAction } = await import(/* @vite-ignore */ actionsModule);
    if (toolWindow) await executeAction("vcs.showLog");
  }, options);
}

test("opens a commit's branch menu and acts in its linked repository", async ({ workbench: page }) => {
  await openGitLog(page);
  await page.getByRole("option", { name: /Linked repository commit/ }).click({ button: "right" });
  const menu = page.getByRole("menu", { name: "Context menu" });
  await expect(menu.getByRole("menuitem", { name: "Branch 'origin/other'" })).toHaveCount(0);
  await menu.getByRole("menuitem", { name: "Branch 'origin/dev'" }).hover();
  await expect(page.getByRole("menuitem", { name: "Pull into 'release' Using Rebase" })).toBeVisible();
  const newBranch = page.getByRole("menuitem", { name: "New Branch from 'origin/dev'…" });
  await newBranch.click();
  const dialog = page.getByRole("dialog", { name: "Create New Branch from origin/dev" });
  await dialog.getByRole("textbox", { name: "New branch name:" }).fill("test-branch");
  await dialog.getByRole("button", { name: "Create", exact: true }).click();
  await expect
    .poll(() => ipcCalls(page, "vcs_create_branch"))
    .toMatchObject([{ repo: "/dev/acme-web", name: "test-branch", start: "refs/remotes/origin/dev", checkout: true }]);
});

test("Git workbench scopes the editor log to the selected repository and hides its branch panel", async ({
  workbench: page,
}, testInfo) => {
  test.skip(process.env.VITE_OPENIDEA_GIT_WORKBENCH !== "1", "Requires the Git workbench build");
  await openGitLog(page, false);
  await page.evaluate(async () => {
    const uiModule = "/src/features/vcs/commitUi.ts";
    const { openCommit } = await import(/* @vite-ignore */ uiModule);
    await openCommit();
  });
  const changes = page.locator('[data-changes-tree="commit"]');
  const repository = (name: string) =>
    changes
      .getByRole("treeitem", { name: new RegExp(name) })
      .filter({ has: page.getByRole("button", { name: "Show Git Log" }) })
      .first();
  await expect(repository("acme-api")).toBeVisible();
  await repository("acme-api").click();
  await expect(page.getByRole("option", { name: /Primary repository commit/ })).toBeVisible();
  await changes.getByRole("treeitem", { name: /README.md/ }).click();
  await expect
    .poll(() =>
      page.evaluate(async () => {
        const contributions = "/src/workbench/contributions.ts";
        const { editorService } = await import(/* @vite-ignore */ contributions);
        return editorService().activeInput()?.path;
      }),
    )
    .toBe("/dev/acme-api/README.md");
  await repository("acme-web").getByRole("button", { name: "Show Git Log" }).click();
  await expect(page.getByRole("option", { name: /Linked repository commit/ })).toBeVisible();
  await expect(page.getByRole("option", { name: /Primary repository commit/ })).toHaveCount(0);
  const log = page.locator("[data-git-log]", { has: page.getByRole("option", { name: /Linked repository commit/ }) });
  await expect(log.getByRole("tree", { name: "Branches" })).toHaveCount(0);
  await expect(log.getByRole("button", { name: "Show Branches", exact: true })).toHaveCount(0);
  await page.screenshot({ path: testInfo.outputPath("openidea-git.png"), animations: "disabled" });
  await log.getByRole("button", { name: "Branch", exact: true }).click();
  const branchFilter = page.getByRole("dialog", { name: "Filter by Branch" });
  await branchFilter.getByRole("textbox", { name: "Search branches" }).fill("topic");
  await branchFilter.getByRole("option", { name: "topic", exact: true }).click();
  await expect(log.getByRole("button", { name: "Branch: topic", exact: true })).toBeVisible();
});

test("Git workbench follows repository and branch clicks in the Git tool window", async ({
  workbench: page,
}, testInfo) => {
  test.skip(process.env.VITE_OPENIDEA_GIT_WORKBENCH !== "1", "Requires the Git workbench build");
  await openGitLog(page);
  await page.evaluate(() => {
    const h = window.__ipc.handlers;
    const log = h.vcs_log!;
    h.vcs_log = (args) => {
      const commits = log(args) as { summary: string; message: string }[];
      if (!(args.query as LogQuery).branches?.includes("topic")) return commits;
      return commits.map((commit) => ({ ...commit, summary: "Topic branch commit", message: "Topic branch commit" }));
    };
  });
  const log = page.locator("#openidea-git-panel-log");
  const branches = log.getByRole("tree", { name: "Branches" });
  const commit = (name: string) => log.getByRole("option", { name: new RegExp(name) });
  const linked = branches.getByRole("treeitem", { name: "acme-web", exact: true });
  await expect(commit("Primary repository commit")).toBeVisible();
  await linked.click();
  await expect(commit("Linked repository commit")).toBeVisible();
  await expect(commit("Primary repository commit")).toHaveCount(0);
  await expect(linked).toHaveAttribute("aria-selected", "true");
  await page.screenshot({ path: testInfo.outputPath("repository-click.png"), animations: "disabled" });

  await branches.getByRole("treeitem", { name: "topic", exact: true }).click();
  await expect(commit("Topic branch commit")).toBeVisible();
  await expect(log.getByRole("button", { name: "Branch: topic", exact: true })).toBeVisible();
  await expect(log.locator("[data-vcs-log-scope]")).toHaveText("Viewing acme-web / topic");
  await page.screenshot({ path: testInfo.outputPath("branch-click.png"), animations: "disabled" });
  await linked.click();
  await expect(commit("Linked repository commit")).toBeVisible();
  const primary = branches.getByRole("treeitem", { name: "acme-api", exact: true });
  await primary.click();
  await expect(commit("Primary repository commit")).toBeVisible();

  await page.setViewportSize({ width: 1060, height: 800 });
  await page.evaluate(async () => {
    const themeModule = "/src/workbench/theme.ts";
    const { setTheme } = await import(/* @vite-ignore */ themeModule);
    await setTheme("dark");
  });
  await branches.getByRole("treeitem", { name: "topic", exact: true }).click();
  await expect(commit("Topic branch commit")).toBeVisible();
  await expect(commit("Primary repository commit")).toHaveCount(0);
  await page.screenshot({ path: testInfo.outputPath("branch-click-dark.png"), animations: "disabled" });
  await primary.click();
  await expect(commit("Primary repository commit")).toBeVisible();
});

test("Git workbench stacks branch labels and reveals full names on demand", async ({ workbench: page }, testInfo) => {
  test.skip(process.env.VITE_OPENIDEA_GIT_WORKBENCH !== "1", "Requires the Git workbench build");
  const remote = "origin/release/zhongdian-production-oss-internal-20261221";
  const refs = ["release", remote, "origin/support", "origin/hotfix", "origin/development"];
  await page.setViewportSize({ width: 1060, height: 800 });
  await openGitLog(page, true, refs);
  const log = page.locator("#openidea-git-panel-log");
  await log.getByRole("treeitem", { name: "acme-web", exact: true }).click();
  const list = log.getByRole("listbox", { name: "Commits" });
  const row = list.getByRole("option", { name: /Linked repository commit/ });
  const subject = row.getByText("Linked repository commit", { exact: true });
  const localLabel = row.getByText("release", { exact: true });
  const remoteLabel = row.getByText(remote, { exact: true });
  await expect(remoteLabel).toBeVisible();

  for (const label of [localLabel, remoteLabel]) {
    expect((await label.boundingBox())!.x).toBeLessThan((await subject.boundingBox())!.x);
  }
  expect(await localLabel.evaluate((el) => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(1);
  expect(await remoteLabel.evaluate((el) => el.scrollWidth - el.clientWidth)).toBeGreaterThan(0);
  const localBox = (await localLabel.boundingBox())!;
  const remoteBox = (await remoteLabel.boundingBox())!;
  const rowBox = (await row.boundingBox())!;
  expect(Math.abs(localBox.x - remoteBox.x)).toBeLessThan(1);
  expect(remoteBox.y).toBeGreaterThan(localBox.y + localBox.height);
  expect(remoteBox.y + remoteBox.height).toBeLessThanOrEqual(rowBox.y + rowBox.height);
  expect((await row.getByLabel("Commit graph").boundingBox())!.height).toBe(rowBox.height);
  await expect.poll(() => list.evaluate((el) => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(1);
  await remoteLabel.hover();
  await expect(page.getByRole("tooltip")).toHaveText(remote);
  await subject.click();
  const more = row.getByRole("button", { name: "Show all references" });
  await expect(more).toHaveText("+3");
  await expect(row.getByText("origin/hotfix", { exact: true })).toHaveCount(0);
  await list.focus();
  await list.press("Tab");
  await expect(more).toBeFocused();
  await more.press("Enter");
  const popup = page.getByRole("dialog", { name: "Show all references" });
  await expect(popup.getByRole("listitem")).toHaveText(refs);
  await page.keyboard.press("Escape");
  await expect(popup).toHaveCount(0);
  await expect(more).toBeFocused();
  for (const theme of ["light", "dark"]) {
    await page.evaluate(async (theme) => {
      const themeModule = "/src/workbench/theme.ts";
      const { setTheme } = await import(/* @vite-ignore */ themeModule);
      await setTheme(theme);
    }, theme);
    await log.screenshot({ path: testInfo.outputPath(`branch-labels-${theme}.png`), animations: "disabled" });
  }
});

test("Git workbench pushes the chosen repository directly and pushes again after committing", async ({
  workbench: page,
}) => {
  test.skip(process.env.VITE_OPENIDEA_GIT_WORKBENCH !== "1", "Requires the Git workbench build");
  await openGitLog(page, false);
  await page.evaluate(async () => {
    const linked = "/dev/acme-web";
    const committedTip = "2".repeat(40);
    const h = window.__ipc.handlers;
    h.vcs_default_push_target = ({ repo }) => ({
      selection: {
        branch: repo === linked ? "release" : "main",
        revision: null,
        remote: repo === linked ? "fork" : "origin",
        target: repo === linked ? "production" : "main",
        specialRef: false,
      },
      setUpstream: false,
    });
    let committed = false;
    h.vcs_config_get = ({ key }) => (key === "push.default" ? null : "configured");
    h.fs_read_text = () => "Current content\n";
    h.vcs_file_at = () => "Previous content\n";
    h.vcs_diff_entries = () => [{ mode: "100644", gitlink: null }];
    h.vcs_diff_hunks = () => [];
    h.vcs_commit = () => {
      committed = true;
      return committedTip;
    };
    h.vcs_inspect_push = () => ({
      localTip: committed ? committedTip : "1".repeat(40),
      remoteTip: null,
      state: "ready",
      remoteCommits: 0,
      remoteChecked: false,
    });
    h.vcs_remote = () => null;
    const uiModule = "/src/features/vcs/commitUi.ts";
    const { openCommit } = await import(/* @vite-ignore */ uiModule);
    await openCommit();
  });
  const panel = page.getByRole("region", { name: "Commit", exact: true });
  const linked = panel
    .getByRole("treeitem", { name: /acme-web/ })
    .filter({ has: page.getByRole("button", { name: "Show Git Log" }) })
    .first();
  const push = linked.getByRole("button", { name: "Push", exact: true });
  const target = {
    repo: "/dev/acme-web",
    op: {
      op: "pushSelected",
      selection: { branch: "release", remote: "fork", target: "production" },
      force_with_lease: false,
    },
  };
  await push.press("Enter");
  await expect.poll(() => ipcCalls(page, "vcs_remote")).toMatchObject([target]);
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(page.getByRole("option", { name: /Linked repository commit/ })).toHaveCount(0);
  await expect.poll(() => ipcCalls(page, "vcs_commit")).toHaveLength(0);

  await linked.click();
  await expect(panel.locator("[data-vcs-commit-target]")).toHaveText("Commit to acme-web / release");
  await expect(panel.getByText("1 untracked file included")).toBeVisible();
  await panel.getByRole("textbox", { name: "Commit message" }).fill("Publish release");
  await panel.getByRole("button", { name: "Commit and Push", exact: true }).click();
  await expect
    .poll(() => ipcCalls(page, "vcs_commit"))
    .toMatchObject([{ repo: "/dev/acme-web", message: "Publish release" }]);
  await expect
    .poll(() => ipcCalls(page, "vcs_remote"))
    .toMatchObject([target, { ...target, op: { ...target.op, inspected: { localTip: "2".repeat(40) } } }]);
  await expect(page.getByRole("dialog")).toHaveCount(0);

  await page.evaluate(() => {
    window.__ipc.handlers.vcs_config_get = ({ key }) => (key === "push.default" ? "nothing" : "configured");
  });
  await push.click();
  const confirm = page.getByRole("dialog", { name: "Confirm Push" });
  await expect(confirm.getByText(/release → fork\/production/)).toBeVisible();
  expect(await ipcCalls(page, "vcs_remote")).toHaveLength(2);
  await confirm.getByRole("button", { name: "Cancel" }).click();
  await expect(confirm).toHaveCount(0);
  expect(await ipcCalls(page, "vcs_remote")).toHaveLength(2);
  await push.click();
  await confirm.getByRole("button", { name: "Continue" }).click();
  await expect.poll(() => ipcCalls(page, "vcs_remote")).toHaveLength(3);

  await page.evaluate(() => {
    const h = window.__ipc.handlers;
    h.vcs_config_get = () => null;
    const target = h.vcs_default_push_target!;
    h.vcs_default_push_target = (args) => {
      const value = target(args) as { selection: { target: string } };
      return { ...value, selection: { ...value.selection, target: "main" } };
    };
    h.vcs_push_target_choices = (args) => {
      const destination = h.vcs_default_push_target!(args);
      return { branch: "release", destination, destinations: [destination] };
    };
    h.vcs_remotes = () => [{ name: "fork" }];
  });
  await push.click();
  const review = page.getByRole("dialog", { name: "Push Commits to fork/main" });
  await expect(review).toBeVisible();
  expect(await ipcCalls(page, "vcs_remote")).toHaveLength(3);
  await review.getByRole("button", { name: "Cancel" }).click();
});

test("Git workbench updates all Git repositories using the toolbar confirmation setting", async ({
  workbench: page,
}, testInfo) => {
  test.skip(process.env.VITE_OPENIDEA_GIT_WORKBENCH !== "1", "Requires the Git workbench build");
  await openGitLog(page, false);
  const roots = ["/dev/acme-api", "/dev/acme-web"];
  await page.evaluate((roots) => {
    const h = window.__ipc.handlers;
    const branchInfo = h.vcs_branch_info!;
    h.vcs_branch_info = (args) => ({ ...(branchInfo(args) as object), upstream: "origin/release" });
    h.vcs_project_update_plan = () => roots.map((root) => ({ root, parent: null, detachedSubmodule: false }));
    h.vcs_remote = () => null;
  }, roots);
  const toolbar = page.locator('[data-branches-widget="toolbar"]');
  const update = page.getByRole("button", { name: "Update Project", exact: true });
  await expect(update).toBeVisible();
  const branchBox = await toolbar.boundingBox();
  const updateBox = await update.boundingBox();
  expect(updateBox!.x).toBeGreaterThanOrEqual(branchBox!.x + branchBox!.width);
  for (const theme of ["light", "dark"]) {
    await page.evaluate(async (theme) => {
      const themeModule = "/src/workbench/theme.ts";
      const { setTheme } = await import(/* @vite-ignore */ themeModule);
      await setTheme(theme);
    }, theme);
    await expect(update).toBeVisible();
    await page
      .locator("header")
      .first()
      .screenshot({ path: testInfo.outputPath(`update-${theme}.png`) });
  }
  await update.press("Enter");
  const dialog = page.getByRole("dialog", { name: "Update Project" });
  await expect(dialog).toBeVisible();
  expect(await ipcCalls(page, "vcs_remote")).toEqual([]);
  await dialog.getByRole("button", { name: "OK", exact: true }).click();
  await expect.poll(() => ipcCalls(page, "vcs_project_update_plan")).toEqual([{ roots }]);
  await expect
    .poll(() => ipcCalls(page, "vcs_remote"))
    .toMatchObject(roots.map((repo) => ({ repo, op: { op: "updateProjectBranch" } })));
  await expect(page.getByRole("dialog")).toHaveCount(0);
});

test("Git workbench groups the Git log branches under their own repository", async ({ workbench: page }, testInfo) => {
  test.skip(process.env.VITE_OPENIDEA_GIT_WORKBENCH !== "1", "Requires the Git workbench build");
  await openGitLog(page, false);
  await page.evaluate(async () => {
    localStorage.setItem("openidea.vcs.branchesPane.groupByRepository", "false");
    const contributions = "/src/workbench/contributions.ts";
    const { toolWindowService } = await import(/* @vite-ignore */ contributions);
    toolWindowService().show("git");
  });
  const git = page.getByRole("region", { name: "Git", exact: true });
  const tree = git.getByRole("tree", { name: "Branches", exact: true });
  const items = tree.getByRole("treeitem");
  const names = () =>
    items.evaluateAll((rows) => rows.map((row) => [row.getAttribute("aria-level"), row.textContent?.trim()]));
  await expect.poll(names).toEqual([
    ["1", "acme-api"],
    ["2", "HEAD (Current Branch)"],
    ["2", "Remote"],
    ["3", "origin"],
    ["4", "other"],
    ["1", "acme-web"],
    ["2", "HEAD (Current Branch)"],
    ["2", "Local"],
    ["3", "releasecurrent"],
    ["3", "topic"],
    ["2", "Remote"],
    ["3", "origin"],
    ["4", "dev"],
  ]);
  await expect(page.getByRole("button", { name: "Group by Repository", exact: true })).toHaveCount(0);
  await tree.screenshot({ path: testInfo.outputPath("branches-by-repository.png") });
  await tree.getByRole("treeitem", { name: "release current", exact: true }).dblclick();
  await expect(git.getByRole("option", { name: /Linked repository commit/ })).toBeVisible();
  await expect(git.getByRole("option", { name: /Primary repository commit/ })).toHaveCount(0);
  await expect(tree.getByRole("treeitem", { name: "acme-api", exact: true })).toBeVisible();
});

test("Git workbench rolls back only the selected untracked file", async ({ workbench: page }) => {
  test.skip(process.env.VITE_OPENIDEA_GIT_WORKBENCH !== "1", "Requires the Git workbench build");
  await openGitLog(page, false);
  const path = "/dev/acme-web/new.txt";
  await page.evaluate(async (path) => {
    const h = window.__ipc.handlers;
    h.vcs_status_paths = ({ paths }) =>
      (h.vcs_status!({}) as { path: string }[]).filter((file) => (paths as string[]).includes(file.path));
    h.fs_delete = () => {
      const current = h.vcs_status!({}) as { path: string }[];
      h.vcs_status = () => current.filter((file) => file.path !== path);
      return null;
    };
    const uiModule = "/src/features/vcs/commitUi.ts";
    const { openCommit } = await import(/* @vite-ignore */ uiModule);
    await openCommit();
  }, path);
  const commit = page.getByRole("region", { name: "Commit", exact: true });
  const file = commit.getByRole("treeitem", { name: /new\.txt/ });
  await file.click();
  await commit.getByRole("button", { name: "Rollback…", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: "Rollback Changes" });
  await expect(dialog.getByRole("checkbox", { name: "Include new.txt" })).toBeChecked();
  await expect(dialog.getByText("Selected untracked files will be moved to the Trash.")).toBeVisible();
  await expect(dialog.getByRole("checkbox", { name: "Include package.json" })).toHaveCount(0);
  expect(await ipcCalls(page, "fs_delete")).toEqual([]);
  await dialog.getByRole("button", { name: "Rollback", exact: true }).click();
  await expect.poll(() => ipcCalls(page, "fs_delete")).toEqual([{ path, permanently: false }]);
  await expect(file).toHaveCount(0);
  expect(await ipcCalls(page, "vcs_discard")).toEqual([]);
});

test("Git workbench validates a mixed rollback before writing any changes", async ({ workbench: page }) => {
  test.skip(process.env.VITE_OPENIDEA_GIT_WORKBENCH !== "1", "Requires the Git workbench build");
  await openGitLog(page, false);
  await page.evaluate(async () => {
    const h = window.__ipc.handlers;
    h.vcs_diff_entries = () => [];
    h.vcs_status_paths = () =>
      (h.vcs_status!({}) as { path: string; staged: string | null; unstaged: string | null }[])
        .filter((file) => file.path === "/dev/acme-web/new.txt")
        .map((file) => ({ ...file, staged: "added", unstaged: null }));
    const actionsModule = "/src/platform/actions.ts";
    const { executeAction } = await import(/* @vite-ignore */ actionsModule);
    await executeAction("vcs.rollback", ["/dev/acme-web/new.txt", "/dev/acme-web/package.json"]);
  });
  const dialog = page.getByRole("dialog", { name: "Rollback Changes" });
  await expect(dialog.getByRole("checkbox", { name: "Include new.txt" })).toBeChecked();
  await expect(dialog.getByRole("checkbox", { name: "Include package.json" })).toBeChecked();
  await dialog.getByRole("button", { name: "Rollback", exact: true }).click();
  await expect(page.getByText(/File status changed.*new\.txt/)).toBeVisible();
  expect(await ipcCalls(page, "vcs_discard")).toEqual([]);
  expect(await ipcCalls(page, "vcs_unstage")).toEqual([]);
  expect(await ipcCalls(page, "fs_delete")).toEqual([]);
});

test("New Branch on a commit with several branches suggests no name and keeps the selected commit", async ({
  workbench: page,
}) => {
  await openGitLog(page);
  await page.getByRole("option", { name: /Linked repository commit/ }).click({ button: "right" });
  await page.getByRole("menuitem", { name: /^New Branch…/ }).click();
  const dialog = page.getByRole("dialog", { name: /Create New Branch from/ });
  const input = dialog.getByRole("textbox", { name: "New branch name:" });
  // `origin/dev`, `topic` and `release` all point at it: no single name to suggest.
  await expect(input).toHaveValue("");
  await input.fill("hotfix");
  await dialog.getByRole("button", { name: "Create", exact: true }).click();
  await expect
    .poll(() => ipcCalls(page, "vcs_create_branch"))
    .toMatchObject([{ repo: "/dev/acme-web", name: "hotfix", start: "1".repeat(40) }]);
});

test("Git workbench opens the clicked workspace location from its context menus", async ({
  workbench: page,
}, testInfo) => {
  test.skip(process.env.VITE_OPENIDEA_GIT_WORKBENCH !== "1", "Requires the Git workbench build");
  await openGitLog(page, false);
  await page.evaluate(async () => {
    const handlers = window.__ipc.handlers;
    handlers["plugin:opener|reveal_item_in_dir"] = () => null;
    handlers.fs_open_with_system = () => null;
    handlers.fs_entry_kind = () => "dir";
    handlers.term_list = () => [];
    handlers.term_default_shell = () => "pwsh.exe";
    handlers.term_available_shells = () => ["pwsh.exe"];
    handlers.term_spawn = ({ onOutput }) => {
      setTimeout(() => window.__ipc.send(onOutput, "OpenIDEA test terminal> "), 20);
      return { id: 1, title: "pwsh", pid: 1 };
    };
    handlers.term_resize = () => null;
    const uiModule = "/src/features/vcs/commitUi.ts";
    await (await import(/* @vite-ignore */ uiModule)).openCommit();
  });
  const changes = page.locator('[data-changes-tree="commit"]');
  const file = changes.getByRole("treeitem", { name: /package.json/ });
  const untracked = changes.getByRole("treeitem", { name: /new\.txt/ }).getByRole("checkbox");
  await expect(untracked).toBeChecked();
  await untracked.click();
  await page
    .getByRole("toolbar", { name: "Changes", exact: true })
    .getByRole("button", { name: "Refresh", exact: true })
    .click();
  await expect(untracked).not.toBeChecked();
  const menu = page.getByRole("menu", { name: "Context menu" });
  await file.click({ button: "right" });
  await expect(menu.getByRole("menuitem", { name: "Open in Terminal", exact: true })).toBeVisible();
  await page.screenshot({ path: testInfo.outputPath("commit-context-menu.png"), animations: "disabled" });
  await menu.getByRole("menuitem", { name: "Open in Explorer", exact: true }).click();
  await expect
    .poll(() => ipcCalls(page, "plugin:opener|reveal_item_in_dir"))
    .toMatchObject([{ paths: ["/dev/acme-web/package.json"] }]);
  const linked = changes
    .getByRole("treeitem", { name: /acme-web/ })
    .filter({
      has: page.getByRole("button", { name: "Show Git Log" }),
    })
    .first();
  await linked.getByRole("button", { name: "Show Git Log" }).click();
  await page.getByRole("option", { name: /Linked repository commit/ }).click({ button: "right" });
  await menu.getByRole("menuitem", { name: "Open in Terminal", exact: true }).click();
  await expect.poll(() => ipcCalls(page, "term_spawn")).toMatchObject([{ options: { cwd: "/dev/acme-web" } }]);
  const terminal = page.getByRole("region", { name: "Terminal", exact: true });
  await expect(terminal.locator(".xterm-rows")).toContainText("OpenIDEA test terminal");
  await page.getByRole("button", { name: "Project", exact: true }).first().click();
  const project = page.getByRole("tree", { name: "Project" });
  await project
    .getByRole("treeitem", { name: /acme-api/ })
    .first()
    .click({ button: "right" });
  await expect(menu.getByRole("menuitem", { name: "Open in Terminal", exact: true })).toBeVisible();
  await page.screenshot({ path: testInfo.outputPath("project-context-menu.png"), animations: "disabled" });
  await menu.getByRole("menuitem", { name: "Open in Explorer", exact: true }).click();
  await expect.poll(() => ipcCalls(page, "fs_open_with_system")).toMatchObject([{ path: "/dev/acme-api" }]);
});

test("checks out either a local branch or the detached revision from a commit", async ({ workbench: page }) => {
  await openGitLog(page);
  const linked = page.getByRole("option", { name: /Linked repository commit/ });
  await linked.click({ button: "right" });
  await page.getByRole("menuitem", { name: "Checkout", exact: true }).hover();
  const branch = page.getByRole("menuitem", { name: "topic", exact: true });
  await expect(branch).toBeVisible();
  await expect(page.getByRole("menuitem", { name: "release", exact: true })).toHaveCount(0);
  await expect(page.getByRole("menuitem", { name: "origin/dev", exact: true })).toHaveCount(0);
  await branch.click();
  await linked.click({ button: "right" });
  await page.getByRole("menuitem", { name: "Checkout", exact: true }).hover();
  await page.getByRole("menuitem", { name: "Revision '11111111'", exact: true }).click();
  await expect
    .poll(() => ipcCalls(page, "vcs_checkout"))
    .toMatchObject([
      { repo: "/dev/acme-web", branch: "refs/heads/topic" },
      { repo: "/dev/acme-web", branch: `${"1".repeat(40)}^{commit}` },
    ]);

  await page.getByRole("option", { name: /Primary repository commit/ }).click({ button: "right" });
  await expect(page.getByRole("menuitem", { name: "Checkout Revision '11111111'", exact: true })).toBeVisible();
});

test.describe("phone log branch actions", () => {
  test.use({ hasTouch: true, isMobile: true, viewport: { width: 375, height: 667 } });

  test("the branch menu targets the linked branch without advancing to commits", async ({ page }) => {
    await page.goto("/");
    await page.locator("[data-mobile-shell]").waitFor();
    await openGitLog(page);
    const tree = page.getByRole("tree", { name: "Branches" });
    await tree.getByRole("treeitem", { name: /topic/ }).click({ button: "right" });
    await expect(tree).toBeVisible();
    await page.getByRole("menuitem", { name: "Checkout", exact: true }).tap();
    await expect
      .poll(() => ipcCalls(page, "vcs_checkout"))
      .toMatchObject([{ repo: "/dev/acme-web", branch: "refs/heads/topic" }]);
  });
});
