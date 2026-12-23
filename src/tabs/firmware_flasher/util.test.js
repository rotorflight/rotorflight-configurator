import { describe, expect, it, vi } from "vitest";

import { injectTargetInfo } from "./util.js";

vi.mock("@/js/FirmwareCache.js", () => ({ FirmwareCache: {} }));

const header = (commit) =>
  injectTargetInfo(
    "board_name NEXUS_F7\n",
    "RDMS-NEXUS_F7.config",
    "RDMS-NEXUS_F7",
    "RDMS",
    commit,
  ).split("\n");

describe("injectTargetInfo", () => {
  it("names the commit a target config comes from", () => {
    expect(
      header({ commitHash: "0123abcd", date: "2026-01-01T00:00:00Z" }),
    ).toEqual([
      "## Rotorflight Custom Defaults",
      "# config: RDMS-NEXUS_F7.config",
      "# board: RDMS-NEXUS_F7",
      "# make: RDMS",
      "# hash: 0123abcd",
      "# date: 2026-01-01T00:00:00Z",
      "##",
      "board_name NEXUS_F7",
      "",
    ]);
  });

  it("keeps the config when its commit is not known", () => {
    const lines = header(undefined);
    expect(lines).toContain("# hash: unknown");
    expect(lines).toContain("# date: unknown");
    expect(lines).toContain("board_name NEXUS_F7");
  });
});
