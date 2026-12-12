import { describe, expect, it } from "vitest";

import { FBUS_FC_MSP_PHYSICAL_ID } from "@/js/fbusIds.js";

import {
  FIELD_LABELS,
  SETUP_SERVO_COUNT,
  SaveState,
  buildServoParamsPayload,
  encodeServoList,
  encodeServoParams,
  parseServoList,
  parseServoParams,
  parseServoParamsPayload,
  servoSetupValues,
} from "./protocol.js";

const SERVO = {
  ready: true,
  conflict: false,
  duplicateAppId: false,
  physicalId: 0x0c,
  appIdOffset: 3,
  firmwareVersion: 42,
  dataRate: 1200,
  range: 2,
  direction: 1,
  pulseType: 0,
  channel: 5,
  center: -17,
  holdingStrength: 9,
  operationSmoothing: 20,
  deadband: 4,
  hasExtendedParams: true,
  workingMode: 1,
  maxAngle: 270,
};

function view(bytes) {
  return new DataView(bytes.buffer);
}

describe("MSP_XACT_PARAMS", () => {
  it("reads back what the firmware sends", () => {
    const parsed = parseServoParams(view(encodeServoParams(SERVO)));
    expect(parsed).toEqual({
      ...SERVO,
      saveState: undefined,
      saveFailedField: undefined,
    });
  });

  it("reads the save state when the firmware sends it", () => {
    const bytes = encodeServoParams(
      { ...SERVO, saveState: SaveState.FAILED, saveFailedField: 0x05 },
      true,
    );
    expect(bytes.length).toBe(22);
    const parsed = parseServoParams(view(bytes), true);
    expect(parsed.saveState).toBe(SaveState.FAILED);
    expect(parsed.saveFailedField).toBe(0x05);
    expect(parsed.maxAngle).toBe(270);
  });

  it("ignores the save state for older firmware and short replies", () => {
    const bytes = encodeServoParams(
      { ...SERVO, saveState: SaveState.OK },
      true,
    );
    expect(parseServoParams(view(bytes), false).saveState).toBeUndefined();
    const short = encodeServoParams(SERVO, false);
    expect(parseServoParams(view(short), true).saveState).toBeUndefined();
  });

  it("names every field the firmware compares", () => {
    for (const field of [
      0x00, 0x01, 0x02, 0x04, 0x05, 0x06, 0x07, 0x08, 0x11, 0x13, 0x21, 0x40,
      0x41,
    ]) {
      expect(FIELD_LABELS[field]).toMatch(/^xactServo/);
    }
  });
});

describe("MSP_XACT_SERVO_LIST", () => {
  it("reads back what the firmware sends", () => {
    const servos = [
      {
        physicalId: 1,
        appIdOffset: 0,
        conflict: false,
        duplicateAppId: true,
        ready: true,
        channel: 0,
      },
      {
        physicalId: 2,
        appIdOffset: 0,
        conflict: true,
        duplicateAppId: true,
        ready: false,
        channel: 7,
      },
    ];
    expect(parseServoList(view(encodeServoList(servos)))).toEqual(servos);
  });
});

describe("MSP_SET_XACT_PARAMS", () => {
  it("is read by the firmware as the tab wrote it", () => {
    const payload = buildServoParamsPayload(0x0c, { ...SERVO, physicalId: 7 });
    const { targetPhysicalId, values } = parseServoParamsPayload(payload);
    expect(targetPhysicalId).toBe(0x0c);
    expect(values).toEqual({
      physicalId: 7,
      appIdOffset: 3,
      dataRate: 1200,
      range: 2,
      direction: 1,
      pulseType: 0,
      channel: 5,
      center: -17,
      holdingStrength: 9,
      operationSmoothing: 20,
      deadband: 4,
      workingMode: 1,
      maxAngle: 270,
    });
  });
});

describe("set up as servo n", () => {
  it("gives servo n its App ID and bus channel", () => {
    const values = servoSetupValues(SERVO, 1);
    expect(values.physicalId).toBe(1);
    expect(values.appIdOffset).toBe(0);
    expect(values.channel).toBe(0);

    const fourth = servoSetupValues(SERVO, 4);
    expect(fourth.appIdOffset).toBe(3);
    expect(fourth.channel).toBe(3);
  });

  it("keeps every other setting", () => {
    const values = servoSetupValues(SERVO, 2);
    expect(values.range).toBe(SERVO.range);
    expect(values.direction).toBe(SERVO.direction);
    expect(values.center).toBe(SERVO.center);
    expect(values.maxAngle).toBe(SERVO.maxAngle);
  });

  it("skips the FC's own Physical ID and keeps every servo apart", () => {
    const ids = new Set();
    const appIds = new Set();
    for (let n = 1; n <= SETUP_SERVO_COUNT; n++) {
      const values = servoSetupValues(SERVO, n);
      expect(values.physicalId).not.toBe(FBUS_FC_MSP_PHYSICAL_ID);
      expect(values.physicalId).toBeLessThanOrEqual(26);
      expect(values.appIdOffset).toBeLessThanOrEqual(15);
      ids.add(values.physicalId);
      appIds.add(values.appIdOffset);
    }
    expect(ids.size).toBe(SETUP_SERVO_COUNT);
    expect(appIds.size).toBe(SETUP_SERVO_COUNT);
  });
});
