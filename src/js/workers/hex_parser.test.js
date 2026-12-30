import { beforeAll, describe, expect, it } from "vitest";

let result;

// The parser is a classic worker script: it talks through these globals.
beforeAll(async () => {
  globalThis.onmessage = null;
  globalThis.postMessage = (message) => (result = message);
  globalThis.close = () => {};
  await import("./hex_parser.js");
});

function parse(text) {
  result = undefined;
  globalThis.onmessage({ data: text });
  return result;
}

function record(type, address, bytes) {
  const all = [bytes.length, address >> 8, address & 0xff, type, ...bytes];
  const checksum = -all.reduce((sum, byte) => sum + byte, 0) & 0xff;
  const hex = [...all, checksum].map((b) => b.toString(16).padStart(2, "0"));
  return `:${hex.join("").toUpperCase()}`;
}
const END = ":00000001FF";
const base = (upper) => record(4, 0, [upper >> 8, upper & 0xff]);
const file = (...records) => `${records.join("\n")}\n`;

const good = [
  base(0x0800),
  record(0, 0, [1, 2]),
  record(0, 2, [3, 4]),
  record(0, 0x2800, [5]),
  record(5, 0, [8, 0, 0, 0]),
  END,
];
const parsed = {
  data: [
    { address: 0x08000000, bytes: 4, data: [1, 2, 3, 4] },
    { address: 0x08002800, bytes: 1, data: [5] },
  ],
  end_of_file: true,
  bytes_total: 5,
  start_linear_address: 0x08000000,
};

describe("hex parser", () => {
  it("joins consecutive records into blocks", () => {
    expect(parse(file(...good))).toEqual(parsed);
  });

  it("accepts CRLF, blank lines and lower case", () => {
    const text = `${good.join("\r\n\r\n").toLowerCase()}\r\n\r\n`;
    expect(parse(text)).toEqual(parsed);
  });

  it("rejects a damaged record of any type", () => {
    good.forEach((line, i) => {
      const digit = line[8] === "7" ? "6" : "7";
      const damaged = line.slice(0, 8) + digit + line.slice(9);
      expect(parse(file(...good.with(i, damaged))), line).toBeNull();
      const wrongSum = line.slice(0, -1) + (line.endsWith("0") ? "1" : "0");
      expect(parse(file(...good.with(i, wrongSum))), line).toBeNull();
      expect(parse(file(...good.with(i, line.slice(0, -1)))), line).toBeNull();
      expect(parse(file(...good.with(i, `${line}00`))), line).toBeNull();
    });
  });

  it("rejects records of an unknown type or the wrong length", () => {
    expect(parse(file(record(4, 0, [8]), ...good.slice(1)))).toBeNull();
    expect(parse(file(...good.slice(0, -1), record(1, 0, [1])))).toBeNull();
    expect(parse(file(record(6, 0, []), ...good))).toBeNull();
  });

  it("rejects lines that are no records", () => {
    expect(parse(file("<html>", ...good))).toBeNull();
  });

  it("rejects a file without its end record, or without any data", () => {
    expect(parse(file(...good.slice(0, -1)))).toBeNull();
    expect(parse(file(END))).toBeNull();
    expect(parse("")).toBeNull();
  });

  it("keeps data under different base addresses apart", () => {
    const { data } = parse(
      file(
        base(0x0801),
        record(0, 0x10, [1]),
        base(0x0804),
        record(0, 0x11, [2]),
        END,
      ),
    );
    expect(data.map((block) => block.address)).toEqual([
      0x08010010, 0x08040011,
    ]);
  });

  it("applies segment addresses", () => {
    const { data } = parse(
      file(record(2, 0, [0x10, 0]), record(0, 4, [1]), END),
    );
    expect(data[0].address).toBe(0x10004);
  });
});
