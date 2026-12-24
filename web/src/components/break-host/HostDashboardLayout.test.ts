import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import { HostDashboardLayout } from "@/components/break-host/HostDashboardLayout";

/** Every slot the console passes in must show up in BOTH layouts — the redesign only moves them around. */
const slot = (name: string) => h("div", { "data-slot": name }, `SLOT_${name}`);

function render(opts: { teamBoard?: boolean; overlays?: boolean } = {}) {
  const renderVideo = vi.fn((expanded: boolean) => h("div", null, `VIDEO_expanded_${expanded}`));
  const html = renderToStaticMarkup(
    h(HostDashboardLayout, {
      actionBar: slot("actionBar"),
      kpis: slot("kpis"),
      renderVideo,
      videoTools: slot("videoTools"),
      chat: slot("chat"),
      nowSelling: slot("nowSelling"),
      centerActions: slot("centerActions"),
      lineup: slot("lineup"),
      tiles: slot("tiles"),
      moderation: slot("moderation"),
      teamBoard: opts.teamBoard ? slot("teamBoard") : undefined,
      overlays: opts.overlays ? slot("overlays") : undefined,
    }),
  );
  return { html, renderVideo };
}

const ALWAYS = ["actionBar", "kpis", "videoTools", "chat", "nowSelling", "centerActions", "lineup", "tiles", "moderation"];

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("HostDashboardLayout — Studio view (default)", () => {
  it("renders every console slot", () => {
    const { html } = render({ teamBoard: true, overlays: true });
    for (const name of [...ALWAYS, "teamBoard", "overlays"]) {
      expect(html, `missing slot ${name}`).toContain(`SLOT_${name}`);
    }
    expect(html).toContain("data-tt-studio");
  });

  it("omits optional slots that were not passed", () => {
    const { html } = render();
    expect(html).not.toContain("SLOT_teamBoard");
    expect(html).not.toContain("SLOT_overlays");
  });

  it("shows the video with the full stage (spot/lot controls included), not the stripped corner tile", () => {
    const { html, renderVideo } = render();
    expect(renderVideo).toHaveBeenCalledWith(true);
    expect(renderVideo).not.toHaveBeenCalledWith(false);
    expect(html).toContain("VIDEO_expanded_true");
  });

  it("keeps chat and the insights tiles both mounted, with chat showing first", () => {
    const { html } = render();
    expect(html).toContain("Live chat");
    expect(html).toContain("Show insights");
    expect(html).toContain('aria-selected="true"');
    // The tiles live in the hidden-by-default insights pane but are still in the DOM.
    expect(html).toContain("SLOT_tiles");
    expect(html).toContain("Classic view");
  });

  it("keeps moderation (slow mode, moderators) reachable from the chat side, collapsed by default", () => {
    const { html } = render();
    expect(html).toContain("Moderation");
    expect(html).toContain('aria-expanded="false"');
    expect(html).toContain("SLOT_moderation");
  });
});

describe("HostDashboardLayout — Classic view", () => {
  it("is used when the host chose it, and still renders every slot", () => {
    vi.stubGlobal("window", { localStorage: { getItem: () => "classic", setItem: () => {} } });
    const { html, renderVideo } = render({ teamBoard: true, overlays: true });
    expect(html).not.toContain("data-tt-studio");
    expect(html).toContain("Try Studio view");
    for (const name of [...ALWAYS, "teamBoard", "overlays"]) {
      expect(html, `missing slot ${name}`).toContain(`SLOT_${name}`);
    }
    expect(renderVideo).toHaveBeenCalledWith(false);
  });

  it("falls back to Studio when storage is unavailable", () => {
    vi.stubGlobal("window", {
      localStorage: {
        getItem: () => {
          throw new Error("denied");
        },
      },
    });
    const { html } = render();
    expect(html).toContain("data-tt-studio");
  });
});
