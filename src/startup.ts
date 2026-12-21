import { VIEW_TYPE_HOME } from "./constants";

/**
 * Decide si hay que abrir la home al arrancar.
 * No abre si el usuario lo desactivó o si Obsidian ya restauró una vista home.
 */
export function shouldOpenHome(
  openOnStartup: boolean,
  openViewTypes: readonly string[],
): boolean {
  if (!openOnStartup) return false;
  return !openViewTypes.includes(VIEW_TYPE_HOME);
}
