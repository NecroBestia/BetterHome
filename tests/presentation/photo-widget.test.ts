import { afterEach, describe, expect, it, vi } from "vitest";
import type { WidgetServices } from "../../src/application/ports";
import type { WidgetInstance } from "../../src/domain/layout";
import type { WidgetContext } from "../../src/presentation/types";
import {
  createPhotoWidget,
  DEFAULT_PHOTO_FOLDER,
  parsePhotoFolder,
  parsePhotoPaths,
} from "../../src/presentation/widgets/photo";

const flush = async (): Promise<void> => {
  await new Promise((resolve) => setTimeout(resolve, 0));
  await new Promise((resolve) => setTimeout(resolve, 0));
};

function fakeFile(name: string, type = "image/png", bytes = [1, 2, 3]): File {
  return {
    name,
    type,
    arrayBuffer: async () => new Uint8Array(bytes).buffer,
  } as unknown as File;
}

function makeContext(config: Record<string, unknown> = {}, existing: string[] = []) {
  const instance: WidgetInstance = {
    id: "photo-1",
    type: "photo",
    x: 0,
    y: 0,
    w: 4,
    h: 4,
    config,
  };
  const files = new Set(existing);
  const createFolder = vi.fn(async () => {});
  const createBinary = vi.fn(async (path: string, _data: ArrayBuffer) => {
    files.add(path);
  });
  const exists = vi.fn((path: string) => files.has(path));
  const openFile = vi.fn(async (_path: string) => {});
  const resourceUrl = vi.fn((path: string) => `app://local/${path}`);
  const saveConfig = vi.fn(async (_patch: Record<string, unknown>) => {});
  const notifierError = vi.fn();
  const context = {
    services: {
      vault: { exists, createFolder, createBinary },
      workspace: { openFile, resourceUrl },
      notifier: { error: notifierError, info: vi.fn() },
    } as unknown as WidgetServices,
    instance,
    saveConfig,
  } as WidgetContext;
  return { context, createFolder, createBinary, exists, openFile, resourceUrl, saveConfig, notifierError, files };
}

function setFiles(input: HTMLInputElement, files: File[]): void {
  Object.defineProperty(input, "files", { value: files, configurable: true });
  input.dispatchEvent(new Event("change", { bubbles: true }));
}

afterEach(() => {
  document.body.replaceChildren();
});

describe("helpers de Fotos", () => {
  it("parsea paths y carpeta", () => {
    expect(parsePhotoPaths([" a.png ", "a.png", "", 1])).toEqual(["a.png"]);
    expect(parsePhotoPaths("nope")).toEqual([]);
    expect(parsePhotoFolder(" /Fotos/ ")).toBe("Fotos");
    expect(parsePhotoFolder("")).toBe(DEFAULT_PHOTO_FOLDER);
  });
});

describe("createPhotoWidget", () => {
  it("muestra el vacío y el botón de agregar", () => {
    const { context } = makeContext();
    const handle = createPhotoWidget(context);
    expect(handle.element.textContent).toContain("Sin fotos");
    expect(handle.element.querySelector(".nv-photo__add")?.textContent).toContain("Agregar foto");
    handle.dispose();
  });

  it("agrega una foto desde el input: escribe binario, persiste y la muestra", async () => {
    const { context, createFolder, createBinary, saveConfig, resourceUrl } = makeContext();
    const handle = createPhotoWidget(context);
    document.body.appendChild(handle.element);

    const input = handle.element.querySelector(".nv-photo__input") as HTMLInputElement;
    setFiles(input, [fakeFile("vacaciones playa.png")]);
    await flush();

    expect(createFolder).toHaveBeenCalledWith(DEFAULT_PHOTO_FOLDER);
    expect(createBinary).toHaveBeenCalledTimes(1);
    const [path, data] = createBinary.mock.calls[0]!;
    expect(path).toBe(`${DEFAULT_PHOTO_FOLDER}/vacaciones playa.png`);
    expect(new Uint8Array(data as ArrayBuffer)).toEqual(new Uint8Array([1, 2, 3]));
    expect(saveConfig).toHaveBeenCalledWith({ paths: [path] });

    const img = handle.element.querySelector(".nv-photo__image") as HTMLImageElement;
    expect(img).not.toBeNull();
    expect(img.getAttribute("src")).toBe(`app://local/${path}`);
    expect(resourceUrl).toHaveBeenCalledWith(path);
    handle.dispose();
  });

  it("evita colisiones de nombre y respeta la carpeta configurada", async () => {
    const { context, createBinary, saveConfig } = makeContext(
      { folder: "Fotos/Home" },
      ["Fotos/Home/foto.png", "Fotos/Home/foto-1.png"],
    );
    const handle = createPhotoWidget(context);
    const input = handle.element.querySelector(".nv-photo__input") as HTMLInputElement;
    setFiles(input, [fakeFile("foto.png")]);
    await flush();

    expect(createBinary).toHaveBeenCalledWith("Fotos/Home/foto-2.png", expect.anything());
    expect(saveConfig).toHaveBeenCalledWith({ paths: ["Fotos/Home/foto-2.png"] });
    handle.dispose();
  });

  it("agrega varias fotos y permite arrastrar y soltar", async () => {
    const { context, createBinary, saveConfig } = makeContext();
    const handle = createPhotoWidget(context);

    const drop = new Event("drop", { bubbles: true, cancelable: true });
    Object.defineProperty(drop, "dataTransfer", {
      value: { files: [fakeFile("a.jpg", "image/jpeg"), fakeFile("b.png")] },
    });
    handle.element.dispatchEvent(drop);
    await flush();

    expect(createBinary).toHaveBeenCalledTimes(2);
    expect(saveConfig).toHaveBeenCalledWith({
      paths: [`${DEFAULT_PHOTO_FOLDER}/a.jpg`, `${DEFAULT_PHOTO_FOLDER}/b.png`],
    });
    expect(handle.element.querySelectorAll(".nv-photo__item")).toHaveLength(2);
    handle.dispose();
  });

  it("ignora archivos que no son imagen", async () => {
    const { context, createBinary } = makeContext();
    const handle = createPhotoWidget(context);
    const input = handle.element.querySelector(".nv-photo__input") as HTMLInputElement;
    setFiles(input, [fakeFile("notas.txt", "text/plain")]);
    await flush();
    expect(createBinary).not.toHaveBeenCalled();
    handle.dispose();
  });

  it("lista fotos guardadas, abre al clic y quita con ×", () => {
    const { context, openFile, saveConfig } = makeContext({
      paths: ["Fotos/uno.png", "Fotos/dos.png"],
    });
    const handle = createPhotoWidget(context);
    document.body.appendChild(handle.element);

    const items = Array.from(handle.element.querySelectorAll<HTMLElement>(".nv-photo__item"));
    expect(items.map((item) => item.dataset.path)).toEqual(["Fotos/uno.png", "Fotos/dos.png"]);
    expect((items[0]!.querySelector("img") as HTMLImageElement).alt).toBe("uno.png");

    (items[0]!.querySelector("img") as HTMLImageElement).click();
    expect(openFile).toHaveBeenCalledWith("Fotos/uno.png");

    (handle.element.querySelector('[data-nv-remove-photo="Fotos/uno.png"]') as HTMLButtonElement).click();
    expect(saveConfig).toHaveBeenCalledWith({ paths: ["Fotos/dos.png"] });
    expect(handle.element.querySelectorAll(".nv-photo__item")).toHaveLength(1);
    handle.dispose();
  });

  it("si falla la segunda escritura, persiste la primera foto ya agregada", async () => {
    const { context, createBinary, saveConfig, notifierError } = makeContext();
    createBinary.mockImplementation(async (path: string, _data: ArrayBuffer) => {
      if (path.endsWith("b.png")) throw new Error("disco lleno");
    });
    const handle = createPhotoWidget(context);
    const input = handle.element.querySelector(".nv-photo__input") as HTMLInputElement;
    setFiles(input, [fakeFile("a.png"), fakeFile("b.png")]);
    await flush();

    expect(createBinary).toHaveBeenCalledTimes(2);
    expect(notifierError).toHaveBeenCalledWith(expect.stringContaining("disco lleno"));
    expect(saveConfig).toHaveBeenCalledTimes(1);
    expect(saveConfig).toHaveBeenCalledWith({
      paths: [`${DEFAULT_PHOTO_FOLDER}/a.png`],
    });
    expect(handle.element.querySelectorAll(".nv-photo__item")).toHaveLength(1);
    handle.dispose();
  });

  it("dispose durante la escritura detiene las fotos restantes y persiste la ya escrita", async () => {
    const { context, createBinary, saveConfig } = makeContext();
    let release!: () => void;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    createBinary.mockImplementationOnce(async () => {
      await gate;
    });
    const handle = createPhotoWidget(context);
    const input = handle.element.querySelector(".nv-photo__input") as HTMLInputElement;
    setFiles(input, [fakeFile("a.png"), fakeFile("b.png")]);
    await flush();
    expect(createBinary).toHaveBeenCalledTimes(1);

    handle.dispose();
    release();
    await flush();

    expect(createBinary).toHaveBeenCalledTimes(1);
    expect(createBinary).toHaveBeenCalledWith(
      `${DEFAULT_PHOTO_FOLDER}/a.png`,
      expect.anything(),
    );
    expect(saveConfig).toHaveBeenCalledWith({
      paths: [`${DEFAULT_PHOTO_FOLDER}/a.png`],
    });
  });

  it("notifica si abrir una foto falla en vez de dejar el rechazo sin manejar", async () => {
    const { context, openFile, notifierError } = makeContext({
      paths: ["Fotos/uno.png"],
    });
    openFile.mockRejectedValueOnce(new Error("sin visor"));
    const handle = createPhotoWidget(context);

    (handle.element.querySelector(".nv-photo__image") as HTMLElement).click();
    await flush();

    expect(notifierError).toHaveBeenCalledWith(expect.stringContaining("sin visor"));
    handle.dispose();
  });

  it("reporta error si la escritura binaria falla", async () => {
    const { context, createBinary, notifierError } = makeContext();
    createBinary.mockRejectedValueOnce(new Error("disco lleno"));
    const handle = createPhotoWidget(context);
    const input = handle.element.querySelector(".nv-photo__input") as HTMLInputElement;
    setFiles(input, [fakeFile("x.png")]);
    await flush();

    expect(notifierError).toHaveBeenCalledWith(expect.stringContaining("disco lleno"));
    expect(handle.element.querySelectorAll(".nv-photo__item")).toHaveLength(0);
    handle.dispose();
  });

  it("con una foto ocupa todo el body: oculta el encabezado propio y no muestra chrome extra", () => {
    const { context } = makeContext({ paths: ["Fotos/uno.png"] });
    const handle = createPhotoWidget(context);
    document.body.appendChild(handle.element);

    expect(handle.element.classList.contains("nv-photo--filled")).toBe(true);
    const header = handle.element.querySelector<HTMLElement>(".nv-header");
    expect(header?.hidden).toBe(true);
    expect(handle.element.querySelectorAll(".nv-photo__item")).toHaveLength(1);
    expect(handle.element.querySelector(".nv-photo__empty")).toBeNull();

    (handle.element.querySelector('[data-nv-remove-photo="Fotos/uno.png"]') as HTMLButtonElement).click();
    expect(handle.element.classList.contains("nv-photo--filled")).toBe(false);
    expect(handle.element.querySelector<HTMLElement>(".nv-header")?.hidden).toBe(false);
    handle.dispose();
  });

  it("al agregar una foto desde el vacío pasa a modo solo imagen", async () => {
    const { context } = makeContext();
    const handle = createPhotoWidget(context);
    expect(handle.element.classList.contains("nv-photo--filled")).toBe(false);

    const input = handle.element.querySelector(".nv-photo__input") as HTMLInputElement;
    setFiles(input, [fakeFile("a.png")]);
    await flush();

    expect(handle.element.classList.contains("nv-photo--filled")).toBe(true);
    expect(handle.element.querySelector<HTMLElement>(".nv-header")?.hidden).toBe(true);
    handle.dispose();
  });

  it("respeta columns, fit y showNames del config", () => {
    const { context } = makeContext({
      paths: ["Fotos/a.png", "Fotos/b.png"],
      columns: 2,
      fit: "contain",
      showNames: true,
    });
    const handle = createPhotoWidget(context);
    const grid = handle.element.querySelector(".nv-photo__grid") as HTMLElement;
    expect(grid.classList.contains("nv-photo__grid--fixed")).toBe(true);
    expect(grid.style.getPropertyValue("--nv-photo-cols")).toBe("2");
    expect(grid.dataset.fit).toBe("contain");
    expect(
      Array.from(handle.element.querySelectorAll(".nv-photo__name")).map((n) => n.textContent),
    ).toEqual(["a.png", "b.png"]);
    handle.dispose();
  });

  it("dispose limpia el DOM", () => {
    const { context } = makeContext({ paths: ["Fotos/uno.png"] });
    const handle = createPhotoWidget(context);
    document.body.appendChild(handle.element);
    handle.dispose();
    expect(document.body.contains(handle.element)).toBe(false);
    expect(handle.element.childElementCount).toBe(0);
  });
});
