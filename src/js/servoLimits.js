import semver from "semver";

import { API_VERSION_12_9 } from "@/js/configurator.svelte.js";

// Servo output limits, matching the firmware's validateAndFixServoConfig()
// (rotorflight-firmware src/main/flight/servos.c). From 4.6.0 (API 12.9) the
// firmware keeps center + min/max inside the servo's signal range and
// rewrites the stored min/max whenever they'd go past it. Earlier firmware
// stores min/max as sent.

// SERVO_LIMIT_MIN/MAX (flight/servos.h)
const TRAVEL_LIMIT = 1000;

// A servo's signal range, by kind (the `signal` of a servoList() entry):
// - "pwm": PWM_SERVO_PULSE_MIN/MAX (rx/rx.h). Also a servo with a pin that a
//   bus sends too: from API 12.11 the bus output limits its own channel.
// - "bus": a servo only on a bus from API 12.11, BUS_SERVO_MIN/MAX_SIGNAL
//   (pg/bus_servo.h): the whole 11-bit channel, 880-2159us.
// - "legacy-bus": a bus servo before API 12.11, 1000-2000us. Bus servos only
//   spanned 1000-2000 then, so a centered one couldn't use more than 500.
// `true` / `false` are taken as "legacy-bus" / "pwm", as before kinds.
const SIGNALS = {
  pwm: { signal: { min: 50, max: 2500 }, travel: 1000, mid: { min: 50, max: 2250 } },
  bus: { signal: { min: 880, max: 2159 }, travel: 1000, mid: { min: 880, max: 2159 } },
  "legacy-bus": { signal: { min: 1000, max: 2000 }, travel: 500, mid: { min: 1000, max: 2000 } },
};

function signalKind(kind) {
  if (kind === true) return SIGNALS["legacy-bus"];
  if (kind === false || kind === undefined) return SIGNALS.pwm;
  return SIGNALS[kind] ?? SIGNALS.pwm;
}

// Servos with a firmware index from here on are bus servos (BUS_SERVO_OFFSET
// in pg/bus_servo.h).
export const BUS_SERVO_OFFSET = 8;

// Whether this firmware cuts min/max back to fit the signal range.
export function firmwareLimitsTravel(apiVersion) {
  return !!apiVersion && semver.gte(apiVersion, API_VERSION_12_9);
}

export function servoSignalRange(kind) {
  return signalKind(kind).signal;
}

// Range the Center field offers.
export function servoMidRange(kind) {
  return signalKind(kind).mid;
}

// Travel range for the Min/Max fields, before the center is considered.
export function servoTravelRange(kind) {
  const travel = signalKind(kind).travel;
  return { min: -travel, max: travel };
}

// Most travel either side of center that keeps the output in range.
export function servoTravelLimits(mid, kind) {
  const signal = servoSignalRange(kind);
  const travel = servoTravelRange(kind);
  return {
    min: Math.max(travel.min, signal.min - mid),
    max: Math.min(travel.max, signal.max - mid),
  };
}

// Whether min/max sit at a limit set by the center rather than by the
// travel range, i.e. the firmware has cut (or would cut) them to fit.
export function servoTravelLimited(config, kind) {
  const signal = servoSignalRange(kind);
  const travel = servoTravelRange(kind);
  const minLimit = signal.min - config.mid;
  const maxLimit = signal.max - config.mid;
  return {
    min: minLimit > travel.min && config.min <= minLimit,
    max: maxLimit < travel.max && config.max >= maxLimit,
  };
}

// Same fix the firmware applies on every servo config write.
export function clampServoConfig(config, kind) {
  const signal = servoSignalRange(kind);
  config.mid = Math.min(Math.max(config.mid, signal.min), signal.max);
  config.min = Math.min(Math.max(config.min, -TRAVEL_LIMIT), 0);
  config.max = Math.min(Math.max(config.max, 0), TRAVEL_LIMIT);
  config.min = Math.max(config.min, signal.min - config.mid);
  config.max = Math.min(config.max, signal.max - config.mid);
}

// The fix API 12.11 firmware applies: the center anywhere a PWM output can
// go, min/max only to their own limits. The signal range is applied to the
// output (servoTravelMin/Max() in flight/servos.c), not to the stored values.
export function clampServoConfigUnified(config) {
  const pwm = SIGNALS.pwm.signal;
  config.mid = Math.min(Math.max(config.mid, pwm.min), pwm.max);
  config.min = Math.min(Math.max(config.min, -TRAVEL_LIMIT), 0);
  config.max = Math.min(Math.max(config.max, 0), TRAVEL_LIMIT);
}

// Servo travel helper (API 12.11). An input of 1000 (the mixer's full
// output, or an override of 1000) is 50 degrees for every servo, so the
// scale is the pulse change that turns a servo 50 degrees:
//   scale = 50 * span / travel
// where travel (degrees) is what the servo turns over its signal span:
// - "pwm": rated over 1000us (1000-2000us); a typical servo is ~100 degrees.
// - "bus": the servo spreads its travel (XACT: Max Angle) over the whole
//   11-bit channel, 880-2159us (2047 steps at 1.6 steps/us).
export const SERVO_ANGLE_AT_FULL_INPUT = 50;
const SCALE_MAX = 1000;
const TRAVEL_SPAN_US = { pwm: 1000, bus: 2047 / 1.6 };

export const SERVO_TRAVEL_PRESETS = { pwm: [100], bus: [90, 120, 180] };

// Scale for a servo of `kind` ("pwm" or "bus") with `travel` degrees,
// limited to what the firmware stores. `limited` is set when it was cut.
export function servoTravelScale(kind, travel, scaleMin = 50) {
  const span = TRAVEL_SPAN_US[kind];
  if (!span || !(travel > 0)) return null;
  const exact = Math.round((SERVO_ANGLE_AT_FULL_INPUT * span) / travel);
  const scale = Math.min(Math.max(exact, scaleMin), SCALE_MAX);
  return { scale, limited: scale !== exact };
}
