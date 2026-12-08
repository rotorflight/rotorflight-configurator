/**
 * @typedef {import("@/js/presets/source/retriever.js").PresetData} PresetData
 * @typedef {import("@/js/presets/source/source.js").Source} Source
 * @typedef {import("@/js/presets/source/preset_instance.js").default} PresetInstance
 *
 * @typedef {object} SearchParams
 * @property {string} category - "" for every category
 * @property {string[]} keywords
 * @property {string[]} authors
 * @property {string[]} status
 * @property {string} searchString
 * @property {boolean} starredOnly
 * @property {?string} boardName - only presets for every board or this one
 * @property {?string[]} firmwareVersions - only presets for one of these
 *
 * @typedef {{ preset: PresetData, source: Source }} Entry
 *
 * @typedef {object} Tracker
 * @property {(viewUrl: string) => ?{ lastPickDate: number, starred: boolean }} find
 */

export const MAX_PRESETS_SHOWN = 60;

/**
 * Sorted union of the values `extractor` returns for each source.
 * @param {Source[]} sources
 * @param {(source: Source) => string[]} extractor
 */
export function uniqueValues(sources, extractor) {
  const values = new Set();
  for (const source of sources) {
    for (const value of extractor(source) ?? []) {
      values.add(value);
    }
  }
  return [...values].sort((a, b) =>
    a.localeCompare(b, undefined, { sensitivity: "base" }),
  );
}

/**
 * The preset firmware versions ("4.5") the FC version ("4.5.1") belongs to.
 * @param {string[]} versions
 * @param {string} fcVersion
 */
export function matchingFirmwareVersions(versions, fcVersion) {
  return versions.filter((v) => fcVersion?.startsWith(v));
}

/**
 * @param {PresetData} preset
 * @param {Source} source
 * @param {PresetInstance[]} picked
 */
export function isPicked(preset, source, picked) {
  return picked.some(
    (pi) =>
      pi.presetData.hash === preset.hash &&
      pi.sourceMetadata.rawUrl === source.rawUrl,
  );
}

/** @param {Entry} entry */
export function viewLink({ preset, source }) {
  return source.metadata.viewUrl + preset.fullPath;
}

/**
 * "board" when the preset names the FC's board, "any" when it names none,
 * "other" when it is for other boards only.
 * @param {PresetData} preset
 * @param {?string} boardName
 */
export function boardFit(preset, boardName) {
  if (!preset.board_name?.length) {
    return "any";
  }
  return boardName && preset.board_name.includes(boardName) ? "board" : "other";
}

function intersects(wanted, values) {
  return (
    wanted.length === 0 ||
    (Array.isArray(values) && wanted.some((v) => values.includes(v)))
  );
}

function normalise(text) {
  return text.toLowerCase().replaceAll("''", '"');
}

function matchesSearchString(preset, searchString) {
  if (!searchString) {
    return true;
  }
  const haystack = normalise(
    [
      preset.title,
      preset.author,
      preset.category,
      preset.status,
      (preset.keywords ?? []).join(" "),
      (preset.firmware_version ?? []).join(" "),
      (preset.board_name ?? []).join(" "),
    ].join("\n"),
  );
  return normalise(searchString)
    .split(/\s+/)
    .every((word) => haystack.includes(word));
}

/**
 * The filters other than the board and the firmware version.
 * @param {Entry} entry
 * @param {SearchParams} params
 * @param {Tracker} tracker
 */
function matchesFilters(entry, params, tracker) {
  const { preset } = entry;
  const authors = params.authors.map((a) => a.toLowerCase());
  return (
    !preset.hidden &&
    (!params.category || preset.category === params.category) &&
    (params.status.length === 0 || params.status.includes(preset.status)) &&
    intersects(params.keywords, preset.keywords) &&
    (authors.length === 0 ||
      (preset.author !== undefined &&
        authors.includes(preset.author.toLowerCase()))) &&
    (!params.starredOnly || !!tracker.find(viewLink(entry))?.starred) &&
    matchesSearchString(preset, params.searchString)
  );
}

/**
 * @param {PresetData} preset
 * @param {SearchParams} params
 */
function matchesBoard(preset, params) {
  return (
    params.boardName == null || boardFit(preset, params.boardName) !== "other"
  );
}

/**
 * @param {PresetData} preset
 * @param {SearchParams} params
 */
function matchesFirmware(preset, params) {
  return (
    params.firmwareVersions == null ||
    intersects(params.firmwareVersions, preset.firmware_version)
  );
}

/**
 * Presets matching the search, plus the picked ones. Starred presets come
 * first, then the recently applied ones, then by priority.
 *
 * `hiddenByBoard` and `hiddenByFirmware` count the presets that match
 * everything else but are left out for being for another board or another
 * firmware version.
 *
 * @param {Source[]} sources
 * @param {SearchParams} params
 * @param {PresetInstance[]} picked
 * @param {Tracker} tracker
 * @returns {{ entries: Entry[], hiddenByBoard: number, hiddenByFirmware: number }}
 */
export function searchPresets(sources, params, picked, tracker) {
  const entries = [];
  const seen = new Set();
  let hiddenByBoard = 0;
  let hiddenByFirmware = 0;

  for (const source of sources) {
    for (const preset of source.index.presets) {
      if (seen.has(preset.hash)) {
        continue;
      }
      seen.add(preset.hash);
      const entry = { preset, source };
      if (isPicked(preset, source, picked)) {
        entries.push(entry);
        continue;
      }
      if (!matchesFilters(entry, params, tracker)) {
        continue;
      }
      const board = matchesBoard(preset, params);
      const firmware = matchesFirmware(preset, params);
      if (board && firmware) {
        entries.push(entry);
      } else if (firmware) {
        hiddenByBoard++;
      } else if (board) {
        hiddenByFirmware++;
      }
    }
  }

  const rank = (entry) => {
    const tracked = tracker.find(viewLink(entry));
    return [tracked?.starred ? 1 : 0, tracked?.lastPickDate ?? 0];
  };

  entries.sort((a, b) => {
    const [starA, pickA] = rank(a);
    const [starB, pickB] = rank(b);
    return (
      starB - starA ||
      pickB - pickA ||
      (b.preset.priority ?? 0) - (a.preset.priority ?? 0) ||
      a.preset.title.localeCompare(b.preset.title)
    );
  });

  return { entries, hiddenByBoard, hiddenByFirmware };
}
