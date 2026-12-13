import { describe, expect, it } from "vitest";

import {
  backupServoLayout,
  migrateServoBackup,
  servoPinCount,
} from "./servoBackupMigration.js";

const OLD_BANNER =
  "# Rotorflight / STM32F7X2 (S7X2) 4.6.0 Jun 12 2025 / 12:00:00 (abcdef) MSP API: 12.9";
const DEV_BANNER =
  "# Rotorflight / STM32F7X2 (S7X2) 4.7.0 Dec 12 2026 / 12:00:00 (abcdef) MSP API: 12.10";

function lines(text) {
  return text.split("\n");
}

describe("telling the servo layout of a backup", () => {
  it("knows a 4.6 backup", () => {
    expect(backupServoLayout(`${OLD_BANNER}\nset gyro_lpf1_type = PT1`)).toBe(
      "old",
    );
  });

  it("knows a 4.7 build with two lists by its bus source setting", () => {
    expect(
      backupServoLayout(`${DEV_BANNER}\nset bus_servo_source_type = 0,1`),
    ).toBe("old");
    expect(backupServoLayout(`${DEV_BANNER}\nservo 26 1500 -500 500 500 500 333 0 0`)).toBe("old");
    expect(backupServoLayout(`${DEV_BANNER}\nresource SERVO 12 NONE`)).toBe(
      "old",
    );
  });

  it("knows a backup with one list by its channel settings", () => {
    expect(
      backupServoLayout(
        `${DEV_BANNER}\nset sbus_out_channels = 16\nset bus_servo_source_type = 0`,
      ),
    ).toBe("new");
  });

  it("goes by the MSP API version in the banner where it settles it", () => {
    const newBanner = DEV_BANNER.replace("MSP API: 12.10", "MSP API: 12.11");
    expect(backupServoLayout(`${newBanner}\nset gyro_lpf1_type = PT1`)).toBe("new");
    expect(backupServoLayout(`${newBanner}\nresource SERVO 12 NONE`)).toBe("new");
    const banner129 = DEV_BANNER.replace("MSP API: 12.10", "MSP API: 12.9");
    expect(backupServoLayout(`${banner129}\nset gyro_lpf1_type = PT1`)).toBe("old");
    expect(backupServoLayout(`${DEV_BANNER}\nset gyro_lpf1_type = PT1`)).toBe("unknown");
  });

  it("does not guess when nothing tells", () => {
    expect(backupServoLayout(`${DEV_BANNER}\nservo 3 1500 -700 700 500 500 333 0 0`)).toBe("unknown");
    expect(backupServoLayout("")).toBe("unknown");
  });
});

describe("PWM servo pins", () => {
  it("counts up to the last SERVO with a pin", () => {
    const text = [
      "resource SERVO 1 B06",
      "resource SERVO 2 B07",
      "resource SERVO 3 B08",
      "resource SERVO 4 NONE",
      "resource SERVO 5 C08",
      "resource SERVO 6 NONE",
      "resource SERVO 9 NONE",
    ].join("\n");
    // the tail pin moved to the motor leaves a gap
    expect(servoPinCount(text)).toBe(5);
  });

  it("takes the backup's pins over the target's", () => {
    const target = "resource SERVO 4 B09\nresource SERVO 5 NONE";
    const backup = "resource SERVO 4 NONE\nresource SERVO 5 C08";
    expect(servoPinCount(`${target}\n${backup}`)).toBe(5);
    expect(servoPinCount(`${backup}\n${target}`)).toBe(4);
  });

  it("has no count without SERVO lines", () => {
    expect(servoPinCount("resource MOTOR 1 A08")).toBe(null);
  });
});

describe("migrating an old backup", () => {
  it("moves bus servos to their channel number past the PWM pins", () => {
    const { text, changed } = migrateServoBackup(
      [
        OLD_BANNER,
        "servo 1 1520 -700 700 500 500 333 0 0",
        "servo 4 1500 -600 600 400 400 333 0 1",
        "servo 13 1450 -400 400 450 450 0 0 0",
        "save",
      ].join("\n"),
      { pwmServoCount: 4 },
    );

    expect(changed).toBe(true);
    const out = lines(text);
    expect(out).toContain("servo 1 1520 -700 700 500 500 333 0 0");
    expect(out).toContain("servo 4 1500 -600 600 400 400 333 0 1");
    // bus channel 5 (old servo 13) is servo 5 now
    expect(out).toContain("servo 5 1450 -400 400 450 450 0 0 0");
    expect(out.some((line) => line.startsWith("servo 13 "))).toBe(false);
  });

  it("keeps the PWM servo where a bus channel shares its number", () => {
    const { text, notes } = migrateServoBackup(
      [
        "servo 2 1510 -700 700 500 500 333 0 0",
        // bus channel 2, changed: dropped and noted
        "servo 10 1600 -400 400 450 450 0 0 0",
        // bus channel 3 at the old defaults: dropped silently
        "servo 11 1500 -500 500 500 500 333 0 0",
      ].join("\n"),
      { pwmServoCount: 4 },
    );

    const out = lines(text);
    expect(out).toEqual(["servo 2 1510 -700 700 500 500 333 0 0"]);
    expect(notes).toEqual([
      { key: "servoMigrationBusOnPwm", args: { 1: 2, 2: 10 } },
    ]);
  });

  it("drops an unused PWM servo line a bus servo replaces", () => {
    const { text } = migrateServoBackup(
      [
        "servo 6 1500 -700 700 500 500 333 0 0",
        "servo 14 1400 -300 300 450 450 0 0 0",
      ].join("\n"),
      { pwmServoCount: 4 },
    );
    expect(lines(text)).toEqual(["servo 6 1400 -300 300 450 450 0 0 0"]);
  });

  it("turns used RX channels into passthrough rules", () => {
    const { text, notes } = migrateServoBackup(
      [
        // channel 6 set to RX on purpose, 9-18 at the default
        "set bus_servo_source_type = 0,0,0,0,0,1,0,0,1,1,1,1,1,1,1,1,1,1",
        "mixer rule 0 set SR S5 1000 0",
        // bus channel 10 has settings of its own: in use
        "servo 18 1500 -450 450 500 500 0 0 0",
        "save",
      ].join("\n"),
      { pwmServoCount: 4 },
    );

    const out = lines(text);
    expect(out.some((line) => line.startsWith("set bus_servo_source_type"))).toBe(false);
    expect(out).toContain("mixer rule 1 set AUX1 S6 1000 0");
    expect(out).toContain("mixer rule 2 set CH10 S10 1000 0");
    // channels 9, 11-18 at the default are not in use: no rule
    expect(out.filter((line) => line.startsWith("mixer rule"))).toHaveLength(3);
    // the rules go in before save
    expect(out.at(-1)).toBe("save");
    expect(notes.map((note) => note.key)).toEqual([
      "servoMigrationPassthrough",
      "servoMigrationPassthrough",
    ]);
  });

  it("leaves an output a rule drives alone", () => {
    const { text, notes } = migrateServoBackup(
      [
        "set bus_servo_source_type = 0,0,0,0,0,1,0,0,1,1,1,1,1,1,1,1,1,1",
        "mixer rule 0 set SR S6 1000 0",
      ].join("\n"),
      { pwmServoCount: 4 },
    );
    expect(lines(text).filter((line) => line.startsWith("mixer rule"))).toEqual([
      "mixer rule 0 set SR S6 1000 0",
    ]);
    expect(notes).toEqual([{ key: "servoMigrationRuleKept", args: { 1: 6 } }]);
  });

  it("does not pass a PWM output through", () => {
    const { text } = migrateServoBackup(
      "set bus_servo_source_type = 1,1,1,1,0,0,0,0,1,1,1,1,1,1,1,1,1,1",
      { pwmServoCount: 4 },
    );
    expect(text).toBe("");
  });

  it("removes the SERVO pins past 8", () => {
    const { text } = migrateServoBackup(
      ["resource SERVO 8 NONE", "resource SERVO 9 NONE", "resource SERVO 26 NONE"].join("\n"),
      { pwmServoCount: 4 },
    );
    expect(lines(text)).toEqual(["resource SERVO 8 NONE"]);
  });
});
