// Accesorio "Nota de hoy": acceso rápido a la nota diaria del vault.
// Solo conoce `services.daily`; no toca `app.vault` ni `metadataCache`.

import type { WidgetContext, WidgetHandle } from "../types";

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export function createTodayWidget(context: WidgetContext): WidgetHandle {
  const config = isRecord(context.instance.config) ? context.instance.config : {};
  const label =
    typeof config.label === "string" && config.label.trim() !== ""
      ? config.label.trim()
      : "Abrir nota de hoy";
  const showDate = config.showDate !== false;

  const element = document.createElement("div");
  element.className = "nv-today-widget";

  const button = document.createElement("button");
  button.type = "button";
  button.className = "nv-today__open";
  // La fecha es metadato: mono y tabular; el resto queda en la voz de interfaz.
  const text = document.createElement("span");
  text.className = "nv-today__text";
  const date = document.createElement("span");
  date.className = "nv-today__date";
  date.textContent = context.services.daily.todayDay();
  const renderLabel = (): void => {
    text.replaceChildren(label);
    if (showDate) {
      text.append(" · ", date);
    }
  };
  renderLabel();
  button.appendChild(text);
  element.appendChild(button);

  let disposed = false;
  let error: HTMLElement | null = null;

  const updateDate = (): void => {
    if (disposed) return;
    date.textContent = context.services.daily.todayDay();
  };
  const onVisibility = (): void => {
    if (!document.hidden) updateDate();
  };
  document.addEventListener("visibilitychange", onVisibility);
  const timer = setInterval(updateDate, 60_000);

  const clearError = (): void => {
    if (error) {
      error.remove();
      error = null;
    }
  };

  const showError = (reason: unknown): void => {
    if (disposed) return;
    clearError();
    error = document.createElement("div");
    error.className = "nv-today__error";
    error.setAttribute("role", "alert");
    error.textContent = reason instanceof Error ? reason.message : String(reason);
    element.appendChild(error);
  };

  const onClick = (): void => {
    try {
      void context.services.daily.openToday().then(clearError, showError);
    } catch (reason) {
      showError(reason);
    }
  };

  button.addEventListener("click", onClick);

  return {
    element,
    dispose: (): void => {
      if (disposed) return;
      disposed = true;
      clearInterval(timer);
      document.removeEventListener("visibilitychange", onVisibility);
      button.removeEventListener("click", onClick);
      clearError();
      element.remove();
    },
  };
}
