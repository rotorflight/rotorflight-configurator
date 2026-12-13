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
    FBUS_CHANNEL_COUNTS,
    SBUS_CHANNEL_COUNTS,
    busOutServoCount,
    servoList,
    unifiedServos,
  } from "@/js/servoLayout.js";
  import {
    SERVO_TRAVEL_PRESETS,
    firmwareLimitsTravel,
    servoSignalRange,
    servoTravelLimited,
    servoTravelScale,
  } from "@/js/servoLimits.js";
  import {
    RC_CHANNEL_COUNT,
    builtinOutputSet,
    passthroughChannel,
    rcChannelInput,
    setPassthrough,
  } from "@/tabs/mixer/rules.js";

  import ServoConfigTable from "./ServoConfigTable.svelte";
  import ServoOverrideTable from "./ServoOverrideTable.svelte";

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

  // API 12.11: one list of servos, servo N on PWM output N and bus channel
  // N. Before, the bus servos were a second list (see servoLayout.js).
  let unified = $derived(unifiedServos(FC.CONFIG.apiVersion));

  let allServos = $derived(servoList(FC));
  let pwmServos = $derived(
    unified ? allServos : allServos.filter((servo) => !servo.isBusServo),
  );
  let busServos = $derived(
    unified ? [] : allServos.filter((servo) => servo.isBusServo),
  );
  let pwmServoCount = $derived(allServos.filter((servo) => servo.pwm).length);
  // The servos the PWM-only warnings below look at
  let pwmOnlyServos = $derived(allServos.filter((servo) => servo.pwm));

  // Bus outputs set up on a serial port, and the channel count of each
  let hasSbusPort = $derived(
    FC.SERIAL_CONFIG.ports.some((port) => port.functions.includes("SBUS_OUT")),
  );
  let hasFbusPort = $derived(
    FC.SERIAL_CONFIG.ports.some((port) => port.functions.includes("FBUS_OUT")),
  );
  let showSbusChannels = $derived(
    unified && hasSbusPort && FC.MIXER_CONFIG.sbus_out_channels > 0,
  );
  let showFbusChannels = $derived(
    unified && hasFbusPort && FC.MIXER_CONFIG.fbus_master_channels > 0,
  );
  let initialChannels;

  // What each servo drives, for the note above the table: "S1-S4 on PWM
  // outputs, S1-S18 on SBUS". Only with the one servo list.
  let outputNote = $derived.by(() => {
    if (!unified) return "";
    const pwm = FC.MIXER_CONFIG.pwm_servo_count ?? 0;
    const parts = [];
    if (pwm > 0) parts.push($i18n.t("servoOutputPwmNote", { 1: pwm }));
    // Each bus with its own count: SBUS sends at most 16 channels.
    const buses = [];
    if (hasFbusPort) {
      buses.push([
        "F.Bus",
        busOutServoCount(FC.MIXER_CONFIG.fbus_master_channels ?? 0),
      ]);
    }
    if (hasSbusPort) {
      buses.push([
        "SBUS",
        busOutServoCount(Math.min(FC.MIXER_CONFIG.sbus_out_channels ?? 0, 16)),
      ]);
    }
    for (const [name, count] of buses) {
      if (count > 0)
        parts.push($i18n.t("servoOutputBusNote", { 1: count, 2: name }));
    }
    return parts.join(" ");
  });

  // RC passthrough per servo (API 12.11): a mixer rule, staged here and
  // sent on save like the Mixer tab does. The swash and tail outputs are
  // the built-in mixer's and are not offered.
  let rulesLoaded = $state(false);
  let origRules = [];
  let builtin = $derived(builtinOutputSet(FC.MIXER_CONFIG));
  let passthroughServos = $derived(
    unified && rulesLoaded
      ? allServos.filter((servo) => !builtin.has(servo.index + 1))
      : [],
  );
  const rcChannels = Array.from({ length: RC_CHANNEL_COUNT }, (_, i) => i + 1);

  // Servo travel helper (API 12.11): sets both scales from the servo's
  // travel in degrees so an input of 1000 turns it 50 degrees (see
  // servoTravelScale()). A servo on both a PWM output and a bus channel
  // asks which one it is plugged into.
  let travelServos = $derived(
    unified ? allServos.filter((servo) => servo.pwm || servo.bus) : [],
  );
  let travelKinds = $state({});
  let travelDegrees = $state({});

  function travelKind(servo) {
    return travelKinds[servo.index] ?? (servo.pwm ? "pwm" : "bus");
  }

  function travelResult(servo) {
    return servoTravelScale(
      travelKind(servo),
      travelDegrees[servo.index],
      hasExtendedServoScale ? 50 : 100,
    );
  }

  function applyTravel(servo) {
    const result = travelResult(servo);
    if (!result) return;
    const config = FC.SERVO_CONFIG[servo.index];
    config.rneg = result.scale;
    config.rpos = result.scale;
    onFieldChange(servo.index);
  }

  async function loadRules() {
    await MSP.promise(MSPCodes.MSP_MIXER_RULES);
    while (FC.MIXER_RULES.length < Mixer.RULE_COUNT_12_11) {
      FC.MIXER_RULES.push(Mixer.nullRule());
    }
    origRules = Mixer.cloneRules(FC.MIXER_RULES);
    rulesLoaded = true;
  }

  function onPassthroughChange(servo, channel) {
    if (
      setPassthrough(FC.MIXER_RULES, servo.index + 1, channel, Mixer.nullRule)
    ) {
      dirty = true;
    } else if (channel > 0) {
      GUI.log($i18n.t("servoPassthroughNoRule"));
      // show the rule as it is again
      FC.MIXER_RULES = Mixer.cloneRules(FC.MIXER_RULES);
    }
  }

  async function sendRules() {
    for (let index = 0; index < FC.MIXER_RULES.length; index++) {
      if (Mixer.compareRule(FC.MIXER_RULES[index], origRules[index])) continue;
      await new Promise((resolve) => mspHelper.sendMixerRule(index, resolve));
    }
    origRules = Mixer.cloneRules(FC.MIXER_RULES);
  }

  async function setBusChannels(key, count) {
    FC.MIXER_CONFIG[key] = count;
    dirty = true;
    await MSP.promise(
      MSPCodes.MSP_SET_MIXER_CONFIG,
      mspHelper.crunch(MSPCodes.MSP_SET_MIXER_CONFIG),
    );
    await reloadServoList();
  }

  // The FC works the servo count out again at once, so the lists change
  // length. Servos that just appeared keep the FC's values for a revert.
  async function reloadServoList() {
    await MSP.promise(MSPCodes.MSP_MIXER_CONFIG);
    await MSP.promise(MSPCodes.MSP_STATUS);
    await MSP.promise(MSPCodes.MSP_SERVO_CONFIGURATIONS);
    // before the next await, so an edit can't get into the baseline
    for (let i = initialConfig.length; i < FC.SERVO_CONFIG.length; i++) {
      initialConfig.push($state.snapshot(FC.SERVO_CONFIG[i]));
    }
    await MSP.promise(MSPCodes.MSP_SERVO_OVERRIDE);
  }

  // Servos whose Min/Max the firmware has cut because center + travel would
  // leave the signal range. The value snaps back to the limit when read back,
  // so this says why.
  function travelLimitNotes(servos) {
    if (!firmwareLimitsTravel(FC.CONFIG.apiVersion)) return [];
    return servos.flatMap((servo) => {
      const config = FC.SERVO_CONFIG[servo.index];
      if (!config) return [];
      const limited = servoTravelLimited(config, servo.signal);
      const signal = servoSignalRange(servo.signal);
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
  // digital servos, whose travel is set over their own span (see the Servo
  // Travel helper) and not checked against these PWM-oriented bounds. The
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

    for (const { index } of pwmOnlyServos) {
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
    if (supportsBusServos && !unified) {
      await MSP.promise(MSPCodes.MSP_BUS_SERVO_CONFIG);
    }
    await MSP.promise(MSPCodes.MSP_SERVO_OVERRIDE);
    await MSP.promise(MSPCodes.MSP_SERVO);
    if (unified) {
      await loadRules();
    }

    initialConfig = $state.snapshot(FC.SERVO_CONFIG);
    initialCollectiveTrim = FC.MIXER_CONFIG.swash_trim[2];
    initialChannels = {
      sbus: FC.MIXER_CONFIG.sbus_out_channels,
      fbus: FC.MIXER_CONFIG.fbus_master_channels,
    };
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
    if (rulesLoaded) {
      await sendRules();
    }
    await MSP.promise(MSPCodes.MSP_EEPROM_WRITE);
    GUI.log($i18n.t("eepromSaved"));
    initialCollectiveTrim = FC.MIXER_CONFIG.swash_trim[2];
    initialChannels = {
      sbus: FC.MIXER_CONFIG.sbus_out_channels,
      fbus: FC.MIXER_CONFIG.fbus_master_channels,
    };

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
    const channelsChanged =
      unified &&
      (FC.MIXER_CONFIG.sbus_out_channels !== initialChannels.sbus ||
        FC.MIXER_CONFIG.fbus_master_channels !== initialChannels.fbus);
    if (
      FC.MIXER_CONFIG.swash_trim[2] !== initialCollectiveTrim ||
      channelsChanged
    ) {
      FC.MIXER_CONFIG.swash_trim[2] = initialCollectiveTrim;
      FC.MIXER_CONFIG.sbus_out_channels = initialChannels.sbus;
      FC.MIXER_CONFIG.fbus_master_channels = initialChannels.fbus;
      await MSP.promise(
        MSPCodes.MSP_SET_MIXER_CONFIG,
        mspHelper.crunch(MSPCodes.MSP_SET_MIXER_CONFIG),
      );
    }
    if (rulesLoaded) {
      FC.MIXER_RULES = Mixer.cloneRules(origRules);
    }
    // Every servo seen since loading, also those past the count now: an edit
    // to a servo that was only shown for a while is undone too.
    FC.SERVO_CONFIG = initialConfig;
    await new Promise((resolve) => mspHelper.sendServoConfigurations(resolve));
    if (channelsChanged) {
      await MSP.promise(MSPCodes.MSP_MIXER_CONFIG);
      await MSP.promise(MSPCodes.MSP_STATUS);
      await MSP.promise(MSPCodes.MSP_SERVO_CONFIGURATIONS);
      await MSP.promise(MSPCodes.MSP_SERVO_OVERRIDE);
      initialConfig = $state.snapshot(FC.SERVO_CONFIG);
    }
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
  {#if showSbusChannels || showFbusChannels}
    <Section label="servoBusOutputs" summary="servoBusOutputsHelp">
      <div class="bus-channels">
        {#if showSbusChannels}
          <label for="servo-sbus-channels">{$i18n.t("servoSbusChannels")}</label
          >
          <select
            id="servo-sbus-channels"
            value={FC.MIXER_CONFIG.sbus_out_channels}
            onchange={(e) =>
              setBusChannels(
                "sbus_out_channels",
                Number(e.currentTarget.value),
              )}
          >
            {#each SBUS_CHANNEL_COUNTS as count (count)}
              <option value={count}>
                {$i18n.t("servoBusChannelOption", {
                  1: count,
                  2: busOutServoCount(count),
                })}
              </option>
            {/each}
          </select>
        {/if}
        {#if showFbusChannels}
          <label for="servo-fbus-channels">{$i18n.t("servoFbusChannels")}</label
          >
          <select
            id="servo-fbus-channels"
            value={FC.MIXER_CONFIG.fbus_master_channels}
            onchange={(e) =>
              setBusChannels(
                "fbus_master_channels",
                Number(e.currentTarget.value),
              )}
          >
            {#each FBUS_CHANNEL_COUNTS as count (count)}
              <option value={count}>
                {$i18n.t("servoBusChannelOption", {
                  1: count,
                  2: busOutServoCount(count),
                })}
              </option>
            {/each}
          </select>
        {/if}
      </div>
    </Section>
  {/if}

  <Section label={unified ? "servoConfiguration" : "servoConfigurationPwm"}>
    {#if outputNote}
      <p class="output-note">{outputNote}</p>
    {/if}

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
        {unified}
        {onFieldChange}
        {onRateChange}
      />
    </div>
  </Section>

  {#if busServos.length > 0}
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

  {#if travelServos.length > 0}
    <Section label="servoTravel" summary="servoTravelHelp">
      <div class="travel">
        {#each travelServos as servo (servo.index)}
          {@const kind = travelKind(servo)}
          {@const result = travelResult(servo)}
          {@const config = FC.SERVO_CONFIG[servo.index]}
          <span class="travel-servo">
            {$i18n.t("servoNumber")}
            {servo.label}
          </span>
          {#if servo.pwm && servo.bus}
            <select
              aria-label={$i18n.t("servoTravelOutput")}
              value={kind}
              onchange={(e) =>
                (travelKinds[servo.index] = e.currentTarget.value)}
            >
              <option value="pwm">{$i18n.t("servoOutputTagPwm")}</option>
              <option value="bus">{$i18n.t("servoOutputTagBus")}</option>
            </select>
          {:else}
            <span class="travel-kind">
              {$i18n.t(servo.pwm ? "servoOutputTagPwm" : "servoOutputTagBus")}
            </span>
          {/if}
          <span class="travel-input">
            <NumberInput
              id="servo-travel-{servo.index}"
              min="1"
              max="359"
              bind:value={
                () => travelDegrees[servo.index] ?? 0,
                (v) => (travelDegrees[servo.index] = v)
              }
            />
            <span>°</span>
            {#each SERVO_TRAVEL_PRESETS[kind] as preset (preset)}
              <button
                type="button"
                class="travel-preset"
                onclick={() => (travelDegrees[servo.index] = preset)}
              >
                {preset}°
              </button>
            {/each}
          </span>
          <span class="travel-result" class:limited={result?.limited}>
            {#if result}
              {$i18n.t("servoTravelScale", {
                1: result.scale,
                2: config.rneg,
                3: config.rpos,
              })}
            {/if}
          </span>
          <button
            type="button"
            class="travel-apply"
            disabled={!result ||
              (config.rneg === result.scale && config.rpos === result.scale)}
            onclick={() => applyTravel(servo)}
          >
            {$i18n.t("servoTravelApply")}
          </button>
        {/each}
      </div>
    </Section>
  {/if}

  {#if passthroughServos.length > 0}
    <Section label="servoPassthrough" summary="servoPassthroughHelp">
      <div class="passthrough">
        {#each passthroughServos as servo (servo.index)}
          {@const channel = passthroughChannel(FC.MIXER_RULES, servo.index + 1)}
          <label for="servo-passthrough-{servo.index}">
            {$i18n.t("servoNumber")}
            {servo.label}
          </label>
          {#if channel < 0}
            <span class="passthrough-other">
              {$i18n.t("servoPassthroughOtherRules")}
            </span>
          {:else}
            <select
              id="servo-passthrough-{servo.index}"
              value={channel}
              onchange={(e) =>
                onPassthroughChange(servo, Number(e.currentTarget.value))}
            >
              <option value={0}>{$i18n.t("servoPassthroughNone")}</option>
              {#each rcChannels as rc (rc)}
                <option value={rc}>
                  {$i18n.t(Mixer.inputNames[rcChannelInput(rc)])}
                </option>
              {/each}
            </select>
          {/if}
        {/each}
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
    <Section label={unified ? "servoOverride" : "servoOverridePwm"}>
      <ServoOverrideTable servos={pwmServos} />
    </Section>

    {#if busServos.length > 0}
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

  .bus-channels {
    display: grid;
    grid-template-columns: max-content max-content;
    align-items: center;
    gap: 8px 12px;
    padding: 8px;
  }

  .passthrough {
    display: grid;
    grid-template-columns: max-content minmax(0, 260px);
    align-items: center;
    gap: 6px 12px;
    padding: 8px;
  }

  .travel {
    display: grid;
    grid-template-columns:
      max-content max-content max-content minmax(0, 1fr)
      max-content;
    align-items: center;
    gap: 6px 12px;
    padding: 8px;
  }

  .travel-input {
    display: flex;
    align-items: center;
    gap: 6px;
  }

  .travel-kind,
  .travel-result {
    color: var(--color-text-soft);
    font-size: 0.85rem;
  }

  .travel-result.limited {
    color: var(--color-danger);
  }

  .travel-preset,
  .travel-apply {
    @extend %button;

    padding: 0 8px;
  }

  .passthrough-other {
    color: var(--color-text-soft);
    font-size: 0.85rem;
  }

  .output-note {
    margin: 4px 8px 8px;
    color: var(--color-text-soft);
    font-size: 0.85rem;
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
