import type { GridSpec } from "../../domain/layout";

export interface CellMetrics {
  cellWidth: number;
  rowStep: number;
  rowHeight: number;
  gap: number;
  columns: number;
}

/** Medidas de una celda en función del ancho disponible. */
export function cellMetrics(grid: GridSpec, totalWidth: number): CellMetrics {
  const usable = Math.max(0, totalWidth - (grid.columns - 1) * grid.gap);
  return {
    cellWidth: usable / grid.columns,
    rowStep: grid.rowHeight + grid.gap,
    rowHeight: grid.rowHeight,
    gap: grid.gap,
    columns: grid.columns,
  };
}

/** Aplica el rect de grilla como posición absoluta en px. */
export function applyRectStyle(
  element: HTMLElement,
  rect: { x: number; y: number; w: number; h: number },
  metrics: CellMetrics,
): void {
  element.style.left = `${rect.x * (metrics.cellWidth + metrics.gap)}px`;
  element.style.top = `${rect.y * metrics.rowStep}px`;
  element.style.width = `${rect.w * metrics.cellWidth + (rect.w - 1) * metrics.gap}px`;
  element.style.height = `${rect.h * metrics.rowHeight + (rect.h - 1) * metrics.gap}px`;
}
