import type { HomeContext } from "../../../application/ports";
import type { RamoCard, RamoStatus } from "../../../domain/model";
import { createFolderPicker, type FolderPickerHandle } from "../../widgets/pickers/folder-picker";
import { createRamoPicker } from "../../ui/ramo-picker";
import { el } from "../../ui/modal";

const STATUS_ORDER: readonly RamoStatus[] = [
  "activo",
  "pausado",
  "completado",
  "archivado",
];
const STATUS_LABEL: Record<RamoStatus, string> = {
  activo: "activo",
  pausado: "pausado",
  completado: "completado",
  archivado: "archivado",
};

function message(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/** Sección Ramos: listado agrupado por estado con pin y ciclo de estado. */
export function renderRamos(container: HTMLElement, context: HomeContext): void {
  const section = el("div", "nv-settings__section");
  section.appendChild(el("h3", "nv-settings__title", "Ramos"));
  section.appendChild(
    el(
      "p",
      "nv-settings__hint",
      "Pin y estado se guardan en el layout compartido; el estado también se escribe en las notas del ramo. Las separaciones por tag se configuran en cada accesorio de Ramos.",
    ),
  );

  const listHost = el("div", "nv-settings__list");
  const manualHost = el("div", "nv-settings__list");
  const errorHost = el("div", "nv-settings__error");
  errorHost.setAttribute("role", "alert");
  errorHost.hidden = true;

  const clearError = (): void => {
    errorHost.hidden = true;
    errorHost.textContent = "";
  };
  const showError = (cause: unknown): void => {
    errorHost.hidden = false;
    errorHost.textContent = message(cause);
  };

  function renderCard(card: RamoCard): HTMLElement {
    const item = el("div", "nv-settings__item nv-settings__ramo");
    item.dataset.ramo = card.ramo;

    const heading = el("div", "nv-settings__item-header");
    heading.append(el("span", "nv-settings__item-title", card.ramo));
    const badge = el("span", "nv-settings__badge", STATUS_LABEL[card.status]);
    badge.dataset.status = card.status;
    heading.appendChild(badge);
    item.appendChild(heading);

    const counts = (Array.isArray(card.groups) ? card.groups : [])
      .map((group) => `${group.label}: ${group.pages.length}`)
      .join(" · ");
    item.appendChild(
      el(
        "div",
        "nv-settings__meta",
        `Semestre ${card.semestre}${counts !== "" ? ` · ${counts}` : ""}`,
      ),
    );

    const actions = el("div", "nv-settings__actions");
    const pin = el("button", "nv-settings__button", card.pinned ? "Desfijar" : "Fijar");
    pin.type = "button";
    pin.dataset.nvAction = "pin";
    pin.dataset.pinned = String(card.pinned);
    pin.addEventListener("click", () => {
      void context.ramos
        .togglePin(card.ramo)
        .then(() => {
          clearError();
          renderList();
        })
        .catch(showError);
    });

    const status = el(
      "button",
      "nv-settings__button",
      `Estado: ${STATUS_LABEL[card.status]}`,
    );
    status.type = "button";
    status.dataset.nvAction = "status";
    status.dataset.status = card.status;
    status.addEventListener("click", () => {
      void context.ramos
        .cycleStatus(card.ramo)
        .then(() => {
          clearError();
          renderList();
        })
        .catch(showError);
    });

    actions.append(pin, status);
    if (typeof context.ramos.setColor === "function") {
      const setColor = context.ramos.setColor.bind(context.ramos);
      const colorInput = el("input", "nv-settings__input nv-settings__ramo-color");
      colorInput.type = "color";
      colorInput.value = card.color ?? "#4a90d9";
      colorInput.title = "Color del ramo";
      colorInput.setAttribute("aria-label", `Color de ${card.ramo}`);
      colorInput.dataset.nvAction = "color";
      colorInput.dataset.ramo = card.ramo;
      colorInput.addEventListener("change", () => {
        void setColor(card.ramo, colorInput.value)
          .then(() => {
            clearError();
            renderList();
          })
          .catch(showError);
      });
      actions.appendChild(colorInput);
      if (card.color) {
        const clearColor = el("button", "nv-settings__button", "Sin color");
        clearColor.type = "button";
        clearColor.dataset.nvAction = "clear-color";
        clearColor.dataset.ramo = card.ramo;
        clearColor.addEventListener("click", () => {
          void setColor(card.ramo, null)
            .then(() => {
              clearError();
              renderList();
            })
            .catch(showError);
        });
        actions.appendChild(clearColor);
      }
    }
    item.appendChild(actions);
    return item;
  }

  function renderManualList(): void {
    manualHost.replaceChildren();
    const manual = context.ramos.manual();
    if (manual.length === 0) {
      manualHost.appendChild(el("div", "nv-settings__empty", "Sin ramos manuales."));
      return;
    }
    for (const entry of manual) {
      const item = el("div", "nv-settings__item nv-settings__ramo");
      item.dataset.ramo = entry.ramo;
      item.appendChild(el("span", "nv-settings__item-title", entry.ramo));
      item.appendChild(
        el(
          "div",
          "nv-settings__meta",
          `Semestre ${entry.semestre}${
            entry.folders.length > 0 ? ` · Carpetas: ${entry.folders.join(", ")}` : ""
          }`,
        ),
      );
      const remove = el("button", "nv-settings__button", "Quitar");
      remove.type = "button";
      remove.dataset.nvAction = "remove-manual";
      remove.dataset.ramo = entry.ramo;
      remove.dataset.semestre = entry.semestre;
      remove.addEventListener("click", () => {
        void context.ramos
          .removeManualRamo(entry.ramo, entry.semestre)
          .then(() => {
            clearError();
            renderManualList();
            renderList();
          })
          .catch(showError);
      });
      item.appendChild(remove);
      manualHost.appendChild(item);
    }
  }

  function renderList(): void {
    listHost.replaceChildren();
    const cards = context.ramos.list("todos");
    if (cards.length === 0) {
      listHost.appendChild(el("div", "nv-settings__empty", "Sin ramos detectados."));
      return;
    }

    for (const status of STATUS_ORDER) {
      const group = cards.filter((card) => card.status === status);
      if (group.length === 0) continue;
      const groupEl = el("div", "nv-settings__group");
      groupEl.dataset.status = status;
      const header = el("div", "nv-settings__group-header");
      header.append(
        el("span", "nv-settings__group-title", STATUS_LABEL[status]),
        el("span", "nv-settings__group-count", String(group.length)),
      );
      groupEl.appendChild(header);
      for (const card of group) groupEl.appendChild(renderCard(card));
      listHost.appendChild(groupEl);
    }
  }

  renderList();
  section.append(listHost);

  // Ramos manuales: se fuerzan aunque la heurística no los detecte, y
  // agrupan además las carpetas indicadas (fuera de la estructura académica).
  section.appendChild(el("h4", "nv-settings__subtitle", "Ramos manuales"));
  section.appendChild(
    el(
      "p",
      "nv-settings__hint",
      "Se muestran siempre en el widget de ramos. Las carpetas se eligen desde el selector gráfico.",
    ),
  );
  const form = el("form", "nv-settings__form");
  const nameInput = el("input", "nv-settings__input");
  nameInput.type = "text";
  nameInput.placeholder = "Ramo (p. ej. Física II)";
  nameInput.dataset.nvField = "manual-ramo";
  const semestreInput = el("input", "nv-settings__input");
  semestreInput.type = "text";
  semestreInput.placeholder = "Semestre (p. ej. Semestre 2)";
  semestreInput.dataset.nvField = "manual-semestre";

  // Selector gráfico de carpetas (multi): se abre/cierra con el botón y
  // su selección es la que se guarda al agregar el ramo.
  const pickFolders = el("button", "nv-settings__button", "Elegir carpetas");
  pickFolders.type = "button";
  pickFolders.dataset.nvAction = "pick-manual-folders";
  const pickerHost = el("div", "nv-settings__picker-host");
  const folderPicker: FolderPickerHandle = createFolderPicker({
    folders: [
      ...new Set(
        context.pages
          .all()
          .map((page) => page.folder)
          .filter((folder) => folder !== ""),
      ),
    ].sort((a, b) => a.localeCompare(b)),
    multiple: true,
  });
  pickerHost.appendChild(folderPicker.el);
  pickFolders.addEventListener("click", () => folderPicker.toggle());

  // Selector gráfico de ramos detectados: elegir uno completa el formulario
  // con nombre y semestre exactos y preselecciona su carpeta académica.
  const pickDetected = el("button", "nv-settings__button", "Elegir de los detectados");
  pickDetected.type = "button";
  pickDetected.dataset.nvAction = "pick-detected-ramo";
  const detectedHost = el("div", "nv-settings__picker-host");
  const ramoPicker = createRamoPicker({
    ramos: context.ramos.list("todos").map((card) => ({ ramo: card.ramo, semestre: card.semestre })),
    onPick: ({ ramo, semestre }) => {
      nameInput.value = ramo;
      semestreInput.value = semestre;
      folderPicker.setSelected([
        `${context.layout.get().paths.academic}/${semestre}/${ramo}`,
      ]);
      folderPicker.close();
    },
  });
  detectedHost.appendChild(ramoPicker.el);
  pickDetected.addEventListener("click", () => ramoPicker.toggle());

  const add = el("button", "nv-settings__button", "Agregar ramo manual");
  add.type = "submit";
  add.dataset.nvAction = "add-manual";
  const actions = el("div", "nv-settings__form-actions");
  actions.append(pickDetected, pickFolders, add);
  form.append(nameInput, semestreInput, actions, detectedHost, pickerHost);
  form.addEventListener("submit", (event) => {
    event.preventDefault();
    void context.ramos
      .addManualRamo({
        ramo: nameInput.value,
        semestre: semestreInput.value,
        folders: folderPicker.selected(),
      })
      .then(() => {
        clearError();
        form.reset();
        // Sin esto, el próximo ramo manual hereda las carpetas del anterior.
        folderPicker.setSelected([]);
        folderPicker.close();
        renderManualList();
        renderList();
      })
      .catch(showError);
  });
  section.append(form, manualHost, errorHost);
  renderManualList();
  container.appendChild(section);
}
