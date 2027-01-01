<script>
  import semver from "semver";
  import { onDestroy, onMount } from "svelte";

  import NumberInput from "@/components/NumberInput.svelte";
  import Page from "@/components/Page.svelte";
  import Section from "@/components/Section.svelte";
  import Slider from "@/components/Slider.svelte";
  import SwashServoDiagram from "@/components/SwashServoDiagram.svelte";
  import Switch from "@/components/Switch.svelte";

  import { Mixer } from "@/js/Mixer.js";
  import { API_VERSION_12_9 } from "@/js/configurator.svelte.js";
  import { FC } from "@/js/fc.svelte.js";
  import { GUI } from "@/js/gui.js";
  import { getTabHelpURL } from "@/js/help.js";
  import { i18n } from "@/js/i18n.js";
  import { MSP } from "@/js/msp.svelte.js";
  import { MSPCodes } from "@/js/msp/MSPCodes.js";
  import { mspHelper } from "@/js/msp/MSPHelper.js";
  import { reinitialiseConnection } from "@/js/serial_backend";
  import {
    firmwareLimitsTravel,
    servoSignalRange,
    servoTravelLimited,
  } from "@/js/servoLimits.js";

  import ServoConfigTable from "./ServoConfigTable.svelte";
  import ServoOverrideTable from "./ServoOverrideTable.svelte";

  const MAX_SERVOS = 8;
  const MAX_SERVOS_12_9 = 26;
  const BUS_SERVO_OFFSET = 8;
  const BUS_SERVO_CHANNELS = 18;
  const OVERRIDE_OFF = 2001;

  let loading = $state(true);
  let dirty = $state(false);
  let needReboot = $state(false);
  let initialConfig;

  // The collective trim (#61) is the mixer's value. Like on the Mixer tab, it is sent to the
  // FC as it changes, so both tabs share one state and no unsaved value is left behind for
  // another tab to send. Save writes the EEPROM; Discard sends the loaded value back.
  let initialCollectiveTrim = 0;

  function setCollectiveTrim(value) {
    FC.MIXER_CONFIG.swash_trim[2] = Math.round(value * 10);
    dirty = true;
    MSP.send_message(
      MSPCodes.MSP_SET_MIXER_CONFIG,
      mspHelper.crunch(MSPCodes.MSP_SET_MIXER_CONFIG),
    );
  }

  let poller;

  let overrideEnabled = $state(false);

  let hasExtendedServoScale = $derived(
    semver.gte(FC.CONFIG.apiVersion, API_VERSION_12_9),
  );
  let supportsBusServos = $derived(
    semver.gte(FC.CONFIG.apiVersion, API_VERSION_12_9),
  );
  let hasFbusOrSbus = $derived(
    FC.SERIAL_CONFIG.ports.some(
      (port) =>
        port.functions.includes("FBUS_OUT") ||
        port.functions.includes("SBUS_OUT"),
    ),
  );
  let maxServos = $derived(supportsBusServos ? MAX_SERVOS_12_9 : MAX_SERVOS);
  let busActive = $derived(supportsBusServos && hasFbusOrSbus);

  // FC.CONFIG.servoCount includes bus servos once FBUS/SBUS is active, so it
  // can't be used directly to bound "PWM-only" logic (unusual-value
  // warnings, the legacy servoCount-based consistency checks) -- this is the
  // actual PWM servo count either way.
  let pwmServoCount = $derived(
    busActive
      ? Math.max(0, FC.SERVO_CONFIG.length - BUS_SERVO_CHANNELS)
      : Math.min(FC.CONFIG.servoCount, maxServos),
  );

  let pwmServos = $derived.by(() => {
    const list = [];
    for (let index = 0; index < pwmServoCount; index++) {
      list.push({
        index,
        isBusServo: false,
        label: `${index + 1}`,
        mspIndex: index,
      });
    }
    return list;
  });

  let busServos = $derived.by(() => {
    if (!busActive) {
      return [];
    }

    const displayCount = Math.min(BUS_SERVO_CHANNELS, 16);
    const list = [];
    for (let i = 0; i < displayCount; i++) {
      const index = pwmServoCount + i;
      list.push({
        index,
        isBusServo: true,
        label: `${i + 1}`,
        mspIndex: BUS_SERVO_OFFSET + i,
      });
    }
    return list;
  });

  let allServos = $derived([...pwmServos, ...busServos]);

  // Servos whose Min/Max the firmware has cut because center + travel would
  // leave the signal range. The value snaps back to the limit when read back,
  // so this says why.
  function travelLimitNotes(servos) {
    if (!firmwareLimitsTravel(FC.CONFIG.apiVersion)) return [];
    return servos.flatMap((servo) => {
      const config = FC.SERVO_CONFIG[servo.index];
      if (!config) return [];
      const limited = servoTravelLimited(config, servo.isBusServo);
      const signal = servoSignalRange(servo.isBusServo);
      const notes = [];
      if (limited.max) {
        notes.push(
          $i18n.t("servoTravelLimitedMaxWarning", {
            1: servo.label,
            2: config.max,
            3: config.mid,
            4: signal.max,
          }),
        );
      }
      if (limited.min) {
        notes.push(
          $i18n.t("servoTravelLimitedMinWarning", {
            1: servo.label,
            2: config.min,
            3: config.mid,
            4: signal.min,
          }),
        );
      }
      return notes;
    });
  }

  let pwmLimitNotes = $derived(travelLimitNotes(pwmServos));
  let busLimitNotes = $derived(travelLimitNotes(busServos));

  // Unusual-value warnings, computed across PWM servos only -- these
  // thresholds are calibrated for analog PWM pulse-width ranges (mirrors
  // process_warnings() in the legacy tab) and don't mean anything for bus/
  // digital servos, whose rneg/rpos scale (default 500, see
  // DEFAULT_BUS_SERVO_SCALE in the firmware) is not checked against any of
  // these PWM-oriented bounds. The
  // 2-/3-servo consistency check is a heli swashplate assumption (fixed-
  // pitch/collective-pitch) that doesn't generalize to a bus servo bank
  // either, so it stays PWM-only too.
  // Usual setup for each PWM servo type, told apart by the center. A 760us
  // (narrow-band) servo covers about 510-1010us (760 +-250), so travel past
  // +-250 drives it into its end stops.
  function servoType(servo) {
    if (servo.mid > 860) {
      return {
        pulse: 1520,
        maxRate: 433,
        travel: { min: 300, max: 750, usual: 700 },
        scale: { min: 300, max: 750, usual: 500 },
      };
    }
    return {
      pulse: 760,
      maxRate: 600,
      travel: { min: 150, max: 250, usual: 250 },
      scale: { min: hasExtendedServoScale ? 50 : 150, max: 375, usual: 250 },
    };
  }

  // Notes for a servo whose Min/Max or Scale don't suit its type, saying
  // what it was taken for and what to set instead.
  function servoTypeNotes(servo, label) {
    const type = servoType(servo);
    const { travel, scale } = type;
    const notes = [];
    if (servo.min < -travel.max || servo.max > travel.max) {
      notes.push(
        $i18n.t("servoLimitsTooWideWarning", {
          1: label,
          2: servo.mid,
          3: type.pulse,
          4: servo.mid + servo.min,
          5: servo.mid + servo.max,
          6: servo.mid - travel.max,
          7: servo.mid + travel.max,
          8: travel.usual,
        }),
      );
    }
    if (servo.min > -travel.min || servo.max < travel.min) {
      notes.push(
        $i18n.t("servoLimitsTooNarrowWarning", {
          1: label,
          2: servo.mid,
          3: type.pulse,
          4: servo.min,
          5: servo.max,
          6: travel.usual,
        }),
      );
    }
    if (
      servo.rneg < scale.min ||
      servo.rneg > scale.max ||
      servo.rpos < scale.min ||
      servo.rpos > scale.max
    ) {
      notes.push(
        $i18n.t("servoScaleUnusualWarning", {
          1: label,
          2: servo.mid,
          3: type.pulse,
          4: servo.rneg,
          5: servo.rpos,
          6: scale.usual,
        }),
      );
    }
    return notes;
  }

  let warnings = $derived.by(() => {
    let unusualRate = false;
    let unusualGeoCor = false;
    const typeNotes = [];

    const SERVOS = FC.SERVO_CONFIG;
    const FLAG_GEOCOR = 2;

    for (let index = 0; index < pwmServoCount; index++) {
      const servo = SERVOS[index];
      if (!servo) continue;

      if (servo.rate > servoType(servo).maxRate) unusualRate = true;
      typeNotes.push(...servoTypeNotes(servo, `${index + 1}`));
    }

    if (pwmServoCount === 2 && SERVOS[0] && SERVOS[1]) {
      if ((SERVOS[0].flags & FLAG_GEOCOR) !== (SERVOS[1].flags & FLAG_GEOCOR))
        unusualGeoCor = true;
      if (SERVOS[0].rate !== SERVOS[1].rate) unusualRate = true;
    } else if (pwmServoCount >= 3 && SERVOS[0] && SERVOS[1] && SERVOS[2]) {
      if (
        (SERVOS[0].flags & FLAG_GEOCOR) !== (SERVOS[1].flags & FLAG_GEOCOR) ||
        (SERVOS[1].flags & FLAG_GEOCOR) !== (SERVOS[2].flags & FLAG_GEOCOR) ||
        (SERVOS[0].flags & FLAG_GEOCOR) !== (SERVOS[2].flags & FLAG_GEOCOR)
      )
        unusualGeoCor = true;
      if (
        SERVOS[0].rate !== SERVOS[1].rate ||
        SERVOS[1].rate !== SERVOS[2].rate ||
        SERVOS[0].rate !== SERVOS[2].rate
      )
        unusualRate = true;
    }

    return { typeNotes, unusualRate, unusualGeoCor };
  });

  let showToolbar = $derived(!loading && dirty);

  onMount(async () => {
    await MSP.promise(MSPCodes.MSP_STATUS);
    await MSP.promise(MSPCodes.MSP_SERIAL_CONFIG);
    await MSP.promise(MSPCodes.MSP_MIXER_CONFIG);
    await MSP.promise(MSPCodes.MSP_SERVO_CONFIGURATIONS);
    if (supportsBusServos) {
      await MSP.promise(MSPCodes.MSP_BUS_SERVO_CONFIG);
    }
    await MSP.promise(MSPCodes.MSP_SERVO_OVERRIDE);
    await MSP.promise(MSPCodes.MSP_SERVO);

    initialConfig = $state.snapshot(FC.SERVO_CONFIG);
    initialCollectiveTrim = FC.MIXER_CONFIG.swash_trim[2];
    overrideEnabled = allServos.some((servo) => {
      const raw = FC.SERVO_OVERRIDE[servo.mspIndex];
      return raw >= -2000 && raw <= 2000;
    });
    loading = false;

    poller = setInterval(() => {
      MSP.send_message(MSPCodes.MSP_SERVO);
    }, 100);
  });

  onDestroy(() => {
    clearInterval(poller);
  });

  function onFieldChange(index) {
    dirty = true;
    mspHelper.sendServoConfig(index);
  }

  function onRateChange(index) {
    needReboot = true;
    onFieldChange(index);
  }

  function onToggleOverrideEnabled(checked) {
    overrideEnabled = checked;
    for (const servo of allServos) {
      FC.SERVO_OVERRIDE[servo.mspIndex] = checked ? 0 : OVERRIDE_OFF;
      mspHelper.sendServoOverride(servo.mspIndex);
    }
  }

  function onClickHelp() {
    window.open(getTabHelpURL("tabServos"), "_system");
  }

  export async function onSave() {
    await new Promise((resolve) => mspHelper.sendServoConfigurations(resolve));
    await MSP.promise(MSPCodes.MSP_EEPROM_WRITE);
    GUI.log($i18n.t("eepromSaved"));
    initialCollectiveTrim = FC.MIXER_CONFIG.swash_trim[2];

    if (needReboot) {
      MSP.send_message(MSPCodes.MSP_SET_REBOOT);
      GUI.log($i18n.t("deviceRebooting"));
      reinitialiseConnection();
    }

    dirty = false;
    needReboot = false;
    initialConfig = $state.snapshot(FC.SERVO_CONFIG);
  }

  export async function onRevert() {
    if (FC.MIXER_CONFIG.swash_trim[2] !== initialCollectiveTrim) {
      FC.MIXER_CONFIG.swash_trim[2] = initialCollectiveTrim;
      await MSP.promise(
        MSPCodes.MSP_SET_MIXER_CONFIG,
        mspHelper.crunch(MSPCodes.MSP_SET_MIXER_CONFIG),
      );
    }
    FC.SERVO_CONFIG = initialConfig;
    await new Promise((resolve) => mspHelper.sendServoConfigurations(resolve));
    dirty = false;
    needReboot = false;
  }

  export function isDirty() {
    return dirty;
  }
</script>

{#snippet header()}
  <h1>{$i18n.t("tabServos")}</h1>
  <div class="grow"></div>
  <button class="btn help-btn" onclick={onClickHelp}>
    {$i18n.t("buttonHelp")}
  </button>
{/snippet}

{#snippet toolbar()}
  <button class="btn" onclick={onRevert}>{$i18n.t("buttonRevert")}</button>
  <button class="btn" onclick={onSave} data-save>
    {needReboot ? $i18n.t("buttonSaveReboot") : $i18n.t("buttonSave")}
  </button>
{/snippet}

<Page {header} {loading} toolbar={showToolbar && toolbar}>
  <Section label="servoConfigurationPwm">
    {#if warnings.typeNotes.length > 0 || warnings.unusualRate || warnings.unusualGeoCor}
      <div class="note">
        {#each warnings.typeNotes as note (note)}
          <!-- eslint-disable-next-line svelte/no-at-html-tags -->
          <p>{@html note}</p>
        {/each}
        {#if warnings.unusualRate}
          <!-- eslint-disable-next-line svelte/no-at-html-tags -->
          <p>{@html $i18n.t("servoUnusualRatesWarning")}</p>
        {/if}
        {#if warnings.unusualGeoCor}
          <!-- eslint-disable-next-line svelte/no-at-html-tags -->
          <p>{@html $i18n.t("servoUnusualGeometryCorrection")}</p>
        {/if}
      </div>
    {/if}

    {#if pwmLimitNotes.length > 0}
      <div class="note">
        {#each pwmLimitNotes as note (note)}
          <!-- eslint-disable-next-line svelte/no-at-html-tags -->
          <p>{@html note}</p>
        {/each}
      </div>
    {/if}

    {#if needReboot}
      <div class="note">
        <!-- eslint-disable-next-line svelte/no-at-html-tags -->
        <p>{@html $i18n.t("servoRateRebootNote")}</p>
      </div>
    {/if}

    {#if FC.MIXER_CONFIG.swash_type !== Mixer.SWASH_TYPE_NONE}
      <!-- The swash moved up or down as a whole, for a centre hover (#61). -->
      <div class="collective-trim">
        <Slider
          value={Math.round(FC.MIXER_CONFIG.swash_trim[2]) / 10}
          opts={{
            range: { min: -100, max: 100 },
            start: 0,
            step: 0.1,
            behaviour: "snap-drag",
          }}
          changeOnSlide={false}
          onchange={(v) => setCollectiveTrim(v)}
        />
        <NumberInput
          id="servo-collective-trim"
          min="-100"
          max="100"
          step="0.1"
          bind:value={
            () => Math.round(FC.MIXER_CONFIG.swash_trim[2]) / 10,
            (v) => setCollectiveTrim(v)
          }
        />
        <span class="unit">{$i18n.t("mixerSwashCollectiveTrim")}</span>
      </div>
    {/if}

    <SwashServoDiagram
      swashType={FC.MIXER_CONFIG.swash_type}
      tailServo={FC.MIXER_CONFIG.tail_rotor_mode === 0}
    />

    <div class="table-scroll">
      <ServoConfigTable
        servos={pwmServos}
        {hasExtendedServoScale}
        {onFieldChange}
        {onRateChange}
      />
    </div>
  </Section>

  {#if busActive}
    <Section label="servoConfigurationBus">
      {#if busLimitNotes.length > 0}
        <div class="note">
          {#each busLimitNotes as note (note)}
            <!-- eslint-disable-next-line svelte/no-at-html-tags -->
            <p>{@html note}</p>
          {/each}
        </div>
      {/if}

      <div class="table-scroll">
        <ServoConfigTable
          servos={busServos}
          {hasExtendedServoScale}
          {onFieldChange}
          {onRateChange}
        />
      </div>
    </Section>
  {/if}

  <Section label="servoOverride" summary="servoOverrideHelp">
    <div class="override-toggle">
      <Switch
        id="servo-override-enable"
        bind:checked={() => overrideEnabled, onToggleOverrideEnabled}
      />
      <label for="servo-override-enable">
        <!-- eslint-disable-next-line svelte/no-at-html-tags -->
        <span>{@html $i18n.t("servoEnableOverrideLabel")}</span>
      </label>
      <!-- eslint-disable-next-line svelte/no-at-html-tags -->
      <span class="description">{@html $i18n.t("servoEnableOverrideText")}</span
      >
    </div>
  </Section>

  {#if overrideEnabled}
    <Section label="servoOverridePwm">
      <ServoOverrideTable servos={pwmServos} />
    </Section>

    {#if busActive}
      <Section label="servoOverrideBus">
        <ServoOverrideTable servos={busServos} />
      </Section>
    {/if}
  {/if}
</Page>

<style lang="scss">
  .collective-trim {
    display: grid;
    grid-template-columns: minmax(0, 1fr) max-content max-content;
    align-items: center;
    gap: 8px 12px;
    max-width: 560px;
    margin-bottom: 12px;
  }

  .collective-trim .unit {
    font-size: 0.85rem;
    color: var(--color-text-soft);
  }
  h1 {
    font-weight: 600;
  }

  .grow {
    flex-grow: 1;
  }

  .btn {
    @extend %button;
  }

  .help-btn {
    padding: 4px 8px;
    min-width: 60px;
  }

  .table-scroll {
    overflow-x: auto;
    overflow-y: visible;
  }

  .note {
    margin: 8px;
    padding: 10px 14px;
    border-radius: var(--radius-sm);

    color: var(--color-text);
    background-color: var(--color-surface);
    border: 1px solid var(--color-border-accent);
  }

  .note p {
    margin: 0;
  }

  .note p + p {
    margin-top: 6px;
  }

  .override-toggle {
    display: flex;
    align-items: center;
    gap: 8px;
    padding: 8px;
  }

  .description {
    color: var(--color-text-soft);
    font-size: 0.85rem;
  }
</style>
