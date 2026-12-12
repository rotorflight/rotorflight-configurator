import semver from "semver";

import {
  API_VERSION_12_8,
  API_VERSION_12_9,
  API_VERSION_12_10,
} from "@/js/configurator.svelte.js";
import { FC } from "@/js/fc.svelte.js";

class State {
  overrideEnabled = $state(false);

  throttleProtocols = $derived([
    "PWM",
    "ONESHOT125",
    "ONESHOT42",
    "MULTISHOT",
    undefined,
    "DSHOT150",
    "DSHOT300",
    "DSHOT600",
    "PROSHOT",
    ...(semver.gte(FC.CONFIG.apiVersion, API_VERSION_12_8) ? ["CASTLE"] : []),
    ...(semver.gte(FC.CONFIG.apiVersion, API_VERSION_12_10) ? ["SRXL2"] : []),
    "DISABLED",
  ]);

  telemetryProtocols = $derived([
    "Disabled",
    "BLHeli32",
    "Hobbywing Platinum V4 / FlyFun V5",
    "Hobbywing Platinum V5",
    "Scorpion",
    "Kontronik",
    "OMPHobby",
    "ZTW",
    "APD",
    "OpenYGE",
    "FLYROTOR",
    "Graupner",
    ...(semver.gte(FC.CONFIG.apiVersion, API_VERSION_12_8) ? ["XDFLY"] : []),
    ...(semver.gte(FC.CONFIG.apiVersion, API_VERSION_12_9)
      ? ["FrSky F.BUS"]
      : []),
    // 15 is the firmware's RECORD debug protocol, not offered here. Goosky ESCs
    // run AM32 and use BLHeli32 telemetry; the firmware treats 16 as an alias.
    // 17: Futaba ESCs through the SBM-2 module, the FC as S.BUS2 master.
    ...(semver.gte(FC.CONFIG.apiVersion, API_VERSION_12_10)
      ? ["SRXL2", undefined, "Goosky", "Futaba S.BUS2"]
      : []),
  ]);

  throttleEnabled = $derived(
    this.throttleProtocols[FC.MOTOR_CONFIG.motor_pwm_protocol] !== "DISABLED",
  );
  isDshot = $derived.by(() => {
    const protoName =
      this.throttleProtocols[FC.MOTOR_CONFIG.motor_pwm_protocol];
    return protoName.startsWith("DSHOT") || protoName === "PROSHOT";
  });
  // DShot150 ESCs don't send bidirectional DShot RPM.
  bidirCapable = $derived.by(() => {
    const protoName =
      this.throttleProtocols[FC.MOTOR_CONFIG.motor_pwm_protocol];
    return this.isDshot && protoName !== "DSHOT150";
  });
  isCastleLink = $derived(
    this.throttleProtocols[FC.MOTOR_CONFIG.motor_pwm_protocol] === "CASTLE",
  );
  isSrxl2 = $derived(
    this.throttleProtocols[FC.MOTOR_CONFIG.motor_pwm_protocol] === "SRXL2",
  );
  hasTelemPort = $derived(FC.ESC_SENSOR_CONFIG.protocol > 0);
  telemEnabled = $derived(this.hasTelemPort || this.isCastleLink);

  hasSyncedPwmToggle = $derived.by(() => {
    const protoName =
      this.throttleProtocols[FC.MOTOR_CONFIG.motor_pwm_protocol];
    return protoName.startsWith("ONESHOT") || protoName === "MULTISHOT";
  });

  /**
   * Sets the correct features and config based on the state of CastleLink
   */
  fixConfig() {
    FC.FEATURE_CONFIG.features.ESC_SENSOR = this.telemEnabled;
    if (this.isCastleLink) {
      FC.ESC_SENSOR_CONFIG.protocol = 0;
    }
  }
}

export default new State();
