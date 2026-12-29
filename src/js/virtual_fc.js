import semver from "semver";

import { Beepers } from "@/js/Beepers.js";
import {
  API_VERSION_12_9,
  API_VERSION_12_10,
  API_VERSION_12_11,
  CONFIGURATOR,
} from "@/js/configurator.svelte.js";
import { fixForwardedIds } from "@/js/fbusIds.js";
import { FC } from "@/js/fc.svelte.js";
import { MSPCodes } from "@/js/msp/MSPCodes.js";
import { mspHelper } from "@/js/msp/MSPHelper.js";
import {
  MAX_SERVOS_UNIFIED,
  busOutServoCount,
  unifiedServos,
} from "@/js/servoLayout.js";
import {
  BUS_SERVO_OFFSET,
  clampServoConfig,
  clampServoConfigUnified,
  firmwareLimitsTravel,
  servoSignalRange,
} from "@/js/servoLimits.js";
import { getManufacturer } from "@/tabs/esc_programming/manufacturers/index.js";
import {
  SaveState,
  encodeServoList,
  encodeServoParams,
  parseServoParamsPayload,
} from "@/tabs/xact_servo/protocol.js";

// Sizes and defaults below mirror rotorflight-firmware (src/main/pg/*.c and
// src/main/msp/msp.c) so the virtual FC holds the same shape of data a real
// FC would report over MSP.

const PID_PROFILE_COUNT = 6;
const CONTROL_RATE_PROFILE_COUNT = 6;
const BATTERY_PROFILE_COUNT = 6;
const MAX_SUPPORTED_MOTORS = 4;
const MAX_SUPPORTED_PWM_SERVOS = 8;
const BUS_SERVO_CHANNELS = 18;
const MAX_SUPPORTED_SERVOS = MAX_SUPPORTED_PWM_SERVOS + BUS_SERVO_CHANNELS;
const VIRTUAL_PWM_SERVO_COUNT = 4;
const MIXER_INPUT_COUNT = 29;
const MIXER_RULE_COUNT = 32;
const MIXER_RULE_COUNT_12_11 = 48;
const MAX_MODE_ACTIVATION_CONDITION_COUNT = 20;
const MAX_ADJUSTMENT_RANGE_COUNT = 42;
const LED_MAX_STRIP_LENGTH = 32;
const LED_CONFIGURABLE_COLOR_COUNT = 16;
const LED_MODE_COUNT = 4;
const LED_DIRECTION_COUNT = 6;
const LED_SPECIAL_COLOR_COUNT = 11;
const RPM_FILTER_AXIS_COUNT = 3;
const RPM_FILTER_NOTCH_COUNT = 16;
const RPM_FILTER_BANK_COUNT = 16; // API < 12.8
const CONTROL_CHANNEL_COUNT = 5;
const RC_CHANNEL_COUNT = 16; // CRSF
const TELEM_SENSOR_SLOT_COUNT = 40;
const ARMING_DISABLE_FLAGS_COUNT = 27;
const ARMING_DISABLED_MSP = 1 << 16;
const ARMING_DISABLED_OVERRIDE = 1 << 25; // API 12.9+
const ARMING_DISABLED_MOTOR_PROTOCOL = 1 << 24;
const DEBUG_COUNT = 82;
const DEBUG_VALUE_COUNT = 8;
const RATE_PROFILE_MASK = 1 << 7;
const FREQ_SENSOR_PORT_COUNT = 4;

const MIXER_OVERRIDE_OFF = 2501;
const SERVO_OVERRIDE_OFF = 2001;

// flight/servos.h tailOutput_e, tailOutputResult_e
const TAIL_OUTPUT_SERVO = 0;
const TAIL_OUTPUT_MOTOR = 1;
const TAIL_RESULT_OK = 0;
const TAIL_RESULT_INVALID = 5;

// Where the tail pin is: the board default is SERVO 4.
let tailOutput = TAIL_OUTPUT_SERVO;

// src/main/msp/msp_box.c: name, permanent id, active when
const BOXES = [
  ["ARM", 0, () => true],
  ["ANGLE", 1, hasAcc],
  ["HORIZON", 2, hasAcc],
  ["ALTHOLD", 3, () => false],
  ["BEEPER", 13, () => true],
  ["LEDLOW", 15, () => FC.FEATURE_CONFIG.features.LED_STRIP],
  ["CALIB", 17, () => false],
  ["OSD DISABLE", 19, () => true],
  ["TELEMETRY", 20, () => FC.FEATURE_CONFIG.features.TELEMETRY],
  ["BLACKBOX", 26, () => true],
  ["FAILSAFE", 27, () => true],
  ["BLACKBOX ERASE", 31, () => true],
  ["CAMERA CONTROL 1", 32, () => true],
  ["CAMERA CONTROL 2", 33, () => true],
  ["CAMERA CONTROL 3", 34, () => true],
  ["PREARM", 36, () => true],
  ["GPS BEEP SATELLITE COUNT", 37, () => FC.FEATURE_CONFIG.features.GPS],
  ["VTX PIT MODE", 39, () => true],
  ["USER1", 40, () => false],
  ["USER2", 41, () => false],
  ["USER3", 42, () => false],
  ["USER4", 43, () => false],
  ["PARALYZE", 45, () => true],
  ["GPS RESCUE", 46, () => FC.FEATURE_CONFIG.features.GPS],
  ["TRAINER", 47, hasAcc],
  ["VTX CONTROL DISABLE", 48, () => true],
  ["STICK COMMANDS DISABLE", 51, () => true],
  ["BEEPER MUTE", 52, () => true],
  ["RESCUE", 53, hasAcc],
  ["GOVERNOR FALLBACK", 55, () => true],
  ["GOVERNOR SUSPEND", 56, () => true],
  ["GOVERNOR BYPASS", 57, () => true],
];

// src/main/io/ledstrip.c: hsv[]
const LED_DEFAULT_COLORS = [
  { h: 0, s: 0, v: 0 },
  { h: 0, s: 255, v: 255 },
  { h: 0, s: 0, v: 255 },
  { h: 30, s: 0, v: 255 },
  { h: 60, s: 0, v: 255 },
  { h: 90, s: 0, v: 255 },
  { h: 120, s: 0, v: 255 },
  { h: 150, s: 0, v: 255 },
  { h: 180, s: 0, v: 255 },
  { h: 210, s: 0, v: 255 },
  { h: 240, s: 0, v: 255 },
  { h: 270, s: 0, v: 255 },
  { h: 300, s: 0, v: 255 },
  { h: 330, s: 0, v: 255 },
];

// src/main/io/ledstrip.c: defaultModeColors[], defaultSpecialColors[]
const LED_DEFAULT_MODE_COLORS = [
  [1, 11, 2, 13, 10, 3],
  [10, 11, 4, 13, 10, 3],
  [8, 11, 4, 13, 10, 3],
  [7, 11, 3, 13, 10, 3],
];
const LED_DEFAULT_SPECIAL_COLORS = [6, 10, 1, 0, 0, 2, 3, 6, 0, 0, 0];

// Per-profile storage, the virtual equivalent of the FC's PG arrays
let currentPidProfile = 0;
let currentRateProfile = 0;
let pidProfiles = [];
let rateProfiles = [];

let virtualEscManufacturerId = null;

// Per-manufacturer "EEPROM" for the simulated ESC: seeded from simResponse, then updated by
// MSP_SET_ESC_PARAMETERS writes so a save is actually reflected on the next read. Without this,
// every read always echoed the pristine simResponse, making saves look like they silently
// reverted to the values the form first loaded.
const virtualEscBuffers = new Map();

export function setVirtualEscManufacturer(id) {
  virtualEscManufacturerId = id;
}

// Simulated hall sensor on RPM input 1: pulled up, a magnet pulls it low and
// the falling edge (freq_input_edge default) is counted.
export function setVirtualFreqSensorMagnet(port, present) {
  const input = FC.FREQ_SENSOR_STATUS.ports[port];
  if (!input?.active || input.pinHigh === !present) return;
  input.pinHigh = !present;
  if (present) {
    input.edges = (input.edges + 1) & 0xffff;
  }
}

function currentVirtualEscBuffer() {
  if (!virtualEscManufacturerId) return undefined;
  if (!virtualEscBuffers.has(virtualEscManufacturerId)) {
    const manufacturer = getManufacturer(virtualEscManufacturerId);
    if (!manufacturer?.simResponse) return undefined;
    virtualEscBuffers.set(
      virtualEscManufacturerId,
      Uint8Array.from(manufacturer.simResponse),
    );
  }
  return virtualEscBuffers.get(virtualEscManufacturerId);
}

function hasAcc() {
  return (FC.CONFIG.activeSensors & 1) !== 0;
}

function clone(value) {
  return JSON.parse(JSON.stringify(value));
}

function defaultPids() {
  // src/main/pg/pid.c: resetPidProfile(), P, I, D, F, B, O
  return [
    [50, 100, 0, 100, 0, 50, 0, 0],
    [50, 100, 40, 100, 0, 50, 0, 0],
    [80, 120, 10, 0, 0, 0, 0, 0],
  ];
}

function defaultPidProfile() {
  // src/main/pg/pid.c: resetPidProfile(), in MSP_PID_PROFILE/MSP_RESCUE_PROFILE units
  return {
    pid_mode: 3,
    error_decay_time_ground: 25,
    error_decay_time_cyclic: 250,
    error_decay_time_yaw: 0,
    error_decay_limit_cyclic: 12,
    error_decay_limit_yaw: 0,
    error_rotation: 1,
    errorLimitRoll: 45,
    errorLimitPitch: 45,
    errorLimitYaw: 60,
    gyroCutoffRoll: 50,
    gyroCutoffPitch: 50,
    gyroCutoffYaw: 100,
    dtermCutoffRoll: 15,
    dtermCutoffPitch: 15,
    dtermCutoffYaw: 20,
    itermRelaxType: 2,
    itermRelaxCutoffRoll: 10,
    itermRelaxCutoffPitch: 10,
    itermRelaxCutoffYaw: 10,
    yawStopGainCW: 120,
    yawStopGainCCW: 80,
    yawPrecompCutoff: 5,
    yawFFCyclicGain: 10,
    yawFFCollectiveGain: 60,
    yawFFImpulseGain: 0,
    yawFFImpulseDecay: 0,
    pitchFFCollectiveGain: 0,
    levelAngleStrength: 40,
    levelAngleLimit: 55,
    horizonLevelStrength: 40,
    acroTrainerGain: 75,
    acroTrainerLimit: 20,
    cyclicCrossCouplingGain: 50,
    cyclicCrossCouplingRatio: 0,
    cyclicCrossCouplingCutoff: 25,
    offsetLimitRoll: 90,
    offsetLimitPitch: 90,
    btermCutoffRoll: 15,
    btermCutoffPitch: 15,
    btermCutoffYaw: 20,
    yaw_inertia_precomp_gain: 0,
    yaw_inertia_precomp_cutoff: 25,
    error_decay_gain_cyclic: 0,
    hasMasterGain: true,
    cyclicMasterGain: 100,
    yawMasterGain: 100,

    rescueMode: 0,
    rescueFlipMode: 1,
    rescueFlipGain: 200,
    rescueLevelGain: 100,
    rescuePullupTime: 3,
    rescueClimbTime: 10,
    rescueFlipTime: 20,
    rescueExitTime: 5,
    rescuePullupCollective: 650,
    rescueClimbCollective: 450,
    rescueHoverCollective: 350,
    rescueHoverAltitude: 500,
    rescueAltitudePGain: 20,
    rescueAltitudeIGain: 20,
    rescueAltitudeDGain: 10,
    rescueMaxCollective: 500,
    rescueMaxRate: 300,
    rescueMaxAccel: 3000,
  };
}

function defaultGovernorProfile() {
  // src/main/pg/pid.c: resetPidProfile(), governor.*
  return {
    gov_headspeed: 1000,
    gov_gain: 40,
    gov_p_gain: 40,
    gov_i_gain: 50,
    gov_d_gain: 0,
    gov_f_gain: 10,
    gov_tta_gain: 0,
    gov_tta_limit: 20,
    gov_yaw_ff_weight: 10,
    gov_cyclic_ff_weight: 10,
    gov_collective_ff_weight: 50,
    gov_max_throttle: 100,
    gov_min_throttle: 10,
    gov_fallback_drop: 10,
    gov_flags: 0,
  };
}

function defaultRateProfile() {
  // src/main/pg/rates.c, in MSP_RC_TUNING units
  return {
    rates_type: 6, // RATES_TYPE_ROTORFLIGHT
    roll_rc_rate: 0.5,
    roll_rc_expo: 0.4,
    roll_srate: 0.12,
    roll_response_time: 0,
    roll_accel_limit: 0,
    pitch_rc_rate: 0.5,
    pitch_rc_expo: 0.4,
    pitch_srate: 0.12,
    pitch_response_time: 0,
    pitch_accel_limit: 0,
    yaw_rc_rate: 0.8,
    yaw_rc_expo: 0.5,
    yaw_srate: 0.12,
    yaw_response_time: 0,
    yaw_accel_limit: 0,
    collective_rc_rate: 1,
    collective_rc_expo: 0,
    collective_srate: 0.12,
    collective_response_time: 0,
    collective_accel_limit: 0,
    roll_setpoint_boost_gain: 0,
    roll_setpoint_boost_cutoff: 15,
    pitch_setpoint_boost_gain: 0,
    pitch_setpoint_boost_cutoff: 15,
    yaw_setpoint_boost_gain: 0,
    yaw_setpoint_boost_cutoff: 90,
    collective_setpoint_boost_gain: 0,
    collective_setpoint_boost_cutoff: 15,
    yaw_dynamic_ceiling_gain: 0,
    yaw_dynamic_deadband_gain: 10,
    yaw_dynamic_deadband_filter: 60,
    cyclic_ring: 150,
    cyclic_polar: false,
  };
}

function defaultPidProfileBank() {
  return {
    pids: defaultPids(),
    pidProfile: defaultPidProfile(),
    governor: defaultGovernorProfile(),
  };
}

function storePidProfile() {
  pidProfiles[currentPidProfile] = {
    pids: clone(FC.PIDS),
    pidProfile: clone(FC.PID_PROFILE),
    governor: Object.fromEntries(
      Object.keys(defaultGovernorProfile()).map((key) => [
        key,
        clone(FC.GOVERNOR[key]),
      ]),
    ),
  };
}

function loadPidProfile(index) {
  const bank = clone(pidProfiles[index]);
  FC.PIDS = bank.pids;
  FC.PIDS_ACTIVE = clone(bank.pids);
  Object.assign(FC.PID_PROFILE, bank.pidProfile);
  Object.assign(FC.GOVERNOR, bank.governor);
  currentPidProfile = index;
  FC.CONFIG.profile = index;
}

function storeRateProfile() {
  rateProfiles[currentRateProfile] = Object.fromEntries(
    Object.keys(defaultRateProfile()).map((key) => [
      key,
      clone(FC.RC_TUNING[key]),
    ]),
  );
}

function loadRateProfile(index) {
  Object.assign(FC.RC_TUNING, clone(rateProfiles[index]));
  currentRateProfile = index;
  FC.CONFIG.rateProfile = index;
}

// Like the firmware, the legacy battery fields report the active profile
function storeBatteryProfile() {
  const config = FC.BATTERY_CONFIG;
  const index = FC.BATTERY_STATE.batteryProfile;
  config.capacity = config.capacities[index];
  if (config.hasProfileCells) {
    config.cellCount = config.cellCounts[index];
    config.vbatmincellvoltage = config.vbatmincellvoltages[index];
    config.vbatmaxcellvoltage = config.vbatmaxcellvoltages[index];
    config.vbatfullcellvoltage = config.vbatfullcellvoltages[index];
    config.vbatwarningcellvoltage = config.vbatwarningcellvoltages[index];
  }
}

function updateBoxes() {
  const active = BOXES.filter(([, , isActive]) => isActive());
  FC.AUX_CONFIG = active.map(([name]) => name);
  FC.AUX_CONFIG_IDS = active.map(([, id]) => id);
}

function dataflashReadReply(address, blockSize) {
  // New format reply without compression: address, length, compression, data
  const available = Math.max(0, FC.DATAFLASH.totalSize - address);
  const length = Math.min(blockSize, available);
  const buffer = new ArrayBuffer(7 + length);
  const view = new DataView(buffer);
  view.setUint32(0, address, true);
  view.setUint16(4, length, true);
  view.setUint8(6, 0);
  return buffer;
}

// API 12.11, the one servo list: every servo's settings, also those past
// the current count (msp.c takes any index below 24, and the settings of a
// servo stay when a bus channel count change hides it). FC.SERVO_CONFIG
// holds the first FC.CONFIG.servoCount of these, as MSP_SERVO_CONFIGURATIONS
// would report.
let virtualServoParams = [];

function defaultServoParam() {
  return {
    mid: 1500,
    min: -700,
    max: 700,
    rneg: 500,
    rpos: 500,
    rate: 333,
    speed: 0,
    flags: 0,
  };
}

// pg/bus_servo.c getBusServoCount() and flight/servos.c servoUpdateCount():
// the servo count is the larger of the PWM servos and the servos the bus
// outputs set up on a serial port send.
function updateUnifiedServoCount() {
  const ports = FC.SERIAL_CONFIG.ports ?? [];
  const sbus = ports.some((port) => port.functions?.includes("SBUS_OUT"));
  const fbus = ports.some((port) => port.functions?.includes("FBUS_OUT"));
  let bus = 0;
  if (fbus) {
    bus = Math.max(bus, busOutServoCount(FC.MIXER_CONFIG.fbus_master_channels));
  }
  if (sbus) {
    bus = Math.max(
      bus,
      busOutServoCount(Math.min(FC.MIXER_CONFIG.sbus_out_channels, 16)),
    );
  }
  FC.MIXER_CONFIG.bus_servo_count = Math.min(bus, MAX_SERVOS_UNIFIED);
  FC.CONFIG.servoCount = Math.max(
    VIRTUAL_PWM_SERVO_COUNT,
    FC.MIXER_CONFIG.bus_servo_count,
  );
  FC.SERVO_CONFIG = virtualServoParams.slice(0, FC.CONFIG.servoCount);
}

// msp.c MSP_SET_SERVO_CONFIGURATION: U8 index, then mid, min, max, rneg,
// rpos, rate, speed, flags as 16-bit values (min/max signed).
function parseServoConfig(bytes) {
  const u16 = (i) => bytes[1 + 2 * i] | (bytes[2 + 2 * i] << 8);
  const s16 = (i) => (u16(i) << 16) >> 16;
  return {
    mid: u16(0),
    min: s16(1),
    max: s16(2),
    rneg: u16(3),
    rpos: u16(4),
    rate: u16(5),
    speed: u16(6),
    flags: u16(7),
  };
}

// flight/servos.c servoUpdate(), disarmed: an override puts the servo at
// mid + scale * override, a servo without one stays at mid (there is no
// mixer here to move it). From API 12.11 a servo only on a bus stays in the
// bus signal range.
function updateServoOutput(index) {
  const unified = unifiedServos(FC.CONFIG.apiVersion);
  const config = unified ? virtualServoParams[index] : FC.SERVO_CONFIG[index];
  if (!config) return;
  const raw = FC.SERVO_OVERRIDE[index];
  let pos = raw >= -2000 && raw <= 2000 ? raw / 1000 : 0;
  if (config.flags & 1) pos = -pos;
  const travel = (pos > 0 ? config.rpos : config.rneg) * pos;
  let output = config.mid + Math.max(config.min, Math.min(config.max, travel));
  if (unified) {
    const busOnly =
      index >= VIRTUAL_PWM_SERVO_COUNT &&
      index < FC.MIXER_CONFIG.bus_servo_count;
    const signal = servoSignalRange(busOnly ? "bus" : "pwm");
    output = Math.max(signal.min, Math.min(signal.max, output));
  }
  FC.SERVO_DATA[index] = Math.round(output);
}

// flight/servos.c, flight/mixer.c (API 12.10+): an override sent with a
// trailing U16 timeout lapses unless it is re-sent in time; one without
// stays. Keyed "servo:N" / "mixer:N".
const overrideLapse = new Map();

function lapseOverride(key, bytes, clear) {
  clearTimeout(overrideLapse.get(key));
  overrideLapse.delete(key);
  if (
    bytes.length < 5 ||
    !semver.gte(FC.CONFIG.apiVersion, API_VERSION_12_10)
  ) {
    return;
  }
  const timeoutMs = Math.min(30000, Math.max(500, bytes[3] | (bytes[4] << 8)));
  overrideLapse.set(
    key,
    setTimeout(() => {
      overrideLapse.delete(key);
      clear();
      updateOverrideFlag();
    }, timeoutMs),
  );
}

// flight/motors.c motorUpdate(), disarmed: the output follows the override,
// rising at most MOTOR_OVERRIDE_RATE per second and dropping at once. From
// API 12.9 an override that isn't re-sent within MOTOR_OVERRIDE_TIMEOUT
// lapses. Motor overrides don't block arming.
const MOTOR_OVERRIDE_RATE = 0.25;
const MOTOR_OVERRIDE_TIMEOUT_MS = 1000;
const motorOverride = new Array(MAX_SUPPORTED_MOTORS).fill(0);
const motorOutput = new Array(MAX_SUPPORTED_MOTORS).fill(0);
let motorOverrideTime = 0;
let motorUpdateTime = 0;

function resetMotors() {
  motorOverride.fill(0);
  motorOutput.fill(0);
}

function updateMotorOutputs() {
  const now = performance.now();
  const dt = (now - motorUpdateTime) / 1000;
  motorUpdateTime = now;
  if (
    semver.gte(FC.CONFIG.apiVersion, API_VERSION_12_9) &&
    now - motorOverrideTime > MOTOR_OVERRIDE_TIMEOUT_MS
  ) {
    motorOverride.fill(0);
  }
  for (let i = 0; i < MAX_SUPPORTED_MOTORS; i++) {
    const target = Math.max(-1000, Math.min(1000, motorOverride[i])) / 1000;
    const rise = MOTOR_OVERRIDE_RATE * dt;
    motorOutput[i] =
      target > motorOutput[i] + rise ? motorOutput[i] + rise : target;
    // msp.c MSP_MOTOR: zero means disabled, otherwise output ± 1000.
    if (i < FC.CONFIG.motorCount) {
      const throttle = Math.round(motorOutput[i] * 1000);
      FC.MOTOR_DATA[i] = throttle < 0 ? throttle - 1000 : throttle + 1000;
    }
  }
}

// fc/core.c updateArmingStatus() (API 12.10): a motorised tail needs a
// MOTOR 2, reported as MOTOR_PROTO. The FC only clears it on a reboot,
// which the virtual FC doesn't have, so it follows the tail at once.
function updateTailMotorFlag() {
  if (!semver.gte(FC.CONFIG.apiVersion, API_VERSION_12_10)) return;
  const motorised = (FC.MIXER_CONFIG.tail_rotor_mode ?? 0) !== 0;
  if (motorised && FC.CONFIG.motorCount < 2) {
    FC.CONFIG.armingDisableFlags |= ARMING_DISABLED_MOTOR_PROTOCOL;
  } else {
    FC.CONFIG.armingDisableFlags &= ~ARMING_DISABLED_MOTOR_PROTOCOL;
  }
}

// fc/core.c updateArmingStatus(): any servo or mixer override blocks arming.
function updateOverrideFlag() {
  if (!semver.gte(FC.CONFIG.apiVersion, API_VERSION_12_9)) return;
  const servo = FC.SERVO_OVERRIDE.some((v) => v >= -2000 && v <= 2000);
  const mixer = FC.MIXER_OVERRIDE.some(
    (v, i) => i > 0 && v !== MIXER_OVERRIDE_OFF,
  );
  if (servo || mixer) {
    FC.CONFIG.armingDisableFlags |= ARMING_DISABLED_OVERRIDE;
  } else {
    FC.CONFIG.armingDisableFlags &= ~ARMING_DISABLED_OVERRIDE;
  }
}

function reply(code, buffer = new ArrayBuffer(0)) {
  const data = new DataView(buffer);
  return {
    command: code,
    data: data,
    length: data.byteLength,
    crcError: false,
  };
}

// Sensors on the virtual FBUS bus, as fbusSensorGetName() names them. A
// real sensor answers its poll a few times a second; packet counts grow with
// time from connect (or the last clear) so the page looks live.
const VIRTUAL_FBUS_SENSORS = [
  { physicalId: 0x01, name: "FLVSS", appIds: [0x0300], rate: 4 },
  {
    physicalId: 0x03,
    name: "GPS",
    appIds: [0x0800, 0x0820, 0x0830, 0x0840, 0x0850, 0x0860],
    rate: 6,
  },
  {
    physicalId: 0x07,
    name: "FAS_150S",
    appIds: [0x0200, 0x0210, 0x0220],
    rate: 5,
  },
  { physicalId: 0x0a, name: "ESC", appIds: [0x0b50, 0x0b60, 0x0b70], rate: 5 },
];

let virtualFbusClearedAt = Date.now();

// One XACT servo on the virtual FBUS line, as it comes from the factory. It takes every save,
// so the firmware's read-back (API 12.11 on) reports it as OK.
function defaultXactServo() {
  return {
    physicalId: 5,
    appIdOffset: 0,
    firmwareVersion: 40,
    dataRate: 20,
    range: 1,
    direction: 0,
    pulseType: 0,
    channel: 0,
    center: 0,
    holdingStrength: 10,
    operationSmoothing: 5,
    deadband: 1,
    hasExtendedParams: true,
    workingMode: 0,
    maxAngle: 180,
    saveState: SaveState.IDLE,
    saveFailedField: 0,
  };
}

let virtualXactServo = defaultXactServo();

function encodeXactParams(physicalId) {
  const withSaveState = semver.gte(FC.CONFIG.apiVersion, API_VERSION_12_11);
  if (physicalId !== virtualXactServo.physicalId) {
    // Not a discovered servo: the firmware sends zeros, not ready
    return encodeServoParams(
      { ...defaultXactServo(), physicalId: 0, maxAngle: 0, ready: false },
      withSaveState,
    );
  }
  return encodeServoParams({ ...virtualXactServo, ready: true }, withSaveState);
}

function saveXactParams(bytes) {
  if (bytes.length < 16) return;
  const { targetPhysicalId, values } = parseServoParamsPayload(bytes);
  if (targetPhysicalId !== virtualXactServo.physicalId) return;

  const { workingMode, maxAngle, ...common } = values;
  Object.assign(virtualXactServo, common);
  if (virtualXactServo.hasExtendedParams) {
    Object.assign(virtualXactServo, { workingMode, maxAngle });
  }
  virtualXactServo.saveState = SaveState.OK;
  virtualXactServo.saveFailedField = 0;
}

// MSP2_GET/SET_SRXL2_ESC_CONFIG, firmware pg/srxl2_esc.c defaults. A save
// is kept so the Motors tab reads it back after its reboot.
const virtualSrxl2EscConfig = {
  throttle_rate_hz: 250,
  telem_interval_frames: 7,
  motor2_channel: 0,
};

function encodeSrxl2EscConfig() {
  const buffer = [];
  buffer.push8(1); // payload version
  buffer.push16(virtualSrxl2EscConfig.throttle_rate_hz);
  buffer.push8(virtualSrxl2EscConfig.telem_interval_frames);
  buffer.push8(virtualSrxl2EscConfig.motor2_channel);
  return Uint8Array.from(buffer);
}

// MSP2_GET_FBUS_SENSORS: count, then per sensor physical ID, source,
// forwarded, packet count, name and app IDs.
function encodeFbusSensors() {
  const seconds = (Date.now() - virtualFbusClearedAt) / 1000;
  const forwarded = FC.FBUS_MASTER_CONFIG?.forwardedSensors ?? [];
  const buffer = [];
  buffer.push8(VIRTUAL_FBUS_SENSORS.length);
  for (const sensor of VIRTUAL_FBUS_SENSORS) {
    buffer.push8(sensor.physicalId);
    buffer.push8(0); // source: FBUS
    buffer.push8(forwarded.includes(sensor.physicalId) ? 1 : 0);
    buffer.push32(Math.floor(seconds * sensor.rate * sensor.appIds.length));
    buffer.push8(sensor.name.length);
    for (const char of sensor.name) buffer.push8(char.charCodeAt(0));
    buffer.push8(sensor.appIds.length);
    for (const appId of sensor.appIds) buffer.push16(appId);
  }
  return Uint8Array.from(buffer);
}

// MSP2_GET_FBUS_SENSORS_STATUS, for the sensors above: a 6S pack on a
// FAS-150S and FLVSS, a GPS with a fix and an idling ESC. Values drift a
// little so the page shows them updating. The XACT servo block reports no data.
function encodeFbusSensorsStatus() {
  const now = new Date();
  const t = now.getTime() / 1000;
  const wobble = (amplitude, period) =>
    Math.round(amplitude * Math.sin((2 * Math.PI * t) / period));
  const cells = [415, 414, 416, 415, 413, 415].map(
    (cell, i) => cell + wobble(1, 7 + i),
  );
  const pack = cells.reduce((sum, cell) => sum + cell, 0);

  const buffer = [];
  buffer.push8(1); // payload version

  buffer.push8(0x6f); // GPS: position, altitude, speed, course, time, date
  buffer.push32(-337_867_000 + wobble(20, 11)); // latitude, deg * 1e7
  buffer.push32(1_511_234_000 + wobble(20, 13)); // longitude, deg * 1e7
  buffer.push32(4_520 + wobble(30, 9)); // altitude, cm
  buffer.push32(1_200 + wobble(300, 5)); // speed, knots * 1000
  buffer.push16(1_850 + wobble(20, 8)); // course, deg * 10
  buffer.push8(0); // satellites, not decoded by the RF firmware
  buffer.push8(now.getUTCHours());
  buffer.push8(now.getUTCMinutes());
  buffer.push8(now.getUTCSeconds());
  buffer.push8(now.getUTCDate());
  buffer.push8(now.getUTCMonth() + 1);
  buffer.push16(now.getUTCFullYear());

  buffer.push8(0x07); // current: current, voltage, high-precision current
  buffer.push32(35 + wobble(3, 4)); // 0.1 A
  buffer.push32(pack - 4); // 0.01 V, a little under the cells' sum
  buffer.push16(3_480 + wobble(250, 4)); // 0.001 A

  buffer.push8(0x01); // FLVSS
  buffer.push8(cells.length);
  for (const cell of cells) buffer.push16(cell);
  buffer.push32(pack);

  buffer.push8(0x0f); // ESC: power, RPM, consumption, temperature
  buffer.push16(pack - 10); // 0.01 V
  buffer.push16(340 + wobble(25, 4)); // 0.01 A
  buffer.push32(4_200 + wobble(50, 6)); // RPM
  buffer.push16(127); // mAh
  buffer.push8(38);
  buffer.push8(0); // second temperature, not decoded

  buffer.push8(0); // XACT servo: no data
  buffer.push16(0);
  buffer.push16(0);
  buffer.push16(0);

  return Uint8Array.from(buffer);
}

// Runs a virtual reply through the real decoder, so FC is updated exactly as it
// would be by hardware (and a payload that drifts from the wire format shows up
// here), and returns it as the tab's reply.
function decodedReply(code, payload) {
  mspHelper.process_data({
    code,
    dataView: new DataView(payload.buffer),
    crcError: false,
    callbacks: [],
  });
  return reply(code, payload.buffer);
}

/**
 * Apply the side effects the firmware has for an MSP request, and return the
 * reply as MSP.send_message callbacks receive it. Replies carry no payload
 * unless a caller parses one; FC state is otherwise kept up to date directly.
 */
export function handleVirtualMessage(code, data) {
  const bytes = data ? Array.from(data) : [];

  switch (code) {
    case MSPCodes.MSP_BOXNAMES:
    case MSPCodes.MSP_BOXIDS:
      updateBoxes();
      break;

    case MSPCodes.MSP_SELECT_SETTING: {
      const value = bytes[0] ?? 0;
      if (value & RATE_PROFILE_MASK) {
        const index = value & ~RATE_PROFILE_MASK;
        loadRateProfile(index < CONTROL_RATE_PROFILE_COUNT ? index : 0);
      } else {
        loadPidProfile(value < PID_PROFILE_COUNT ? value : 0);
      }
      break;
    }

    case MSPCodes.MSP_COPY_PROFILE: {
      const [type, dst, src] = bytes;
      if (type === 0 && dst < PID_PROFILE_COUNT && src < PID_PROFILE_COUNT) {
        pidProfiles[dst] = clone(pidProfiles[src]);
        if (dst === currentPidProfile) {
          loadPidProfile(dst);
        }
      } else if (
        type === 1 &&
        dst < CONTROL_RATE_PROFILE_COUNT &&
        src < CONTROL_RATE_PROFILE_COUNT
      ) {
        rateProfiles[dst] = clone(rateProfiles[src]);
        if (dst === currentRateProfile) {
          loadRateProfile(dst);
        }
      }
      break;
    }

    // Like the FC (4.6.0 on), cut center + min/max back into the signal
    // range. The tab sees the result on its next MSP_SERVO_CONFIGURATIONS poll.
    case MSPCodes.MSP_SET_SERVO_CONFIGURATION: {
      const index = bytes[0];
      // API 12.11: any servo below 24 by its plain index, also one past the
      // count; the min/max are kept, the signal range applies to the output.
      if (unifiedServos(FC.CONFIG.apiVersion)) {
        if (index < MAX_SERVOS_UNIFIED && bytes.length === 17) {
          Object.assign(virtualServoParams[index], parseServoConfig(bytes));
          clampServoConfigUnified(virtualServoParams[index]);
          // The tab may hold its own copy of the entry: hand it the
          // normalized one, as the next poll would.
          if (index < FC.SERVO_CONFIG.length) {
            FC.SERVO_CONFIG[index] = virtualServoParams[index];
          }
        }
        updateServoOutput(index);
        break;
      }
      const config = FC.SERVO_CONFIG[index];
      if (config && firmwareLimitsTravel(FC.CONFIG.apiVersion)) {
        clampServoConfig(config, index >= BUS_SERVO_OFFSET);
      }
      updateServoOutput(index);
      break;
    }

    case MSPCodes.MSP_SET_SERVO_OVERRIDE: {
      const index = bytes[0];
      lapseOverride(`servo:${index}`, bytes, () => {
        FC.SERVO_OVERRIDE[index] = SERVO_OVERRIDE_OFF;
        updateServoOutput(index);
      });
      updateServoOutput(index);
      updateOverrideFlag();
      break;
    }

    case MSPCodes.MSP_SET_MIXER_OVERRIDE: {
      const index = bytes[0];
      lapseOverride(`mixer:${index}`, bytes, () => {
        FC.MIXER_OVERRIDE[index] = MIXER_OVERRIDE_OFF;
      });
      updateOverrideFlag();
      break;
    }

    case MSPCodes.MSP_SET_MOTOR_OVERRIDE: {
      const index = bytes[0];
      if (index < MAX_SUPPORTED_MOTORS) {
        updateMotorOutputs();
        motorOverride[index] = ((bytes[1] | (bytes[2] << 8)) << 16) >> 16;
        motorOverrideTime = performance.now();
      }
      break;
    }

    case MSPCodes.MSP_MOTOR:
      updateMotorOutputs();
      break;

    case MSPCodes.MSP_STATUS:
      updateTailMotorFlag();
      break;

    // API 12.11: the servo list as the FC holds it now
    case MSPCodes.MSP_SERVO_CONFIGURATIONS:
      if (unifiedServos(FC.CONFIG.apiVersion)) {
        updateUnifiedServoCount();
      }
      break;

    // msp.c (API 12.11): the bus channel counts are taken from the next
    // frame, and the servo count follows at once. The tab has set the
    // values in FC.MIXER_CONFIG already; one the output does not offer is
    // not kept.
    case MSPCodes.MSP_SET_MIXER_CONFIG:
      if (unifiedServos(FC.CONFIG.apiVersion)) {
        if (![8, 12, 16].includes(FC.MIXER_CONFIG.sbus_out_channels)) {
          FC.MIXER_CONFIG.sbus_out_channels = 16;
        }
        if (![8, 12, 16, 24].includes(FC.MIXER_CONFIG.fbus_master_channels)) {
          FC.MIXER_CONFIG.fbus_master_channels = 16;
        }
        updateUnifiedServoCount();
      }
      break;

    // flight/servos.c setTailOutput() (API 12.10): moves the tail pin
    // between SERVO 4 and MOTOR 2. The FC uses it after a reboot, which
    // the virtual FC doesn't have, so the motor count follows at once.
    case MSPCodes.MSP2_TAIL_MOTOR_OUTPUT: {
      if (!semver.gte(FC.CONFIG.apiVersion, API_VERSION_12_10)) break;
      const action = bytes[0] ?? 0;
      let result = TAIL_RESULT_OK;
      if (action === 1) {
        tailOutput = TAIL_OUTPUT_SERVO;
      } else if (action === 2) {
        tailOutput = TAIL_OUTPUT_MOTOR;
      } else if (action !== 0) {
        result = TAIL_RESULT_INVALID;
      }
      FC.CONFIG.motorCount = tailOutput === TAIL_OUTPUT_MOTOR ? 2 : 1;
      return reply(code, Uint8Array.from([tailOutput, result]).buffer);
    }
    // An SBUS/FBUS output port turns on bus servos: from then on the FC
    // reports its PWM servos plus all 18 bus channels (msp.c, MSP_STATUS
    // and hasBusServosConfigured()).
    case MSPCodes.MSP_SET_SERIAL_CONFIG: {
      // API 12.11: the bus servos follow the bus channel count instead
      if (unifiedServos(FC.CONFIG.apiVersion)) {
        updateUnifiedServoCount();
        break;
      }
      const hasBusPort =
        semver.gte(FC.CONFIG.apiVersion, API_VERSION_12_9) &&
        FC.SERIAL_CONFIG.ports.some(
          (port) =>
            port.functions.includes("SBUS_OUT") ||
            port.functions.includes("FBUS_OUT"),
        );
      FC.CONFIG.servoCount =
        VIRTUAL_PWM_SERVO_COUNT + (hasBusPort ? BUS_SERVO_CHANNELS : 0);
      break;
    }

    // [index, sourceType], as msp.c reads it.
    case MSPCodes.MSP_SET_BUS_SERVO_CONFIG:
      if (bytes[0] < BUS_SERVO_CHANNELS) {
        FC.BUS_SERVO_CONFIG[bytes[0]] = bytes[1];
      }
      break;

    case MSPCodes.MSP_SET_RESET_CURR_PID:
      pidProfiles[currentPidProfile] = defaultPidProfileBank();
      loadPidProfile(currentPidProfile);
      break;

    case MSPCodes.MSP_SET_PID_TUNING:
      FC.PIDS_ACTIVE = clone(FC.PIDS);
      storePidProfile();
      break;

    case MSPCodes.MSP_SET_PID_PROFILE:
    case MSPCodes.MSP_SET_RESCUE_PROFILE:
    case MSPCodes.MSP_SET_GOVERNOR_PROFILE:
      storePidProfile();
      break;

    case MSPCodes.MSP_SET_RC_TUNING:
      storeRateProfile();
      break;

    case MSPCodes.MSP_SET_BATTERY_PROFILE: {
      const index = bytes[0];
      if (index < BATTERY_PROFILE_COUNT) {
        FC.BATTERY_STATE.batteryProfile = index;
        storeBatteryProfile();
      }
      break;
    }

    case MSPCodes.MSP_SET_BATTERY_CONFIG:
      if (semver.gte(FC.CONFIG.apiVersion, API_VERSION_12_9)) {
        storeBatteryProfile();
      }
      break;

    case MSPCodes.MSP_ARMING_DISABLE:
      if (bytes[0]) {
        FC.CONFIG.armingDisableFlags |= ARMING_DISABLED_MSP;
      } else {
        FC.CONFIG.armingDisableFlags &= ~ARMING_DISABLED_MSP;
      }
      break;

    case MSPCodes.MSP_DATAFLASH_ERASE:
      FC.DATAFLASH.usedSize = 0;
      break;

    case MSPCodes.MSP_DATAFLASH_READ: {
      const view = new DataView(new Uint8Array(bytes).buffer);
      const address = view.getUint32(0, true);
      const blockSize = view.byteLength >= 6 ? view.getUint16(4, true) : 128;
      return reply(code, dataflashReadReply(address, blockSize));
    }

    case MSPCodes.MSP_RESET_CONF:
      applyVirtualConfig();
      break;

    // Lets the ESC Programming tab be developed/tested without hardware
    case MSPCodes.MSP_ESC_PARAMETERS: {
      const buffer = currentVirtualEscBuffer();
      if (buffer) {
        return reply(code, Uint8Array.from(buffer).buffer);
      }
      break;
    }

    case MSPCodes.MSP2_GET_FBUS_SENSORS:
      return decodedReply(code, encodeFbusSensors());

    case MSPCodes.MSP2_GET_FBUS_SENSORS_STATUS:
      return decodedReply(code, encodeFbusSensorsStatus());

    // The sensors keep answering, so they show again at once with fresh counts
    case MSPCodes.MSP2_CLEAR_FBUS_SENSORS:
      virtualFbusClearedAt = Date.now();
      break;

    // 8 forwarded physical IDs; the FC's own IDs (0x0D, 0x1B) are freed, as
    // the firmware does
    case MSPCodes.MSP2_SET_FBUS_MASTER_CONFIG:
      if (bytes.length >= 8) {
        FC.FBUS_MASTER_CONFIG.forwardedSensors = fixForwardedIds(
          bytes.slice(0, 8),
        );
      }
      if (bytes.length >= 10) {
        FC.FBUS_MASTER_CONFIG.pinSwap = bytes[8] !== 0;
        FC.FBUS_MASTER_CONFIG.inverted = bytes[9] !== 0;
      }
      break;

    case MSPCodes.MSP2_GET_SRXL2_ESC_CONFIG:
      return decodedReply(code, encodeSrxl2EscConfig());

    // Exactly four bytes, as msp.c requires: u16 rate, u8 interval, u8 channel.
    // Motor 2 channel: 0 = off, 2..32 (channel 1 is motor 1), as the firmware.
    case MSPCodes.MSP2_SET_SRXL2_ESC_CONFIG:
      if (bytes.length === 4) {
        virtualSrxl2EscConfig.throttle_rate_hz = bytes[0] | (bytes[1] << 8);
        virtualSrxl2EscConfig.telem_interval_frames = bytes[2];
        virtualSrxl2EscConfig.motor2_channel =
          bytes[3] >= 2 && bytes[3] <= 32 ? bytes[3] : 0;
      }
      break;

    case MSPCodes.MSP_SET_XACT_SCAN:
      virtualXactServo.saveState = SaveState.IDLE;
      break;

    case MSPCodes.MSP_XACT_SERVO_LIST:
      return reply(
        code,
        encodeServoList([{ ...virtualXactServo, ready: true }]).buffer,
      );

    case MSPCodes.MSP_XACT_PARAMS:
      return reply(code, encodeXactParams(bytes[0]).buffer);

    case MSPCodes.MSP_SET_XACT_PARAMS:
      saveXactParams(bytes);
      break;

    case MSPCodes.MSP_SET_ESC_PARAMETERS:
      if (virtualEscManufacturerId && data) {
        virtualEscBuffers.set(virtualEscManufacturerId, Uint8Array.from(bytes));
      }
      break;
  }

  return reply(code);
}

export function applyVirtualConfig() {
  FC.resetState();
  virtualXactServo = defaultXactServo();

  Object.assign(FC.CONFIG, {
    targetName: "VirtualFC",
    name: "VirtualFC",
    buildVersion: CONFIGURATOR.virtualFwVersion,
    flightControllerVersion: CONFIGURATOR.virtualFwVersion,
    flightControllerIdentifier: "RTFL",
    apiVersion: CONFIGURATOR.virtualApiVersion,
    motorCount: 1,
    servoCount: VIRTUAL_PWM_SERVO_COUNT,
    sampleRateHz: 4000,
    activeSensors: 63, // activate all sensors
    profile: 0,
    numProfiles: PID_PROFILE_COUNT,
    rateProfile: 0,
    numRateProfiles: CONTROL_RATE_PROFILE_COUNT,
    armingDisableCount: ARMING_DISABLE_FLAGS_COUNT,
  });

  const api12_9 = semver.gte(FC.CONFIG.apiVersion, API_VERSION_12_9);
  const api12_10 = semver.gte(FC.CONFIG.apiVersion, API_VERSION_12_10);

  Object.assign(FC.ADVANCED_CONFIG, {
    gyro_sync_denom: 1,
    pid_process_denom: 2,
  });

  // Status
  Object.assign(FC.FLIGHT_STATS, {
    stats_total_flights: 7,
    stats_total_time_s: 6000,
    stats_min_armed_time_s: 30,
  });

  Object.assign(FC.ARMING_CONFIG, {
    auto_disarm_delay: 5,
  });

  // Configuration
  FC.SERIAL_CONFIG.ports = new Array(6);
  FC.SERIAL_CONFIG.ports[0] = {
    identifier: 20,
    auxChannelIndex: 0,
    functions: ["MSP"],
    msp_baudrate: 115200,
    gps_baudrate: 57600,
    telemetry_baudrate: "AUTO",
    blackbox_baudrate: 115200,
  };

  for (let i = 1; i < FC.SERIAL_CONFIG.ports.length; i++) {
    FC.SERIAL_CONFIG.ports[i] = {
      identifier: i - 1,
      auxChannelIndex: 0,
      functions: [],
      msp_baudrate: 115200,
      gps_baudrate: 57600,
      telemetry_baudrate: "AUTO",
      blackbox_baudrate: 115200,
    };
  }

  FC.SERIAL_CONFIG.ports[1].functionMask = 64; // RX_SERIAL
  FC.SERIAL_CONFIG.ports[2].functionMask = 1024; // ESC_SENSOR
  FC.SERIAL_CONFIG.ports[3].functionMask = 2; // GPS

  // Receiver
  FC.FEATURE_CONFIG.features.RX_SERIAL = true;
  FC.FEATURE_CONFIG.features.TELEMETRY = true;
  Object.assign(FC.RX_CONFIG, {
    serialrx_provider: 9, // CRSF
    rx_pulse_min: 885,
    rx_pulse_max: 2115,
  });

  Object.assign(FC.RC_CONFIG, {
    rc_center: 1500,
    rc_deflection: 510,
    rc_arm_throttle: 0,
    rc_min_throttle: 0,
    rc_max_throttle: 0,
    rc_deadband: 5,
    rc_yaw_deadband: 5,
  });

  Object.assign(FC.RSSI_CONFIG, {
    channel: 0,
    scale: 100,
    invert: 0,
    offset: 0,
  });

  // "AETRC123", indexed by ROLL, PITCH, YAW, COLLECTIVE, THROTTLE, AUX1-3
  FC.RC_MAP = [0, 1, 3, 4, 2, 5, 6, 7];

  Object.assign(FC.TELEMETRY_CONFIG, {
    telemetry_halfduplex: true,
    crsf_telemetry_mode: 1,
    crsf_telemetry_rate: 500,
    crsf_telemetry_ratio: 8,
    telemetry_sensors_list: [4, 5, 6, 7, 8].concat(
      new Array(TELEM_SENSOR_SLOT_COUNT - 5).fill(0),
    ),
  });

  FC.RC = {
    channels: new Array(RC_CHANNEL_COUNT).fill(1500),
    active_channels: RC_CHANNEL_COUNT,
  };

  FC.RX_CHANNELS = new Array(RC_CHANNEL_COUNT).fill(1500);
  FC.RC_COMMAND = new Array(CONTROL_CHANNEL_COUNT).fill(0);

  // Failsafe
  Object.assign(FC.FAILSAFE_CONFIG, {
    failsafe_delay: 15,
    failsafe_off_delay: 10,
    failsafe_throttle: 1000,
    failsafe_switch_mode: 0,
    failsafe_throttle_low_delay: 100,
    failsafe_procedure: 0,
  });

  // src/main/rx/rx.c: pgResetFn_rxFailsafeChannelConfigs()
  FC.RXFAIL_CONFIG = [];
  for (let i = 0; i < RC_CHANNEL_COUNT; i++) {
    FC.RXFAIL_CONFIG[i] = {
      mode: i < CONTROL_CHANNEL_COUNT ? 0 : 1,
      value: i === 4 ? 885 : 1500,
    };
  }

  // Power
  Object.assign(FC.BATTERY_CONFIG, {
    capacity: 10000,
    capacities: [10000, 0, 0, 0, 0, 0],
    cellCount: 0,
    voltageMeterSource: 2, // ESC, the firmware default
    currentMeterSource: 2, // ESC, the firmware default
    vbatmincellvoltage: 3.3,
    vbatmaxcellvoltage: 4.3,
    vbatfullcellvoltage: 4.1,
    vbatwarningcellvoltage: 3.5,
    lvcPercentage: 100,
    mahWarningPercentage: 35,
    // Per-profile cell count and cell voltages (firmware 2.4+)
    hasProfileCells: api12_10,
    cellCounts: [0, 0, 0, 0, 0, 0],
    vbatmincellvoltages: Array(BATTERY_PROFILE_COUNT).fill(3.3),
    vbatmaxcellvoltages: Array(BATTERY_PROFILE_COUNT).fill(4.3),
    vbatfullcellvoltages: Array(BATTERY_PROFILE_COUNT).fill(4.1),
    vbatwarningcellvoltages: Array(BATTERY_PROFILE_COUNT).fill(3.5),
  });

  Object.assign(FC.SMARTFUEL_CONFIG, {
    mode: 0,
    voltageDropRate: 10,
    chargeDropRate: 50,
    sagGain: 40,
  });

  Object.assign(FC.BATTERY_STATE, {
    cellCount: 10,
    capacity: 10000,
    voltage: 20,
    mAhDrawn: 1000,
    amperage: 3,
    chargeLevel: 80,
    batteryProfile: 0,
  });

  Object.assign(FC.ANALOG, {
    voltage: 20,
    mAhdrawn: 1000,
    rssi: 700,
    amperage: 3,
  });

  // src/main/sensors/voltage.c: voltageSensorToMeterMap[]
  FC.VOLTAGE_METER_CONFIGS = [10, 20, 30, 40].map((id) => ({
    id,
    sensorType: 1, // VOLTAGE_SENSOR_TYPE_ADC
    vbatscale: 110,
    vbatresdivval: 10,
    vbatresdivmultiplier: 1,
  }));

  FC.VOLTAGE_METERS = [
    { id: 10, voltage: 20 },
    { id: 20, voltage: 8.4 },
    { id: 30, voltage: 5 },
    { id: 40, voltage: 0 },
  ];

  // src/main/sensors/current.c: currentSensorToMeterMap[]
  FC.CURRENT_METER_CONFIGS = [
    {
      id: 10,
      sensorType: 1, // CURRENT_SENSOR_TYPE_ADC
      scale: 400,
      offset: 0,
    },
  ];

  FC.CURRENT_METERS = [{ id: 10, amperage: 3, mAhDrawn: 1000 }];

  // Gyro
  FC.FEATURE_CONFIG.features.DYN_NOTCH = true;
  FC.FEATURE_CONFIG.features.RPM_FILTER = true;

  Object.assign(FC.FILTER_CONFIG, {
    gyro_hardware_lpf: 0,
    gyro_lowpass_type: 1,
    gyro_lowpass_hz: 100,
    gyro_lowpass2_type: 1,
    gyro_lowpass2_hz: 0,
    gyro_notch_hz: 0,
    gyro_notch_cutoff: 0,
    gyro_notch2_hz: 0,
    gyro_notch2_cutoff: 0,
    gyro_lowpass_dyn_min_hz: 0,
    gyro_lowpass_dyn_max_hz: 0,

    dyn_notch_count: 6,
    dyn_notch_q: 20,
    dyn_notch_min_hz: 50,
    dyn_notch_max_hz: 200,

    rpm_preset: 2,
    rpm_min_hz: 20,
  });

  FC.RPM_FILTER_CONFIG = Array.from({ length: RPM_FILTER_BANK_COUNT }, () => ({
    rpm_source: 0,
    rpm_ratio: 0,
    rpm_limit: 0,
    notch_q: 0,
  }));

  FC.RPM_FILTER_CONFIG_V2 = Array.from({ length: RPM_FILTER_AXIS_COUNT }, () =>
    Array.from({ length: RPM_FILTER_NOTCH_COUNT }, () => ({
      rpm_source: 0,
      notch_center: 0,
      notch_q: 0,
    })),
  );

  Object.assign(FC.SENSOR_CONFIG, {
    acc_hardware: 1,
    baro_hardware: 1,
    mag_hardware: 1,
    gyro_to_use: 0,
    gyroHighFsr: 0,
    gyroMovementCalibThreshold: 48,
    gyroCalibDuration: 125,
    gyroOffsetYaw: 0,
    gyroCheckOverflow: 1,
  });

  // Motors
  FC.MOTOR_DATA = [1000, 0, 0, 0, 0, 0, 0, 0];
  FC.MOTOR_OVERRIDE = new Array(MAX_SUPPORTED_MOTORS).fill(0);
  resetMotors();
  tailOutput = TAIL_OUTPUT_SERVO;
  Object.assign(FC.MOTOR_CONFIG, {
    mincommand: 1000,
    minthrottle: 1070,
    maxthrottle: 2000,
    motor_pwm_protocol: 0,
    motor_pwm_rate: 250,
    motor_poles: [8, 8, 8, 8],
    motor_rpm_lpf: [0, 0, 0, 0],
    use_dshot_telemetry: false,
    use_unsynced_pwm: false,
    main_rotor_gear_ratio: [1, 9],
    tail_rotor_gear_ratio: [1, 5],
  });

  FC.FEATURE_CONFIG.features.ESC_SENSOR = true;
  FC.FEATURE_CONFIG.features.FREQ_SENSOR = true;
  FC.FEATURE_CONFIG.features.GOVERNOR = true;
  Object.assign(FC.ESC_SENSOR_CONFIG, {
    protocol: 1,
    half_duplex: false,
    update_hz: 200,
    current_offset: 0,
  });

  // src/main/pg/governor.c; API 12.9+ reports the retired fields as zero
  Object.assign(FC.GOVERNOR, {
    gov_mode: 3,
    gov_throttle_type: 0,
    gov_startup_time: 200,
    gov_spoolup_time: 100,
    gov_tracking_time: 50,
    gov_recovery_time: 30,
    gov_spooldown_time: 30,
    gov_throttle_hold_timeout: 50,
    gov_zero_throttle_timeout: 30,
    gov_lost_headspeed_timeout: api12_9 ? 0 : 10,
    gov_autorotation_timeout: 15,
    gov_autorotation_bailout_time: 0,
    gov_autorotation_min_entry_time: api12_9 ? 0 : 50,
    gov_spoolup_min_throttle: api12_9 ? 0 : 5,
    gov_idle_throttle: 0,
    gov_auto_throttle: 0,
    gov_handover_throttle: 25,
    gov_pwr_filter: 5,
    gov_rpm_filter: 10,
    gov_tta_filter: 0,
    gov_ff_filter: 5,
    gov_d_filter: 50,
    gov_bypass_throttle: [0, 25, 50, 75, 100, 125, 150, 175, 200],
  });

  FC.FREQ_SENSOR_STATUS = {
    supported: true,
    ports: Array.from({ length: FREQ_SENSOR_PORT_COUNT }, (_, i) => ({
      active: i < FC.CONFIG.motorCount,
      pinHigh: i < FC.CONFIG.motorCount,
      edges: 0,
    })),
  };

  Object.assign(FC.MOTOR_TELEMETRY_DATA, {
    rpm: [10_000],
    voltage: [11_000],
    current: [15_000],
    temperature: [250],
    temperature2: [250],
    invalidPercent: [500],
  });

  // Blackbox
  Object.assign(FC.BLACKBOX, {
    supported: true,
    blackboxDevice: 1,
    blackboxMode: 1,
    blackboxDenom: 8,
    blackboxFields: 4714111, // src/main/pg/blackbox.c
    blackboxInitialEraseKiB: 0,
    blackboxRollingErase: 1,
    blackboxGracePeriod: 5,
  });

  Object.assign(FC.DATAFLASH, {
    ready: true,
    supported: true,
    sectors: 1024,
    totalSize: 128 * 1024 * 1024,
    usedSize: 64 * 1024 * 1024,
  });

  Object.assign(FC.SDCARD, {
    supported: false,
    state: 0,
    filesystemLastError: 0,
    freeSizeKB: 0,
    totalSizeKB: 0,
  });

  Object.assign(FC.DEBUG_CONFIG, {
    debugMode: 0,
    debugAxis: 0,
    debugModeCount: DEBUG_COUNT,
    debugValueCount: DEBUG_VALUE_COUNT,
  });

  FC.SENSOR_DATA.debug = new Array(DEBUG_VALUE_COUNT).fill(0);

  FC.BEEPER_CONFIG.beepers = new Beepers(FC.CONFIG);
  FC.BEEPER_CONFIG.dshotBeaconConditions = new Beepers(FC.CONFIG, [
    "RX_LOST",
    "RX_SET",
  ]);

  // Mixer, src/main/pg/mixer.c
  Object.assign(FC.MIXER_CONFIG, {
    main_rotor_dir: 0,
    tail_rotor_mode: 0,
    tail_motor_idle: 0,
    tail_center_trim: 0,
    swash_type: 2, // SWASH_TYPE_120
    swash_ring: 100,
    swash_phase: 0,
    blade_pitch_limit: 0,
    swash_trim: [0, 0, 0],
    coll_rpm_correction: 0,
    coll_geo_correction: 0,
    coll_tilt_correction_pos: 0,
    coll_tilt_correction_neg: 10,
  });

  FC.MIXER_INPUTS = [];
  for (let i = 0; i < MIXER_INPUT_COUNT; i++) {
    if (i === 0) {
      FC.MIXER_INPUTS.push({ rate: 0, min: 0, max: 0 });
    } else if (i <= 4) {
      FC.MIXER_INPUTS.push({ rate: 250, min: -1250, max: 1250 });
    } else if (i === 5) {
      FC.MIXER_INPUTS.push({ rate: 1000, min: 0, max: 1000 });
    } else {
      FC.MIXER_INPUTS.push({ rate: 1000, min: -1000, max: 1000 });
    }
  }

  const unified = unifiedServos(FC.CONFIG.apiVersion);

  FC.MIXER_RULES = Array.from(
    { length: unified ? MIXER_RULE_COUNT_12_11 : MIXER_RULE_COUNT },
    () => ({
      oper: 0,
      src: 0,
      dst: 0,
      offset: 0,
      weight: 0,
    }),
  );

  FC.MIXER_OVERRIDE = new Array(MIXER_INPUT_COUNT).fill(MIXER_OVERRIDE_OFF);

  // Servos, src/main/pg/servos.c
  FC.SERVO_CONFIG = [];
  for (let i = 0; i < MAX_SUPPORTED_SERVOS; i++) {
    const bus = i >= MAX_SUPPORTED_PWM_SERVOS;
    FC.SERVO_CONFIG.push({
      mid: 1500,
      min: bus ? -500 : -700,
      max: bus ? 500 : 700,
      rneg: 500,
      rpos: 500,
      rate: 333,
      speed: 0,
      flags: 0,
    });
  }

  FC.SERVO_DATA = new Array(MAX_SUPPORTED_SERVOS).fill(1500);
  FC.SERVO_OVERRIDE = new Array(MAX_SUPPORTED_SERVOS).fill(SERVO_OVERRIDE_OFF);

  // pg/bus_servo.c: channels 1-8 follow the mixer, 9-18 pass the RX through
  FC.BUS_SERVO_CONFIG = Array.from({ length: BUS_SERVO_CHANNELS }, (_, i) =>
    i < 8 ? 0 : 1,
  ); // BUS_SERVO_SOURCE_MIXER : BUS_SERVO_SOURCE_RX

  // API 12.11: one list of 24 servos with the same defaults (pg/servos.c),
  // both bus outputs built with 16 channels (pg/sbus_output.c,
  // pg/fbus_master.c), and no bus source any more.
  if (unified) {
    virtualServoParams = Array.from(
      { length: MAX_SERVOS_UNIFIED },
      defaultServoParam,
    );
    FC.SERVO_DATA = new Array(MAX_SERVOS_UNIFIED).fill(1500);
    FC.SERVO_OVERRIDE = new Array(MAX_SERVOS_UNIFIED).fill(SERVO_OVERRIDE_OFF);
    FC.BUS_SERVO_CONFIG = [];
    Object.assign(FC.MIXER_CONFIG, {
      sbus_out_channels: 16,
      fbus_master_channels: 16,
      bus_servo_count: 0,
      pwm_servo_count: VIRTUAL_PWM_SERVO_COUNT,
    });
    // F.Bus port wiring (MSP2_GET_FBUS_MASTER_CONFIG version 2)
    Object.assign(FC.FBUS_MASTER_CONFIG, { pinSwap: false, inverted: false });
    updateUnifiedServoCount();
  }

  // Modes, src/main/msp/msp.c: unused slots report ARM on channel 0
  FC.MODE_RANGES = Array.from(
    { length: MAX_MODE_ACTIVATION_CONDITION_COUNT },
    () => ({
      id: 0,
      auxChannelIndex: 0,
      range: { start: 1500, end: 1500 },
    }),
  );

  FC.MODE_RANGES_EXTRA = Array.from(
    { length: MAX_MODE_ACTIVATION_CONDITION_COUNT },
    () => ({ id: 0, modeLogic: 0, linkedTo: 0 }),
  );

  FC.ADJUSTMENT_RANGES = Array.from(
    { length: MAX_ADJUSTMENT_RANGE_COUNT },
    () => ({
      adjFunction: 0,
      enaChannel: 0,
      enaRange: { start: 1500, end: 1500 },
      adjChannel: 0,
      adjRange1: { start: 1500, end: 1500 },
      adjRange2: { start: 1500, end: 1500 },
      adjMin: 0,
      adjMax: 0,
      adjStep: 0,
    }),
  );

  // LED strip, src/main/io/ledstrip.c
  FC.LED_STRIP = Array.from({ length: LED_MAX_STRIP_LENGTH }, () => ({
    x: 0,
    y: 0,
    functions: ["c"],
    color: 0,
    directions: [],
    parameters: 0,
    blinkPattern: 0,
    blinkPause: 0,
    altColor: 0,
  }));

  FC.LED_COLORS = [];
  for (let i = 0; i < LED_CONFIGURABLE_COLOR_COUNT; i++) {
    FC.LED_COLORS.push({ ...(LED_DEFAULT_COLORS[i] ?? { h: 0, s: 0, v: 0 }) });
  }

  FC.LED_MODE_COLORS = [];
  for (let mode = 0; mode < LED_MODE_COUNT; mode++) {
    for (let direction = 0; direction < LED_DIRECTION_COUNT; direction++) {
      FC.LED_MODE_COLORS.push({
        mode,
        direction,
        color: LED_DEFAULT_MODE_COLORS[mode][direction],
      });
    }
  }
  for (let i = 0; i < LED_SPECIAL_COLOR_COUNT; i++) {
    FC.LED_MODE_COLORS.push({
      mode: LED_MODE_COUNT,
      direction: i,
      color: LED_DEFAULT_SPECIAL_COLORS[i],
    });
  }
  // LED_AUX_CHANNEL, defaults to THROTTLE
  FC.LED_MODE_COLORS.push({ mode: LED_MODE_COUNT + 1, direction: 0, color: 4 });

  Object.assign(FC.LED_STRIP_CONFIG, {
    ledstrip_beacon_armed_only: 0,
    ledstrip_beacon_color: 1,
    ledstrip_beacon_percent: 50,
    ledstrip_beacon_period_ms: 500,
    ledstrip_blink_period_ms: 100,
    ledstrip_brightness: 100,
    ledstrip_fade_rate: 50,
    ledstrip_flicker_rate: 50,
    ledstrip_grb_rgb: 0,
    ledstrip_profile: 2, // LED_PROFILE_STATUS
    ledstrip_race_color: 3,
    ledstrip_visual_beeper: 0,
    ledstrip_visual_beeper_color: 1,
  });

  updateBoxes();

  // Profiles
  pidProfiles = Array.from(
    { length: PID_PROFILE_COUNT },
    defaultPidProfileBank,
  );
  rateProfiles = Array.from(
    { length: CONTROL_RATE_PROFILE_COUNT },
    defaultRateProfile,
  );
  loadPidProfile(0);
  loadRateProfile(0);
}

if (import.meta.hot) {
  import.meta.hot.accept((newModule) => {
    if (CONFIGURATOR.virtualMode) {
      newModule?.applyVirtualConfig();
    }
  });
}
