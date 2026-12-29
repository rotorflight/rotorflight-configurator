import { describe, expect, it } from "vitest";

import {
  FBUS_OUT_FUNCTION,
  SBUS_OUT_FUNCTION,
  busPort,
  busProtocol,
  clearBusOutput,
  needsPinSwap,
  recommendedPort,
  sbusConnectorIdentifier,
  setBusOutput,
} from "./busOutput.js";

const SERIAL_RX = 64;
const MSP = 1;
const NAMES = { 0: "S.BUS", 1: "TELEM", 2: "Port Ⓒ", 3: "Port Ⓐ" };

function ports(...masks) {
  return masks.map((functionMask, identifier) => ({
    identifier,
    functionMask,
  }));
}

describe("bus output ports", () => {
  it("finds the bus port and its protocol", () => {
    const list = ports(0, SERIAL_RX, SBUS_OUT_FUNCTION);
    expect(busPort(list)).toBe(list[2]);
    expect(busProtocol(list)).toBe("sbus");
    expect(busProtocol(ports(FBUS_OUT_FUNCTION))).toBe("fbus");
    expect(busPort(ports(0, SERIAL_RX))).toBeNull();
    expect(busProtocol(ports(0, SERIAL_RX))).toBeNull();
  });

  it("finds the port of the protocol when both are set up", () => {
    const list = ports(SBUS_OUT_FUNCTION, SERIAL_RX, FBUS_OUT_FUNCTION);
    expect(busProtocol(list)).toBe("fbus");
    expect(busPort(list, "fbus")).toBe(list[2]);
    expect(busPort(list, "sbus")).toBe(list[0]);
    expect(busPort(list)).toBe(list[0]);
  });

  it("moves the bus output to one free port", () => {
    const list = ports(SBUS_OUT_FUNCTION, SERIAL_RX, 0);
    expect(setBusOutput(list, list[2], "fbus")).toBe(true);
    expect(list.map((p) => p.functionMask)).toEqual([
      0,
      SERIAL_RX,
      FBUS_OUT_FUNCTION,
    ]);
  });

  it("refuses a port in use for something else", () => {
    const list = ports(0, SERIAL_RX);
    expect(setBusOutput(list, list[1], "sbus")).toBe(false);
    expect(list[1].functionMask).toBe(SERIAL_RX);
    expect(setBusOutput(list, list[0], "none")).toBe(false);
  });

  it("stores masks through the given setter", () => {
    const list = ports(0, FBUS_OUT_FUNCTION | MSP);
    const seen = [];
    clearBusOutput(list, (port, mask) => {
      seen.push([port.identifier, mask]);
      port.functionMask = mask;
    });
    expect(seen).toEqual([[1, MSP]]);
  });
});

describe("SBUS connector", () => {
  it("finds the connector labelled SBUS", () => {
    expect(sbusConnectorIdentifier(NAMES)).toBe(0);
    expect(sbusConnectorIdentifier({ 1: "SBUS" })).toBe(1);
    expect(sbusConnectorIdentifier({ 0: "DSM" })).toBeNull();
    expect(sbusConnectorIdentifier(undefined)).toBeNull();
  });

  it("swaps the pins for F.Bus on the SBUS connector only", () => {
    const list = ports(0, 0);
    expect(needsPinSwap(NAMES, list[0])).toBe(true);
    expect(needsPinSwap(NAMES, list[1])).toBe(false);
    expect(needsPinSwap(NAMES, null)).toBe(false);
  });

  it("recommends the SBUS connector while it is free", () => {
    expect(recommendedPort(ports(0, 0), NAMES)?.identifier).toBe(0);
    expect(recommendedPort(ports(SBUS_OUT_FUNCTION), NAMES)?.identifier).toBe(
      0,
    );
    expect(recommendedPort(ports(SERIAL_RX, 0), NAMES)).toBeNull();
    expect(recommendedPort(ports(0, 0), {})).toBeNull();
  });
});
