import type { ComponentType } from "react";
import { installLocaleSync } from "./features/app/locale";
import { activate as projectTrust } from "./features/project-trust";
import { activateSettingsWindow } from "./features/settings/settingsWindow";
import { SettingsWindow } from "./features/settings/window/SettingsWindow";
import { activateAskpassPrompts } from "./features/ssh/askpassPrompts";
import { activateSettingsPages as vcsPages } from "./features/vcs/settingsPages";
import { activateSettingsPages as vimPages } from "./features/vim/settingsPages";
import { activateList } from "./windowBoot";
import { provideEmbeddedTerminal } from "./workbench/contributions";

/** The embedded terminal of the agents' Sign In dialog, loaded on first use. */
function embeddedTerminal(): () => void {
  provideEmbeddedTerminal(async (host, options) =>
    (await import("./features/terminal/loader"))
      .loadTerminalRuntime()
      .then((rt) => rt.createEmbeddedTerminal(host, options)),
  );
  return () => provideEmbeddedTerminal(undefined);
}

/**
 * Native Settings window of project window `parent`: only the settings pages
 * (no workbench, project services, CodeMirror editors or tool windows).
 */
export async function bootSettingsWindow(parent: string): Promise<ComponentType> {
  const extraPages: Parameters<typeof activateList>[1] =
    import.meta.env.VITE_OPENIDEA_GIT_WORKBENCH === "1" ? [["vim.settings", vimPages]] : await fullSettingsPages();
  activateList("settings pages", [
    ["project-trust", projectTrust],
    ["locale", installLocaleSync],
    ["settings", () => activateSettingsWindow(parent)],
    ...extraPages,
    ["vcs", vcsPages],
    // Test Connection may ask for an SSH key's passphrase here.
    ["askpass", activateAskpassPrompts],
  ]);
  return SettingsWindow;
}

async function fullSettingsPages(): Promise<Parameters<typeof activateList>[1]> {
  const [deferred, plugins, agents, database] = await Promise.all([
    import("./features/deferredSettingsPages"),
    import("./features/plugins/settingsPages"),
    import("./features/agents/settingsPages"),
    import("./features/database/settingsPages"),
  ]);
  return [
    ...deferred.deferredSettingsPages,
    ["plugins", plugins.activateSettingsPages],
    ["agents", agents.activateSettingsPages],
    ["terminal", embeddedTerminal],
    ["database", database.activateSettingsPages],
  ];
}
