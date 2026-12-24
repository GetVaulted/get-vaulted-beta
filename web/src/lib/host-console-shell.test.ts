import { describe, expect, it } from "vitest";
import { resolveHostConsoleShell } from "@/lib/host-console-shell";

describe("resolveHostConsoleShell", () => {
  it("defaults to the dashboard (Studio) shell", () => {
    expect(resolveHostConsoleShell("", null)).toEqual({ shell: "dashboard", persist: null });
    expect(resolveHostConsoleShell("?foo=1", "garbage")).toEqual({ shell: "dashboard", persist: null });
  });
  it("?layout=legacy selects and remembers the old layout", () => {
    expect(resolveHostConsoleShell("?layout=legacy", null)).toEqual({ shell: "legacy", persist: "legacy" });
  });
  it("remembered legacy applies without the param", () => {
    expect(resolveHostConsoleShell("", "legacy")).toEqual({ shell: "legacy", persist: null });
  });
  it("?layout=dashboard overrides and clears a remembered legacy choice", () => {
    expect(resolveHostConsoleShell("?layout=dashboard", "legacy")).toEqual({ shell: "dashboard", persist: "clear" });
  });
});
