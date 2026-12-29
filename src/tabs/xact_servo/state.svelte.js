import diff from "microdiff";
import semver from "semver";

import { API_VERSION_12_11 } from "@/js/configurator.svelte.js";
import { FC } from "@/js/fc.svelte.js";
import { GUI } from "@/js/gui.js";
import { i18n } from "@/js/localization.js";
import { MSP } from "@/js/msp.svelte.js";
import { MSPCodes } from "@/js/msp/MSPCodes.js";
import { bit_check } from "@/js/serial_backend.js";

import {
  FIELD_LABELS,
  SaveState,
  buildServoParamsPayload,
  parseServoList,
  parseServoParams,
  servoSetupValues,
} from "./protocol.js";

export const View = {
  IDLE: "idle",
  SCANNING: "scanning",
  LIST: "list",
  FORM: "form",
  NOT_FOUND: "not_found",
};

// Mirrors xact_servo_gui.py's scan flow: MSP_SET_XACT_SCAN restarts FBUS sensor discovery.
// Polling continues for a settle period after the discovered count last changed (rather than
// stopping at the very first servo found) so a second, slower-to-answer servo on the same bus
// still makes it into the list, while the common single-servo case doesn't wait out the full
// window once nothing new has shown up for a while.
const SCAN_TIMEOUT_MS = 8000;
const SCAN_POLL_INTERVAL_MS = 400;
const SCAN_SETTLE_MS = 1200;

// How long to wait for a selected servo's parameter read to complete before giving up. The
// firmware reads every discovered servo's parameters in the background as soon as it finds
// them, but selecting a servo still (re)starts its read to be sure of a fresh value, so this
// covers a full read cycle, not just serial latency.
const PARAMS_TIMEOUT_MS = 5000;
const PARAMS_POLL_INTERVAL_MS = 250;

// The firmware reads every discovered servo's parameters in the background, so by the time the
// list is shown most rows are usually already "ready" -- but a servo found right at the end of
// the scan window might not be yet. Keep refreshing the list for a bit so those rows fill in
// (e.g. Channel) without the user needing to rescan, stopping once everything is ready or the
// user has navigated away from the list.
const LIST_REFRESH_TIMEOUT_MS = 4000;
const LIST_REFRESH_INTERVAL_MS = 500;

// A save writes each changed field and waits for the servo's answer (up to 2 × 100 ms each),
// lets the servo settle and reads it back. 16 writes that all go unanswered take about 3.5 s.
const SAVE_VERIFY_TIMEOUT_MS = 10000;
const SAVE_POLL_INTERVAL_MS = 250;

// The firmware reports whether a save took (API 12.11 on)
function firmwareVerifiesSaves() {
  return semver.gte(FC.CONFIG.apiVersion, API_VERSION_12_11);
}

function delay(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

// Rejects when `promise` has not settled by `deadline` (MSP.promise() has
// no timeout of its own).
function beforeDeadline(promise, deadline) {
  let timer;
  const timeout = new Promise((_, reject) => {
    timer = setTimeout(
      () => reject(new Error("no answer before the deadline")),
      Math.max(0, deadline - Date.now()),
    );
  });
  return Promise.race([promise, timeout]).finally(() => clearTimeout(timer));
}

// The firmware answers with an MSP error (e.g. MSP_SET_XACT_SCAN / MSP_SET_XACT_PARAMS while
// armed). MSP.promise() still resolves in that case, so check the reply explicitly.
async function request(code, data) {
  const response = await MSP.promise(code, data);
  if (!response || response.unsupported || response.crcError) {
    throw new Error(`MSP request ${code} failed`);
  }
  return response;
}

class State {
  view = $state(View.IDLE);
  values = $state({});
  error = $state(null);
  saveFailed = $state(false);
  // Why the last save failed: { key, params } for i18n, or null
  saveError = $state(null);
  // SaveState while a save runs, else null
  saveProgress = $state(null);

  // Servos discovered by the last scan: [{ physicalId, appIdOffset, conflict, ready, channel }]
  servos = $state([]);
  selectedPhysicalId = $state(null);

  // initialValues must be reactive ($state): `changes` reads it, and a plain field
  // reassignment wouldn't invalidate the derived, leaving isDirty()/the Save toolbar stuck.
  initialValues = $state(null);

  changes = $derived.by(() => {
    if (!this.initialValues) return [];
    return diff(this.initialValues, $state.snapshot(this.values));
  });

  // The firmware refuses XACT scan/write requests and sends no XACT traffic while armed.
  armed = $derived.by(() => {
    const armIndex = FC.AUX_CONFIG?.indexOf("ARM") ?? -1;
    return armIndex >= 0 && bit_check(FC.CONFIG.mode, armIndex);
  });

  isDirty() {
    return this.view === View.FORM && this.changes.length > 0;
  }

  reset() {
    this.view = View.IDLE;
    this.values = {};
    this.initialValues = null;
    this.error = null;
    this.saveFailed = false;
    this.saveError = null;
    this.saveProgress = null;
    this.servos = [];
    this.selectedPhysicalId = null;
  }

  async fetchServoList() {
    const response = await request(MSPCodes.MSP_XACT_SERVO_LIST);
    return parseServoList(response.data);
  }

  async fetchParams(physicalId) {
    const response = await request(MSPCodes.MSP_XACT_PARAMS, [physicalId]);
    return parseServoParams(response.data, firmwareVerifiesSaves());
  }

  // The servo's settings without the save state the firmware reports with them
  static settingsOf(params) {
    const { saveState: _state, saveFailedField: _field, ...settings } = params;
    return settings;
  }

  applyFoundParams(physicalId, params) {
    this.selectedPhysicalId = physicalId;
    this.values = State.settingsOf(params);
    this.initialValues = $state.snapshot(this.values);
    this.view = View.FORM;
  }

  // Fill in the bus address and channel for "servo n"; saved with the next Save
  applyServoSetup(servoNumber) {
    this.values = servoSetupValues(this.values, servoNumber);
  }

  async scan() {
    if (this.armed) return;

    this.view = View.SCANNING;
    this.error = null;
    this.saveFailed = false;
    this.saveError = null;
    this.servos = [];

    try {
      await request(MSPCodes.MSP_SET_XACT_SCAN);

      const deadline = Date.now() + SCAN_TIMEOUT_MS;
      let lastCount = 0;
      let stableSince = Date.now();

      while (Date.now() < deadline) {
        await delay(SCAN_POLL_INTERVAL_MS);
        this.servos = await this.fetchServoList();

        if (this.servos.length !== lastCount) {
          lastCount = this.servos.length;
          stableSince = Date.now();
        } else if (lastCount > 0 && Date.now() - stableSince > SCAN_SETTLE_MS) {
          break;
        }
      }

      if (this.servos.length === 0) {
        this.view = View.NOT_FOUND;
      } else if (this.servos.length === 1) {
        await this.selectServo(this.servos[0].physicalId);
      } else {
        this.view = View.LIST;
        this.refreshListInBackground();
      }
    } catch (err) {
      this.error = err?.message ?? String(err);
      this.view = View.NOT_FOUND;
    }
  }

  async rescan() {
    return this.scan();
  }

  // Keep polling the servo list for a while so rows fill in (e.g. Channel) as the firmware's
  // background read reaches each one, without a full rescan. Stops on its own once every
  // servo is ready, once LIST_REFRESH_TIMEOUT_MS has passed, or once the user has navigated
  // away from the list (selected a servo, rescanned, etc.).
  async refreshListInBackground() {
    const deadline = Date.now() + LIST_REFRESH_TIMEOUT_MS;

    try {
      while (
        this.view === View.LIST &&
        this.servos.some((servo) => !servo.ready) &&
        Date.now() < deadline
      ) {
        await delay(LIST_REFRESH_INTERVAL_MS);
        if (this.view !== View.LIST) return;
        this.servos = await this.fetchServoList();
      }
    } catch (err) {
      console.warn("XACT servo list refresh failed", err);
    }
  }

  // Fetch (waiting for) one discovered servo's full parameters, then show its form. Safe to
  // call directly from the servo list, or from scan() when exactly one servo was found.
  async selectServo(physicalId) {
    this.view = View.SCANNING;
    this.error = null;
    this.saveFailed = false;
    this.saveError = null;

    try {
      const deadline = Date.now() + PARAMS_TIMEOUT_MS;
      let params = await this.fetchParams(physicalId);
      while (!params.ready && Date.now() < deadline) {
        await delay(PARAMS_POLL_INTERVAL_MS);
        params = await this.fetchParams(physicalId);
      }

      if (params.ready) {
        this.applyFoundParams(physicalId, params);
      } else {
        this.view = this.servos.length > 1 ? View.LIST : View.NOT_FOUND;
      }
    } catch (err) {
      this.error = err?.message ?? String(err);
      this.view = this.servos.length > 1 ? View.LIST : View.NOT_FOUND;
    }
  }

  // Return to the servo list without a full rescan (only relevant when more than one servo
  // was discovered). The toolbar only allows this while not dirty, so edits aren't silently
  // discarded. Always re-fetches once so a just-saved change (e.g. a new Channel) shows up
  // immediately -- refreshListInBackground() alone wouldn't do it, since it only keeps
  // polling while some row isn't ready yet, which won't be true once everything's already
  // been read.
  async backToList() {
    this.values = {};
    this.initialValues = null;
    this.selectedPhysicalId = null;
    this.saveFailed = false;
    this.saveError = null;
    this.view = View.LIST;
    try {
      this.servos = await this.fetchServoList();
    } catch (err) {
      this.error = err?.message ?? String(err);
    }
    this.refreshListInBackground();
  }

  fail(key, params) {
    this.saveFailed = true;
    this.saveError = key ? { key, params } : null;
    GUI.log(i18n.getMessage("xactServoSaveFailed"));
  }

  // Why the firmware would refuse this save, as an i18n key, or null. The firmware checks the
  // same, but answers only with an MSP error.
  saveBlockedReason() {
    if (this.values.duplicateAppId) {
      return "xactServoSaveDuplicateAppId";
    }
    const taken = this.servos.some(
      (s) =>
        s.physicalId !== this.selectedPhysicalId &&
        s.physicalId === this.values.physicalId,
    );
    return taken ? "xactServoSavePhysicalIdTaken" : null;
  }

  // Poll the servo until the firmware has read it back after the save
  async waitForVerify(physicalId) {
    const deadline = Date.now() + SAVE_VERIFY_TIMEOUT_MS;
    let params = await beforeDeadline(this.fetchParams(physicalId), deadline);
    while (
      (params.saveState === SaveState.WRITING ||
        params.saveState === SaveState.VERIFYING) &&
      Date.now() < deadline
    ) {
      this.saveProgress = params.saveState;
      await delay(SAVE_POLL_INTERVAL_MS);
      params = await beforeDeadline(this.fetchParams(physicalId), deadline);
    }
    return params;
  }

  // Never rejects: failures are reported via saveFailed/saveError and the log, so the tab-exit
  // save path (which chains .finally()) and the toolbar button both behave.
  async onSave() {
    this.saveFailed = false;
    this.saveError = null;

    if (this.armed) {
      this.fail("xactServoArmedWarning");
      return;
    }

    const blocked = this.saveBlockedReason();
    if (blocked) {
      this.fail(blocked);
      return;
    }

    const wanted = $state.snapshot(this.values);
    this.saveProgress = SaveState.WRITING;

    try {
      const payload = buildServoParamsPayload(this.selectedPhysicalId, wanted);
      await request(MSPCodes.MSP_SET_XACT_PARAMS, Array.from(payload));
    } catch (err) {
      // Refused: the servo keeps its settings and the form stays on it
      console.warn("XACT servo save failed", err);
      this.saveProgress = null;
      this.fail(null);
      return;
    }

    // The firmware tracks a renamed servo under its new Physical ID from now on
    this.selectedPhysicalId = wanted.physicalId;

    try {
      if (firmwareVerifiesSaves()) {
        let params;
        try {
          params = await this.waitForVerify(this.selectedPhysicalId);
        } catch (err) {
          // No answer in time: reported as a failed save, Save stays offered
          console.warn("XACT servo save check failed", err);
          this.fail("xactServoSaveTimeout");
          // The FC stopped answering: no list refresh, which could wait for
          // good (finally still ends the save)
          return;
        }
        this.reportVerify(params, wanted);
      } else {
        // Older firmware does not read the servo back: show its cache
        this.values = State.settingsOf(
          await this.fetchParams(this.selectedPhysicalId),
        );
        this.initialValues = $state.snapshot(this.values);
        GUI.log(i18n.getMessage("xactServoSaved"));
      }

      // The list drives the form's Physical ID/App ID collision checks
      this.servos = await this.fetchServoList();
    } catch (err) {
      console.warn("XACT servo read-back after save failed", err);
      this.error = err?.message ?? String(err);
    } finally {
      this.saveProgress = null;
    }
  }

  reportVerify(params, wanted) {
    const settings = State.settingsOf(params);

    if (params.saveState === SaveState.OK) {
      this.values = settings;
      this.initialValues = $state.snapshot(this.values);
      GUI.log(i18n.getMessage("xactServoSaved"));
      return;
    }

    if (params.saveState === SaveState.FAILED && params.ready) {
      // What the servo has is the baseline; the form keeps what was asked for, so Save
      // tries again
      this.initialValues = settings;
      this.values = { ...settings, ...wanted };
      const label = FIELD_LABELS[params.saveFailedField];
      this.fail("xactServoSaveNotTaken", {
        field: label
          ? i18n.getMessage(label)
          : `0x${params.saveFailedField.toString(16)}`,
      });
      return;
    }

    // Failed with the read-back incomplete (saveFailedField is SAVE_NO_ANSWER)
    if (params.saveState === SaveState.FAILED) {
      this.fail("xactServoSaveNoAnswer");
      return;
    }

    this.fail("xactServoSaveTimeout");
  }

  onRevert() {
    this.saveFailed = false;
    this.saveError = null;
    this.values = { ...this.initialValues };
  }
}

export default new State();
