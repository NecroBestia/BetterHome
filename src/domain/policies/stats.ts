// Política de estadísticas: dominio puro, sin Obsidian ni DOM.
import type { HomeLayout } from "../layout";
import type { RamoStatus, VaultPage } from "../model";

/** Seis métricas del widget de estadísticas. `withType` es un conteo de notas. */
export interface HomeStats {
  total: number;
  pinned: number;
  closed: number;
  academic: number;
  dailyThisMonth: number;
  withType: number;
}

const CLOSED: readonly RamoStatus[] = ["completado", "archivado"];
const DAY = /^(\d{4})-(\d{2})-(\d{2})$/;

function normalize(path: string | undefined | null): string {
  return (path ?? "").replace(/^\/+|\/+$/g, "");
}

function isInFolder(page: VaultPage, base: string): boolean {
  const root = normalize(base);
  if (root === "") return true;
  const folder = normalize(page.folder);
  const path = normalize(page.path);
  return (
    folder === root ||
    folder.startsWith(`${root}/`) ||
    path === root ||
    path.startsWith(`${root}/`)
  );
}

export interface StatsFolderOverrides {
  academicBase?: string;
  dailyBase?: string;
}

/**
 * Calcula las métricas a partir del catálogo y del layout. Los ramos fijados y
 * cerrados salen del layout (fuente canónica de su estado); el resto, de las
 * páginas. `today` es YYYY-MM-DD. Los overrides no vacíos reemplazan las
 * carpetas académica/diaria del layout para ese widget.
 */
export function computeStats(
  pages: readonly VaultPage[],
  layout: HomeLayout,
  today: string,
  overrides: StatsFolderOverrides = {},
): HomeStats {
  const typeKey = layout.props?.type ?? "type";
  const academicBase =
    typeof overrides.academicBase === "string" && overrides.academicBase.trim() !== ""
      ? overrides.academicBase.trim()
      : layout.paths?.academic ?? "";
  const dailyBase =
    typeof overrides.dailyBase === "string" && overrides.dailyBase.trim() !== ""
      ? overrides.dailyBase.trim()
      : layout.paths?.daily ?? "";
  const monthPrefix = DAY.test(today) ? today.slice(0, 7) : "";

  let academic = 0;
  let dailyThisMonth = 0;
  let withType = 0;

  for (const page of pages) {
    if (isInFolder(page, academicBase)) academic += 1;

    const typeValue = page.frontmatter?.[typeKey];
    if (typeof typeValue === "string" && typeValue.trim().length > 0) withType += 1;

    if (isInFolder(page, dailyBase) && monthPrefix !== "") {
      const rawDay =
        typeof page.day === "string" && DAY.test(page.day) ? page.day : page.basename;
      if (
        typeof rawDay === "string" &&
        DAY.test(rawDay) &&
        rawDay.startsWith(`${monthPrefix}-`)
      ) {
        dailyThisMonth += 1;
      }
    }
  }

  const statuses = layout.ramos?.status ?? {};
  const closed = Object.values(statuses).filter((status) => CLOSED.includes(status)).length;
  const pinned = (layout.ramos?.pinned ?? []).length;

  return {
    total: pages.length,
    pinned,
    closed,
    academic,
    dailyThisMonth,
    withType,
  };
}
