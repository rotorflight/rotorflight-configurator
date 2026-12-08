/**
 * @typedef {import('@/js/presets/source/preset_instance.js').default} PresetInstance
 */
import { config } from "@/js/config.svelte.ts";

// Presets only remembered as applied; starred ones are always kept.
const MAX_RECENT_PRESETS_COUNT = 50;

export class TrackedPreset {
  viewURL = "";
  /** When it was last applied (0 if never). */
  lastPickDate = 0;
  starred = false;

  constructor(viewURL) {
    this.viewURL = viewURL;
  }
}

/**
 * The presets the pilot starred and the ones they applied, by view URL.
 * Entries stored before stars and history were split have no `starred`
 * field; they were shown with a star, so they stay starred.
 */
export default class PresetTracker {
  /**
   * @type {TrackedPreset[]}
   */
  #trackedPresets;

  constructor() {
    this.#trackedPresets = (config.trackedPresets ?? []).map((stored) => {
      const preset = new TrackedPreset(stored.viewURL);
      preset.lastPickDate = stored.lastPickDate ?? 0;
      preset.starred = stored.starred ?? true;
      return preset;
    });
  }

  #save() {
    // newest first; keep every starred preset and the most recent others
    this.#trackedPresets.sort((a, b) => b.lastPickDate - a.lastPickDate);
    let recent = 0;
    this.#trackedPresets = this.#trackedPresets.filter(
      (preset) =>
        preset.starred ||
        (preset.lastPickDate > 0 && ++recent <= MAX_RECENT_PRESETS_COUNT),
    );
    config.trackedPresets = this.#trackedPresets.map((preset) => ({
      viewURL: preset.viewURL,
      lastPickDate: preset.lastPickDate,
      starred: preset.starred,
    }));
  }

  #findOrAdd(viewURL) {
    let preset = this.find(viewURL);
    if (!preset) {
      preset = new TrackedPreset(viewURL);
      this.#trackedPresets.push(preset);
    }
    return preset;
  }

  /**
   * Remembers that a preset was applied now.
   * @param {string} viewURL
   */
  markApplied(viewURL) {
    this.#findOrAdd(viewURL).lastPickDate = Date.now();
    this.#save();
  }

  /**
   * @param {string} viewURL
   * @param {boolean} starred
   */
  setStarred(viewURL, starred) {
    this.#findOrAdd(viewURL).starred = starred;
    this.#save();
  }

  /**
   * @param {string} viewURL
   * @returns {TrackedPreset | undefined}
   */
  find(viewURL) {
    return this.#trackedPresets.find(
      (trackedPreset) => trackedPreset.viewURL === viewURL,
    );
  }
}
