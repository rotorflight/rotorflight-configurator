<script>
  import { i18n } from "@/js/i18n.js";

  /**
   * status: OFFICIAL, COMMUNITY or EXPERIMENTAL (from the preset file).
   * hideCommunity: most presets are community ones, so lists only mark
   * the others.
   */
  let { status, hideCommunity = false } = $props();

  const LABELS = {
    OFFICIAL: "presetsOfficial",
    COMMUNITY: "presetsCommunity",
    EXPERIMENTAL: "presetsExperimental",
  };

  const kind = $derived(status?.toLowerCase());
</script>

{#if status && !(hideCommunity && status === "COMMUNITY")}
  <span class="badge {kind}">
    {LABELS[status] ? $i18n.t(LABELS[status]) : status}
  </span>
{/if}

<style lang="scss">
  .badge {
    padding: 1px 7px;
    font-size: 0.66rem;
    font-weight: 700;
    letter-spacing: 0.04em;
    text-transform: uppercase;
    white-space: nowrap;
    color: var(--color-text-soft);
    border-radius: var(--radius-sm);
    background-color: var(--color-input-bg-hover);
  }

  .official {
    color: var(--color-success);
    background-color: var(--color-success-soft);
  }

  .experimental {
    color: var(--color-warning);
    background-color: var(--color-warning-soft);
  }
</style>
