/** Tarjeta que aísla el error de un accesorio sin tumbar el resto del canvas. */
export function createErrorCard(error: unknown): HTMLElement {
  const card = document.createElement("div");
  card.className = "nv-widget-error";
  card.setAttribute("role", "alert");

  const title = document.createElement("div");
  title.className = "nv-widget-error__title";
  title.textContent = "No se pudo cargar este accesorio";
  card.appendChild(title);

  const detail = document.createElement("div");
  detail.className = "nv-widget-error__message";
  detail.textContent = error instanceof Error ? error.message : String(error);
  card.appendChild(detail);

  return card;
}
