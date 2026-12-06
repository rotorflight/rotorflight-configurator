import { listManufacturers } from "@/tabs/esc_programming/manufacturers/index.js";

// An ESC of a "native" manufacturer is programmed over the telemetry wire. The
// firmware reads and writes its parameters only with half-duplex telemetry;
// without it the ESC runs in auto telemetry mode and nothing can be programmed
// (rotorflight-firmware sensors/esc_sensor.c: the *SensorInit functions set
// paramCommit only when bidirectional). "Bridged" ESCs (AM32, BLHeli_S,
// Bluejay, Goosky) are programmed over the signal wire and don't need it.
export function needsHalfDuplexForProgramming(protocol) {
  return listManufacturers().some(
    (m) => m.group !== "bridged" && m.escSensorProtocolIds?.includes(protocol),
  );
}

// Pin swap for the programming wiring, read from the target name: on where the
// board allows it, off on an F4 board, where it isn't possible. null when the
// target is unknown, so the caller keeps the current value rather than guess.
export function programmingPinSwap(targetName) {
  if (!targetName) return null;
  return !/F4/i.test(targetName);
}

// Half-duplex on, pin swap as above. The firmware's wiring trial starts at the
// saved wiring, so with this saved the programming-capable wiring is tried first.
export function applyProgrammingWiring(config, targetName) {
  config.half_duplex = true;
  const pinSwap = programmingPinSwap(targetName);
  if (pinSwap !== null) config.pinswap = pinSwap;
}
