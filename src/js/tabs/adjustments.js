import { mount, unmount } from "svelte";

import { GUI } from "@/js/gui.js";
import Adjustments from "@/tabs/adjustments/Adjustments.svelte";

import { TABS } from "./tabs.js";

const tab = {
  tabName: "adjustments",
  svelteComponent: null,

  get isDirty() {
    return this.svelteComponent?.isDirty?.();
  },

  initialize(callback) {
    const target = document.querySelector("#content");
    target.innerHTML = "";
    this.svelteComponent = mount(Adjustments, { target });

    GUI.content_ready(callback);
  },

  cleanup(callback) {
    if (this.svelteComponent) {
      unmount(this.svelteComponent);
      this.svelteComponent = null;
    }
    callback?.();
  },

  save(callback) {
    if (this.svelteComponent?.onSave) {
      // Not saved (a channel is still on AUTO): stay on the tab.
      this.svelteComponent.onSave().then((saved) => {
        if (saved) callback?.();
      });
    } else {
      callback?.();
    }
  },

  revert(callback) {
    if (this.svelteComponent?.onRevert) {
      this.svelteComponent.onRevert().finally(callback);
    } else {
      callback?.();
    }
  },
};

TABS[tab.tabName] = tab;

if (import.meta.hot) {
  import.meta.hot.accept((newModule) => {
    if (newModule && GUI.active_tab === tab.tabName) {
      TABS[tab.tabName].initialize();
    }
  });

  import.meta.hot.dispose(() => {
    tab.cleanup();
  });
}
