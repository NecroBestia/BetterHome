// Mock mínimo de la API de Obsidian para los tests (sin runtime real de Obsidian).

export class Component {
  onload(): void {}
  onunload(): void {}
  addChild<T extends Component>(child: T): T {
    return child;
  }
  registerEvent(_ref: unknown): void {}
}

export class MarkdownRenderChild extends Component {
  constructor(public containerEl: HTMLElement) {
    super();
  }
}

export class Modal extends Component {
  modalEl = document.createElement("div");
  contentEl = { empty: () => {}, appendChild: (_node: unknown) => {} };
  titleEl = { setText: (_text: string) => {} };

  constructor(_app: unknown) {
    super();
  }

  open(): void {}
  close(): void {}
}

export class Notice {
  constructor(_message: string, _timeout?: number) {}
  setMessage(_message: string): this {
    return this;
  }
  hide(): void {}
}

export const MarkdownRenderer = {
  renderMarkdown: async (
    _markdown: string,
    _el: unknown,
    _sourcePath: string,
    _component: unknown,
  ): Promise<void> => {},
  render: async (
    _markdown: string,
    _el: unknown,
    _sourcePath: string,
    _component: unknown,
  ): Promise<void> => {},
};

export function setIcon(_el: unknown, _iconId: string): void {}

export class ItemView extends Component {
  contentEl = {
    empty: () => {},
    appendChild: (_node: unknown) => {},
    createDiv: (_options?: unknown) => ({}),
  };

  constructor(_leaf: unknown) {
    super();
  }

  getViewType(): string {
    return "";
  }
  getDisplayText(): string {
    return "";
  }
  getIcon(): string {
    return "";
  }
  async onOpen(): Promise<void> {}
  async onClose(): Promise<void> {}
}

export class Plugin extends Component {
  constructor(_app: unknown, _manifest: unknown) {
    super();
  }

  async onload(): Promise<void> {}
  async onunload(): Promise<void> {}

  addRibbonIcon(_icon: string, _title: string, _callback: () => void): unknown {
    return {};
  }
  addCommand(_command: unknown): unknown {
    return {};
  }
  addSettingTab(_tab: unknown): void {}
  registerView(_type: string, _viewCreator: unknown): void {}
}

export class PluginSettingTab extends Component {
  containerEl: HTMLElement;

  constructor(public app: unknown, public plugin: unknown) {
    super();
    this.containerEl = document.createElement("div");
    (this.containerEl as unknown as { empty(): void }).empty = () =>
      this.containerEl.replaceChildren();
  }

  display(): void {}
  hide(): void {}
}
