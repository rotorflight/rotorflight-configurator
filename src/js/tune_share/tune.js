import semver from "semver";

import {
  API_VERSION_12_8,
  API_VERSION_12_9,
} from "@/js/configurator.svelte.js";
import { manufacturers } from "@/js/manufacturers.js";
import { toDisplay } from "@/tabs/rates/rateTypes.js";
import { TBS_CRSF_ID } from "@/tabs/receiver/protocols.js";

/*
    The tune as tunes.rotorflight.org takes it (src/tune.rs in
    rotorflight-tunes describes the format), built from what MSP has put into
    FC. Nothing in it identifies the flight controller or its owner, apart
    from the names the pilot types in.
*/

const AXES = ["Roll", "Pitch", "Yaw"];

/** The PID profile that FC currently holds. `headspeedControl`: the governor holds an rpm. */
export function pidProfile(FC, index, headspeedControl) {
  const p = FC.PID_PROFILE;
  const profile = { index: index + 1 };
  AXES.forEach((axis, i) => {
    const [P, I, D, F, B, O] = FC.PIDS[i].map(Number);
    profile[axis.toLowerCase()] = {
      p: P,
      i: I,
      d: D,
      f: F,
      b: B,
      // Yaw has no offset gain.
      ...(axis !== "Yaw" && { o: O }),
      gyro_hz: p[`gyroCutoff${axis}`],
      d_hz: p[`dtermCutoff${axis}`],
      b_hz: p[`btermCutoff${axis}`],
    };
  });
  profile.tail = {
    stop_cw: p.yawStopGainCW,
    stop_ccw: p.yawStopGainCCW,
    cyclic_ff: p.yawFFCyclicGain,
    collective_ff: p.yawFFCollectiveGain,
  };
  if (p.hasMasterGain) {
    profile.master = { cyclic: p.cyclicMasterGain, yaw: p.yawMasterGain };
  }
  if (headspeedControl) {
    const g = FC.GOVERNOR;
    profile.governor = {
      headspeed: g.gov_headspeed,
      gain: g.gov_gain,
      p: g.gov_p_gain,
      i: g.gov_i_gain,
      d: g.gov_d_gain,
      f: g.gov_f_gain,
    };
  }
  return profile;
}

/** The rate profile that FC currently holds. */
export function rateProfile(FC, index) {
  const tuning = FC.RC_TUNING;
  const api = FC.CONFIG.apiVersion;
  const display = toDisplay(tuning.rates_type, tuning);
  const profile = { index: index + 1, rates_type: tuning.rates_type };
  if (semver.gte(api, API_VERSION_12_9)) {
    profile.cyclic_ring = tuning.cyclic_ring;
  }
  for (const axis of ["roll", "pitch", "yaw", "collective"]) {
    profile[axis] = {
      rc_rate: display[`${axis}_rc_rate`],
      rate: display[`${axis}_srate`],
      expo: display[`${axis}_rc_expo`],
      ...(semver.gte(api, API_VERSION_12_8) && {
        boost: tuning[`${axis}_setpoint_boost_gain`],
      }),
    };
  }
  return profile;
}

/** Only what the server takes in a name. */
const identifier = (value) =>
  (value ?? "").replace(/[^\w .+-]/g, "").slice(0, 40);

/** The flight controller and the firmware on it. */
function flightController({ CONFIG }) {
  const { buildRevision, manufacturerId } = CONFIG;
  const manufacturer = identifier(
    manufacturers[manufacturerId]?.name ?? manufacturerId,
  );
  return {
    // The full release name, such as 4.6.0-RC1.
    firmware: identifier(CONFIG.buildVersion || CONFIG.flightControllerVersion),
    // "norevis" when it wasn't built from a git checkout.
    ...(/^[0-9a-f]{7}$/.test(buildRevision) && { commit: buildRevision }),
    ...(manufacturer && { manufacturer }),
    board: identifier(CONFIG.boardName || CONFIG.targetName),
  };
}

/** What the FC knows about the setup; parts that aren't configured are left out. */
export function setup(FC) {
  const result = flightController(FC);

  // Cyclic servos are the first three outputs, a tail servo the fourth.
  // Servos on a bus have settings of their own, which aren't shown.
  const onBus = FC.SERIAL_CONFIG.ports?.some((port) =>
    port.functions.some((f) => f === "FBUS_OUT" || f === "SBUS_OUT"),
  );
  const servo = (config) => ({ center_us: config.mid, rate_hz: config.rate });
  if (!onBus && FC.SERVO_CONFIG.length >= 3) {
    result.servos = { cyclic: servo(FC.SERVO_CONFIG[0]) };
    const tailServo = FC.MIXER_CONFIG.tail_rotor_mode === 0;
    if (tailServo && FC.SERVO_CONFIG.length >= 4) {
      result.servos.tail = servo(FC.SERVO_CONFIG[3]);
    }
  }

  const main = [...FC.MOTOR_CONFIG.main_rotor_gear_ratio];
  const tail = [...FC.MOTOR_CONFIG.tail_rotor_gear_ratio];
  const teeth = [...main, ...tail];
  if (teeth.every((n) => n > 0) && teeth.some((n) => n !== 1)) {
    result.gearing = { main, tail };
  }

  // The link rate is only set by the pilot for custom CRSF telemetry.
  const telemetry = FC.TELEMETRY_CONFIG;
  if (
    FC.RX_CONFIG.serialrx_provider === TBS_CRSF_ID &&
    telemetry.crsf_telemetry_mode &&
    telemetry.crsf_telemetry_rate > 0 &&
    telemetry.crsf_telemetry_ratio > 0
  ) {
    result.receiver = {
      packet_rate_hz: telemetry.crsf_telemetry_rate,
      telemetry_ratio: telemetry.crsf_telemetry_ratio,
    };
  }
  return result;
}

/** Indexes of the profiles that aren't copies of an earlier one. */
export function distinctProfiles(profiles) {
  const seen = new Set();
  return profiles
    .filter((profile) => {
      const key = JSON.stringify({ ...profile, index: 0 });
      return !seen.has(key) && seen.add(key);
    })
    .map((profile) => profile.index);
}
