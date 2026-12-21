import { Plugin } from "obsidian";
import { createContainer, type Container } from "./composition/container";
import { VIEW_TYPE_HOME } from "./constants";
import { registerTasksBlock } from "./embed";
import { registerKanbanMigrationCommand } from "./migrations/kanban-command";
import { registerLegacyCommand } from "./migrations/legacy-command";
import { registerVikunjaMigrationCommand } from "./migrations/vikunja-command";
import { HomeView } from "./presentation/home-view";
import { SettingsTab } from "./presentation/settings/settings-tab";
import { shouldOpenHome } from "./startup";

export default class BetterHomePlugin extends Plugin {
  private container: Container | null = null;

  async onload(): Promise<void> {
    const container = await createContainer(this);
    this.container = container;

    this.registerView(VIEW_TYPE_HOME, (leaf) => new HomeView(leaf, container));
    this.addSettingTab(new SettingsTab(this.app, this, container));

    this.addCommand({
      id: "open-better-home",
      name: "Abrir BetterHome",
      callback: () => void this.activateHome(),
    });

    registerTasksBlock(this, container.tasks);
    registerKanbanMigrationCommand(this, {
      app: this.app,
      vault: container.vault,
      notifier: container.notifier,
    });
    registerLegacyCommand(this, container);
    registerVikunjaMigrationCommand(this, container);

    this.app.workspace.onLayoutReady(() => {
      const open = shouldOpenHome(
        container.device.get().openOnStartup,
        this.app.workspace.getLeavesOfType(VIEW_TYPE_HOME).map(() => VIEW_TYPE_HOME),
      );
      if (open) void this.activateHome();
    });
  }

  private async activateHome(): Promise<void> {
    const workspace = this.app.workspace;
    const existing = workspace.getLeavesOfType(VIEW_TYPE_HOME);
    if (existing.length > 0) {
      await workspace.revealLeaf(existing[0]!);
      return;
    }
    // `replace-active` reusa la pestaña activa (p. ej. la vacía del arranque)
    // en vez de abrir siempre una nueva.
    const leaf =
      this.container?.device.get().startupMode === "replace-active"
        ? workspace.getLeaf(false)
        : workspace.getLeaf(true);
    await leaf.setViewState({ type: VIEW_TYPE_HOME, active: true });
  }

  async onunload(): Promise<void> {
    // Los widgets se destruyen en HomeView.onClose; el container es del plugin.
    this.container?.dispose();
    this.container = null;
  }
}
