import { describe, expect, it } from "vitest";

import {
  FBUS_FC_COMMON_PHYSICAL_ID,
  FBUS_FC_MSP_PHYSICAL_ID,
  FBUS_INVALID_PHYSICAL_ID,
  fixForwardedIds,
  formatPhysicalId,
  isForwardablePhysicalId,
} from "./fbusIds.js";

describe("forwardable physical IDs", () => {
  it("accepts sensor IDs", () => {
    expect(isForwardablePhysicalId(0x00)).toBe(true);
    expect(isForwardablePhysicalId(0x0c)).toBe(true);
    expect(isForwardablePhysicalId(0x0e)).toBe(true);
    expect(isForwardablePhysicalId(0x1a)).toBe(true);
  });

  it("refuses the FC's own IDs and anything out of range", () => {
    expect(isForwardablePhysicalId(FBUS_FC_MSP_PHYSICAL_ID)).toBe(false);
    expect(isForwardablePhysicalId(FBUS_FC_COMMON_PHYSICAL_ID)).toBe(false);
    expect(isForwardablePhysicalId(0x1c)).toBe(false);
    expect(isForwardablePhysicalId(FBUS_INVALID_PHYSICAL_ID)).toBe(false);
    expect(isForwardablePhysicalId(-1)).toBe(false);
    expect(isForwardablePhysicalId(undefined)).toBe(false);
  });

  it("frees slots holding an ID that cannot be forwarded", () => {
    expect(fixForwardedIds([0x0c, 0x0d, 0xff, 0x1b, 0x19, 0x40])).toEqual([
      0x0c, 0xff, 0xff, 0xff, 0x19, 0xff,
    ]);
  });

  it("shows IDs as two hex digits", () => {
    expect(formatPhysicalId(0x0d)).toBe("0D");
    expect(formatPhysicalId(3)).toBe("03");
    expect(formatPhysicalId(0x1a)).toBe("1A");
  });
});
