// Acceso a archivos del vault; errores de Obsidian se propagan sin envolver.

import type { App, TFile } from "obsidian";
import type { VaultEntry, VaultFiles } from "../../domain/ports";

export class ObsidianVaultFiles implements VaultFiles {
  constructor(private readonly app: App) {}

  exists(path: string): boolean {
    const file = this.app.vault.getAbstractFileByPath(path);
    return file !== null && "extension" in file;
  }

  listEntries(): readonly VaultEntry[] {
    return this.app.vault.getAllLoadedFiles().map((entry) => {
      const path = entry.path;
      if ("extension" in entry) {
        return {
          path,
          kind: "file" as const,
          extension: String(entry.extension).toLowerCase(),
        };
      }
      return { path, kind: "folder" as const };
    });
  }

  async read(path: string): Promise<string | null> {
    const file = this.app.vault.getAbstractFileByPath(path);
    if (!file || !("extension" in file)) return null;
    return this.app.vault.read(file as TFile);
  }

  async createFolder(path: string): Promise<void> {
    let accumulated = "";
    for (const piece of path.split("/").filter(Boolean)) {
      accumulated = accumulated ? `${accumulated}/${piece}` : piece;
      if (!this.app.vault.getAbstractFileByPath(accumulated)) {
        await this.app.vault.createFolder(accumulated);
      }
    }
  }

  async create(path: string, content: string): Promise<void> {
    await this.ensureParentFolder(path);
    await this.app.vault.create(path, content);
  }

  async createBinary(path: string, data: ArrayBuffer): Promise<void> {
    await this.ensureParentFolder(path);
    await this.app.vault.createBinary(path, data);
  }

  private async ensureParentFolder(path: string): Promise<void> {
    const slash = path.lastIndexOf("/");
    if (slash > 0) await this.createFolder(path.slice(0, slash));
  }

  async process(
    path: string,
    mutate: (content: string) => string | Promise<string>,
  ): Promise<void> {
    const file = this.fileAt(path);
    const before = await this.app.vault.read(file);
    const after = await mutate(before);
    await this.app.vault.process(file, (disk) => {
      if (disk !== before) {
        throw new Error(`archivo modificado desde la lectura: ${path}`);
      }
      return after;
    });
  }

  async processFrontMatter(
    path: string,
    mutate: (frontmatter: Record<string, unknown>) => void,
  ): Promise<void> {
    await this.app.fileManager.processFrontMatter(
      this.fileAt(path),
      mutate as (frontmatter: unknown) => void,
    );
  }

  private fileAt(path: string): TFile {
    const file = this.app.vault.getAbstractFileByPath(path);
    if (!file || !("extension" in file)) {
      throw new Error(`archivo no encontrado: ${path}`);
    }
    return file as TFile;
  }
}
