// Wire format for MSP_XACT_SERVO_LIST / MSP_XACT_PARAMS / MSP_SET_XACT_PARAMS.
//
// Field set, names, and ranges mirror FrSky's own ETHOS "XAct" Device Config Lua script
// (org.frsky-ethos.xact v2.0.2) rather than a guess -- see its basic.lua for the source of
// truth. Notably:
//   - Center is signed (-125..125), not a raw unsigned byte.
//   - "Holding Strength" (P1 in early drafts of this tab) is the only one of the 0x11/0x12
//     pair FrSky's tool exposes -- 0x12 is always silently re-written to 10 alongside it, so
//     it isn't a field here at all.
//   - The byte FrSky's tool writes to field 0x15 (labelled "TB" in early drafts of this tab)
//     isn't a tunable parameter -- it's the priming step of the save-to-flash sequence, and
//     is handled entirely on the firmware side.
//   - Working Mode / Max Angle only exist on "series 65"+ servos (firmwareVersion >= 40);
//     hasExtendedParams says whether this particular servo supports them.
//
// The firmware tracks every XACT servo discovered on the FBUS bus since the last
// MSP_SET_XACT_SCAN (not just one), so programming a specific servo is a two-step MSP flow:
//   1. MSP_XACT_SERVO_LIST (no request) -> which physical IDs are out there right now.
//   2. MSP_XACT_PARAMS(phyID) -> that one servo's full parameters, polled until "ready" (the
//      firmware only auto-reads the first servo it finds; picking a different one kicks off
//      a fresh read for it, so an initial poll or two can come back not-ready).
// MSP_SET_XACT_PARAMS writes back to whichever phyID was targeted.
import { FBUS_FC_MSP_PHYSICAL_ID } from "@/js/fbusIds.js";

// App ID base address for the FBUS servo data range -- appIdOffset (0-15) is added to this to
// get the literal bus address FrSky's own tool displays (e.g. offset 10 -> "680A").
export const FBUS_SERVO_DATA_BASE = 0x6800;

// Progress of the last save to a servo, as MSP_XACT_PARAMS reports it (xactSaveState_e)
export const SaveState = {
  IDLE: 0,
  WRITING: 1,
  VERIFYING: 2,
  OK: 3,
  FAILED: 4,
};

// saveFailedField when the servo did not answer the read-back after a save
export const SAVE_NO_ANSWER = 0xff;

// Label of each field the servo stores, by its XACT field ID, for naming the one a save did
// not set
export const FIELD_LABELS = {
  0x00: "xactServoPhysicalId",
  0x01: "xactServoAppIdOffset",
  0x02: "xactServoDataRate",
  0x04: "xactServoRange",
  0x05: "xactServoDirection",
  0x06: "xactServoPulseType",
  0x07: "xactServoChannel",
  0x08: "xactServoCenter",
  0x11: "xactServoHoldingStrength",
  0x13: "xactServoOperationSmoothing",
  0x21: "xactServoDeadband",
  0x40: "xactServoWorkingMode",
  0x41: "xactServoMaxAngle",
};

// Servos the setup preset covers: one App ID each
export const SETUP_SERVO_COUNT = 16;

/**
 * The bus address and channel for "servo n" (1-based): App ID 0x6800 + n - 1, and bus channel
 * n, which carries servo n. Physical ID n, skipping the FC's own 0D. Leaves every other
 * setting as it is.
 */
export function servoSetupValues(values, servoNumber) {
  return {
    ...values,
    physicalId:
      servoNumber < FBUS_FC_MSP_PHYSICAL_ID ? servoNumber : servoNumber + 1,
    appIdOffset: servoNumber - 1,
    channel: servoNumber - 1,
  };
}

export function parseServoList(data) {
  const count = data.getUint8(0);
  const servos = [];
  for (let i = 0; i < count; i++) {
    const offset = 1 + i * 6;
    servos.push({
      physicalId: data.getUint8(offset),
      appIdOffset: data.getUint8(offset + 1),
      conflict: data.getUint8(offset + 2) !== 0,
      // Two servos sharing an App ID both act on a write meant for just one of them
      // (confirmed on real hardware), regardless of their (different) Physical IDs --
      // this is the one that actually matters for "is it safe to save".
      duplicateAppId: data.getUint8(offset + 3) !== 0,
      // The firmware reads every discovered servo's parameters in the background, so
      // channel is usually already known -- ready is false only briefly, right after
      // a servo is first discovered.
      ready: data.getUint8(offset + 4) !== 0,
      channel: data.getUint8(offset + 5),
    });
  }
  return servos;
}

// withSaveState: the firmware appends the save state (API 12.11 on)
export function parseServoParams(data, withSaveState = false) {
  const hasSaveState = withSaveState && data.byteLength >= 22;
  return {
    ready: data.getUint8(0) !== 0,
    conflict: data.getUint8(1) !== 0,
    duplicateAppId: data.getUint8(2) !== 0,
    physicalId: data.getUint8(3),
    appIdOffset: data.getUint8(4),
    firmwareVersion: data.getUint8(5),
    dataRate: data.getUint16(6, true),
    range: data.getUint8(8),
    direction: data.getUint8(9),
    pulseType: data.getUint8(10),
    channel: data.getUint8(11),
    center: data.getInt8(12),
    holdingStrength: data.getUint8(13),
    operationSmoothing: data.getUint8(14),
    deadband: data.getUint8(15),
    hasExtendedParams: data.getUint8(16) !== 0,
    workingMode: data.getUint8(17),
    maxAngle: data.getUint16(18, true),
    saveState: hasSaveState ? data.getUint8(20) : undefined,
    saveFailedField: hasSaveState ? data.getUint8(21) : undefined,
  };
}

// The firmware's MSP_XACT_SERVO_LIST reply, for the virtual FC
export function encodeServoList(servos) {
  const buf = new Uint8Array(1 + servos.length * 6);
  buf[0] = servos.length;
  servos.forEach((servo, i) => {
    const offset = 1 + i * 6;
    buf[offset] = servo.physicalId;
    buf[offset + 1] = servo.appIdOffset;
    buf[offset + 2] = servo.conflict ? 1 : 0;
    buf[offset + 3] = servo.duplicateAppId ? 1 : 0;
    buf[offset + 4] = servo.ready ? 1 : 0;
    buf[offset + 5] = servo.channel;
  });
  return buf;
}

// The firmware's MSP_XACT_PARAMS reply, for the virtual FC
export function encodeServoParams(params, withSaveState = false) {
  const buf = new Uint8Array(withSaveState ? 22 : 20);
  const view = new DataView(buf.buffer);
  buf[0] = params.ready ? 1 : 0;
  buf[1] = params.conflict ? 1 : 0;
  buf[2] = params.duplicateAppId ? 1 : 0;
  buf[3] = params.physicalId;
  buf[4] = params.appIdOffset;
  buf[5] = params.firmwareVersion;
  view.setUint16(6, params.dataRate, true);
  buf[8] = params.range;
  buf[9] = params.direction;
  buf[10] = params.pulseType;
  buf[11] = params.channel;
  view.setInt8(12, params.center);
  buf[13] = params.holdingStrength;
  buf[14] = params.operationSmoothing;
  buf[15] = params.deadband;
  buf[16] = params.hasExtendedParams ? 1 : 0;
  buf[17] = params.workingMode;
  view.setUint16(18, params.maxAngle, true);
  if (withSaveState) {
    buf[20] = params.saveState ?? SaveState.IDLE;
    buf[21] = params.saveFailedField ?? 0;
  }
  return buf;
}

// MSP_SET_XACT_PARAMS as the firmware reads it, for the virtual FC
export function parseServoParamsPayload(bytes) {
  const view = new DataView(Uint8Array.from(bytes).buffer);
  return {
    targetPhysicalId: view.getUint8(0),
    values: {
      physicalId: view.getUint8(1),
      appIdOffset: view.getUint8(2),
      dataRate: view.getUint16(3, true),
      range: view.getUint8(5),
      direction: view.getUint8(6),
      pulseType: view.getUint8(7),
      channel: view.getUint8(8),
      center: view.getInt8(9),
      holdingStrength: view.getUint8(10),
      operationSmoothing: view.getUint8(11),
      deadband: view.getUint8(12),
      workingMode: view.getUint8(13),
      maxAngle: view.getUint16(14, true),
    },
  };
}

// targetPhysicalId selects which discovered servo to write to; values.physicalId is the new
// value to write into that servo's own Physical ID field, and may differ from targetPhysicalId
// if the user is deliberately re-addressing the servo.
export function buildServoParamsPayload(targetPhysicalId, values) {
  const buf = new Uint8Array(16);
  const view = new DataView(buf.buffer);
  buf[0] = targetPhysicalId;
  buf[1] = values.physicalId;
  buf[2] = values.appIdOffset;
  view.setUint16(3, values.dataRate, true);
  buf[5] = values.range;
  buf[6] = values.direction;
  buf[7] = values.pulseType;
  buf[8] = values.channel;
  view.setInt8(9, values.center);
  buf[10] = values.holdingStrength;
  buf[11] = values.operationSmoothing;
  buf[12] = values.deadband;
  buf[13] = values.workingMode ?? 0;
  view.setUint16(14, values.maxAngle ?? 0, true);
  return buf;
}
