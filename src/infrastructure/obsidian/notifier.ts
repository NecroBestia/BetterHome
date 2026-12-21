import { Notice } from "obsidian";
import type { Notifier } from "../../domain/ports";

export class ObsidianNotifier implements Notifier {
  constructor(
    private readonly infoMs = 4000,
    private readonly errorMs = 8000,
  ) {}

  info(message: string): void {
    new Notice(message, this.infoMs);
  }

  error(message: string): void {
    new Notice(message, this.errorMs);
  }
}
