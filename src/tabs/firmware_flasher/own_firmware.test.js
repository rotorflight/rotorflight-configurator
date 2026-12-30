import { describe, expect, it, vi } from "vitest";

import { checkOwnFirmware, inspectFirmware } from "./own_firmware.js";

vi.mock("@/js/FirmwareCache.js", () => ({ FirmwareCache: {} }));

const bytes = (text) => [...text].map((char) => char.charCodeAt(0));
const block = (address, data) => ({ address, bytes: data.length, data });

const CONFIG = [
  "## Rotorflight Custom Defaults",
  "# Rotorflight / STM32F7X2 (S7X2)",
  "board_name NEXUS_F7",
  "manufacturer_id RDMS",
  "",
].join("\n");

// A pointer to the config's place at 0x08002808, the config, the program.
function firmware({
  name = "STM32F7X2",
  config = "",
  start = 0x08008000,
} = {}) {
  const pointer = [0x08, 0x28, 0x00, 0x08, 0x00, 0x40, 0x00, 0x08];
  return {
    data: [
      block(0x08000000, [0, 0, 1, 0x20]),
      block(0x08002800, [...pointer, ...bytes(config && `${config}\0`)]),
      block(start, bytes(`..\0STM32F7\0${name}\0..`)),
    ],
  };
}

const nexus = {
  target: "RDMS-NEXUS_F7",
  label: "RDMS-NEXUS_F7",
  published: true,
  mcu: "STM32F7X2",
  knownMcus: ["STM32F405", "STM32F7X2", "STM32F7X2_OSD", "STM32H743"],
  configFile: null,
};
const none = { ...nexus, target: "0", mcu: undefined };

function check(options, board = nexus) {
  const { notes, stop } = checkOwnFirmware(
    inspectFirmware(firmware(options)),
    board,
  );
  const short = (key) => key.replace("firmwareFlasherOwnFile", "");
  return {
    notes: notes.map((n) => short(n.key)),
    stop: stop && short(stop.key),
  };
}

describe("inspectFirmware", () => {
  it("finds the chip, also where the parser split the image", () => {
    const image = firmware();
    const program = image.data.pop();
    image.data.push(
      block(program.address, program.data.slice(0, 15)),
      block(program.address + 15, program.data.slice(15)),
    );
    expect(inspectFirmware(image)).toEqual({
      mcus: ["STM32F7", "STM32F7X2"],
      config: null,
      gap: null,
    });
  });

  it("reads the config, but not the chip named in it", () => {
    const image = inspectFirmware(
      firmware({ name: "MYBOARD", config: CONFIG }),
    );
    expect(image.config).toBe(CONFIG);
    expect(image.mcus).toEqual(["STM32F7"]);
  });

  it("copes with a file that is no Rotorflight image", () => {
    for (const image of [
      { data: [block(0x20000000, [1, 2, 3, 4])] },
      { data: [block(0x08002800, [8, 0x28])] },
      { data: [block(0x08002800, [0, 0x28, 0, 8, 0, 0, 0, 0])] },
      firmware({ config: "# not a config the firmware would use\n" }),
    ]) {
      expect(inspectFirmware(image).config).toBeNull();
    }
  });
});

describe("checkOwnFirmware", () => {
  it("has nothing to say about the right file", () => {
    expect(check()).toEqual({ notes: [], stop: null });
    expect(check({ name: "STM32F7X2_OSD" })).toEqual({ notes: [], stop: null });
  });

  it("stops a file for another chip", () => {
    expect(check({ name: "STM32F405" }).stop).toBe("WrongChip");
    expect(check({ name: "STM32F405_OSD" }).stop).toBe("WrongChip");
  });

  it("only warns when the chip can't be told", () => {
    const unknown = { notes: ["ChipUnknown"], stop: null };
    expect(check({ name: "MYBOARD" })).toEqual(unknown);
    expect(check({ name: "STM32F405\0STM32H743" })).toEqual(unknown);
    expect(check({ name: "STM32F405\0STM32F7X2" })).toEqual(unknown);
    expect(check({ name: "no STM32F405 driver" })).toEqual(unknown);
    expect(check({}, { ...nexus, mcu: undefined })).toEqual(unknown);
  });

  it("flashes a config inside the file as it is", () => {
    const asIs = { notes: ["HasConfig"], stop: null };
    expect(check({ config: CONFIG })).toEqual(asIs);
    expect(check({ config: CONFIG }, none)).toEqual(asIs);
    const custom = { ...nexus, target: "custom:STM32F7X2" };
    expect(check({ config: CONFIG }, custom)).toEqual(asIs);
  });

  it("stops a config for another board, or on top of a chosen one", () => {
    const other = { ...nexus, target: "RDMS-NEXUS_X" };
    expect(check({ config: CONFIG }, other).stop).toBe("OtherBoard");
    const unknown = { ...other, published: false };
    expect(check({ config: CONFIG }, unknown).stop).toBeNull();
    const loaded = { ...nexus, configFile: "mine.config" };
    expect(check({ config: CONFIG }, loaded).stop).toBe("ConfigTwice");
  });

  it("goes by the board name the config really sets", () => {
    const config = CONFIG.replace(
      "board_name",
      "# board_name NEXUS_X\nboard_name NEXUS_X\nboard_name",
    );
    expect(check({ config }).stop).toBeNull();
  });

  it("only warns about a config that names no board", () => {
    expect(check({ config: CONFIG.replace(/board_name.*\n/, "") })).toEqual({
      notes: ["ConfigUnnamed"],
      stop: null,
    });
  });

  it("only warns about a gap in the program", () => {
    expect(check({ start: 0x08008010 })).toEqual({
      notes: ["Gap"],
      stop: null,
    });
  });
});
