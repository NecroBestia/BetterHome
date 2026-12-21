// Accesorio "Fotos": agrega imágenes al vault (input de archivo o arrastrar
// y soltar) y las muestra en una galería. Los paths viven en `config.paths`;
// las imágenes se guardan como binarios en `config.folder`.

import type { WidgetContext, WidgetHandle } from "../types";
import { el } from "../ui/modal";

export const DEFAULT_PHOTO_FOLDER = "99. Meta/home/media";
const EMPTY_MESSAGE = "Sin fotos. Agregá una o arrastrala acá.";

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export function parsePhotoPaths(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  const seen = new Set<string>();
  const paths: string[] = [];
  for (const raw of value) {
    if (typeof raw !== "string") continue;
    const path = raw.trim();
    if (path === "" || seen.has(path)) continue;
    seen.add(path);
    paths.push(path);
  }
  return paths;
}

export function parsePhotoFolder(value: unknown): string {
  if (typeof value === "string" && value.trim() !== "") {
    return value.trim().replace(/^\/+|\/+$/g, "");
  }
  return DEFAULT_PHOTO_FOLDER;
}

function sanitizeFileName(raw: string): string {
  const base = raw.replace(/^.*[\\/]/, "").replace(/[\\/:*?"<>|]/g, "-").trim();
  if (base === "" || base === "." || base === "..") return "foto.png";
  return base;
}

function fileName(path: string): string {
  return path.split("/").pop() ?? path;
}

export function createPhotoWidget(context: WidgetContext): WidgetHandle {
  const { instance, services } = context;
  const config = isRecord(instance.config) ? instance.config : {};
  let paths = parsePhotoPaths(config.paths);
  const folder = parsePhotoFolder(config.folder);
  const columns =
    typeof config.columns === "number" && Number.isFinite(config.columns) && config.columns > 0
      ? Math.min(6, Math.max(1, Math.floor(config.columns)))
      : 0;
  const fit = config.fit === "contain" ? "contain" : "cover";
  const showNames = config.showNames === true;
  let disposed = false;
  let adding = false;

  const root = el("div", "nv-photo necros-home");
  const header = el("header", "nv-header");
  const heading = el("h2", "nv-heading", "Fotos");
  const actions = el("div", "nv-header-actions");
  const addButton = el("button", "nv-primary nv-photo__add", "+ Agregar foto");
  addButton.type = "button";
  const fileInput = document.createElement("input");
  fileInput.type = "file";
  fileInput.accept = "image/*";
  fileInput.multiple = true;
  fileInput.className = "nv-photo__input";
  fileInput.hidden = true;
  actions.append(addButton, fileInput);
  header.append(heading, actions);
  const body = el("div", "nv-photo__body");
  root.append(header, body);

  const persist = (): void => {
    void Promise.resolve(context.saveConfig({ paths })).catch((error: unknown) => {
      if (!disposed) {
        services.notifier?.error?.(
          `No se pudieron guardar las fotos: ${
            error instanceof Error ? error.message : String(error)
          }`,
        );
      }
    });
  };

  const reportError = (error: unknown): void => {
    if (disposed) return;
    services.notifier?.error?.(
      `No se pudo agregar la foto: ${error instanceof Error ? error.message : String(error)}`,
    );
  };

  const imageUrl = (path: string): string =>
    services.workspace?.resourceUrl?.(path) ?? path;

  const render = (): void => {
    if (disposed) return;
    body.replaceChildren();
    const filled = paths.length > 0;
    root.classList.toggle("nv-photo--filled", filled);
    header.hidden = filled;
    addButton.disabled = adding;
    addButton.textContent = adding ? "Agregando…" : "+ Agregar foto";

    if (!filled) {
      const empty = el("button", "nv-photo__empty", EMPTY_MESSAGE);
      empty.type = "button";
      empty.addEventListener("click", () => fileInput.click());
      body.appendChild(empty);
      return;
    }

    const grid = el("div", "nv-photo__grid");
    grid.dataset.count = String(paths.length);
    grid.dataset.fit = fit;
    if (columns > 0) {
      grid.classList.add("nv-photo__grid--fixed");
      grid.style.setProperty("--nv-photo-cols", String(columns));
    }
    for (const path of paths) {
      const figure = el("figure", "nv-photo__item");
      figure.dataset.path = path;

      const image = document.createElement("img");
      image.className = "nv-photo__image";
      image.src = imageUrl(path);
      image.alt = fileName(path);
      image.loading = "lazy";
      image.draggable = false;
      image.addEventListener("click", () => {
        if (disposed) return;
        void services.workspace.openFile(path).catch((error: unknown) => {
          if (disposed) return;
          services.notifier?.error?.(
            `No se pudo abrir la foto: ${error instanceof Error ? error.message : String(error)}`,
          );
        });
      });
      figure.appendChild(image);
      if (showNames) {
        const caption = el("figcaption", "nv-photo__name", fileName(path));
        figure.appendChild(caption);
      }

      const remove = el("button", "nv-photo__remove", "×");
      remove.type = "button";
      remove.dataset.nvRemovePhoto = path;
      remove.setAttribute("aria-label", `Quitar ${fileName(path)}`);
      remove.title = "Quitar foto";
      remove.addEventListener("click", (event) => {
        event.stopPropagation();
        paths = paths.filter((candidate) => candidate !== path);
        persist();
        render();
      });
      figure.appendChild(remove);
      grid.appendChild(figure);
    }
    body.appendChild(grid);
  };

  const addFiles = async (files: FileList | readonly File[]): Promise<void> => {
    if (disposed || adding) return;
    const images = Array.from(files).filter(
      (file) => typeof file.type !== "string" || file.type === "" || file.type.startsWith("image/"),
    );
    if (images.length === 0) return;
    if (typeof services.vault.createBinary !== "function") {
      reportError(new Error("El vault no soporta escritura binaria."));
      return;
    }
    adding = true;
    render();
    let changed = false;
    try {
      await services.vault.createFolder(folder);
      for (const file of images) {
        if (disposed) break;
        const data = await file.arrayBuffer();
        if (disposed) break;
        const safe = sanitizeFileName(file.name || `foto-${Date.now()}.png`);
        const dot = safe.lastIndexOf(".");
        const stem = dot > 0 ? safe.slice(0, dot) : safe;
        const ext = dot > 0 ? safe.slice(dot) : "";
        let path = `${folder}/${safe}`;
        let suffix = 1;
        while (services.vault.exists(path)) {
          path = `${folder}/${stem}-${suffix}${ext}`;
          suffix += 1;
        }
        await services.vault.createBinary(path, data);
        if (!paths.includes(path)) {
          paths = [...paths, path];
          changed = true;
        }
        if (disposed) break;
      }
    } catch (error) {
      reportError(error);
    } finally {
      // Persistir lo ya escrito aunque falle o se desmonte el widget evita
      // binarios huérfanos y que la config quede desincronizada.
      if (changed) persist();
      adding = false;
      if (!disposed) render();
    }
  };

  addButton.addEventListener("click", () => fileInput.click());
  fileInput.addEventListener("change", () => {
    if (fileInput.files && fileInput.files.length > 0) {
      void addFiles(fileInput.files).finally(() => {
        fileInput.value = "";
      });
    }
  });

  // Arrastrar y soltar imágenes directamente sobre el widget.
  root.addEventListener("dragover", (event) => {
    event.preventDefault();
    root.classList.add("nv-photo--drop");
  });
  root.addEventListener("dragleave", () => {
    root.classList.remove("nv-photo--drop");
  });
  root.addEventListener("drop", (event) => {
    event.preventDefault();
    root.classList.remove("nv-photo--drop");
    const files = event.dataTransfer?.files;
    if (files && files.length > 0) void addFiles(files);
  });

  render();

  return {
    element: root,
    dispose: () => {
      disposed = true;
      root.replaceChildren();
      root.remove();
    },
  };
}
