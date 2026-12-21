// Bloque embebido `necros-tasks`: parser y montaje del board en solo lectura.

import type { MarkdownPostProcessorContext, Plugin } from "obsidian";
import { MarkdownRenderChild } from "obsidian";
import { describe, expect, it, vi } from "vitest";
import type {
  TaskBoard,
  TaskBoardHandle,
  TaskBoardOptions,
} from "../../src/application/ports";
import { registerTasksBlock } from "../../src/embed";
import { mountTasksBlock, parseTasksBlock } from "../../src/embed/tasks-block";

function boardSpy() {
  const handle: TaskBoardHandle = { refresh: vi.fn(), dispose: vi.fn() };
  const mount = vi.fn(() => handle);
  const board = {
    mount,
    diagnostics: vi.fn(() => []),
    refresh: vi.fn(),
    dispose: vi.fn(),
  } as unknown as TaskBoard;
  return { board, mount, handle };
}

function ctxSpy() {
  const children: MarkdownRenderChild[] = [];
  const addChild = vi.fn((child: MarkdownRenderChild) => {
    children.push(child);
  });
  const ctx = { addChild } as unknown as MarkdownPostProcessorContext;
  return { ctx, addChild, children };
}

function optionsOf(mount: ReturnType<typeof vi.fn>): TaskBoardOptions {
  return mount.mock.calls[0]![0] as TaskBoardOptions;
}

describe("parseTasksBlock", () => {
  it("project_id: paiep → proyecto paiep con vista project", () => {
    expect(parseTasksBlock("project_id: paiep")).toEqual({
      projectId: "paiep",
      view: "project",
    });
  });

  it("sin project → vista today", () => {
    expect(parseTasksBlock("view: today")).toEqual({ projectId: null, view: "today" });
    expect(parseTasksBlock("")).toEqual({ projectId: null, view: "today" });
  });

  it("view: global se respeta", () => {
    expect(parseTasksBlock("view: global")).toEqual({ projectId: null, view: "global" });
    expect(parseTasksBlock("project_id: paiep\nview: global")).toEqual({
      projectId: "paiep",
      view: "global",
    });
  });

  it("ignora líneas inválidas", () => {
    expect(
      parseTasksBlock(
        ["# comentario", "esto no es válido", "project_id:   ", "view: modo-raro", "project_id: up", "", "  view: global  "].join("\n"),
      ),
    ).toEqual({ projectId: "up", view: "global" });
  });
});

describe("mountTasksBlock", () => {
  it("monta en un contenedor .necros-home dentro del elemento, en solo lectura", () => {
    const { board, mount } = boardSpy();
    const { ctx } = ctxSpy();
    const element = document.createElement("div");
    document.body.appendChild(element);

    mountTasksBlock(board, "project_id: paiep", element, ctx);

    const container = element.querySelector(".necros-home") as HTMLElement;
    expect(container).not.toBeNull();
    expect(container.parentElement).toBe(element);
    const opts = optionsOf(mount);
    expect(opts.container).toBe(container);
    expect(opts.writes).toBe(false);
    expect(opts.persistPreferences).toBe(false);
    expect(opts.projectId).toBe("paiep");
    expect(opts.view).toBe("project");

    element.remove();
  });

  it("pasa la vista parseada como view e initialView", () => {
    const { board, mount } = boardSpy();
    const { ctx } = ctxSpy();
    const element = document.createElement("div");

    mountTasksBlock(board, "view: global", element, ctx);

    const opts = optionsOf(mount);
    expect(opts.view).toBe("global");
    expect(opts.initialView).toBe("global");
    expect(opts.projectId).toBeNull();
  });

  it("registra un MarkdownRenderChild y dispone el board al descargarlo", () => {
    const { board, mount, handle } = boardSpy();
    const { ctx, addChild, children } = ctxSpy();
    const element = document.createElement("div");

    mountTasksBlock(board, "project_id: paiep", element, ctx);

    expect(addChild).toHaveBeenCalledTimes(1);
    const child = children[0]!;
    expect(child).toBeInstanceOf(MarkdownRenderChild);
    expect(child.containerEl).toBe(element.querySelector(".necros-home"));
    expect(handle.dispose).not.toHaveBeenCalled();

    child.onunload();

    expect(handle.dispose).toHaveBeenCalledTimes(1);
  });
});

describe("registerTasksBlock", () => {
  it("registra el processor necros-tasks y delega el montaje", () => {
    const { board, mount } = boardSpy();
    const processors = new Map<string, (source: string, el: HTMLElement, ctx: MarkdownPostProcessorContext) => void>();
    const plugin = {
      registerMarkdownCodeBlockProcessor: vi.fn((type: string, processor: (source: string, el: HTMLElement, ctx: MarkdownPostProcessorContext) => void) => {
        processors.set(type, processor);
      }),
    } as unknown as Plugin;

    registerTasksBlock(plugin, board);

    expect(processors.has("necros-tasks")).toBe(true);
    const { ctx } = ctxSpy();
    const element = document.createElement("div");
    processors.get("necros-tasks")!("view: today", element, ctx);
    expect(mount).toHaveBeenCalledTimes(1);
    expect(optionsOf(mount).view).toBe("today");
  });
});
