<script>
  import { getContext, onDestroy, onMount } from "svelte";

  import { FC } from "@/js/fc.svelte.js";
  import { i18n } from "@/js/i18n.js";
  import { MSP } from "@/js/msp.svelte.js";
  import { MSPCodes } from "@/js/msp/MSPCodes.js";
  import { mspHelper } from "@/js/msp/MSPHelper.js";
  import { busOutServoCount, unifiedServos } from "@/js/servoLayout.js";
  import {
    PORT_NAMES_RF2,
    UART_NAMES,
    VCP_PORT_IDENTIFIER,
    getPortFunc,
  } from "@/tabs/configuration/util.js";

  import RebootLater from "./RebootLater.svelte";
  import ServoArt from "./ServoArt.svelte";
  import {
    BUS_PROTOCOLS,
    busProtocol,
    clearBusOutput,
    busPort as findBusPort,
    needsPinSwap,
    recommendedPort,
    setBusOutput,
  } from "./busOutput.js";

  const wiz = getContext("setupWizard");

  const POLL_MS = 1000;
  const FBUS_SOURCE = 0; // FC.FBUS_SENSORS source: 0 = F.Bus, 1 = S.Port

  // Before API 12.11 bus servos are a list of their own, set up on the
  // Servos tab; this step only points there.
  let unified = $derived(unifiedServos(FC.CONFIG.apiVersion));

  // The port or its wiring changed: applies after the gate's reboot.
  // Held by the wizard: coming back to the step before the reboot must not
  // poll or show the badge for the old wiring.
  let connChanged = $derived(wiz.busConnectionChanged);
  let channelsChanged = $state(false);
  let pollTimer;
  let stopped = false;

  // The F.Bus wiring is read by the wizard with the rest of its snapshot.
  onMount(() => {
    // F.Bus devices answer, which shows the wiring is right. Only on the
    // port as the FC runs it now, so not after a change before the reboot.
    async function poll() {
      if (stopped) return;
      if (unified && protocol === "fbus" && !connChanged) {
        await MSP.promise(MSPCodes.MSP2_GET_FBUS_SENSORS);
      }
      if (!stopped) pollTimer = setTimeout(poll, POLL_MS);
    }
    poll();
  });

  onDestroy(() => {
    stopped = true;
    clearTimeout(pollTimer);
  });

  wiz.setCommit(async () => {
    function send(code) {
      return MSP.promise(code, mspHelper.crunch(code));
    }
    if (connChanged) {
      await send(MSPCodes.MSP_SET_SERIAL_CONFIG);
      if (FC.FBUS_MASTER_CONFIG.pinSwap != null) {
        await send(MSPCodes.MSP2_SET_FBUS_MASTER_CONFIG);
      }
    }
    if (connChanged || channelsChanged) {
      await send(MSPCodes.MSP_SET_MIXER_CONFIG);
      channelsChanged = false;
    }
  });

  function changeConnection() {
    wiz.markBusConnectionChanged();
    wiz.requestReboot();
    wiz.markChanged();
  }

  function maskOf(port) {
    return port.functionMask ?? 0;
  }

  function setMask(port, mask) {
    port.functionMask = mask;
    port.functions = mspHelper.serialPortFunctionMaskToFunctions(mask);
  }

  //// 1. Protocol. Only the bus outputs this firmware has (a channel count
  //// of 0 means not built). "None" takes the bus output off its port.

  let available = $derived(
    Object.keys(BUS_PROTOCOLS).filter(
      (key) => (FC.MIXER_CONFIG[BUS_PROTOCOLS[key].channelsKey] ?? 0) > 0,
    ),
  );

  let ports = $derived(
    (FC.SERIAL_CONFIG.ports ?? []).filter(
      (p) => p && p.identifier !== VCP_PORT_IDENTIFIER,
    ),
  );
  let portNames = $derived(PORT_NAMES_RF2[FC.CONFIG.boardDesign]);
  let protocol = $derived(busProtocol(ports));
  let busPort = $derived(findBusPort(ports, protocol));

  // A protocol picked before any port is free to take it.
  let wanted = $state(null);
  let shownProtocol = $derived(protocol ?? wanted);

  // Whether the wizard can set which pin F.Bus is on: null on firmware that
  // doesn't send the port wiring.
  let canSetPin = $derived(FC.FBUS_MASTER_CONFIG.pinSwap != null);

  function applyPin(port) {
    if (canSetPin && shownProtocol === "fbus") {
      FC.FBUS_MASTER_CONFIG.pinSwap = needsPinSwap(portNames, port);
    }
  }

  function chooseProtocol(value) {
    wanted = value || null;
    if (!wanted) {
      clearBusOutput(ports, setMask);
      changeConnection();
      return;
    }
    // Keep the port already chosen, otherwise start on the SBUS connector.
    const port = busPort ?? recommendedPort(ports, portNames);
    if (port && setBusOutput(ports, port, wanted, setMask)) {
      applyPin(port);
      changeConnection();
    }
  }

  //// 2. Port. Only a free port, or the one the bus output is on now.

  function portName(port) {
    return (
      portNames?.[port.identifier] ??
      UART_NAMES[port.identifier] ??
      port.identifier
    );
  }

  function usedFor(port) {
    const func = getPortFunc(maskOf(port));
    return $i18n.t(`portsFunction_${func ? func.name : "CUSTOM"}`);
  }

  function choosePort(port) {
    if (port === busPort || maskOf(port) !== 0) return;
    if (setBusOutput(ports, port, shownProtocol, setMask)) {
      applyPin(port);
      changeConnection();
    }
  }

  //// 3. Channels: how many servos the bus carries.

  let config = $derived(shownProtocol ? BUS_PROTOCOLS[shownProtocol] : null);

  function chooseChannels(value) {
    FC.MIXER_CONFIG[config.channelsKey] = Number(value);
    channelsChanged = true;
    wiz.markChanged();
  }

  //// 4. Signal. F.Bus devices answer, so they prove the wiring; SBUS is
  //// one way and can only be checked by watching a servo move.

  let devices = $derived(
    (FC.FBUS_SENSORS ?? []).filter((s) => s.source === FBUS_SOURCE).length,
  );

  function useOtherPin() {
    FC.FBUS_MASTER_CONFIG.pinSwap = !FC.FBUS_MASTER_CONFIG.pinSwap;
    changeConnection();
  }
</script>

<div class="with-art">
  <div class="art"><ServoArt /></div>
  <div class="text"><p>{$i18n.t("setupWizardBusIntro")}</p></div>
</div>

{#if !unified}
  <div class="note">{$i18n.t("setupWizardBusOlderFirmware")}</div>
{:else}
  {#if available.length === 0}
    <div class="note">{$i18n.t("setupWizardBusNotBuilt")}</div>
  {:else}
    <section class="card">
      <h3>
        <span class="num">1</span>{$i18n.t("setupWizardBusProtocolTitle")}
      </h3>
      <div class="actions">
        <select
          value={shownProtocol ?? ""}
          onchange={(e) => chooseProtocol(e.currentTarget.value)}
        >
          <option value="">{$i18n.t("setupWizardBusProtocolNone")}</option>
          {#if available.includes("fbus")}
            <option value="fbus">F.Bus</option>
          {/if}
          {#if available.includes("sbus")}
            <option value="sbus">SBUS</option>
          {/if}
        </select>
        <span class="muted">{$i18n.t("setupWizardBusProtocolHelp")}</span>
      </div>

      {#if shownProtocol}
        <h3><span class="num">2</span>{$i18n.t("setupWizardBusPortTitle")}</h3>
        <div class="tiles" role="radiogroup">
          {#each ports as port (port.identifier)}
            {@const isBus = port === busPort}
            {@const free = maskOf(port) === 0}
            <button
              type="button"
              role="radio"
              aria-checked={isBus}
              class={["tile", isBus && "selected"]}
              disabled={!isBus && !free}
              onclick={() => choosePort(port)}
            >
              <span class="tile-name">
                {portName(port)}
                {#if isBus}
                  <i class="fas fa-check-circle" aria-hidden="true"></i>
                {/if}
              </span>
              <span class="muted">
                {#if isBus}
                  {shownProtocol === "fbus" ? "F.Bus" : "SBUS"}
                {:else if free}
                  {$i18n.t("setupWizardReceiverPortFree")}
                {:else}
                  {$i18n.t("setupWizardReceiverPortInUse", {
                    1: usedFor(port),
                  })}
                {/if}
              </span>
            </button>
          {/each}
        </div>
        {#if !busPort}
          <p class="muted">{$i18n.t("setupWizardBusPortNone")}</p>
        {/if}

        <h3>
          <span class="num">3</span>{$i18n.t("setupWizardBusChannelsTitle")}
        </h3>
        <div class="actions">
          <select
            value={FC.MIXER_CONFIG[config.channelsKey]}
            onchange={(e) => chooseChannels(e.currentTarget.value)}
          >
            {#each config.channels as count (count)}
              <option value={count}>
                {$i18n.t("servoBusChannelOption", {
                  1: count,
                  2: busOutServoCount(count),
                })}
              </option>
            {/each}
          </select>
          <span class="muted">{$i18n.t("setupWizardBusChannelsHelp")}</span>
        </div>
      {/if}

      {#if connChanged}
        <RebootLater />
      {/if}
    </section>

    {#if busPort}
      <section class="card">
        <h3>
          <span class="num">4</span>{$i18n.t("setupWizardBusSignalTitle")}
          {#if protocol === "fbus" && !connChanged}
            <span class={["badge", devices > 0 ? "good" : "bad"]}>
              <i
                class={["fas", devices > 0 ? "fa-check" : "fa-times"]}
                aria-hidden="true"
              ></i>
              {devices > 0
                ? $i18n.t("setupWizardBusDevices", { 1: devices })
                : $i18n.t("setupWizardBusNoDevices")}
            </span>
          {/if}
        </h3>

        {#if protocol === "sbus"}
          <p>{$i18n.t("setupWizardBusSbusSignal")}</p>
        {:else}
          <p>{$i18n.t("setupWizardBusFbusSignal")}</p>
          {#if canSetPin}
            <div class="actions">
              <span>
                {FC.FBUS_MASTER_CONFIG.pinSwap
                  ? $i18n.t("setupWizardBusOnRxPin", { 1: portName(busPort) })
                  : $i18n.t("setupWizardBusOnTxPin", { 1: portName(busPort) })}
              </span>
              <button class="btn" disabled={wiz.armed} onclick={useOtherPin}>
                {$i18n.t("setupWizardBusOtherPin")}
              </button>
            </div>
            <p class="muted">{$i18n.t("setupWizardBusOtherPinHelp")}</p>
          {:else}
            <p class="muted">{$i18n.t("setupWizardBusPinFixed")}</p>
          {/if}
        {/if}
      </section>
    {/if}
  {/if}
{/if}

<div>
  <button class="btn" onclick={() => wiz.openTab("servos")}>
    {$i18n.t("setupWizardBusOpenServos")}
  </button>
</div>

<style lang="scss">
  .btn {
    @extend %button;
  }

  select {
    min-width: 220px;
  }
</style>
