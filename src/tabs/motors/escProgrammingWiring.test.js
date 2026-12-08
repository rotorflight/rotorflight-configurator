import { describe, expect, it, vi } from "vitest";

import {
  applyProgrammingWiring,
  needsHalfDuplexForProgramming,
  programmingPinSwap,
} from "./escProgrammingWiring.js";

// The configurator's runtime module pulls in the whole app; the manufacturer
// modules need only these constants.
vi.mock("@/js/configurator.svelte.js", () => ({
  API_VERSION_12_7: "12.7.0",
  API_VERSION_12_8: "12.8.0",
  API_VERSION_12_9: "12.9.0",
}));

// ESC telemetry protocol indexes, as in rotorflight-firmware's pg/esc_sensor.h.
const DISABLED = 0;
const BLHELI32 = 1;
const HW5 = 3;
const SCORPION = 4;
const OMPHOBBY = 6;
const ZTW = 7;
const OPENYGE = 9;
const FLY = 10;
const XDFLY = 12;
const GOOSKY = 16;

describe("needsHalfDuplexForProgramming", () => {
  it("is true for the ESCs programmed over the telemetry wire", () => {
    for (const protocol of [
      HW5,
      SCORPION,
      OMPHOBBY,
      ZTW,
      OPENYGE,
      FLY,
      XDFLY,
    ]) {
      expect(
        needsHalfDuplexForProgramming(protocol),
        `protocol ${protocol}`,
      ).toBe(true);
    }
  });

  it("is false for bridged ESCs, programmed over the signal wire", () => {
    expect(needsHalfDuplexForProgramming(BLHELI32)).toBe(false);
    expect(needsHalfDuplexForProgramming(GOOSKY)).toBe(false);
  });

  it("is false without a protocol", () => {
    expect(needsHalfDuplexForProgramming(DISABLED)).toBe(false);
  });
});

describe("programmingPinSwap", () => {
  it("is on for a board that allows it and off on F4", () => {
    expect(programmingPinSwap("STM32F7X2")).toBe(true);
    expect(programmingPinSwap("STM32H7")).toBe(true);
    expect(programmingPinSwap("STM32F405")).toBe(false);
  });

  it("is null when the target is unknown", () => {
    expect(programmingPinSwap("")).toBe(null);
    expect(programmingPinSwap(undefined)).toBe(null);
  });
});

describe("applyProgrammingWiring", () => {
  it("turns half-duplex and pin swap on for a non-F4 board", () => {
    const config = { half_duplex: false, pinswap: false };
    applyProgrammingWiring(config, "STM32F7X2");
    expect(config).toEqual({ half_duplex: true, pinswap: true });
  });

  it("clears pin swap on F4", () => {
    const config = { half_duplex: false, pinswap: true };
    applyProgrammingWiring(config, "STM32F405");
    expect(config).toEqual({ half_duplex: true, pinswap: false });
  });

  it("leaves pin swap alone when the target is unknown", () => {
    const config = { half_duplex: false, pinswap: true };
    applyProgrammingWiring(config, "");
    expect(config).toEqual({ half_duplex: true, pinswap: true });
  });
});
