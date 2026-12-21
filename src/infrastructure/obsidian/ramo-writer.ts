// Propaga el estado de ramos al frontmatter; devuelve los paths fallidos.

import type { RamoStatus } from "../../domain/model";
import type { RamoWriter, VaultFiles } from "../../domain/ports";

export class ObsidianRamoWriter implements RamoWriter {
  constructor(
    private readonly files: VaultFiles,
    private readonly propKey: string | (() => string) = "ramoStatus",
  ) {}

  private resolvePropKey(): string {
    return typeof this.propKey === "function" ? this.propKey() : this.propKey;
  }

  async writeStatus(
    paths: readonly string[],
    status: RamoStatus,
  ): Promise<string[]> {
    const key = this.resolvePropKey();
    const failed: string[] = [];
    for (const path of paths) {
      try {
        await this.files.processFrontMatter(path, (frontmatter) => {
          frontmatter[key] = status;
        });
      } catch {
        failed.push(path);
      }
    }
    return failed;
  }
}
