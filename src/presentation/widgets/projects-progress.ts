// Accesorio "Progreso de proyectos": avance de cada proyecto de Vikunja
// (tareas hechas/total, barra, próxima fecha y atrasadas). Solo presentación
// sobre `VikunjaGateway`; nunca toca Obsidian ni el DOM global.

import type { VikunjaProject } from "../../domain/policies/vikunja";
import { projectProgress, type ProjectProgress } from "../../domain/policies/vikunja";
import type { WidgetContext, WidgetHandle } from "../types";
import { el } from "../ui/modal";

export const DEFAULT_PROGRESS_LIMIT = 5;
const DEFAULT_REFRESH_SECONDS = 60;
const REFRESH_MS = DEFAULT_REFRESH_SECONDS * 1000;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** Entero positivo de `config.limit`, o el default. */
export function parseProgressLimit(value: unknown): number {
  return typeof value === "number" && Number.isInteger(value) && value > 0
    ? value
    : DEFAULT_PROGRESS_LIMIT;
}

function parseSortMode(value: unknown): "order" | "progress" | "name" {
  return value === "progress" || value === "name" ? value : "order";
}

function parseRefreshMs(value: unknown): number {
  const seconds =
    typeof value === "number" && Number.isFinite(value) ? value : DEFAULT_REFRESH_SECONDS;
  return Math.min(3600, Math.max(5, Math.round(seconds))) * 1000;
}

interface Row {
  project: VikunjaProject;
  progress: ProjectProgress;
}

export function createProjectsProgressWidget(context: WidgetContext): WidgetHandle {
  const { instance, services } = context;
  const config = isRecord(instance.config) ? instance.config : {};
  const limit = parseProgressLimit(config.limit);
  const sortMode = parseSortMode(config.sort);
  const hideCompletedProjects = config.hideCompletedProjects === true;
  const showCounts = config.showCounts !== false;
  const showNextDue = config.showNextDue !== false;
  const showOverdue = config.showOverdue !== false;
  const refreshMs = parseRefreshMs(config.refreshSeconds);

  const root = el("div", "nv-projects-progress necros-home");
  const header = el("header", "nv-header");
  const heading = el("h2", "nv-heading", "Proyectos");
  const actions = el("div", "nv-header-actions");
  const refreshButton = el("button", "nv-progress__refresh", "Actualizar");
  refreshButton.type = "button";
  actions.appendChild(refreshButton);
  header.append(heading, actions);
  const body = el("div", "nv-progress__body");
  root.append(header, body);

  let disposed = false;
  let errorMessage = "";
  let lastReported = "";
  let loading = false;
  let pendingReload = false;

  const reportError = (error: unknown): void => {
    if (disposed) return;
    const wrapped = error instanceof Error ? error : new Error(String(error));
    if (wrapped.message === lastReported) return;
    lastReported = wrapped.message;
    services.notifier?.error?.(`Proyectos: ${wrapped.message}`);
  };

  const render = (rows: Row[]): void => {
    if (disposed) return;
    body.replaceChildren();
    if (!services.vikunja) {
      body.appendChild(el("p", "nv-empty", "Vikunja no está disponible en este entorno."));
      return;
    }
    if (!services.vikunja.configured()) {
      body.appendChild(
        el(
          "p",
          "nv-empty",
          "Vikunja no configurado: agregá la URL y el token en Ajustes → Vikunja.",
        ),
      );
      return;
    }
    if (errorMessage !== "") {
      body.appendChild(el("p", "nv-error", errorMessage));
      return;
    }
    if (rows.length === 0) {
      body.appendChild(el("p", "nv-empty", "Sin proyectos en Vikunja."));
      return;
    }

    const list = el("div", "nv-progress__list");
    for (const { project, progress } of rows) {
      const card = el("article", "nv-progress__card");
      card.dataset.nvProject = String(project.id);

      const top = el("div", "nv-progress__top");
      top.appendChild(el("h3", "nv-progress__name", project.title));
      top.appendChild(el("span", "nv-progress__percent", `${progress.percent}%`));
      card.appendChild(top);

      const bar = el("div", "nv-progress__bar");
      bar.setAttribute("role", "progressbar");
      bar.setAttribute("aria-valuemin", "0");
      bar.setAttribute("aria-valuemax", "100");
      bar.setAttribute("aria-valuenow", String(progress.percent));
      bar.setAttribute("aria-label", `Avance de ${project.title}`);
      const fill = el("span", "nv-progress__fill");
      fill.style.width = `${progress.percent}%`;
      if (progress.percent >= 100) fill.dataset.complete = "true";
      bar.appendChild(fill);
      card.appendChild(bar);

      const meta = el("div", "nv-progress__meta");
      if (showCounts) {
        meta.appendChild(
          el("span", "nv-progress__count", `${progress.done} de ${progress.total} tareas`),
        );
      }
      if (showNextDue && progress.nextDue) {
        meta.appendChild(el("span", "nv-progress__due", `Próxima: ${progress.nextDue}`));
      }
      if (showOverdue && progress.overdue > 0) {
        const overdue = el(
          "span",
          "nv-progress__overdue",
          `${progress.overdue} atrasada${progress.overdue === 1 ? "" : "s"}`,
        );
        meta.appendChild(overdue);
      }
      if (meta.childElementCount > 0) card.appendChild(meta);
      list.appendChild(card);
    }
    body.appendChild(list);
  };

  const load = async (): Promise<void> => {
    if (disposed) return;
    if (loading) {
      // Pedidos de sync/refresh durante una carga en curso no se descartan.
      pendingReload = true;
      return;
    }
    loading = true;
    errorMessage = "";
    try {
      if (!services.vikunja?.configured()) {
        render([]);
        return;
      }
      const projects = await services.vikunja.listProjects();
      if (disposed) return;
      const selected = projects.slice(0, limit);
      const boards = await Promise.all(
        selected.map(async (project) => ({
          project,
          board: await services.vikunja.listBoard(String(project.id)),
        })),
      );
      if (disposed) return;
      let rows: Row[] = boards.map(({ project, board }) => ({
        project,
        progress: projectProgress(board.tasks),
      }));
      if (hideCompletedProjects) {
        rows = rows.filter((row) => row.progress.percent < 100);
      }
      if (sortMode === "progress") {
        rows.sort(
          (a, b) =>
            b.progress.percent - a.progress.percent ||
            a.project.title.localeCompare(b.project.title),
        );
      } else if (sortMode === "name") {
        rows.sort((a, b) => a.project.title.localeCompare(b.project.title));
      }
      lastReported = "";
      render(rows);
    } catch (error) {
      errorMessage = `No se pudo cargar el progreso: ${
        error instanceof Error ? error.message : String(error)
      }`;
      if (!disposed) render([]);
      reportError(error);
    } finally {
      loading = false;
      if (pendingReload) {
        pendingReload = false;
        if (!disposed) void load();
      }
    }
  };

  refreshButton.addEventListener("click", () => {
    void (async () => {
      try {
        await services.vikunja?.syncNow?.();
      } catch {
        // el error de red se refleja en la próxima carga
      }
      await load();
    })();
  });
  const onVisibility = (): void => {
    if (!document.hidden) void load();
  };
  document.addEventListener("visibilitychange", onVisibility);
  const unsubscribeGateway = services.vikunja?.subscribe?.(() => {
    if (!disposed) void load();
  });
  const timer = setInterval(() => {
    if (!document.hidden) void load();
  }, refreshMs);

  void load();

  return {
    element: root,
    dispose: () => {
      disposed = true;
      clearInterval(timer);
      document.removeEventListener("visibilitychange", onVisibility);
      unsubscribeGateway?.();
      root.replaceChildren();
      root.remove();
    },
  };
}
