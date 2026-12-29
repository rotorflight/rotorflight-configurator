import { describe, expect, it } from "vitest";

import {
  clampServoConfig,
  clampServoConfigUnified,
  servoMidRange,
  servoSignalRange,
  servoTravelLimits,
  servoTravelScale,
} from "./servoLimits.js";

describe("servo signal ranges", () => {
  it("has the bus range of API 12.11 for a servo only on a bus", () => {
    expect(servoSignalRange("bus")).toEqual({ min: 880, max: 2159 });
    expect(servoMidRange("bus")).toEqual({ min: 880, max: 2159 });
    // 659 above a 1500 center, 620 below
    expect(servoTravelLimits(1500, "bus")).toEqual({ min: -620, max: 659 });
  });

  it("keeps the PWM range for a servo with a pin (760us servos)", () => {
    expect(servoSignalRange("pwm")).toEqual({ min: 50, max: 2500 });
    expect(servoTravelLimits(760, "pwm")).toEqual({ min: -710, max: 1000 });
  });

  it("still knows the bus range before API 12.11", () => {
    expect(servoSignalRange("legacy-bus")).toEqual({ min: 1000, max: 2000 });
    expect(servoTravelLimits(1500, "legacy-bus")).toEqual({
      min: -500,
      max: 500,
    });
    // a boolean, as callers passed before
    expect(servoSignalRange(true)).toEqual({ min: 1000, max: 2000 });
    expect(servoSignalRange(false)).toEqual({ min: 50, max: 2500 });
  });
});

describe("the fix the firmware applies", () => {
  it("cuts min/max to the signal range before API 12.11", () => {
    const config = { mid: 1800, min: -700, max: 700 };
    clampServoConfig(config, "legacy-bus");
    expect(config).toEqual({ mid: 1800, min: -700, max: 200 });
  });

  it("keeps min/max from API 12.11", () => {
    const config = { mid: 1800, min: -700, max: 700 };
    clampServoConfigUnified(config);
    expect(config).toEqual({ mid: 1800, min: -700, max: 700 });

    const wild = { mid: 3000, min: 50, max: 1500 };
    clampServoConfigUnified(wild);
    expect(wild).toEqual({ mid: 2500, min: 0, max: 1000 });
  });
});

describe("servoTravelScale", () => {
  it("gives the default scale for a 100 degree PWM servo", () => {
    expect(servoTravelScale("pwm", 100)).toEqual({ scale: 500, limited: false });
  });

  it("spreads a bus servo's max angle over the whole channel", () => {
    expect(servoTravelScale("bus", 180).scale).toBe(355);
    expect(servoTravelScale("bus", 120).scale).toBe(533);
    expect(servoTravelScale("bus", 90).scale).toBe(711);
  });

  it("turns the servo 50 degrees at an input of 1000", () => {
    const { scale } = servoTravelScale("bus", 180);
    expect((scale * 180) / (2047 / 1.6)).toBeCloseTo(50, 0);
  });

  it("cuts a scale the firmware can't store", () => {
    expect(servoTravelScale("pwm", 40)).toEqual({ scale: 1000, limited: true });
    expect(servoTravelScale("bus", 2000, 100)).toEqual({
      scale: 100,
      limited: true,
    });
  });

  it("has no scale without a travel or a known output", () => {
    expect(servoTravelScale("pwm", 0)).toBeNull();
    expect(servoTravelScale("pwm", NaN)).toBeNull();
    expect(servoTravelScale("legacy-bus", 90)).toBeNull();
  });
});
