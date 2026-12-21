// Accesorio de estadísticas: delega el cálculo al dominio. El primer render
// es síncrono para no dejar el frame vacío tras el velo de arranque; los
// refrescos posteriores vienen por suscripción. Solo usa servicios del
// contexto; nunca toca app.vault ni metadataCache.

import { computeStats, type HomeStats } from "../../domain/policies/stats";
import type { WidgetContext, WidgetHandle } from "../types";

type Metric = { id: string; label: string; value: (stats: HomeStats) => string };

/** Seis métricas, en el orden esperado por la UI. `withType` se convierte a porcentaje. */
const METRICS: readonly Metric[] = [
  { id: "total", label: "Total", value: (stats) => String(stats.total) },
  { id: "pinned", label: "Fijados", value: (stats) => String(stats.pinned) },
  { id: "closed", label: "Cerrados", value: (stats) => String(stats.closed) },
  { id: "academic", label: "Académicos", value: (stats) => String(stats.academic) },
  { id: "dailyThisMonth", label: "Diarias del mes", value: (stats) => String(stats.dailyThisMonth) },
  {
    id: "typePercent",
    label: "% con type",
    value: (stats) =>
      `${stats.total > 0 ? Math.round((stats.withType / stats.total) * 100) : 0}%`,
  },
];

const ALL_METRIC_IDS = METRICS.map((metric) => metric.id);

function parseMetrics(value: unknown): Set<string> {
  if (value === undefined) return new Set(ALL_METRIC_IDS);
  if (!Array.isArray(value)) return new Set(ALL_METRIC_IDS);
  const valid = new Set(ALL_METRIC_IDS);
  return new Set(
    value.filter((id): id is string => typeof id === "string" && valid.has(id)),
  );
}

function render(container: HTMLElement, stats: HomeStats, selected: ReadonlySet<string>): void {
  container.replaceChildren();
  if (selected.size === 0) {
    const empty = document.createElement("p");
    empty.className = "nv-stats__empty";
    empty.textContent = "Sin métricas seleccionadas.";
    container.appendChild(empty);
    return;
  }
  for (const metric of METRICS) {
    if (!selected.has(metric.id)) continue;
    const card = document.createElement("div");
    card.className = "nv-stats__metric";

    const value = document.createElement("span");
    value.className = "nv-stats__value";
    value.textContent = metric.value(stats);

    const label = document.createElement("span");
    label.className = "nv-stats__label";
    label.textContent = metric.label;

    card.append(value, label);
    container.appendChild(card);
  }
}

export function createStatsWidget(context: WidgetContext): WidgetHandle {
  const config =
    typeof context.instance.config === "object" &&
    context.instance.config !== null &&
    !Array.isArray(context.instance.config)
      ? context.instance.config
      : {};
  const selectedMetrics = parseMetrics(config.metrics);
  const academicBase =
    typeof config.academicBase === "string" ? config.academicBase.trim() : "";
  const dailyBase = typeof config.dailyBase === "string" ? config.dailyBase.trim() : "";

  const element = document.createElement("div");
  element.className = "nv-stats";

  const grid = document.createElement("div");
  grid.className = "nv-stats__grid";
  element.appendChild(grid);

  let disposed = false;

  const compute = (): void => {
    if (disposed) return;
    const { pages, canvas, clock } = context.services;
    const stats =
      academicBase === "" && dailyBase === ""
        ? computeStats(pages.all(), canvas.layout(), clock.today())
        : computeStats(pages.all(), canvas.layout(), clock.today(), {
            academicBase,
            dailyBase,
          });
    render(grid, stats, selectedMetrics);
  };

  const unsubscribes: Array<() => void> = [
    context.services.pages?.subscribe?.(compute) ?? (() => {}),
    context.services.canvas?.subscribe?.(compute) ?? (() => {}),
  ];

  compute();

  return {
    element,
    dispose: () => {
      if (disposed) return;
      disposed = true;
      for (const unsubscribe of unsubscribes) unsubscribe();
      element.remove();
    },
  };
}
