import type { DeviceSettings } from "../domain/device-settings";

/** Presets de acento hex (el ámbar histórico es el default). */
export const THEME_ACCENTS = {
  amber: "#d9a55a",
  teal: "#4fb3a9",
  violet: "#a78bfa",
  rose: "#e07a8a",
} as const;

export type ThemeAccent = keyof typeof THEME_ACCENTS;

/**
 * Aplica tema/acento globales a una raíz (vista o pestaña de ajustes).
 * `data-nv-theme`/`data-nv-accent` los consume `base.css`; con acento
 * `theme` se copia el `--interactive-accent` del tema (o el ámbar si no
 * está definido, p. ej. en tests).
 */
export function applyThemePreferences(
  root: HTMLElement,
  preferences: Pick<DeviceSettings, "theme" | "accent"> | undefined,
): void {
  if (!preferences) return;
  root.dataset.nvTheme = preferences.theme;
  root.dataset.nvAccent = preferences.accent;
  if (preferences.accent === "theme") {
    const fromTheme = getComputedStyle(document.body)
      .getPropertyValue("--interactive-accent")
      .trim();
    root.style.setProperty("--nv-accent", fromTheme || THEME_ACCENTS.amber);
  } else {
    root.style.removeProperty("--nv-accent");
  }
}
