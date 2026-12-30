import { describe, expect, it, vi } from "vitest";

import { getFunctions } from "./functions.js";

// The real modules pull in the whole app; the table needs only the version.
vi.mock("@/js/configurator.svelte.js", () => ({
  API_VERSION_12_8: "12.8.0",
  API_VERSION_12_9: "12.9.0",
  API_VERSION_12_10: "12.10.0",
}));
vi.mock("@/js/fc.svelte.js", () => ({ FC: { CONFIG: { apiVersion: "12.9.0" } } }));
vi.mock("@/js/localization.js", () => ({ i18n: { getMessage: (key) => key } }));

const byName = Object.fromEntries(getFunctions().map((f) => [f.name, f]));

describe("getFunctions", () => {
  // PID_GAIN_MAX in the firmware's pg/pid.h, and 0-1000 for the rescue
  // altitude gains in fc/rc_adjustments.c.
  it.each([
    ...["Pitch", "Roll", "Yaw"].flatMap((axis) =>
      ["P", "I", "D", "F", "B"].map((gain) => axis + gain),
    ),
    "PitchO",
    "RollO",
    "RescueAltP",
    "RescueAltI",
    "RescueAltD",
  ])("offers the firmware's whole 0-1000 range for %s", (name) => {
    expect(byName[name]).toMatchObject({ min: 0, max: 1000 });
    expect(byName[name].pips.at(-1)).toBe(1000);
  });

  it.each(["PitchGyroCutoff", "YawCWStopGain", "GovernorP"])(
    "keeps the firmware's limit of 250 for %s",
    (name) => {
      expect(byName[name].max).toBe(250);
    },
  );
});
