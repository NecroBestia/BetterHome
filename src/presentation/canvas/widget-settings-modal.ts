import { setIcon } from "obsidian";
import type { App } from "obsidian";
import type { ProjectRegistry, VaultEntry } from "../../domain/ports";
import type { WidgetAppearance, WidgetInstance } from "../../domain/layout";
import type {
  BlockSection,
  ConfigField,
  RamoSeparation,
  WidgetSpec,
} from "../../domain/model";
import {
  normalizeRamoSeparations,
  normalizeRamoTags,
} from "../../domain/policies/ramos";
import { parseBlockSections } from "../widgets/blocks";
import { createVaultPicker } from "../widgets/pickers/folder-picker";
import { associateLabel, BaseModal, el } from "../ui/modal";

type Input = HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement;

interface BlocksDraft {
  title: string;
  limit: number;
  bases: string[];
}

interface BlocksEditor {
  container: HTMLElement;
  read(): { ok: true; sections: BlockSection[] } | { ok: false; error: string };
}

interface SeparationsEditor {
  read(): { ok: true; separations: RamoSeparation[] } | { ok: false; error: string };
}

/** Configuración genérica de una instancia a partir de su `configSchema`. */
export class WidgetSettingsModal extends BaseModal {
  private readonly inputs = new Map<string, Input>();
  private readonly blocksEditors = new Map<string, BlocksEditor>();
  private readonly separationsEditors = new Map<string, SeparationsEditor>();
  private readonly multiSelects = new Map<string, HTMLInputElement[]>();
  private readonly filesEditors = new Map<string, { values(): string[] }>();
  private readonly entries: VaultEntry[];
  private readonly knownTags: string[];
  private titleInputEl: HTMLInputElement | null = null;
  private headerInputEl: HTMLInputElement | null = null;
  private densitySelectEl: HTMLSelectElement | null = null;
  private accentInputEl: HTMLInputElement | null = null;
  private iconInputEl: HTMLInputElement | null = null;
  private errorEl: HTMLElement | null = null;

  constructor(
    app: App,
    private readonly instance: WidgetInstance,
    private readonly spec: WidgetSpec | undefined,
    private readonly projects: ProjectRegistry,
    private readonly onSave: (patch: {
    /** Título propio de la instancia; "" = limpiar y usar el nombre del catálogo. */
    title: string;
    /** Apariencia común; `undefined` = defaults (sin apariencia persistida). */
    appearance: WidgetAppearance | undefined;
    config: Record<string, unknown>;
  }) => void,
    private readonly onRemove: () => void,
    /** Entradas del vault para los selectores (strings = carpetas, compat). */
    choices: readonly (VaultEntry | string)[] = [],
    /** Tags del vault para sugerir en el editor de separaciones de ramos. */
    knownTags: readonly string[] = [],
  ) {
    super(app);
    this.entries = choices.map((choice) =>
      typeof choice === "string" ? { path: choice, kind: "folder" } : choice,
    );
    this.knownTags = [...knownTags];
  }

  protected getTitleText(): string {
    return `Configurar: ${this.instance.title || this.spec?.name || this.instance.type}`;
  }

  protected render(container: HTMLElement): void {
    const form = el("div", "nv-settings-form");
    const titleRow = el("div", "nv-settings-form__row");
    const titleLabel = el("label", "nv-settings-form__label", "Título");
    const titleInput = el("input", "nv-settings-form__input");
    titleInput.type = "text";
    titleInput.value = this.instance.title ?? "";
    titleInput.placeholder = this.spec?.name ?? this.instance.type;
    titleInput.dataset.nvWidgetTitle = "";
    associateLabel(titleLabel, titleInput);
    titleRow.append(titleLabel, titleInput);
    form.appendChild(titleRow);
    this.titleInputEl = titleInput;

    const appearance = this.instance.appearance ?? {};
    const headerRow = el("div", "nv-settings-form__row");
    const headerLabel = el("label", "nv-settings-form__label", "Mostrar título y header");
    const headerInput = el("input", "nv-settings-form__input");
    headerInput.type = "checkbox";
    headerInput.checked = appearance.showHeader !== false;
    headerInput.dataset.nvAppearanceHeader = "";
    associateLabel(headerLabel, headerInput);
    headerRow.append(headerLabel, headerInput);
    form.appendChild(headerRow);
    this.headerInputEl = headerInput;

    const densityRow = el("div", "nv-settings-form__row");
    const densityLabel = el("label", "nv-settings-form__label", "Densidad");
    const densitySelect = el("select", "nv-settings-form__input");
    for (const [value, label] of [
      ["comfortable", "Cómodo"],
      ["compact", "Compacto"],
    ] as const) {
      const option = el("option", undefined, label);
      option.value = value;
      densitySelect.appendChild(option);
    }
    densitySelect.value = appearance.density ?? "comfortable";
    densitySelect.dataset.nvAppearanceDensity = "";
    associateLabel(densityLabel, densitySelect);
    densityRow.append(densityLabel, densitySelect);
    form.appendChild(densityRow);
    this.densitySelectEl = densitySelect;

    const accentRow = el("div", "nv-settings-form__row");
    const accentLabel = el("label", "nv-settings-form__label", "Acento (hex)");
    const accentInput = el("input", "nv-settings-form__input");
    accentInput.type = "text";
    accentInput.value = appearance.accent ?? "";
    accentInput.placeholder = "#ff8800";
    accentInput.dataset.nvAppearanceAccent = "";
    associateLabel(accentLabel, accentInput);
    accentRow.append(accentLabel, accentInput);
    form.appendChild(accentRow);
    this.accentInputEl = accentInput;

    const iconRow = el("div", "nv-settings-form__row");
    const iconLabel = el("label", "nv-settings-form__label", "Icono");
    const iconInput = el("input", "nv-settings-form__input");
    iconInput.type = "text";
    iconInput.value = appearance.icon ?? "";
    iconInput.placeholder = this.spec?.icon ?? "";
    iconInput.dataset.nvAppearanceIcon = "";
    associateLabel(iconLabel, iconInput);
    iconRow.append(iconLabel, iconInput);
    form.appendChild(iconRow);
    this.iconInputEl = iconInput;
    for (const field of this.spec?.configSchema ?? []) {
      form.appendChild(this.renderField(field));
    }

    this.errorEl = el("div", "nv-settings-form__error");
    this.errorEl.setAttribute("role", "alert");
    this.errorEl.hidden = true;
    form.appendChild(this.errorEl);

    const actions = el("div", "nv-settings-form__actions");
    const remove = el("button", "nv-settings-form__remove", "Quitar accesorio");
    remove.type = "button";
    remove.addEventListener("click", () => {
      this.onRemove();
      this.close();
    });
    const save = el("button", "nv-settings-form__save", "Guardar");
    save.type = "button";
    save.addEventListener("click", () => this.save());
    actions.append(remove, save);
    form.appendChild(actions);
    container.appendChild(form);
  }

  /** Botón discreto con icono Lucide + texto (mismo lenguaje que el resto del modal). */
  private iconButton(
    className: string,
    icon: string,
    label: string,
  ): HTMLButtonElement {
    const button = el("button", className, undefined) as HTMLButtonElement;
    button.type = "button";
    const iconEl = el("span", "nv-settings-form__btn-icon");
    setIcon(iconEl, icon);
    iconEl.setAttribute("aria-hidden", "true");
    button.append(iconEl, document.createTextNode(label));
    return button;
  }

  private renderField(field: ConfigField): HTMLElement {
    const row = this.renderFieldBody(field);
    if (field.hint) {
      row.appendChild(el("p", "nv-settings-form__hint", field.hint));
    }
    return row;
  }

  private renderFieldBody(field: ConfigField): HTMLElement {
    if (field.type === "blocks") return this.renderBlocksField(field);
    if (field.type === "folder" || field.type === "file") {
      return this.renderPathField(field);
    }
    if (field.type === "files") return this.renderFilesField(field);
    if (field.type === "separations") return this.renderSeparationsField(field);

    if (field.type === "multiselect") {
      const row = el("div", "nv-settings-form__row nv-settings-form__row--multi");
      const label = el("div", "nv-settings-form__label", field.label);
      const group = el("div", "nv-settings-form__multi");
      group.setAttribute("role", "group");
      group.setAttribute("aria-label", field.label);
      const current = this.instance.config[field.key];
      const selected = new Set(
        Array.isArray(current)
          ? current.filter((value): value is string => typeof value === "string")
          : field.default,
      );
      const inputs: HTMLInputElement[] = [];
      for (const option of field.options) {
        const optionRow = el("label", "nv-settings-form__multi-option");
        const checkbox = el("input", "nv-settings-form__input");
        checkbox.type = "checkbox";
        checkbox.value = option.value;
        checkbox.checked = selected.has(option.value);
        checkbox.dataset.nvMultiOption = option.value;
        optionRow.append(checkbox, document.createTextNode(option.label));
        group.appendChild(optionRow);
        inputs.push(checkbox);
      }
      row.append(label, group);
      this.multiSelects.set(field.key, inputs);
      return row;
    }

    const row = el("div", "nv-settings-form__row");
    const label = el("label", "nv-settings-form__label", field.label);
    const current = this.instance.config[field.key];

    if (field.type === "project") {
      const select = el("select", "nv-settings-form__input");
      const empty = el("option", undefined, "— Ninguno —");
      empty.value = "";
      select.appendChild(empty);
      const currentValue = typeof current === "string" ? current : "";
      let matched = currentValue === "";
      for (const project of this.projects.list()) {
        const option = el("option", undefined, project.title);
        option.value = project.project_id;
        if (project.project_id === currentValue) matched = true;
        select.appendChild(option);
      }
      // Un id que no está en el registro local (p. ej. un proyecto Vikunja
      // numérico) se preserva como opción para que Guardar no lo borre.
      if (!matched) {
        const preserved = el("option", undefined, `Proyecto Vikunja (${currentValue})`);
        preserved.value = currentValue;
        select.appendChild(preserved);
      }
      select.value = currentValue;
      associateLabel(label, select);
      row.append(label, select);
      this.inputs.set(field.key, select);
      return row;
    }

    if (field.type === "select") {
      const select = el("select", "nv-settings-form__input");
      for (const optionSpec of field.options) {
        const option = el("option", undefined, optionSpec.label);
        option.value = optionSpec.value;
        select.appendChild(option);
      }
      select.value = typeof current === "string" ? current : field.default;
      associateLabel(label, select);
      row.append(label, select);
      this.inputs.set(field.key, select);
      return row;
    }

    if (field.type === "json") {
      const textarea = el("textarea", "nv-settings-form__input nv-settings-form__json");
      textarea.rows = 6;
      textarea.value = JSON.stringify(current ?? field.default, null, 2);
      associateLabel(label, textarea);
      row.append(label, textarea);
      this.inputs.set(field.key, textarea);
      return row;
    }

    const input = el("input", "nv-settings-form__input");
    input.type = field.type === "number" ? "number" : field.type === "checkbox" ? "checkbox" : "text";
    if (input.type === "checkbox") {
      input.checked = typeof current === "boolean" ? current : Boolean(field.default);
    } else {
      input.value = String(current ?? field.default);
      if (field.type === "text" && field.placeholder) {
        input.placeholder = field.placeholder;
      }
      if (field.type === "number") {
        if (field.min !== undefined) input.min = String(field.min);
        if (field.max !== undefined) input.max = String(field.max);
        if (field.step !== undefined) input.step = String(field.step);
      }
    }
    associateLabel(label, input);
    row.append(label, input);
    this.inputs.set(field.key, input);
    return row;
  }

  /**
   * Campo `folder`/`file` genérico: input editable a mano + botón Cambiar que
   * abre el picker correspondiente debajo, a ancho completo. El valor vive en
   * `this.inputs`, así `save()` lo recoge sin casos especiales.
   */
  private renderPathField(
    field: Extract<ConfigField, { type: "folder" | "file" }>,
  ): HTMLElement {
    const isFile = field.type === "file";
    const row = el("div", "nv-settings-form__row");
    const label = el("label", "nv-settings-form__label", field.label);
    const fieldEl = el("div", "nv-settings-form__folder-field");

    const controls = el("div", "nv-settings-form__blocks-controls");
    const input = el("input", "nv-settings-form__input");
    input.type = "text";
    const current = this.instance.config[field.key];
    input.value = typeof current === "string" ? current : field.default;
    input.placeholder = field.placeholder ?? field.default ?? (isFile ? "Sin archivo elegido" : "Sin carpeta elegida");
    if (isFile) input.dataset.nvFileField = field.key;
    else input.dataset.nvFolderField = field.key;
    associateLabel(label, input);
    this.inputs.set(field.key, input);

    const change = this.iconButton("nv-settings-form__blocks-remove", "pencil", "Cambiar");
    if (isFile) change.dataset.nvFileChange = field.key;
    else change.dataset.nvFolderChange = field.key;
    let picker: ReturnType<typeof createVaultPicker> | null = null;
    change.addEventListener("click", () => {
      if (picker) {
        picker.destroy();
        picker = null;
        return;
      }
      picker = createVaultPicker({
        entries: this.entries,
        mode: isFile ? "file" : "folder",
        extensions: isFile ? field.extensions : undefined,
        onPick: (path) => {
          input.value = path;
          picker?.destroy();
          picker = null;
        },
      });
      fieldEl.appendChild(picker.el);
      picker.open();
    });
    controls.append(input, change);
    fieldEl.appendChild(controls);
    row.append(label, fieldEl);
    return row;
  }

  /**
   * Campo `files`: lista editable de archivos del vault. El picker múltiple
   * queda abierto debajo mientras se marcan/desmarcan archivos.
   */
  private renderFilesField(field: Extract<ConfigField, { type: "files" }>): HTMLElement {
    const row = el("div", "nv-settings-form__row");
    const label = el("label", "nv-settings-form__label", field.label);
    const fieldEl = el("div", "nv-settings-form__files");
    const current = this.instance.config[field.key];
    const initial = Array.isArray(current)
      ? current
          .filter((value): value is string => typeof value === "string")
          .map((value) => value.trim())
          .filter((value) => value !== "")
      : field.default;
    let values = [...new Set(initial)];

    const list = el("div", "nv-settings-form__files-list");
    const controls = el("div", "nv-settings-form__blocks-controls");
    const pickButton = this.iconButton(
      "nv-settings-form__blocks-add-btn",
      "plus",
      "Elegir archivos",
    );
    pickButton.dataset.nvFilesPick = field.key;
    let picker: ReturnType<typeof createVaultPicker> | null = null;

    const renderValues = (): void => {
      list.replaceChildren();
      if (values.length === 0) {
        list.appendChild(el("p", "nv-settings-form__blocks-empty", "Sin archivos."));
      }
      for (const value of values) {
        const item = el("div", "nv-settings-form__file-row");
        item.dataset.nvSelectedFile = value;
        item.appendChild(el("span", "nv-settings-form__file-path", value));
        const remove = this.iconButton("nv-settings-form__blocks-remove", "trash", "Quitar");
        remove.dataset.nvFileRemove = value;
        remove.addEventListener("click", () => {
          values = values.filter((candidate) => candidate !== value);
          renderValues();
          picker?.setSelected(values);
        });
        item.appendChild(remove);
        list.appendChild(item);
      }
    };

    pickButton.addEventListener("click", () => {
      if (picker) {
        picker.destroy();
        picker = null;
        return;
      }
      picker = createVaultPicker({
        entries: this.entries,
        mode: "files",
        extensions: field.extensions,
        initiallySelected: values,
        onSelectionChange: (paths) => {
          values = [...new Set(paths.map((path) => path.trim()).filter((path) => path !== ""))];
          renderValues();
        },
      });
      fieldEl.appendChild(picker.el);
      picker.open();
    });

    controls.appendChild(pickButton);
    fieldEl.append(list, controls);
    renderValues();
    this.filesEditors.set(field.key, { values: () => [...values] });
    row.append(label, fieldEl);
    return row;
  }

  /**
   * Editor ordenado de separaciones por tag del widget Ramos: cada fila es una
   * columna (etiqueta + tags separados por coma). La primera coincidencia gana;
   * una separación sin tags recibe el resto. Se puede reordenar, quitar y
   * agregar. El `datalist` sugiere los tags presentes en el vault.
   */
  private renderSeparationsField(
    field: Extract<ConfigField, { type: "separations" }>,
  ): HTMLElement {
    interface Draft {
      label: string;
      tagsText: string;
    }
    const initial = normalizeRamoSeparations(
      this.instance.config[field.key] ?? field.default,
    );
    const state: Draft[] = initial.map((separation) => ({
      label: separation.label,
      tagsText: separation.tags.join(", "),
    }));
    const container = el("div", "nv-settings-form__separations");
    container.appendChild(el("div", "nv-settings-form__label", field.label));

    const listId = `nv-separation-tags-${field.key}`;
    if (this.knownTags.length > 0) {
      const datalist = document.createElement("datalist");
      datalist.id = listId;
      for (const tag of this.knownTags) {
        const option = document.createElement("option");
        option.value = tag;
        datalist.appendChild(option);
      }
      container.appendChild(datalist);
    }

    const rowsHost = el("div", "nv-settings-form__separation-list");
    const add = this.iconButton(
      "nv-settings-form__blocks-add-btn",
      "plus",
      "Agregar separación",
    );
    add.dataset.nvSeparationAdd = "";

    const render = (focusIndex: number | null = null): void => {
      rowsHost.replaceChildren();
      if (state.length === 0) {
        rowsHost.appendChild(
          el("p", "nv-settings-form__blocks-empty", "Sin separaciones."),
        );
      }
      state.forEach((draft, index) => {
        const row = el("div", "nv-settings-form__separation");
        row.dataset.nvSeparation = String(index);

        const head = el("div", "nv-settings-form__separation-head");
        const nameField = el(
          "label",
          "nv-settings-form__separation-field nv-settings-form__separation-field--name",
        );
        nameField.appendChild(el("span", "nv-settings-form__separation-label", "Nombre"));
        const labelInput = el("input", "nv-settings-form__input");
        labelInput.type = "text";
        labelInput.value = draft.label;
        labelInput.placeholder = "p. ej. Clases";
        labelInput.dataset.nvSeparationLabel = String(index);
        labelInput.addEventListener("input", () => {
          draft.label = labelInput.value;
        });
        nameField.appendChild(labelInput);
        head.appendChild(nameField);

        const actions = el("div", "nv-settings-form__separation-actions");
        const up = this.iconButton(
          "nv-settings-form__blocks-remove nv-settings-form__separation-btn",
          "arrow-up",
          "Subir",
        );
        up.dataset.nvSeparationUp = String(index);
        up.title = "Subir (se evalúa antes)";
        up.setAttribute("aria-label", `Subir separación ${index + 1}`);
        up.disabled = index === 0;
        up.addEventListener("click", () => {
          if (index === 0) return;
          const current = state[index]!;
          state[index] = state[index - 1]!;
          state[index - 1] = current;
          render();
        });
        const down = this.iconButton(
          "nv-settings-form__blocks-remove nv-settings-form__separation-btn",
          "arrow-down",
          "Bajar",
        );
        down.dataset.nvSeparationDown = String(index);
        down.title = "Bajar (se evalúa después)";
        down.setAttribute("aria-label", `Bajar separación ${index + 1}`);
        down.disabled = index === state.length - 1;
        down.addEventListener("click", () => {
          if (index >= state.length - 1) return;
          const current = state[index]!;
          state[index] = state[index + 1]!;
          state[index + 1] = current;
          render();
        });
        const remove = this.iconButton(
          "nv-settings-form__blocks-remove nv-settings-form__separation-btn",
          "trash",
          "Quitar",
        );
        remove.dataset.nvSeparationRemove = String(index);
        remove.setAttribute("aria-label", `Quitar separación ${index + 1}`);
        remove.addEventListener("click", () => {
          state.splice(index, 1);
          render();
        });
        actions.append(up, down, remove);
        head.appendChild(actions);
        row.appendChild(head);

        const tagsField = el(
          "label",
          "nv-settings-form__separation-field nv-settings-form__separation-field--tags",
        );
        tagsField.appendChild(el("span", "nv-settings-form__separation-label", "Tags"));
        const tagsInput = el("input", "nv-settings-form__input");
        tagsInput.type = "text";
        tagsInput.value = draft.tagsText;
        tagsInput.placeholder = "clase, ejercicios (vacío = resto)";
        tagsInput.dataset.nvSeparationTags = String(index);
        if (this.knownTags.length > 0) tagsInput.setAttribute("list", listId);
        tagsInput.addEventListener("input", () => {
          draft.tagsText = tagsInput.value;
        });
        tagsField.appendChild(tagsInput);
        row.appendChild(tagsField);
        rowsHost.appendChild(row);
      });
      if (focusIndex !== null) {
        rowsHost
          .querySelector<HTMLInputElement>(
            `[data-nv-separation-label="${focusIndex}"]`,
          )
          ?.focus();
      }
    };

    add.addEventListener("click", () => {
      state.push({ label: "", tagsText: "" });
      render(state.length - 1);
    });
    container.append(rowsHost, add);
    render();

    this.separationsEditors.set(field.key, {
      read: () => {
        const separations: RamoSeparation[] = [];
        for (const [index, draft] of state.entries()) {
          const label = draft.label.trim();
          if (label === "") {
            return {
              ok: false,
              error: `La separación ${index + 1} no tiene nombre.`,
            };
          }
          separations.push({ label, tags: normalizeRamoTags(draft.tagsText) });
        }
        if (separations.length === 0) {
          return { ok: false, error: "Agregá al menos una separación." };
        }
        return { ok: true, separations: normalizeRamoSeparations(separations) };
      },
    });
    return container;
  }

  /**
   * Editor de secciones de bloques: título, límite y carpetas base por
   * sección, con alta/baja sin tocar JSON. Las carpetas se eligen desde un
   * picker gráfico del vault (árbol + buscador), no escribiéndolas a mano.
   */
  private renderBlocksField(field: Extract<ConfigField, { type: "blocks" }>): HTMLElement {
    const state: BlocksDraft[] = parseBlockSections(
      this.instance.config[field.key] ?? field.default,
    ).map((section) => ({ ...section, bases: [...section.bases] }));
    const container = el("div", "nv-settings-form__blocks");

    // Un solo picker abierto por vez: al abrir otro se destruye el anterior.
    // El picker se agrega al host en columna, debajo de sus controles.
    let activePicker: ReturnType<typeof createVaultPicker> | null = null;
    const openPicker = (host: HTMLElement, onPick: (folder: string) => void): void => {
      activePicker?.destroy();
      activePicker = null;
      const picker = createVaultPicker({
        entries: this.entries,
        mode: "folder",
        onPick: (folder) => {
          onPick(folder);
          picker.destroy();
          if (activePicker === picker) activePicker = null;
        },
      });
      activePicker = picker;
      host.appendChild(picker.el);
      picker.open();
    };

    const render = (): void => {
      container.replaceChildren();

      const heading = el("div", "nv-settings-form__label", field.label);
      container.appendChild(heading);

      state.forEach((section, sectionIndex) => {
        const sectionEl = el("div", "nv-settings-form__blocks-section");

        // Etiquetas arriba del control (Nombre / Orden), sin filas de label a la izquierda.
        const header = el("div", "nv-settings-form__blocks-header");
        const titleField = el("div", "nv-settings-form__blocks-field nv-settings-form__blocks-field--title");
        const titleLabel = el("label", "nv-settings-form__blocks-field-label", "Nombre");
        const titleInput = el("input", "nv-settings-form__input nv-settings-form__blocks-title");
        titleInput.type = "text";
        titleInput.value = section.title;
        titleInput.placeholder = "Título de la sección";
        titleInput.dataset.nvBlocks = "title";
        associateLabel(titleLabel, titleInput);
        titleInput.addEventListener("input", () => {
          section.title = titleInput.value;
        });
        titleField.append(titleLabel, titleInput);

        const limitField = el("div", "nv-settings-form__blocks-field nv-settings-form__blocks-field--limit");
        const limitLabel = el("label", "nv-settings-form__blocks-field-label", "Orden");
        const limitInput = el("input", "nv-settings-form__input nv-settings-form__blocks-limit");
        limitInput.type = "number";
        limitInput.min = "1";
        limitInput.value = String(section.limit);
        limitInput.title = "Páginas por bloque";
        limitInput.setAttribute("aria-label", "Páginas por bloque");
        limitInput.dataset.nvBlocks = "limit";
        associateLabel(limitLabel, limitInput);
        limitInput.addEventListener("input", () => {
          const value = Number(limitInput.value);
          section.limit = Number.isFinite(value) ? value : 5;
        });
        limitField.append(limitLabel, limitInput);

        const removeSection = this.iconButton(
          "nv-settings-form__blocks-remove nv-settings-form__blocks-remove--header",
          "minus-circle",
          "Quitar sección",
        );
        removeSection.dataset.nvBlocksRemoveSection = String(sectionIndex);
        removeSection.addEventListener("click", () => {
          state.splice(sectionIndex, 1);
          render();
        });
        header.append(titleField, limitField, removeSection);
        sectionEl.appendChild(header);

        const basesEl = el("div", "nv-settings-form__blocks-bases");
        if (section.bases.length === 0) {
          basesEl.appendChild(el("p", "nv-settings-form__blocks-empty", "Sin carpetas."));
        }
        section.bases.forEach((base, baseIndex) => {
          const baseRow = el("div", "nv-settings-form__blocks-base-row");
          // Breadcrumb de la ruta (icono + segmentos con ›), no texto mono suelto.
          const baseName = el("span", "nv-settings-form__blocks-base");
          baseName.title = base;
          const baseIcon = el("span", "nv-settings-form__blocks-base-icon");
          setIcon(baseIcon, "folder");
          baseIcon.setAttribute("aria-hidden", "true");
          baseName.appendChild(baseIcon);
          base.split("/").filter((segment) => segment !== "").forEach((segment, index) => {
            if (index > 0) {
              baseName.appendChild(el("span", "nv-settings-form__blocks-base-sep", "›"));
            }
            baseName.appendChild(el("span", "nv-settings-form__blocks-base-seg", segment));
          });
          const changeBase = this.iconButton("nv-settings-form__blocks-remove", "pencil", "Cambiar");
          changeBase.dataset.nvBlocksChangeBase = String(baseIndex);
          changeBase.addEventListener("click", () => {
            openPicker(baseRow, (folder) => {
              section.bases[baseIndex] = folder;
              render();
            });
          });
          const removeBase = this.iconButton("nv-settings-form__blocks-remove", "trash", "Quitar");
          removeBase.dataset.nvBlocksRemoveBase = String(baseIndex);
          removeBase.addEventListener("click", () => {
            section.bases.splice(baseIndex, 1);
            render();
          });
          const controls = el("div", "nv-settings-form__blocks-controls");
          controls.append(baseName, changeBase, removeBase);
          baseRow.appendChild(controls);
          basesEl.appendChild(baseRow);
        });

        const addRow = el("div", "nv-settings-form__blocks-add");
        const pickBase = this.iconButton("nv-settings-form__blocks-add-btn", "plus", "Elegir carpeta");
        pickBase.dataset.nvBlocksPick = String(sectionIndex);
        pickBase.addEventListener("click", () => {
          openPicker(addRow, (folder) => {
            if (!section.bases.includes(folder)) section.bases.push(folder);
            render();
          });
        });
        const controls = el("div", "nv-settings-form__blocks-controls");
        controls.appendChild(pickBase);
        addRow.appendChild(controls);
        basesEl.appendChild(addRow);
        sectionEl.appendChild(basesEl);
        container.appendChild(sectionEl);
      });

      const addSection = el("button", "nv-settings-form__blocks-add-btn", "Agregar sección");
      addSection.type = "button";
      addSection.dataset.nvBlocksAddSection = "";
      addSection.addEventListener("click", () => {
        state.push({ title: "", limit: 5, bases: [] });
        render();
      });
      container.appendChild(addSection);
    };

    render();
    this.blocksEditors.set(field.key, {
      container,
      read: () => {
        const sections: BlockSection[] = [];
        const seenTitles = new Set<string>();
        for (const [index, draft] of state.entries()) {
          const title = draft.title.trim();
          if (title === "") {
            return { ok: false, error: `La sección ${index + 1} no tiene título.` };
          }
          if (seenTitles.has(title)) {
            return { ok: false, error: `La sección “${title}” está repetida.` };
          }
          seenTitles.add(title);
          sections.push({
            title,
            bases: [
              ...new Set(
                draft.bases.map((base) => base.trim()).filter((base) => base !== ""),
              ),
            ],
            limit:
              Number.isInteger(draft.limit) && draft.limit > 0 ? draft.limit : 5,
          });
        }
        if (sections.length === 0) {
          return { ok: false, error: "Agregá al menos una sección con título." };
        }
        return { ok: true, sections };
      },
    });
    return container;
  }

  private save(): void {
    const config: Record<string, unknown> = { ...this.instance.config };
    for (const field of this.spec?.configSchema ?? []) {
      if (field.type === "separations") {
        const editor = this.separationsEditors.get(field.key);
        if (!editor) continue;
        const result = editor.read();
        if (!result.ok) {
          if (this.errorEl) {
            this.errorEl.textContent = result.error;
            this.errorEl.hidden = false;
          }
          return;
        }
        config[field.key] = result.separations;
        continue;
      }
      if (field.type === "blocks") {
        const editor = this.blocksEditors.get(field.key);
        if (!editor) continue;
        const result = editor.read();
        if (!result.ok) {
          if (this.errorEl) {
            this.errorEl.textContent = result.error;
            this.errorEl.hidden = false;
          }
          return;
        }
        config[field.key] = result.sections;
        continue;
      }
      if (field.type === "multiselect") {
        const checkboxes = this.multiSelects.get(field.key);
        if (!checkboxes) continue;
        config[field.key] = checkboxes
          .filter((checkbox) => checkbox.checked)
          .map((checkbox) => checkbox.value);
        continue;
      }
      if (field.type === "files") {
        const editor = this.filesEditors.get(field.key);
        if (!editor) continue;
        config[field.key] = editor.values();
        continue;
      }
      const input = this.inputs.get(field.key);
      if (!input) continue;
      if (field.type === "json") {
        try {
          config[field.key] = JSON.parse((input as HTMLTextAreaElement).value);
        } catch (error) {
          if (this.errorEl) {
            this.errorEl.textContent = `JSON inválido en “${field.label}”: ${String(error)}`;
            this.errorEl.hidden = false;
          }
          return;
        }
        continue;
      }
      if (field.type === "checkbox") {
        config[field.key] = (input as HTMLInputElement).checked;
      } else if (field.type === "number") {
        const value = Number((input as HTMLInputElement).value);
        config[field.key] = Number.isFinite(value) ? value : field.default;
      } else if (field.type === "project") {
        config[field.key] = input.value || null;
      } else {
        config[field.key] = input.value;
      }
    }
    const accent = this.accentInputEl?.value.trim() ?? "";
    if (accent !== "" && !/^#[0-9a-fA-F]{6}$/.test(accent)) {
      if (this.errorEl) {
        this.errorEl.textContent = "El acento debe ser un color hex (#rrggbb) o estar vacío.";
        this.errorEl.hidden = false;
      }
      return;
    }
    const appearance: WidgetAppearance = {};
    if (this.headerInputEl && !this.headerInputEl.checked) appearance.showHeader = false;
    if (this.densitySelectEl?.value === "compact") appearance.density = "compact";
    if (accent !== "") appearance.accent = accent;
    const icon = this.iconInputEl?.value.trim() ?? "";
    if (icon !== "") appearance.icon = icon;
    this.onSave({
      title: this.titleInputEl?.value.trim() ?? "",
      appearance: Object.keys(appearance).length > 0 ? appearance : undefined,
      config,
    });
    this.close();
  }
}
