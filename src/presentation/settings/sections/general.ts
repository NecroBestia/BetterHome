import type { DeviceSettingsRepository } from "../../../domain/ports";
import { associateLabel, el } from "../../ui/modal";

/** Sección General: arranque, Daily Notes y depuración (preferencias locales). */
export function renderGeneral(container: HTMLElement, device: DeviceSettingsRepository): void {
  const section = el("div", "nv-settings__section");
  section.appendChild(el("h3", "nv-settings__title", "General"));

  const settings = device.get();

  const addRow = (labelText: string, control: HTMLElement, name?: string): void => {
    const row = el("div", "nv-settings__row");
    const label = el("label", "nv-settings__label", labelText);
    associateLabel(label, control);
    row.appendChild(label);
    if (name) control.dataset.nvSetting = name;
    row.appendChild(control);
    section.appendChild(row);
  };

  const startup = el("input", "nv-settings__input");
  startup.type = "checkbox";
  startup.checked = settings.openOnStartup;
  startup.addEventListener("change", () => {
    void device.update({ openOnStartup: startup.checked });
  });
  addRow("Abrir BetterHome al iniciar", startup, "openOnStartup");

  const select = el("select", "nv-settings__input");
  for (const [value, text] of [
    ["new-tab", "Nueva pestaña"],
    ["replace-active", "Reemplazar pestaña vacía"],
  ] as const) {
    const option = el("option", undefined, text);
    option.value = value;
    select.appendChild(option);
  }
  select.value = settings.startupMode;
  select.addEventListener("change", () => {
    void device.update({ startupMode: select.value as "new-tab" | "replace-active" });
  });
  addRow("Modo de apertura", select, "startupMode");

  section.appendChild(el("h4", "nv-settings__subtitle", "Apariencia"));
  const themeSelect = el("select", "nv-settings__input");
  for (const [value, text] of [
    ["system", "Seguir tema de Obsidian"],
    ["dark", "Oscuro"],
    ["light", "Claro"],
  ] as const) {
    const option = el("option", undefined, text);
    option.value = value;
    themeSelect.appendChild(option);
  }
  themeSelect.value = settings.theme;
  themeSelect.addEventListener("change", () => {
    void device.update({ theme: themeSelect.value as typeof settings.theme });
  });
  addRow("Tema", themeSelect, "theme");

  const accentSelect = el("select", "nv-settings__input");
  for (const [value, text] of [
    ["theme", "Seguir tema de Obsidian"],
    ["amber", "Ámbar"],
    ["teal", "Turquesa"],
    ["violet", "Violeta"],
    ["rose", "Rosa"],
  ] as const) {
    const option = el("option", undefined, text);
    option.value = value;
    accentSelect.appendChild(option);
  }
  accentSelect.value = settings.accent;
  accentSelect.addEventListener("change", () => {
    void device.update({ accent: accentSelect.value as typeof settings.accent });
  });
  addRow("Acento", accentSelect, "accent");

  section.appendChild(el("h4", "nv-settings__subtitle", "Daily Notes"));

  const useCore = el("input", "nv-settings__input");
  useCore.type = "checkbox";
  useCore.checked = settings.daily.useCorePlugin;
  useCore.addEventListener("change", () => {
    void device.update({ daily: { useCorePlugin: useCore.checked } });
  });
  addRow("Usar el plugin core Daily Notes", useCore, "daily:useCorePlugin");

  const folder = el("input", "nv-settings__input");
  folder.type = "text";
  folder.value = settings.daily.folder;
  folder.addEventListener("change", () => {
    void device.update({ daily: { folder: folder.value } });
  });
  addRow("Carpeta de diarias (modo manual)", folder, "daily:folder");

  const format = el("input", "nv-settings__input");
  format.type = "text";
  format.value = settings.daily.format;
  format.addEventListener("change", () => {
    void device.update({ daily: { format: format.value } });
  });
  addRow("Formato de fecha", format, "daily:format");

  section.appendChild(el("h4", "nv-settings__subtitle", "Diagnóstico"));

  const debug = el("input", "nv-settings__input");
  debug.type = "checkbox";
  debug.checked = settings.debug;
  debug.addEventListener("change", () => {
    void device.update({ debug: debug.checked });
  });
  addRow("Modo depuración", debug, "debug");

  container.appendChild(section);
}
