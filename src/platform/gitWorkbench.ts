export const gitWorkbench = import.meta.env.VITE_OPENIDEA_GIT_WORKBENCH === "1";

const settingsPages = new Set([
  "appearance",
  "general",
  "general.language",
  "general.dateFormats",
  "keymap",
  "editor",
  "editor.general",
  "editor.font",
  "editor.files",
  "editor.fileEncodings",
  "editor.colorScheme",
  "editor.colorScheme.general",
  "editor.codeStyle",
  "editor.codeStyle.other",
  "editor.vim",
  "vcs",
  "vcs.git",
  "vcs.commit",
  "vcs.confirmation",
  "vcs.mappings",
  "vcs.changelists",
  "vcs.shelf",
  "vcs.log",
  "tools.terminal",
]);

export const showWorkbenchSettingsPage = (id: string) => !gitWorkbench || settingsPages.has(id);
