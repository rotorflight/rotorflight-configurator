// Shared helpers for running a CLI-based configuration backup (`dump all` /
// `diff all`) and, symmetrically, replaying a previously captured backup back
// into the CLI to restore it. Used by the CLI tab's "Backup" button (where a
// CliEngine + window is already wired up and the serial port is already
// connected) and by the Firmware Flasher's "Backup before flashing" option
// (where neither is true, so this also has to open/close the serial
// connection itself).
import CliEngine from "@/js/cli_engine.js";
import { CONFIGURATOR } from "@/js/configurator.svelte.js";
import { writeTextFile } from "@/js/filesystem.js";
import { generateFilename } from "@/js/main.js";
import { serial } from "@/js/serial.js";
import {
  backupServoLayout,
  migrateServoBackup,
  servoPinCount,
} from "@/js/servoBackupMigration.js";

export const BACKUP_TYPES = {
  DIFF: "diff",
  DUMP: "dump",
};

const BACKUP_COMMANDS = {
  [BACKUP_TYPES.DIFF]: "diff all",
  [BACKUP_TYPES.DUMP]: "dump all",
};

// What a board with no published target (a DIY build, say) needs carried
// across a flash in place of one: its pins, timers, DMA and other hardware
// settings. `bare` diffs against the plain MCU build's defaults rather than
// whatever custom defaults the board was last flashed with -- otherwise a
// board that already carries its config as custom defaults would diff as
// empty. It also skips the `batch start`/`batch end` wrapper, so the output
// reads like a rotorflight-targets .config. A diff rather than a dump, since
// it has to fit the custom defaults area (6K on F405/F411/F722).
const HARDWARE_CONFIG_COMMAND = "diff hardware bare";

// Both `dump all` and `diff all` open with cli.c's printVersion() banner --
// "# Rotorflight / <target> (...) <version> ...". A board running Betaflight
// or anything else prints its own firmware name there instead, which is what
// this checks for: the settings a `dump`/`diff` captures aren't guaranteed to
// mean the same thing (or even parse) once replayed into Rotorflight's CLI
// after the flash, so a backup that doesn't match shouldn't be trusted for an
// automatic restore -- see its one caller in FirmwareFlasher.svelte.
const ROTORFLIGHT_VERSION_BANNER = /^#\s*Rotorflight\s*\//m;

export function isRotorflightBackup(text) {
  return !!text && ROTORFLIGHT_VERSION_BANNER.test(text);
}

const CLI_ENTER_TIMEOUT_MS = 8000;
const CLI_IDLE_MS = 750;
// A backup is read when the FC answers (the first byte within FIRST_BYTE_MS) and stays quiet
// for CLI_IDLE_MS; the whole read is capped at BACKUP_MAX_WAIT_MS (#331).
const FIRST_BYTE_MS = 10000;
const BACKUP_MAX_WAIT_MS = 120000;
// Reasons a backup read is rejected (on the rejected Error's `code`), so the caller can say why.
export const BACKUP_NO_ANSWER = "no-answer";
export const BACKUP_STOPPED = "stopped";
const CAPTURE_WAIT_OPTIONS = { requireOutput: true, maxWaitMs: BACKUP_MAX_WAIT_MS };
// A freshly-flashed FC has a lot to bring up on boot (mixer, gyro RPM notch
// filters, etc.), and how long that takes varies with the board and firmware. These used to allow ~28s of total
// retry budget (3 attempts, 2s apart), which was routinely not enough --
// the FC just wasn't back on the bus yet, so every attempt failed and the
// wizard fell back to "Skip", pushing the user to a manual CLI restore
// instead. Retrying more, and for longer between attempts, costs nothing
// when the FC comes back quickly and saves the manual fallback when it
// doesn't.
const CLI_RECONNECT_ATTEMPTS = 8;
const CLI_RECONNECT_DELAY_MS = 3000;

// See replayBackup() below for what this is working around.
const SAVE_RETRY_ATTEMPTS = 2;

// This firmware's CLI has no "just switch back to MSP" exit -- both `exit`
// and `save` always end in a real cliReboot() (see cliExit()/cliSave() in
// cli.c). Whatever comes next on this port (the Firmware Flasher's own MSP
// reconnect, for one) needs the flight controller to have actually finished
// rebooting -- sensors reinitialised, USB/UART back up -- or it'll find
// nothing answering and time out. This is a blind wait (there's no reliable
// "boot finished" signal to listen for), sized generously for that.
const CLI_REBOOT_WAIT_MS = 3000;

// How long a short query (the layout probe, the default pins) may take.
const QUERY_MAX_WAIT_MS = 15000;

// CliEngine writes its output straight into jQuery GUI elements. When there's
// no visible CLI tab/dialog to give it (e.g. running from the Firmware
// Flasher), hand it detached ones so it can still run.
function headlessCliEngine() {
  const cliEngine = new CliEngine();
  cliEngine.setUi($("<div>"), $("<div>"), $("<textarea>"));
  return cliEngine;
}

function waitForCliValid(timeoutMs) {
  return new Promise((resolve) => {
    if (CONFIGURATOR.cliEngineValid) {
      resolve(true);
      return;
    }
    const timeout = setTimeout(() => {
      clearInterval(poll);
      resolve(false);
    }, timeoutMs);
    const poll = setInterval(() => {
      if (CONFIGURATOR.cliEngineValid) {
        clearInterval(poll);
        clearTimeout(timeout);
        resolve(true);
      }
    }, 200);
  });
}

// Resolves once no CLI response has arrived for `idleMs` -- used to detect
// that a `dump all`/`diff all` has finished printing.
// Resolves once the output has been quiet for idleMs. With requireOutput, it also waits for the
// first byte and rejects when none comes within FIRST_BYTE_MS, or when the whole wait passes
// maxWaitMs: a dump read before the FC answered came back empty, and the file saved as 0 KB (#331).
function waitForIdle(
  cliEngine,
  idleMs,
  { requireOutput = false, maxWaitMs = 0, onLine = undefined } = {},
) {
  return new Promise((resolve, reject) => {
    const start = performance.now();
    let lastReceived = start;
    let received = false;
    cliEngine.subscribeResponseCallback((line) => {
      lastReceived = performance.now();
      received = true;
      if (line !== undefined) onLine?.(line);
    });
    const finish = () => {
      clearInterval(check);
      cliEngine.unsubscribeResponseCallback();
    };
    const check = setInterval(() => {
      const now = performance.now();
      if (requireOutput && !received && now - start > FIRST_BYTE_MS) {
        finish();
        reject(Object.assign(new Error("the flight controller did not answer"), { code: BACKUP_NO_ANSWER }));
      } else if (maxWaitMs && now - start > maxWaitMs) {
        finish();
        reject(Object.assign(new Error("the output did not end within the maximum wait"), { code: BACKUP_STOPPED }));
      } else if ((!requireOutput || received) && now - lastReceived > idleMs) {
        finish();
        resolve();
      }
    }, 200);
  });
}

function openSerial(port, baud) {
  return new Promise((resolve) => {
    serial.connect(port, { bitrate: baud }, (openInfo) => resolve(!!openInfo));
  });
}

function closeSerial() {
  return new Promise((resolve) => {
    if (serial.connected || serial.connectionId) {
      serial.disconnect(() => resolve());
    } else {
      resolve();
    }
  });
}

/**
 * Sends a `dump all`/`diff all` on an already-connected, already-in-CLI-mode
 * `cliEngine` and resolves with the captured output once it settles.
 *
 * Rejects (with `code` BACKUP_NO_ANSWER or BACKUP_STOPPED) when the FC does not answer
 * in time, so the caller never saves an empty or cut-off backup (#331).
 */
export async function runBackupCommand(cliEngine, backupType) {
  return runCliCommand(cliEngine, BACKUP_COMMANDS[backupType], CAPTURE_WAIT_OPTIONS);
}

async function runCliCommand(cliEngine, command, waitOptions) {
  cliEngine.sendLine(command);
  await waitForIdle(cliEngine, CLI_IDLE_MS, waitOptions);
  return cliEngine.outputHistory;
}

// Sends one command and returns the lines the FC printed for it, taken as
// they arrive (not from outputHistory, which a clear empties), or null if
// the FC did not answer in time.
async function cliCommandLines(cliEngine, command) {
  const lines = [];
  cliEngine.sendLine(command);
  try {
    await waitForIdle(cliEngine, CLI_IDLE_MS, {
      requireOutput: true,
      maxWaitMs: QUERY_MAX_WAIT_MS,
      onLine: (line) => lines.push(line),
    });
  } catch (err) {
    console.log(`No answer to "${command}"`, err);
    return null;
  }
  return lines;
}

/**
 * The servo layout of the connected FC, from its answer to
 * `get bus_servo_source_type`: "old" if it has the setting (two servo
 * lists), "new" if it calls the name invalid, null if neither came back.
 */
async function targetServoLayout(cliEngine) {
  const lines = await cliCommandLines(cliEngine, "get bus_servo_source_type");
  if (!lines) return null;
  if (lines.some((line) => /^bus_servo_source_type\s*=/i.test(line.trim()))) return "old";
  if (lines.some((line) => /^###ERROR.*INVALID NAME/i.test(line.trim()))) return "new";
  return null;
}

/**
 * The target's own `resource SERVO` pins, as `defaults nosave` at the start
 * of a replay leaves them, from `dump hardware defaults`: a changed pin is
 * printed with its default as a `#resource` comment, an unchanged one as it
 * is. Returned as `resource` lines, or null if the FC did not answer.
 */
// Whether a replay of `text` starts from the target's defaults.
function resetsToDefaults(text) {
  return /^\s*defaults\s+nosave\b/im.test(text);
}

// The target's `resource SERVO` pins as it runs now, from `resource`, or
// null if the FC did not answer.
async function targetLiveServoPins(cliEngine) {
  const lines = await cliCommandLines(cliEngine, "resource");
  if (!lines) return null;
  return lines.filter((line) => /^\s*resource\s+servo\s/i.test(line)).join("\n");
}

async function targetDefaultServoPins(cliEngine) {
  const lines = await cliCommandLines(cliEngine, "dump hardware defaults");
  if (!lines) return null;
  const pins = new Map();
  const defaults = new Map();
  for (const raw of lines) {
    const line = raw.trim();
    const match = line.match(/^(#?)\s*resource\s+servo\s+(\d+)\s+(\S+)$/i);
    if (!match) continue;
    (match[1] ? defaults : pins).set(match[2], match[3]);
  }
  for (const [index, pin] of defaults) pins.set(index, pin);
  return [...pins].map(([index, pin]) => `resource SERVO ${index} ${pin}`).join("\n");
}

/**
 * Adapts a backup to the servo layout of the FC it is restored on, on an
 * already-connected, already-in-CLI-mode `cliEngine`. A backup made with two
 * servo lists (before API 12.11) is rewritten for firmware with one (see
 * servoBackupMigration.js); anything else is returned as it is.
 *
 * The target is told by asking it for `bus_servo_source_type`, which only
 * firmware with two servo lists has; without a clear answer the backup is
 * left as it is (with a note). Its PWM servo pins are its default ones when
 * the replay starts with `defaults nosave` (a full backup), otherwise the
 * ones it runs now, with the backup's own SERVO pins over them, as the
 * replay will set them.
 *
 * @returns {Promise<{text: string, notes: Array<{key: string, args?: object}>}>}
 */
export async function adaptBackupForTarget(cliEngine, text) {
  if (backupServoLayout(text) !== "old") {
    return { text, notes: [] };
  }

  const layout = await targetServoLayout(cliEngine);
  if (layout === "old") {
    return { text, notes: [] };
  }
  // A full backup is replayed over the target's defaults; a snippet without
  // `defaults nosave` over what the target runs now.
  let targetPins = null;
  if (layout === "new") {
    targetPins = resetsToDefaults(text)
      ? await targetDefaultServoPins(cliEngine)
      : await targetLiveServoPins(cliEngine);
  }
  if (targetPins === null) {
    // No clear answer: restore the backup as it is rather than guess.
    return { text, notes: [{ key: "servoMigrationSkipped" }] };
  }

  const pwmServoCount = servoPinCount(`${targetPins}\n${text}`) ?? 0;
  const migrated = migrateServoBackup(text, { pwmServoCount });
  if (!migrated.changed) {
    return { text, notes: [] };
  }
  return {
    text: migrated.text,
    notes: [
      { key: "servoMigrationApplied", args: { 1: pwmServoCount } },
      ...migrated.notes,
    ],
  };
}

// True if `text`'s last command is a bare `save` -- i.e. it looks like a full
// `dump all`/`diff all` backup capture rather than some other snippet (a
// handful of `set`s, say) that was never meant to save/reboot anything.
// Gates replayBackup()'s save-retry below: resending `save` after a snippet
// that doesn't end with one would just be sending a command that was never
// part of what was loaded.
//
// Blank and `#` lines are skipped -- the CLI treats `#` lines as comments,
// and a capture straight off the FC (backupOverSerial()/runBackupCommand())
// always ends with the CLI's own "# " prompt after the `save`. Checking only
// the last non-blank line saw that prompt, never matched, and silently
// skipped the save-retry for every restore.
function endsWithSave(text) {
  const lines = text.split("\n").map((line) => line.trim());
  for (let i = lines.length - 1; i >= 0; i--) {
    if (lines[i].length === 0 || lines[i].startsWith("#")) continue;
    return lines[i].toLowerCase() === "save";
  }
  return false;
}

/**
 * Executes `commandsText` on an already-connected, already-in-CLI-mode
 * `cliEngine`, same as `cliEngine.executeCommands()` -- except that when
 * the text looks like a full backup capture (see endsWithSave() above), it
 * also makes sure the trailing `save` actually takes.
 *
 * This firmware's cliSave() refuses to actually persist/reboot if any CLI
 * error was recorded earlier in the session -- and `defaults nosave`, which
 * every replayed backup starts with, reliably raises a spurious one of its
 * own (`###ERROR IN map: PARSING FAILED###`, an artifact of the FC's own
 * internal reset -- see cli_engine.js's #defaultsDelayMs comment). So the
 * `save` a backup ends with routinely gets rejected ("...PLEASE FIX ERRORS
 * THEN 'SAVE'###") instead of acted on, leaving the FC sitting in CLI mode
 * -- never rebooting. Resending a bare `save` is what clears it in
 * practice, so this keeps resending (up to SAVE_RETRY_ATTEMPTS extra times)
 * until the FC actually reboots -- readSerial() sees "Rebooting" and flips
 * cliEngineValid off.
 *
 * Resolves true if nothing needed confirming, or a reboot was observed;
 * false if the text looked like a backup but the FC never rebooted after
 * all the retries.
 */
export async function replayBackup(cliEngine, commandsText) {
  await cliEngine.executeCommands(commandsText);

  if (!endsWithSave(commandsText)) {
    return true;
  }

  let rebooted = false;
  for (let attempt = 0; attempt <= SAVE_RETRY_ATTEMPTS; attempt++) {
    await waitForIdle(cliEngine, CLI_IDLE_MS);
    rebooted = !CONFIGURATOR.cliEngineValid;
    if (rebooted || attempt === SAVE_RETRY_ATTEMPTS) break;

    console.log(
      `Restore: FC did not reboot after 'save' -- resending (attempt ${attempt + 1}/${SAVE_RETRY_ATTEMPTS})`,
    );
    cliEngine.sendLine("save");
  }

  return rebooted;
}

/**
 * Connects to `port`, enters CLI mode, runs a `dump all`/`diff all` backup
 * and disconnects again -- headless, no CLI tab/dialog needs to be mounted.
 * Resolves with the captured CLI text, or null if it couldn't connect/enter
 * CLI mode. `onStatus`, if given, is called with "connecting" then "running"
 * as the backup progresses -- for a caller (e.g. a wizard dialog) that wants
 * to show live status.
 */
export async function backupOverSerial(port, baud, backupType, onStatus) {
  return captureOverSerial(port, baud, BACKUP_COMMANDS[backupType], onStatus);
}

/**
 * Same as backupOverSerial(), but captures the board's hardware config (see
 * HARDWARE_CONFIG_COMMAND above) instead of a full backup -- for flashing a
 * board that has no published target.
 */
export async function readHardwareConfigOverSerial(port, baud, onStatus) {
  return captureOverSerial(port, baud, HARDWARE_CONFIG_COMMAND, onStatus);
}

async function captureOverSerial(port, baud, command, onStatus) {
  CONFIGURATOR.cliEngineValid = false;
  onStatus?.("connecting");

  const opened = await openSerial(port, baud);
  if (!opened) return null;

  const cliEngine = headlessCliEngine();
  const onReceive = (info) => cliEngine.readSerial(info);
  serial.onReceive.addListener(onReceive);
  CONFIGURATOR.cliTab = "firmware_flasher";
  cliEngine.enterCliMode();

  const valid = await waitForCliValid(CLI_ENTER_TIMEOUT_MS);
  if (!valid) {
    serial.onReceive.removeListener(onReceive);
    await closeSerial();
    return null;
  }

  onStatus?.("running");
  // Same wait as the CLI tab's backup: an FC that does not answer must not hand back an
  // empty capture (#331). A failed read resolves null, which the callers already treat as failed.
  let text = null;
  try {
    text = await runCliCommand(cliEngine, command, CAPTURE_WAIT_OPTIONS);
  } catch (err) {
    console.log("Capture not read", err);
  }

  // Leaving CLI mode (however we do it) reboots the flight controller -- see
  // CLI_REBOOT_WAIT_MS above -- so disconnect first and then wait, rather
  // than holding this connection open across a reset we can't observe.
  await new Promise((resolve) => cliEngine.close(resolve));
  serial.onReceive.removeListener(onReceive);
  await closeSerial();
  await new Promise((resolve) => setTimeout(resolve, CLI_REBOOT_WAIT_MS));

  return text;
}

/**
 * Reconnects to `port` (retrying a few times while a freshly-flashed board
 * boots) and replays a previously-captured `dump all`/`diff all` backup via
 * replayBackup() above -- see there for why its trailing `save` can need
 * resending. Resolves true only once a reboot was actually observed; false
 * if the replay couldn't be sent at all, or the FC never rebooted after it.
 * `onStatus`, if given, is called with "connecting" then "running".
 * `onNotes`, if given, gets what adapting the backup to the target's servo
 * layout changed (see adaptBackupForTarget()).
 */
export async function restoreOverSerial(port, baud, backupText, onStatus, onNotes) {
  let valid = false;
  let cliEngine;
  let onReceive;

  onStatus?.("connecting");

  for (let attempt = 0; attempt < CLI_RECONNECT_ATTEMPTS && !valid; attempt++) {
    if (attempt > 0) {
      await new Promise((resolve) =>
        setTimeout(resolve, CLI_RECONNECT_DELAY_MS),
      );
    }

    CONFIGURATOR.cliEngineValid = false;

    const opened = await openSerial(port, baud);
    if (!opened) {
      console.log(
        `Restore: reconnect attempt ${attempt + 1}/${CLI_RECONNECT_ATTEMPTS} -- port not open yet, retrying`,
      );
      continue;
    }

    cliEngine = headlessCliEngine();
    onReceive = (info) => cliEngine.readSerial(info);
    serial.onReceive.addListener(onReceive);
    CONFIGURATOR.cliTab = "firmware_flasher";
    cliEngine.enterCliMode();

    valid = await waitForCliValid(CLI_ENTER_TIMEOUT_MS);
    if (!valid) {
      console.log(
        `Restore: reconnect attempt ${attempt + 1}/${CLI_RECONNECT_ATTEMPTS} -- port opened but FC never entered CLI mode, retrying`,
      );
      serial.onReceive.removeListener(onReceive);
      await closeSerial();
    }
  }

  if (!valid) return false;

  onStatus?.("running");
  const adapted = await adaptBackupForTarget(cliEngine, backupText);
  if (adapted.notes.length > 0) onNotes?.(adapted.notes);
  const rebooted = await replayBackup(cliEngine, adapted.text);

  if (!rebooted) {
    console.log(
      "Restore: FC never rebooted after replaying the backup -- treating restore as failed",
    );
    serial.onReceive.removeListener(onReceive);
    await closeSerial();
    return false;
  }

  // the FC is rebooting (or about to) -- like `exit`, that's not instant, so
  // give it the same window CLI_REBOOT_WAIT_MS elsewhere allows for it to
  // actually finish before we disconnect.
  await new Promise((resolve) => setTimeout(resolve, CLI_REBOOT_WAIT_MS));

  serial.onReceive.removeListener(onReceive);
  await closeSerial();

  return true;
}

// Best-effort save -- failure (including the user cancelling the file
// picker) is left for the caller to decide whether it matters.
export async function saveBackupToFile(text, prefix) {
  return writeTextFile(text, {
    suggestedName: generateFilename(prefix, "txt"),
    description: "TXT files",
  });
}
