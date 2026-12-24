/**
 * Which desktop shell the host console uses. The TikTok-style Studio/dashboard shell is the default;
 * the original desktop layout stays reachable with ?layout=legacy (remembered on this browser) so a
 * host can fall back mid-show. ?layout=dashboard switches back and clears the remembered choice.
 */
export const HOST_CONSOLE_SHELL_KEY = "gv.hostConsole.shell";

export type HostConsoleShell = "dashboard" | "legacy";

export function resolveHostConsoleShell(
  search: string,
  stored: string | null,
): { shell: HostConsoleShell; persist: "legacy" | "clear" | null } {
  const param = new URLSearchParams(search).get("layout");
  if (param === "legacy") return { shell: "legacy", persist: "legacy" };
  if (param === "dashboard") return { shell: "dashboard", persist: "clear" };
  return { shell: stored === "legacy" ? "legacy" : "dashboard", persist: null };
}
