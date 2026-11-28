<script>
  import { i18n } from "@/js/i18n.js";

  // Asked before a step that runs with the blades fitted. The step's own
  // content (`children`) stays locked until it is confirmed; Next does not
  // wait, so the step can be skipped. Asked again on every visit.
  let { confirmed = $bindable(false), children } = $props();
</script>

<section class="card">
  <h3>{$i18n.t("setupWizardUnpluggedTitle")}</h3>
  <p>{$i18n.t("setupWizardUnpluggedText")}</p>
  <div class="actions">
    <button
      class={["btn", confirmed && "primary"]}
      aria-pressed={confirmed}
      onclick={() => (confirmed = !confirmed)}
    >
      <i class="fas fa-check" aria-hidden="true"></i>
      {$i18n.t("setupWizardUnpluggedConfirm")}
    </button>
  </div>
</section>

<div class={["guarded", !confirmed && "locked"]} inert={!confirmed}>
  {@render children?.()}
</div>

<style lang="scss">
  .btn {
    @extend %button;
  }

  .btn.primary {
    @extend %button-primary;
  }

  /* Same flow as the step body it sits in. */
  .guarded {
    display: flex;
    flex-direction: column;
    gap: 20px;
    transition: opacity var(--animation-speed-slow);
  }

  .locked {
    opacity: 0.5;
  }
</style>
