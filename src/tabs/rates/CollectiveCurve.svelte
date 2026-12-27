<script>
  import NumberInput from "@/components/NumberInput.svelte";
  import Section from "@/components/Section.svelte";

  import { i18n } from "@/js/i18n.js";

  import {
    applyCollectiveCurve,
    straightenCollectiveCurve,
  } from "./collectiveCurve.js";

  // curve: points in percent; stick: live collective, -1..1;
  // toPitch: curve output (-1..1) to a blade pitch text, after rate and expo.
  let { curve = $bindable(), stick, toPitch } = $props();

  const SIZE = 300;
  const PAD = 16;
  const LIMIT = 100;

  let dragging = $state(null);

  let slot = $derived(SIZE / (curve.length - 1));
  let output = $derived(applyCollectiveCurve(curve, stick));
  let polyline = $derived(curve.map((p, i) => `${px(i)},${py(p)}`).join(" "));

  function px(i) {
    return PAD + slot * i;
  }

  function py(percent) {
    return PAD + (SIZE * (LIMIT - percent)) / (2 * LIMIT);
  }

  // The SVG is scaled to its container, so go through its on-screen size.
  function setFromPointer(e) {
    const rect = e.currentTarget.ownerSVGElement.getBoundingClientRect();
    const y = ((e.clientY - rect.top) * (SIZE + 2 * PAD)) / rect.height;
    const percent = LIMIT - ((y - PAD) * 2 * LIMIT) / SIZE;
    curve[dragging] = Math.round(Math.min(Math.max(percent, -LIMIT), LIMIT));
  }

  function onpointerdown(e, i) {
    dragging = i;
    e.currentTarget.setPointerCapture(e.pointerId);
    setFromPointer(e);
  }

  function onpointermove(e) {
    if (dragging !== null) setFromPointer(e);
  }

  function endDrag() {
    dragging = null;
  }

  function pointLabel(i) {
    if (i === 0) return $i18n.t("collectiveCurveLow");
    if (i === (curve.length - 1) / 2) return $i18n.t("collectiveCurveCenter");
    if (i === curve.length - 1) return $i18n.t("collectiveCurveHigh");
    return `${Math.round((200 * i) / (curve.length - 1) - 100)}%`;
  }
</script>

<Section label="collectiveCurveHeading" summary="collectiveCurveHelp">
  <div class="container">
    <svg viewBox={`0 0 ${SIZE + 2 * PAD} ${SIZE + 2 * PAD}`}>
      <rect class="frame" x={PAD} y={PAD} width={SIZE} height={SIZE} rx="4" />
      <line class="grid" x1={PAD} y1={py(0)} x2={PAD + SIZE} y2={py(0)} />
      <line
        class="grid"
        x1={PAD + SIZE / 2}
        y1={PAD}
        x2={PAD + SIZE / 2}
        y2={PAD + SIZE}
      />

      <line
        class="live"
        x1={PAD + (SIZE * (stick + 1)) / 2}
        y1={PAD}
        x2={PAD + (SIZE * (stick + 1)) / 2}
        y2={PAD + SIZE}
      />
      <line
        class="live"
        x1={PAD}
        y1={py(output * 100)}
        x2={PAD + SIZE}
        y2={py(output * 100)}
      />

      <polyline class="curve" points={polyline} />
      {#each curve as percent, i (i)}
        <circle
          class={["point", i === dragging && "active"]}
          cx={px(i)}
          cy={py(percent)}
          r="5"
        />
        <rect
          class="handle"
          role="presentation"
          x={px(i) - slot / 2}
          y="0"
          width={slot}
          height={SIZE + 2 * PAD}
          onpointerdown={(e) => onpointerdown(e, i)}
          {onpointermove}
          onpointerup={endDrag}
          onpointercancel={endDrag}
        />
      {/each}
    </svg>

    <div class="controls">
      <div class="points">
        <span class="head">{$i18n.t("collectiveCurveStick")}</span>
        <span class="head">%</span>
        <span class="head pitch">{$i18n.t("collectiveCurvePitch")}</span>
        {#each curve as percent, i (i)}
          <label for={`collective-curve-${i}`}>{pointLabel(i)}</label>
          <NumberInput
            id={`collective-curve-${i}`}
            min={-LIMIT}
            max={LIMIT}
            step={1}
            bind:value={curve[i]}
          />
          <span class="pitch">{toPitch(percent / 100)}°</span>
        {/each}
        <span class="head">{$i18n.t("collectiveCurveNow")}</span>
        <span class="now">{(output * 100).toFixed(0)}%</span>
        <span class="pitch">{toPitch(output)}°</span>
      </div>
      <button
        class="btn"
        title={$i18n.t("collectiveCurveStraightenHelp")}
        onclick={() => (curve = straightenCollectiveCurve(curve))}
      >
        {$i18n.t("collectiveCurveStraighten")}
      </button>
    </div>
  </div>
</Section>

<style lang="scss">
  .container {
    display: flex;
    flex-wrap: wrap;
    gap: 12px;
    padding: 8px;
  }

  svg {
    flex: 1 1 240px;
    max-width: 332px;
    align-self: flex-start;
  }

  .frame {
    fill: var(--color-bg);
    stroke: var(--color-border);
  }

  .grid {
    stroke: var(--color-border);
    stroke-dasharray: 2 2;
  }

  .live {
    stroke: var(--color-text-soft);
    opacity: 0.6;
  }

  .curve {
    fill: none;
    stroke: var(--color-collective);
    stroke-width: 2;
  }

  .point {
    fill: var(--color-collective);

    &.active {
      stroke: var(--color-text);
      stroke-width: 2;
    }
  }

  .handle {
    fill: transparent;
    cursor: ns-resize;
    touch-action: none;
  }

  .controls {
    display: flex;
    flex-direction: column;
    gap: 8px;
  }

  .points {
    display: grid;
    grid-template-columns: auto 92px 56px;
    align-items: center;
    gap: 4px 8px;
  }

  .head {
    font-size: 0.75rem;
    font-weight: 600;
    color: var(--color-text-soft);
  }

  .now,
  .pitch {
    text-align: right;
    font-variant-numeric: tabular-nums;
  }

  .btn {
    @extend %button;
  }
</style>
