import { describe, expect, it } from "vitest";

import { getDebugModes } from "./util.js";

describe("getDebugModes", () => {
  // DEBUG_COUNT of the firmware releases
  it.each([
    ["12.6.0", 79, "HS_BLEED"],
    ["12.8.0", 79, "HS_BLEED"],
    ["12.9.0", 82, "GYRO_CALIBRATION"],
    ["12.10.0", 84, "PROFILE_BLEND"],
  ])("names every mode of API %s", (apiVersion, count, last) => {
    const modes = getDebugModes(apiVersion);

    expect(modes).toHaveLength(count);
    expect(modes.at(-1)).toBe(last);
  });
});
