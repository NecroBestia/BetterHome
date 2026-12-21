import { beforeEach, describe, expect, it, vi } from "vitest";
import { ObsidianWorkspaceGateway } from "../../src/infrastructure/obsidian/workspace-gateway";
import { FakeApp } from "./fake-app";

describe("ObsidianWorkspaceGateway", () => {
  let app: FakeApp;
  let gateway: ObsidianWorkspaceGateway;

  beforeEach(() => {
    app = new FakeApp();
    gateway = new ObsidianWorkspaceGateway(app.asApp());
  });

  it("openFile delega en openLinkText", async () => {
    await gateway.openFile("A/x.md");
    expect(app.workspace.openLog).toEqual(["A/x.md"]);
  });

  it("openPaths devuelve los paths abiertos sin duplicados", () => {
    app.workspace.pushOpen("A/x.md");
    app.workspace.pushOpen("A/y.md");
    app.workspace.pushOpen("A/x.md");
    expect(gateway.openPaths()).toEqual(["A/x.md", "A/y.md"]);
  });

  it("devuelve [] cuando no hay archivos abiertos", () => {
    expect(gateway.openPaths()).toEqual([]);
  });

  it("onFileOpen notifica y la desuscripción funciona", () => {
    const listener = vi.fn();
    const off = gateway.onFileOpen(listener);

    app.workspace.pushOpen("A/x.md");
    expect(listener).toHaveBeenCalledTimes(1);
    expect(listener.mock.calls[0]![0]).toBe("A/x.md");

    off();
    app.workspace.pushOpen("A/y.md");
    expect(listener).toHaveBeenCalledTimes(1);
    expect(app.workspace.count("file-open")).toBe(0);
  });
});
