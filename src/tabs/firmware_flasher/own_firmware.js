import { readBoardConfig } from "@/js/ConfigInserter.js";

import { customTargetMcu } from "./util.js";

// Joins the parser's blocks (it starts a new one every 64 KiB) into the
// stretches of flash the image really covers.
function contiguousRanges(firmware) {
  const ranges = [];
  const blocks = firmware.data.toSorted((a, b) => a.address - b.address);
  for (const block of blocks) {
    const last = ranges.at(-1);
    if (last && last.end === block.address) {
      last.end += block.bytes;
      last.blocks.push(block);
    } else {
      ranges.push({
        start: block.address,
        end: block.address + block.bytes,
        blocks: [block],
      });
    }
  }
  return ranges;
}

function toText(blocks) {
  const CHUNK = 8192;
  let text = "";
  for (const { data } of blocks) {
    for (let i = 0; i < data.length; i += CHUNK) {
      text += String.fromCharCode(...data.slice(i, i + CHUNK));
    }
  }
  return text;
}

// `STM32F7X2_OSD` is a build for the same chip as `STM32F7X2`.
const mcuName = (target) => target?.match(/^STM32[A-Z0-9]+/)?.[0];

// Reads out of a parsed .hex what it says about itself:
// - mcus: the STM32 names that stand on their own in it. A Rotorflight image
//   carries the name of the target it was built for, plus the odd generic one
//   (`STM32F7`). A name inside a longer text says nothing about the build.
// - config: the board config it already contains, or null
// - gap: address behind a hole in the program, or null. The linker starts
//   every part of the image on a round address; one that doesn't start there
//   follows records that got lost.
export function inspectFirmware(firmware) {
  const config = readBoardConfig(firmware);
  const ranges = contiguousRanges(firmware);
  const text = ranges.map((range) => toText(range.blocks)).join("\n");
  const names = text.match(/(?<=\0)STM32[A-Z0-9]+(?:_\w+)?(?=\0)/g) ?? [];

  return {
    mcus: [...new Set(names.map(mcuName))],
    config,
    gap: ranges.find((range) => range.start % 256 !== 0)?.start ?? null,
  };
}

// The value a setting ends up with once the config has run, or null.
function setting(config, name) {
  const lines = [...config.matchAll(new RegExp(`^${name}[ \\t]+(\\S+)`, "gm"))];
  return lines.at(-1)?.[1] ?? null;
}

// Holds a user's own .hex against the selected board. What is certain to be
// wrong stops the flash; what can't be known is only pointed out, so that a
// custom build still flashes.
//
// board: target ("0" without one), label, published (it has a default config
// of its own), mcu, knownMcus (every MCU there is a Rotorflight build for) and
// configFile (a config the user picked instead of the board's published one).
export function checkOwnFirmware(image, board) {
  const notes = [];
  let stop = null;
  const add = (key, values = {}, { ok = false, stops = false } = {}) => {
    const note = { key, values, ok };
    notes.push(note);
    if (stops) stop ??= note;
  };
  const selected = board.target !== "0";
  const published =
    selected && board.published && !customTargetMcu(board.target);

  if (selected) {
    const known = new Set(
      [...board.knownMcus, board.mcu].map(mcuName).filter(Boolean),
    );
    const mcu = mcuName(board.mcu);
    const found = image.mcus.filter((name) => known.has(name));

    if (!mcu || found.length !== 1) {
      add("firmwareFlasherOwnFileChipUnknown", { target: board.label });
    } else if (found[0] !== mcu) {
      add(
        "firmwareFlasherOwnFileWrongChip",
        { target: board.label, mcu, found: found[0] },
        { stops: true },
      );
    }
  }

  if (image.config) {
    const name = setting(image.config, "board_name");
    if (board.configFile) {
      add(
        "firmwareFlasherOwnFileConfigTwice",
        { file: board.configFile },
        { stops: true },
      );
    } else if (!name) {
      add("firmwareFlasherOwnFileConfigUnnamed");
    } else if (
      published &&
      // <manufacturer>-<board name>
      board.target.slice(board.target.indexOf("-") + 1) !== name
    ) {
      add(
        "firmwareFlasherOwnFileOtherBoard",
        { target: board.label, found: name },
        { stops: true },
      );
    } else {
      add("firmwareFlasherOwnFileHasConfig", { found: name }, { ok: true });
    }
  }

  if (image.gap !== null) {
    add("firmwareFlasherOwnFileGap", {
      address: `0x${image.gap.toString(16).padStart(8, "0")}`,
    });
  }

  return { notes, stop };
}
