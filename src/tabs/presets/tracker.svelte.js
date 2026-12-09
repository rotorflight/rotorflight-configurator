import PresetTracker from "@/js/presets/preset_tracker.js";

/**
 * PresetTracker (the starred and the applied presets) whose lookups are
 * reactive, so stars and the result order update when it changes.
 */
export class ReactivePresetTracker {
  #tracker = new PresetTracker();
  #version = $state(0);

  find(viewUrl) {
    void this.#version;
    return this.#tracker.find(viewUrl);
  }

  isStarred(viewUrl) {
    return !!this.find(viewUrl)?.starred;
  }

  markApplied(viewUrl) {
    this.#tracker.markApplied(viewUrl);
    this.#version++;
  }

  toggleStar(viewUrl) {
    this.#tracker.setStarred(viewUrl, !this.isStarred(viewUrl));
    this.#version++;
  }
}
