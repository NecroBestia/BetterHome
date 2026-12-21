import { describe, expect, it } from "vitest";
import { PLUGIN_ID, VIEW_TYPE_HOME } from "../src/constants";

describe("foundation", () => {
  it("uses the agreed ids", () => {
    expect(PLUGIN_ID).toBe("better-home");
    expect(VIEW_TYPE_HOME).toBe("better-home-view");
  });
});
