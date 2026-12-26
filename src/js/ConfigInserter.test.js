import { describe, expect, it } from "vitest";

import { ConfigInserter, copyFirmware } from "./ConfigInserter.js";

const block = (address, data) => ({ address, bytes: data.length, data });

// A pointer to the free place for a config, 0x08002808 to 0x08004000, and the
// program behind it.
const firmware = () => ({
  data: [
    block(0x08002800, [0x08, 0x28, 0x00, 0x08, 0x00, 0x40, 0x00, 0x08]),
    block(0x08008000, [1, 2, 3, 4]),
  ],
  bytes_total: 12,
});
const insert = (target, config) =>
  new ConfigInserter().insertConfig(target, config);
const configIn = ({ data }) => String.fromCharCode(...data[1].data);

describe("insertConfig", () => {
  it("puts the config in its place, with a 0 behind it", () => {
    const target = firmware();
    expect(insert(target, "board_name ONE\n")).toBe(true);
    expect(target.data.map((b) => b.address)).toEqual([
      0x08002800, 0x08002808, 0x08008000,
    ]);
    expect(configIn(target)).toBe("board_name ONE\n\0");
    expect(target.bytes_total).toBe(28);
  });

  // The flasher loads a file once and flashes any number of boards from it.
  it("leaves the loaded firmware alone when it works on a copy", () => {
    const loaded = firmware();
    const first = copyFirmware(loaded);
    const second = copyFirmware(loaded);
    insert(first, "board_name ONE\n");
    insert(second, "board_name TWO\n");
    expect(configIn(first)).toContain("ONE");
    expect(configIn(second)).toContain("TWO");
    expect(loaded).toEqual(firmware());
  });

  it("changes nothing in a firmware without a place for a config", () => {
    const target = { data: [block(0x08008000, [1, 2, 3, 4])], bytes_total: 4 };
    expect(insert(target, "board_name ONE\n")).toBe(false);
    expect(target.bytes_total).toBe(4);
  });
});
