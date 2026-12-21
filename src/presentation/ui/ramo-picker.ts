// Selector gráfico de ramos detectados: lista agrupada por semestre con
// buscador, sin Obsidian ni DOM global. Análogo al selector de carpetas:
// en vez de escribir el nombre y el semestre a mano, se elige de la lista
// y el formulario del alta manual se completa con los valores exactos.

import { el } from "./modal";

export interface RamoPickerOption {
  ramo: string;
  semestre: string;
}

export interface RamoPickerHandle {
  el: HTMLElement;
  open(): void;
  close(): void;
  toggle(): void;
  destroy(): void;
}

export function createRamoPicker(options: {
  /** Ramos detectados por la heurística (se deduplican por semestre/ramo). */
  ramos: readonly RamoPickerOption[];
  /** Se dispara al elegir un ramo; el panel se cierra. */
  onPick: (ramo: RamoPickerOption) => void;
}): RamoPickerHandle {
  const seen = new Set<string>();
  const groups = new Map<string, RamoPickerOption[]>();
  for (const { ramo, semestre } of options.ramos) {
    const name = ramo.trim();
    const term = semestre.trim();
    if (name === "" || term === "") continue;
    const key = `${term}/${name}`;
    if (seen.has(key)) continue;
    seen.add(key);
    const list = groups.get(term) ?? [];
    list.push({ ramo: name, semestre: term });
    groups.set(term, list);
  }
  for (const list of groups.values()) {
    list.sort((a, b) => a.ramo.localeCompare(b.ramo));
  }

  const root = el("div", "nv-ramo-picker");
  root.dataset.nvRamoPicker = "";
  root.hidden = true;

  const search = el("input", "nv-ramo-picker__search");
  search.type = "search";
  search.placeholder = "Buscar ramo…";
  search.dataset.nvRamoSearch = "";
  root.appendChild(search);

  const body = el("div", "nv-ramo-picker__body");
  root.appendChild(body);

  const render = (): void => {
    body.replaceChildren();
    const query = search.value.trim().toLowerCase();
    const matches = (list: RamoPickerOption[]): RamoPickerOption[] =>
      query === ""
        ? list
        : list.filter(
            (entry) =>
              entry.ramo.toLowerCase().includes(query) ||
              entry.semestre.toLowerCase().includes(query),
          );

    const anyMatch = [...groups.values()].some((list) => matches(list).length > 0);
    if (!anyMatch) {
      body.appendChild(
        el("p", "nv-ramo-picker__empty", query === "" ? "Sin ramos detectados." : "Sin ramos que coincidan."),
      );
      return;
    }

    const sortedTerms = [...groups.keys()].sort((a, b) => a.localeCompare(b));
    for (const term of sortedTerms) {
      const list = matches(groups.get(term)!);
      if (list.length === 0) continue;
      const groupEl = el("div", "nv-ramo-picker__group");
      groupEl.appendChild(el("h4", "nv-ramo-picker__group-title", term));
      const listEl = el("ul", "nv-ramo-picker__list");
      for (const entry of list) {
        const item = el("li", "nv-ramo-picker__item");
        const row = el("button", "nv-ramo-picker__row", entry.ramo);
        row.type = "button";
        row.dataset.nvRamo = entry.ramo;
        row.dataset.nvSemestre = entry.semestre;
        row.title = `${entry.semestre} · ${entry.ramo}`;
        row.addEventListener("click", () => {
          options.onPick({ ramo: entry.ramo, semestre: entry.semestre });
          close();
        });
        item.appendChild(row);
        listEl.appendChild(item);
      }
      groupEl.appendChild(listEl);
      body.appendChild(groupEl);
    }
  };

  search.addEventListener("input", render);
  // Enter dentro de un <form> dispararía el submit implícito; el buscador
  // solo filtra, así que se corta la propagación y el default.
  search.addEventListener("keydown", (event) => {
    if (event.key === "Enter") {
      event.preventDefault();
      event.stopPropagation();
    }
  });
  render();

  const open = (): void => {
    root.hidden = false;
  };
  const close = (): void => {
    root.hidden = true;
  };
  return {
    el: root,
    open,
    close,
    toggle: () => (root.hidden ? open() : close()),
    destroy: () => root.remove(),
  };
}
