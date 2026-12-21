// Puerta de entrada al workspace: apertura y observación de pestañas activas.

import type { App, TFile } from "obsidian";
import type { WorkspaceGateway } from "../../domain/ports";

export class ObsidianWorkspaceGateway implements WorkspaceGateway {
  constructor(private readonly app: App) {}

  async openFile(path: string): Promise<void> {
    await this.app.workspace.openLinkText(path, "", false);
  }

  resourceUrl(path: string): string {
    const adapter = this.app.vault.adapter as unknown as {
      getResourcePath?: (filePath: string) => string;
    };
    if (typeof adapter.getResourcePath === "function") {
      return adapter.getResourcePath(path);
    }
    const file = this.app.vault.getAbstractFileByPath(path);
    const vault = this.app.vault as unknown as {
      getResourcePath?: (file: unknown) => string;
    };
    return file && typeof vault.getResourcePath === "function"
      ? vault.getResourcePath(file)
      : "";
  }

  openPaths(): readonly string[] {
    const paths: string[] = [];
    for (const leaf of this.app.workspace.getLeavesOfType("markdown")) {
      const file = (leaf.view as unknown as { file?: { path?: string } | null })
        .file;
      if (file?.path && !paths.includes(file.path)) paths.push(file.path);
    }
    return paths;
  }

  onFileOpen(listener: (path: string) => void): () => void {
    const callback = (...data: unknown[]): unknown => {
      const file = data[0] as TFile | null;
      if (file) listener(file.path);
      return undefined;
    };
    this.app.workspace.on("file-open", callback);
    return () => this.app.workspace.off("file-open", callback);
  }
}
