import { describe, expect, it } from "vitest";

import {
  BUS_SERVO_OFFSET,
  busOutServoCount,
  servoDataIndex,
  servoList,
  servoOutputLayout,
  unifiedServos,
} from "./servoLayout.js";

function port(...functions) {
  return { functions };
}

function config(count) {
  return Array.from({ length: count }, () => ({ mid: 1500 }));
}

describe("one servo list (API 12.11)", () => {
  it("starts at API 12.11", () => {
    expect(unifiedServos("12.10.0")).toBe(false);
    expect(unifiedServos("12.11.0")).toBe(true);
    expect(unifiedServos(undefined)).toBe(false);
  });

  it("counts the two digital channels with 16", () => {
    expect(busOutServoCount(8)).toBe(8);
    expect(busOutServoCount(12)).toBe(12);
    expect(busOutServoCount(16)).toBe(18);
    expect(busOutServoCount(24)).toBe(24);
  });

  it("lists servo N as PWM output N and bus channel N", () => {
    // 4 PWM pins, SBUS at 16 channels: 18 servos
    const list = servoList({
      CONFIG: { apiVersion: "12.11.0", servoCount: 18 },
      SERVO_CONFIG: config(18),
      MIXER_CONFIG: { pwm_servo_count: 4, bus_servo_count: 18 },
      SERIAL_CONFIG: { ports: [port("SBUS_OUT")] },
    });

    expect(list).toHaveLength(18);
    expect(list.map((s) => s.index)).toEqual([...Array(18).keys()]);
    // plain indices: the override goes to the same servo number
    expect(list.every((s) => s.mspIndex === s.index)).toBe(true);

    expect(list[0]).toMatchObject({ pwm: true, bus: true, signal: "pwm" });
    expect(list[3]).toMatchObject({ pwm: true, bus: true, signal: "pwm" });
    expect(list[4]).toMatchObject({
      pwm: false,
      bus: true,
      isBusServo: true,
      signal: "bus",
    });
    expect(list[17].label).toBe("18");
  });

  it("lists only the PWM servos without a bus output", () => {
    const list = servoList({
      CONFIG: { apiVersion: "12.11.0", servoCount: 4 },
      SERVO_CONFIG: config(4),
      MIXER_CONFIG: { pwm_servo_count: 4, bus_servo_count: 0 },
      SERIAL_CONFIG: { ports: [] },
    });
    expect(list).toHaveLength(4);
    expect(list.every((s) => s.pwm && !s.bus)).toBe(true);
  });

  it("reads live values by servo number", () => {
    expect(servoDataIndex(10, 4, true, true)).toBe(9);
    expect(servoDataIndex(1, 4, true, true)).toBe(0);
  });

  it("gives the mixer every bus channel as following the mixer", () => {
    const layout = servoOutputLayout({
      CONFIG: { apiVersion: "12.11.0", motorCount: 1 },
      SERVO_CONFIG: config(24),
      MIXER_CONFIG: { pwm_servo_count: 3, bus_servo_count: 24 },
      SERIAL_CONFIG: { ports: [port("FBUS_OUT")] },
      BUS_SERVO_CONFIG: [1, 1, 1],
    });
    expect(layout).toMatchObject({
      unified: true,
      busActive: true,
      pwmServos: 3,
      busServos: 24,
      motors: 1,
      busSources: undefined,
      busLabel: "FBUS",
    });
  });
});

describe("two servo lists (before API 12.11)", () => {
  it("lists the PWM servos, then the bus servos at their firmware index", () => {
    // 4 PWM servos packed in front of the 18 bus servos
    const list = servoList({
      CONFIG: { apiVersion: "12.10.0", servoCount: 22 },
      SERVO_CONFIG: config(4 + 18),
      SERIAL_CONFIG: { ports: [port("SBUS_OUT")] },
    });

    const pwm = list.filter((s) => !s.isBusServo);
    const bus = list.filter((s) => s.isBusServo);
    expect(pwm).toHaveLength(4);
    // 16 of the 18 are shown
    expect(bus).toHaveLength(16);
    expect(bus[0]).toMatchObject({
      index: 4,
      mspIndex: BUS_SERVO_OFFSET,
      label: "1",
      signal: "legacy-bus",
    });
  });

  it("reads a bus-only output from the packed payload", () => {
    expect(servoDataIndex(10, 4, true)).toBe(13);
    expect(servoDataIndex(3, 4, true)).toBe(2);
  });
});
