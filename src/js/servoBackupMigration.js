// Restoring a CLI backup made with two servo lists on firmware with one.
//
// Before API 12.11 the firmware had PWM servos 1-8 and bus servos 9-26 (bus
// channel k was servo 8 + k), each bus channel had a source (`set
// bus_servo_source_type`: 0 mixer, 1 RX passthrough; channels 9-18 defaulted
// to RX), and `resource SERVO` went up to 26. From API 12.11 servo N is PWM
// output N and bus channel N, there is no bus source, and `resource SERVO`
// stops at 8. Mixer rules keep their meaning: bus channel N followed mixer
// output N before as well.
//
// The backup's banner names the firmware and MSP API versions. API 12.11 or
// later means one list, 12.9 or earlier two. API 12.10 does not settle it:
// builds with one list report 12.10 until the API is raised for the
// release, so for 12.10 the layout is told from the content.

// The servo settings a bus servo had by default before (pg/servos.c with
// DEFAULT_BUS_SERVO_*): mid, min, max, rneg, rpos, speed, flags. The rate is
// left out, a bus servo has none.
const OLD_BUS_DEFAULT = [1500, -500, 500, 500, 500, 0, 0];

const OLD_BUS_OFFSET = 8;
const OLD_BUS_CHANNELS = 18;
const MAX_SERVOS = 24;
const MAX_PWM_SERVOS = 8;
const MIXER_RULE_COUNT = 48;

const BUS_SOURCE_RX = 1;

// cli.c mixerInputNames[] for the RC channels, by channel (1-based)
const RC_CHANNEL_INPUTS = [
  "RR",
  "RP",
  "RY",
  "RC",
  "RT",
  "AUX1",
  "AUX2",
  "AUX3",
  ...Array.from({ length: 10 }, (_, i) => `CH${i + 9}`),
];

const SERVO_LINE = /^servo\s+(\d+)((?:\s+-?\d+){8})\s*$/i;
const RESOURCE_SERVO_LINE = /^resource\s+servo\s+(\d+)\s+(\S+)\s*$/i;
const BUS_SOURCE_LINE = /^set\s+bus_servo_source_type\s*=\s*([\d,\s]+)$/i;
const MIXER_RULE_LINE = /^mixer\s+rule\s+(\d+)\s+(\S+)\s+(\S+)\s+(\S+)/i;
const NEW_LAYOUT_SETTING = /^set\s+(sbus_out_channels|fbus_master_channels)\b/im;
const API_BANNER = /^#\s*Rotorflight\s*\/.*MSP API:\s*(\d+)\.(\d+)/m;
const VERSION_BANNER = /^#\s*Rotorflight\s*\/.*?\s(\d+)\.(\d+)\.(\d+)/m;

/**
 * Which servo layout a backup was made with: "old" (two lists), "new" (one
 * list) or "unknown" (nothing in it tells, e.g. a diff without servo or bus
 * settings, where restoring it as it is does no harm).
 */
export function backupServoLayout(text) {
  if (!text) return "unknown";
  const api = text.match(API_BANNER);
  if (api) {
    const apiVersion = Number(api[1]) * 100 + Number(api[2]);
    if (apiVersion >= 1211) return "new";
    if (apiVersion < 1210) return "old";
  }
  if (NEW_LAYOUT_SETTING.test(text)) return "new";

  const lines = text.split(/\r?\n/).map((line) => line.trim());
  if (lines.some((line) => BUS_SOURCE_LINE.test(line))) return "old";
  if (
    lines.some((line) => {
      const servo = line.match(SERVO_LINE);
      if (servo && Number(servo[1]) > MAX_SERVOS) return true;
      const resource = line.match(RESOURCE_SERVO_LINE);
      return resource && Number(resource[1]) > MAX_PWM_SERVOS;
    })
  ) {
    return "old";
  }

  const version = text.match(VERSION_BANNER);
  if (version) {
    const [major, minor] = [Number(version[1]), Number(version[2])];
    if (major < 4 || (major === 4 && minor < 7)) return "old";
  }

  return "unknown";
}

/**
 * PWM servo pins named in `text` (a backup, the output of `resource`, or
 * both one after the other: a later line for the same SERVO wins, as when
 * the backup is replayed on the target): the highest SERVO with a pin, or
 * null if no SERVO is named at all.
 */
export function servoPinCount(text) {
  const pins = new Map();
  for (const line of text.split(/\r?\n/)) {
    const match = line.trim().match(RESOURCE_SERVO_LINE);
    if (!match) continue;
    const index = Number(match[1]);
    if (index > MAX_PWM_SERVOS) continue;
    pins.set(index, match[2].toUpperCase() !== "NONE");
  }
  if (pins.size === 0) return null;
  let count = 0;
  for (const [index, pin] of pins) {
    if (pin) count = Math.max(count, index);
  }
  return count;
}

function parseServo(line) {
  const match = line.match(SERVO_LINE);
  if (!match) return null;
  return {
    index: Number(match[1]),
    values: match[2].trim().split(/\s+/).map(Number),
  };
}

function isOldBusDefault(values) {
  const [mid, min, max, rneg, rpos, , speed, flags] = values;
  return [mid, min, max, rneg, rpos, speed, flags].every(
    (value, i) => value === OLD_BUS_DEFAULT[i],
  );
}

/**
 * Rewrites an old-layout backup for firmware with the one servo list.
 *
 * - Bus servo 8 + k becomes servo k. Where servo k also has a PWM pin
 *   (k <= pwmServoCount) the PWM servo's settings stay, as the swash and
 *   tail sit on the pins; the bus channel's settings are dropped (noted).
 * - A PWM servo line past the pins is dropped where a bus servo takes its
 *   place.
 * - `set bus_servo_source_type` is removed. A bus-only channel that passed
 *   the RX through and is in use (set to RX on purpose, i.e. one of 1-8, or
 *   with servo settings of its own) gets a passthrough mixer rule, unless a
 *   rule already drives that output (noted). Channels left at the old
 *   default and unused get none: the release note covers them.
 * - `resource SERVO 9`-`26` lines are removed.
 *
 * @param {string} text - the backup.
 * @param {{pwmServoCount: number}} options - PWM servo pins on the target
 *   (servoPinCount() of the backup, or of the target's `resource` output).
 * @returns {{text: string, changed: boolean, notes: Array<{key: string, args?: object}>}}
 */
export function migrateServoBackup(text, { pwmServoCount }) {
  const pwm = Math.max(0, Math.min(pwmServoCount ?? MAX_PWM_SERVOS, MAX_PWM_SERVOS));
  const lines = text.split(/\r?\n/);
  const notes = [];

  // First pass: what the backup holds
  const busServos = new Map(); // channel -> values
  const pwmServoLines = new Set();
  const usedRules = new Set();
  const ruleOutputs = new Set();
  let sources = null;

  for (const raw of lines) {
    const line = raw.trim();
    const servo = parseServo(line);
    if (servo) {
      if (servo.index > OLD_BUS_OFFSET) {
        busServos.set(servo.index - OLD_BUS_OFFSET, servo.values);
      } else {
        pwmServoLines.add(servo.index);
      }
      continue;
    }
    const source = line.match(BUS_SOURCE_LINE);
    if (source) {
      sources = source[1].split(",").map((v) => Number(v.trim()));
      continue;
    }
    const rule = line.match(MIXER_RULE_LINE);
    if (rule && rule[2] !== "-") {
      usedRules.add(Number(rule[1]));
      const output = rule[4].match(/^S(\d+)$/i);
      if (output) ruleOutputs.add(Number(output[1]));
    }
  }

  // Bus channels without a line in a diff kept the old default source
  const sourceOf = (channel) =>
    sources?.[channel - 1] ?? (channel > 8 ? BUS_SOURCE_RX : 0);
  const explicitRx = (channel) =>
    sources !== null && channel <= 8 && sources[channel - 1] === BUS_SOURCE_RX;

  // Second pass: rewrite
  const out = [];
  const passthrough = [];
  let changed = false;

  for (const raw of lines) {
    const line = raw.trim();

    const servo = parseServo(line);
    if (servo) {
      if (servo.index > OLD_BUS_OFFSET) {
        const channel = servo.index - OLD_BUS_OFFSET;
        changed = true;
        if (channel > MAX_SERVOS) continue;
        if (channel <= pwm) {
          if (!isOldBusDefault(servo.values)) {
            notes.push({
              key: "servoMigrationBusOnPwm",
              args: { 1: channel, 2: servo.index },
            });
          }
          continue;
        }
        out.push(`servo ${channel} ${servo.values.join(" ")}`);
        continue;
      }
      if (servo.index > pwm && busServos.has(servo.index)) {
        changed = true;
        continue;
      }
      out.push(raw);
      continue;
    }

    if (BUS_SOURCE_LINE.test(line)) {
      changed = true;
      continue;
    }

    const resource = line.match(RESOURCE_SERVO_LINE);
    if (resource && Number(resource[1]) > MAX_PWM_SERVOS) {
      changed = true;
      continue;
    }

    out.push(raw);
  }

  // Passthrough rules for the bus-only channels in use on RX
  for (let channel = pwm + 1; channel <= OLD_BUS_CHANNELS; channel++) {
    if (sourceOf(channel) !== BUS_SOURCE_RX) continue;
    const values = busServos.get(channel);
    const inUse =
      explicitRx(channel) || (values !== undefined && !isOldBusDefault(values));
    if (!inUse) continue;
    if (ruleOutputs.has(channel)) {
      notes.push({ key: "servoMigrationRuleKept", args: { 1: channel } });
      continue;
    }
    passthrough.push(channel);
  }

  if (passthrough.length > 0) {
    const ruleLines = [];
    let slot = 0;
    for (const channel of passthrough) {
      while (usedRules.has(slot)) slot++;
      if (slot >= MIXER_RULE_COUNT) {
        notes.push({ key: "servoMigrationNoRuleSlot", args: { 1: channel } });
        continue;
      }
      usedRules.add(slot);
      ruleLines.push(
        `mixer rule ${slot} set ${RC_CHANNEL_INPUTS[channel - 1]} S${channel} 1000 0`,
      );
      notes.push({
        key: "servoMigrationPassthrough",
        args: { 1: channel, 2: RC_CHANNEL_INPUTS[channel - 1] },
      });
    }

    // Before the closing `save`, so they are saved with the rest
    let at = out.length;
    for (let i = out.length - 1; i >= 0; i--) {
      const line = out[i].trim().toLowerCase();
      if (line === "save") {
        at = i;
        break;
      }
    }
    out.splice(at, 0, "# servo passthrough (bus channels on RX before)", ...ruleLines);
    changed = true;
  }

  return { text: out.join("\n"), changed, notes };
}
