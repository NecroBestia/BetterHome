// Política de grilla del canvas: dominio puro, sin Obsidian ni DOM.
import type { GridSpec, HomeLayout, WidgetInstance } from "../layout";

export interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

export type GridEdit =
  | { ok: true; layout: HomeLayout }
  | { ok: false; error: string };

const MIN_SIDE = 2;

function fail(error: string): GridEdit {
  return { ok: false, error };
}

/** Clon profundo de la config (objetos/arrays planos) para no compartir referencias. */
function cloneConfig(config: Record<string, unknown>): Record<string, unknown> {
  return JSON.parse(JSON.stringify(config)) as Record<string, unknown>;
}

/** Solape con área positiva: el contacto por bordes no cuenta. */
export function overlaps(a: Rect, b: Rect): boolean {
  return (
    a.x < b.x + b.w &&
    b.x < a.x + a.w &&
    a.y < b.y + b.h &&
    b.y < a.y + a.h
  );
}

/** ¿Cabe el rect en la grilla sin chocar con otros widgets? */
export function canPlace(
  rect: Rect,
  widgets: readonly WidgetInstance[],
  grid: GridSpec,
  excludeId?: string,
): boolean {
  if (![rect.x, rect.y, rect.w, rect.h].every(Number.isInteger)) return false;
  if (rect.x < 0 || rect.y < 0 || rect.w < 1 || rect.h < 1) return false;
  if (rect.w > grid.columns || rect.x + rect.w > grid.columns) return false;

  for (const other of widgets) {
    if (excludeId !== undefined && other.id === excludeId) continue;
    if (overlaps(rect, other)) return false;
  }
  return true;
}

/** Primer hueco libre en orden de filas; si no hay, al final del canvas. */
export function findFreeSpot(
  size: { w: number; h: number },
  widgets: readonly WidgetInstance[],
  grid: GridSpec,
): { x: number; y: number } {
  const fallbackY = widgets.reduce(
    (max, widget) => Math.max(max, widget.y + widget.h),
    0,
  );
  const { w, h } = size;
  if (!Number.isInteger(w) || !Number.isInteger(h) || w < 1 || h < 1 || w > grid.columns) {
    return { x: 0, y: fallbackY };
  }

  for (let y = 0; y <= fallbackY; y += 1) {
    for (let x = 0; x + w <= grid.columns; x += 1) {
      if (canPlace({ x, y, w, h }, widgets, grid)) return { x, y };
    }
  }
  return { x: 0, y: fallbackY };
}

/** Agrega una instancia: respeta su posición si es válida, si no busca hueco. */
export function addInstance(layout: HomeLayout, instance: WidgetInstance): GridEdit {
  if (instance.id.length === 0) return fail("id requerido");
  if (layout.widgets.some((widget) => widget.id === instance.id)) {
    return fail(`id duplicado: ${instance.id}`);
  }
  const { w, h } = instance;
  if (!Number.isInteger(w) || !Number.isInteger(h) || w < 1 || h < 1 || w > layout.grid.columns) {
    return fail("tamaño fuera de rango");
  }

  const spot = canPlace(instance, layout.widgets, layout.grid)
    ? { x: instance.x, y: instance.y }
    : findFreeSpot({ w, h }, layout.widgets, layout.grid);
  const created: WidgetInstance = {
    ...instance,
    x: spot.x,
    y: spot.y,
    config: cloneConfig(instance.config),
  };
  return { ok: true, layout: { ...layout, widgets: [...layout.widgets, created] } };
}

/** Quita una instancia sin mutar el layout recibido. */
export function removeInstance(layout: HomeLayout, id: string): HomeLayout {
  return { ...layout, widgets: layout.widgets.filter((widget) => widget.id !== id) };
}

/** Mueve una instancia; rechaza fuera de rango o solape con otra. */
export function moveInstance(
  layout: HomeLayout,
  id: string,
  x: number,
  y: number,
): GridEdit {
  const target = layout.widgets.find((widget) => widget.id === id);
  if (!target) return fail(`widget no encontrado: ${id}`);
  if (
    !Number.isInteger(x) ||
    !Number.isInteger(y) ||
    x < 0 ||
    y < 0 ||
    x + target.w > layout.grid.columns
  ) {
    return fail("coordenadas fuera de rango");
  }
  if (!canPlace({ x, y, w: target.w, h: target.h }, layout.widgets, layout.grid, id)) {
    return fail(`posición ocupada por otro widget: ${id}`);
  }
  const widgets = layout.widgets.map((widget) =>
    widget.id === id ? { ...widget, x, y } : widget,
  );
  return { ok: true, layout: { ...layout, widgets } };
}

/** Redimensiona una instancia: mínimo 2x2, máximo 12 columnas, sin colisiones. */
export function resizeInstance(
  layout: HomeLayout,
  id: string,
  w: number,
  h: number,
): GridEdit {
  const target = layout.widgets.find((widget) => widget.id === id);
  if (!target) return fail(`widget no encontrado: ${id}`);
  if (!Number.isInteger(w) || !Number.isInteger(h) || w < MIN_SIDE || h < MIN_SIDE) {
    return fail(`el tamaño mínimo es ${MIN_SIDE}x${MIN_SIDE}`);
  }
  if (w > layout.grid.columns) return fail(`el máximo es ${layout.grid.columns} columnas`);
  if (target.x + w > layout.grid.columns) return fail("ancho fuera de rango");
  if (!canPlace({ x: target.x, y: target.y, w, h }, layout.widgets, layout.grid, id)) {
    return fail(`posición ocupada por otro widget: ${id}`);
  }
  const widgets = layout.widgets.map((widget) =>
    widget.id === id ? { ...widget, w, h } : widget,
  );
  return { ok: true, layout: { ...layout, widgets } };
}

/** Duplica una instancia con id nuevo en el primer hueco disponible. */
export function duplicateInstance(
  layout: HomeLayout,
  id: string,
  newId: string,
): GridEdit {
  const source = layout.widgets.find((widget) => widget.id === id);
  if (!source) return fail(`widget no encontrado: ${id}`);
  if (newId.length === 0 || layout.widgets.some((widget) => widget.id === newId)) {
    return fail(`id duplicado: ${newId}`);
  }
  const spot = findFreeSpot(
    { w: source.w, h: source.h },
    layout.widgets,
    layout.grid,
  );
  const copy: WidgetInstance = {
    ...source,
    id: newId,
    x: spot.x,
    y: spot.y,
    config: cloneConfig(source.config),
  };
  return { ok: true, layout: { ...layout, widgets: [...layout.widgets, copy] } };
}
