import type { App } from "obsidian";
import { PluginSettingTab } from "obsidian";
import type { Plugin } from "obsidian";
import type { HomeContext } from "../../application/ports";
import {
  renderAdvanced,
  renderCanvas,
  renderGeneral,
  renderProjects,
  renderRamos,
  renderScheme,
  renderVikunja,
} from "./sections";
import { applyThemePreferences } from "../theme";

/** Pestaña de ajustes: todas las secciones operan sobre el HomeContext. */
export class SettingsTab extends PluginSettingTab {
  constructor(
    app: App,
    plugin: Plugin,
    private readonly container: HomeContext,
  ) {
    super(app, plugin);
  }

  display(): void {
    const root = this.containerEl;
    applyThemePreferences(root, this.container.device?.get());
    root.empty();
    root.classList.add("nv-settings");
    renderGeneral(root, this.container.device);
    renderScheme(root, this.container);
    renderCanvas(root, this.container.layout, this.container.notifier);
    renderProjects(root, this.container);
    renderRamos(root, this.container);
    renderVikunja(root, this.container);
    renderAdvanced(root, this.container);
  }
}
