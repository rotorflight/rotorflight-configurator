<script>
  // The helicopter from above, nose up: the main blades turned by hand from
  // where they happen to be (dashed) to along the boom, where the Blade
  // pitch step measures them. Decorative; the caption says it.
</script>

<svg viewBox="0 0 90 90" class="head-art" aria-hidden="true" focusable="false">
  <!-- Fuselage and boom from above, nose up. -->
  <path
    class="body"
    d="M45 14 C52 14 56 24 56 34 C56 43 51 47 47 48 L46 82 L44 82 L43 48 C39 47 34 43 34 34 C34 24 38 14 45 14 Z"
  />
  <circle class="disc" cx="45" cy="38" r="34" />
  <!-- Where the blades were. -->
  <line class="ghost" x1="21" y1="62" x2="69" y2="14" />
  <!-- Turned to along the boom. -->
  <line class="blade" x1="45" y1="4" x2="45" y2="72" />
  <circle class="hub" cx="45" cy="38" r="3" />
  <!-- The turn, at the front tip. -->
  <path class="arrow" d="M64.8 18.2 A28 28 0 0 0 52 11" />
  <path class="head" d="M52.5 6.5 L46.5 10.6 L52.5 14.5 Z" />
</svg>

<style lang="scss">
  .head-art {
    display: block;
    width: 90px;
    height: auto;
    flex: none;
    overflow: visible;
    color: var(--color-text-muted);
  }

  .body {
    fill: var(--color-surface);
    stroke: currentColor;
    stroke-width: 1.2;
    stroke-linejoin: round;
  }

  .disc {
    fill: none;
    stroke: currentColor;
    stroke-width: 1;
    stroke-dasharray: 3 3;
    opacity: 0.5;
  }

  .ghost {
    stroke: currentColor;
    stroke-width: 2;
    stroke-dasharray: 4 3;
    stroke-linecap: round;
    opacity: 0.5;
  }

  .blade {
    stroke: var(--color-accent-500);
    stroke-width: 3;
    stroke-linecap: round;
  }

  .hub {
    fill: currentColor;
  }

  .arrow {
    fill: none;
    stroke: var(--color-accent-500);
    stroke-width: 1.8;
    stroke-linecap: round;
  }

  .head {
    fill: var(--color-accent-500);
  }
</style>
