import { describe, expect, it } from "vitest";
import { createPerfLogger } from "../../src/domain/perf";

describe("createPerfLogger", () => {
  it("lap reporta el delta desde la marca anterior y el total", () => {
    const messages: string[] = [];
    let clock = 100;
    const perf = createPerfLogger(true, (m) => messages.push(m), () => clock);
    clock = 150;
    perf.lap("device");
    clock = 400;
    perf.lap("layout");
    expect(messages).toEqual([
      "[better-home:perf] device: 50ms (total 50ms)",
      "[better-home:perf] layout: 250ms (total 300ms)",
    ]);
  });

  it("mark reinicia el delta sin imprimir", () => {
    const messages: string[] = [];
    let clock = 0;
    const perf = createPerfLogger(true, (m) => messages.push(m), () => clock);
    clock = 10;
    perf.mark("ignorado");
    clock = 25;
    perf.lap("siguiente");
    expect(messages).toEqual(["[better-home:perf] siguiente: 15ms (total 25ms)"]);
  });

  it("deshabilitado no imprime ni consume el reloj", () => {
    let calls = 0;
    const perf = createPerfLogger(false, () => {
      throw new Error("no debe imprimir");
    }, () => {
      calls += 1;
      return 0;
    });
    perf.lap("x");
    perf.mark("y");
    expect(calls).toBe(1); // solo la marca inicial
  });
});
