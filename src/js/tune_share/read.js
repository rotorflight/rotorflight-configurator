import { FC } from "@/js/fc.svelte.js";
import { MSP } from "@/js/msp.svelte.js";
import { MSPCodes } from "@/js/msp/MSPCodes.js";
import govState from "@/tabs/governor/state.svelte.js";
import { RATE_PROFILE_MASK } from "@/tabs/rates/rateTypes.js";

import { pidProfile, rateProfile, setup } from "./tune.js";

function isArmed() {
  const bit = FC.AUX_CONFIG.indexOf("ARM");
  return bit >= 0 && Boolean((FC.CONFIG.mode >>> bit) & 1);
}

/**
 * Reads every PID and rate profile from the FC. MSP only gives the active
 * profile, so this selects one after the other and goes back to where it was.
 * Nothing is saved on the FC, but it does switch profiles, so it refuses while
 * armed. Afterwards FC holds the active profiles again.
 *
 * Returns null while armed.
 */
export async function readTune() {
  await MSP.promise(MSPCodes.MSP_STATUS);
  if (isArmed()) return null;

  for (const code of [
    MSPCodes.MSP_FEATURE_CONFIG,
    MSPCodes.MSP_GOVERNOR_CONFIG,
    MSPCodes.MSP_SERIAL_CONFIG,
    MSPCodes.MSP_SERVO_CONFIGURATIONS,
    MSPCodes.MSP_MIXER_CONFIG,
    MSPCodes.MSP_MOTOR_CONFIG,
    MSPCodes.MSP_RX_CONFIG,
    MSPCodes.MSP_TELEMETRY_CONFIG,
  ]) {
    await MSP.promise(code);
  }

  const select = (value) => MSP.promise(MSPCodes.MSP_SELECT_SETTING, [value]);
  const readPids = async () => {
    await MSP.promise(MSPCodes.MSP_PID_TUNING);
    await MSP.promise(MSPCodes.MSP_PID_PROFILE);
    await MSP.promise(MSPCodes.MSP_GOVERNOR_PROFILE);
  };
  const readRates = () => MSP.promise(MSPCodes.MSP_RC_TUNING);

  const { profile, numProfiles, rateProfile: rates } = FC.CONFIG;
  const { numRateProfiles } = FC.CONFIG;
  const pidProfiles = [];
  const rateProfiles = [];
  let armed = false;

  // Armed in the meantime: leave the profiles alone.
  const stillDisarmed = async () => {
    await MSP.promise(MSPCodes.MSP_STATUS);
    armed = isArmed();
    return !armed;
  };

  try {
    for (let i = 0; i < numProfiles && (await stillDisarmed()); i++) {
      await select(i);
      await readPids();
      pidProfiles.push(pidProfile(FC, i, govState.govHeadspeed));
    }
    for (let i = 0; i < numRateProfiles && (await stillDisarmed()); i++) {
      await select(RATE_PROFILE_MASK | i);
      await readRates();
      rateProfiles.push(rateProfile(FC, i));
    }
  } finally {
    await select(profile);
    await select(RATE_PROFILE_MASK | rates);
    await MSP.promise(MSPCodes.MSP_STATUS);
    await readPids();
    await readRates();
  }
  // The mode is fresh from going back to the profile.
  if (armed || isArmed()) return null;
  return { ...setup(FC), pidProfiles, rateProfiles };
}
