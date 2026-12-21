import type { App } from "obsidian";
import { setIcon } from "obsidian";
import type { WidgetCatalog } from "../../application/ports";
import { BaseModal, el } from "../ui/modal";

/** Catálogo de accesorios; al elegir uno se agrega al canvas. */
export class AddWidgetModal extends BaseModal {
  constructor(
    app: App,
    private readonly catalog: WidgetCatalog,
    private readonly onSelect: (type: string) => void,
  ) {
    super(app);
  }

  onOpen(): void {
    this.modalEl.classList.add("nv-modal-shell--wide");
    super.onOpen();
  }

  protected getTitleText(): string {
    return "Agregar accesorio";
  }

  protected render(container: HTMLElement): void {
    container.classList.add("nv-add-widget-modal");

    const searchWrap = el("div", "nv-add-widget__search-wrap");
    const searchIcon = el("span", "nv-add-widget__search-icon");
    setIcon(searchIcon, "search");
    searchIcon.setAttribute("aria-hidden", "true");
    const search = el("input", "nv-add-widget__search");
    search.type = "search";
    search.placeholder = "Buscar accesorio…";
    search.setAttribute("aria-label", "Buscar accesorio");
    searchWrap.append(searchIcon, search);

    const list = el("div", "nv-add-widget");
    list.setAttribute("role", "list");
    const items: Array<{ spec: ReturnType<WidgetCatalog["list"]>[number]; button: HTMLElement }> = [];
    for (const spec of this.catalog.list()) {
      const button = el("button", "nv-add-widget__item");
      button.type = "button";
      button.dataset.type = spec.type;
      button.setAttribute("role", "listitem");

      const icon = el("span", "nv-add-widget__icon");
      setIcon(icon, spec.icon);
      icon.setAttribute("aria-hidden", "true");
      const text = el("span", "nv-add-widget__text");
      text.append(
        el("span", "nv-add-widget__name", spec.name),
        el("span", "nv-add-widget__description", spec.description),
      );
      const arrow = el("span", "nv-add-widget__arrow", "→");
      arrow.setAttribute("aria-hidden", "true");
      button.append(icon, text, arrow);
      button.addEventListener("click", () => {
        this.onSelect(spec.type);
        this.close();
      });
      list.appendChild(button);
      items.push({ spec, button });
    }

    const empty = el("p", "nv-add-widget__empty", "Sin accesorios que coincidan.");
    empty.hidden = true;

    const footer = el("div", "nv-add-widget__footer");
    const hint = el("span", "nv-add-widget__hint", "↑↓ moverse · Enter agregar");
    const count = el("span", "nv-add-widget__count");
    footer.append(hint, count);

    container.append(searchWrap, list, empty, footer);

    const visibleItems = (): HTMLElement[] =>
      items.filter(({ button }) => !button.hidden).map(({ button }) => button);

    const updateCount = (visible: number): void => {
      count.textContent =
        visible === items.length
          ? `${items.length} accesorios`
          : `${visible} de ${items.length}`;
    };
    updateCount(items.length);

    search.addEventListener("input", () => {
      const query = search.value.trim().toLowerCase();
      let visible = 0;
      for (const { spec, button } of items) {
        const matches =
          query === "" ||
          spec.name.toLowerCase().includes(query) ||
          spec.description.toLowerCase().includes(query);
        button.hidden = !matches;
        if (matches) visible += 1;
      }
      empty.hidden = visible > 0;
      updateCount(visible);
    });

    // Navegación tipo command palette: flechas recorren el catálogo y Enter
    // elige. En el buscador, ↓ pasa al primer resultado.
    container.addEventListener("keydown", (event) => {
      const visible = visibleItems();
      if (visible.length === 0) return;
      const active = document.activeElement as HTMLElement | null;
      const index = active ? visible.indexOf(active) : -1;
      const focusAt = (next: number): void => {
        event.preventDefault();
        visible[(next + visible.length) % visible.length]!.focus();
      };
      if (event.key === "ArrowDown") focusAt(index + 1);
      else if (event.key === "ArrowUp") focusAt(index <= 0 ? visible.length - 1 : index - 1);
      else if (event.key === "ArrowRight" && index >= 0) focusAt(index + 1);
      else if (event.key === "ArrowLeft" && index >= 0) focusAt(index - 1);
      else if (event.key === "Enter" && active === search) {
        event.preventDefault();
        visible[0]!.click();
      }
    });

    search.focus();
  }
}
