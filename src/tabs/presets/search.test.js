import { describe, expect, it, vi } from "vitest";

import { boardFit, matchingFirmwareVersions, searchPresets } from "./search.js";

const config = vi.hoisted(() => ({ trackedPresets: [] }));
vi.mock("@/js/config.svelte.ts", () => ({ config }));

const { default: PresetTracker } =
  await import("@/js/presets/preset_tracker.js");

function preset(title, extra = {}) {
  return {
    hash: title,
    fullPath: `${title}.txt`,
    title,
    category: "SETUP",
    status: "COMMUNITY",
    firmware_version: ["4.5", "4.6"],
    priority: 0,
    ...extra,
  };
}

const source = (presets) => ({
  rawUrl: "raw/",
  metadata: { viewUrl: "view/" },
  index: { presets },
});

const params = (extra = {}) => ({
  category: "",
  keywords: [],
  authors: [],
  status: [],
  searchString: "",
  starredOnly: false,
  boardName: null,
  firmwareVersions: null,
  ...extra,
});

const noTracker = { find: () => undefined };

const titles = (result) => result.entries.map((e) => e.preset.title);

describe("boardFit", () => {
  it("tells presets for every board, this board and other boards apart", () => {
    expect(boardFit(preset("a"), "NEXUS_XR")).toBe("any");
    expect(
      boardFit(preset("a", { board_name: ["NEXUS_XR"] }), "NEXUS_XR"),
    ).toBe("board");
    expect(boardFit(preset("a", { board_name: ["NEXUS_X"] }), "NEXUS_XR")).toBe(
      "other",
    );
  });
});

describe("matchingFirmwareVersions", () => {
  it("keeps the versions the FC version starts with", () => {
    expect(matchingFirmwareVersions(["4.4", "4.5", "4.6"], "4.5.1")).toEqual([
      "4.5",
    ]);
    expect(matchingFirmwareVersions(["4.5", "4.6"], "4.7.0")).toEqual([]);
  });
});

describe("searchPresets", () => {
  const sources = [
    source([
      preset("Any board"),
      preset("Nexus", { board_name: ["NEXUS_XR"] }),
      preset("FlyDragon", { board_name: ["FLYDRAGON_V2"] }),
      preset("Old", { firmware_version: ["4.4"] }),
      preset("Hidden", { hidden: true }),
    ]),
  ];

  it("counts what the board and firmware toggles hide", () => {
    const result = searchPresets(
      sources,
      params({ boardName: "NEXUS_XR", firmwareVersions: ["4.6"] }),
      [],
      noTracker,
    );
    expect(titles(result).sort()).toEqual(["Any board", "Nexus"]);
    expect(result.hiddenByBoard).toBe(1);
    expect(result.hiddenByFirmware).toBe(1);
  });

  it("shows everything but hidden presets with the toggles off", () => {
    const result = searchPresets(sources, params(), [], noTracker);
    expect(titles(result)).toHaveLength(4);
    expect(result.hiddenByBoard + result.hiddenByFirmware).toBe(0);
  });

  it("matches every word of the search, board names included", () => {
    expect(
      titles(
        searchPresets(
          sources,
          params({ searchString: "flydragon" }),
          [],
          noTracker,
        ),
      ),
    ).toEqual(["FlyDragon"]);
    expect(
      titles(
        searchPresets(
          sources,
          params({ searchString: "any  board" }),
          [],
          noTracker,
        ),
      ),
    ).toEqual(["Any board"]);
  });

  it("puts starred presets first, then recently applied ones", () => {
    const tracked = {
      "view/Old.txt": { starred: true, lastPickDate: 0 },
      "view/Nexus.txt": { starred: false, lastPickDate: 5 },
    };
    const tracker = { find: (url) => tracked[url] };
    expect(titles(searchPresets(sources, params(), [], tracker))).toEqual([
      "Old",
      "Nexus",
      "Any board",
      "FlyDragon",
    ]);
    expect(
      titles(
        searchPresets(sources, params({ starredOnly: true }), [], tracker),
      ),
    ).toEqual(["Old"]);
  });
});

describe("PresetTracker", () => {
  it("keeps stored entries without a starred field starred", () => {
    config.trackedPresets = [{ viewURL: "a", lastPickDate: 1 }];
    const tracker = new PresetTracker();
    expect(tracker.find("a").starred).toBe(true);
  });

  it("applying does not star; unstarring forgets a never applied preset", () => {
    config.trackedPresets = [];
    const tracker = new PresetTracker();
    tracker.markApplied("a");
    expect(tracker.find("a").starred).toBe(false);
    tracker.setStarred("b", true);
    tracker.setStarred("b", false);
    expect(tracker.find("b")).toBeUndefined();
    expect(config.trackedPresets.map((p) => p.viewURL)).toEqual(["a"]);
  });

  it("keeps the newest applied presets and every starred one", () => {
    config.trackedPresets = [
      { viewURL: "starred", lastPickDate: 0, starred: true },
      ...Array.from({ length: 50 }, (_, i) => ({
        viewURL: `old${i}`,
        lastPickDate: i + 1,
        starred: false,
      })),
    ];
    const tracker = new PresetTracker();
    tracker.markApplied("new");
    expect(tracker.find("new")).toBeDefined();
    expect(tracker.find("starred")).toBeDefined();
    expect(tracker.find("old0")).toBeUndefined();
  });
});
