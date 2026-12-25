<script>
  import { onDestroy } from "svelte";

  import ErrorNote from "@/components/notes/ErrorNote.svelte";

  import * as clipboard from "@/js/clipboard.js";
  import { config } from "@/js/config.svelte.ts";
  import { CONFIGURATOR } from "@/js/configurator.svelte.js";
  import { FC } from "@/js/fc.svelte.js";
  import { i18n } from "@/js/i18n.js";
  import { readTune } from "@/js/tune_share/read.js";
  import { deleteTune, shareTune } from "@/js/tune_share/server.js";
  import { distinctProfiles } from "@/js/tune_share/tune.js";
  import { getRatesTypes } from "@/tabs/rates/rateTypes.js";

  /*
    Shares the tune on tunes.rotorflight.org and shows the link. The delete
    key the server gives is only kept in this configurator's settings
    (config.sharedTunes), as there are no accounts.

    onclose runs when the dialog is closed and the FC is back on its profiles.
  */
  let { onclose } = $props();

  const PARTS = [
    { key: "servos", label: "shareTuneServos" },
    { key: "blades", label: "shareTuneBlades" },
    { key: "tail_blades", label: "shareTuneTailBlades" },
    { key: "motor", label: "shareTuneMotor" },
    { key: "esc", label: "shareTuneEsc" },
  ];

  // "reading", "form", "sharing", "done" or "failed" (the FC can't be read)
  let step = $state("reading");
  let error = $state("");
  let dialogEl;
  let abort = null;
  let reading = null;

  let tune = $state.raw(null);
  let form = $state({ model: "", pilot: "", notes: "", equipment: {} });
  let listed = $state(true);
  let chosenPids = $state([]);
  let chosenRates = $state([]);
  let result = $state.raw(null);
  let copied = $state(false);

  let shared = $state.raw(config.sharedTunes);
  let deleting = $state(null);

  let ratesTypes = $derived(getRatesTypes(FC.CONFIG.apiVersion));
  // A made-up tune helps nobody; the dev build can send one to a local server.
  const virtual = CONFIGURATOR.virtualMode && !import.meta.env.DEV;
  let ready = $derived(
    !virtual &&
      form.model.trim() !== "" &&
      chosenPids.length > 0 &&
      chosenRates.length > 0,
  );

  export async function open() {
    step = "reading";
    error = "";
    shared = config.sharedTunes;
    dialogEl.showModal();
    try {
      reading = readTune();
      tune = await reading;
    } catch (e) {
      console.error("Reading the tune failed:", e);
      error = $i18n.t("shareTuneReadFailed");
      step = "failed";
      return;
    }
    if (!tune) {
      error = $i18n.t("shareTuneArmed");
      step = "failed";
      return;
    }
    const details = config.sharedTuneDetails;
    const model = FC.CONFIG.name.trim();
    form = {
      model,
      pilot: details.pilot ?? "",
      notes: details.models?.[model]?.notes ?? "",
      equipment: { ...details.models?.[model]?.equipment },
    };
    listed = details.listed ?? true;
    chosenPids = distinctProfiles(tune.pidProfiles);
    chosenRates = distinctProfiles(tune.rateProfiles);
    step = "form";
  }

  function rememberDetails(model) {
    const details = config.sharedTuneDetails;
    const { notes, equipment } = $state.snapshot(form);
    config.sharedTuneDetails = {
      pilot: form.pilot.trim(),
      listed,
      models: { ...details.models, [model]: { notes, equipment } },
    };
  }

  function saveShared(list) {
    config.sharedTunes = list;
    shared = list;
  }

  async function onShare(e) {
    e.preventDefault();
    if (!ready) return;
    step = "sharing";
    error = "";
    const { pidProfiles, rateProfiles, ...setup } = tune;
    const model = form.model.trim();
    rememberDetails(model);
    const controller = new AbortController();
    abort = controller;
    try {
      const answer = await shareTune(
        {
          version: 1,
          ...setup,
          ...$state.snapshot(form),
          model,
          pid_profiles: pidProfiles.filter((p) => chosenPids.includes(p.index)),
          rate_profiles: rateProfiles.filter((p) =>
            chosenRates.includes(p.index),
          ),
        },
        listed,
        controller.signal,
      );
      if (answer.delete_key) {
        const { id, url, delete_key: deleteKey } = answer;
        saveShared([
          { id, url, deleteKey, model, createdAt: Date.now() },
          ...config.sharedTunes,
        ]);
      }
      // Closed while the tune was being sent: it is in the list.
      if (controller.signal.aborted) return;
      result = answer;
      copied = false;
      step = "done";
    } catch (e) {
      if (controller.signal.aborted) return;
      error = e.message || $i18n.t("shareTuneNoServer");
      step = "form";
    }
  }

  async function onCopy() {
    await clipboard.writeText(result.url);
    copied = true;
  }

  async function onDelete(entry) {
    deleting = entry.id;
    error = "";
    try {
      await deleteTune(entry.id, entry.deleteKey);
      saveShared(config.sharedTunes.filter((s) => s.id !== entry.id));
      // The link just shown doesn't work any more.
      if (step === "done" && result.id === entry.id) dialogEl.close();
    } catch (e) {
      error = e.message || $i18n.t("shareTuneNoServer");
    } finally {
      deleting = null;
    }
  }

  function openUrl(url) {
    window.open(url, "_system");
  }

  async function onDialogClose() {
    abort?.abort();
    // Pressing Escape twice closes a dialog whatever oncancel says.
    await reading?.catch(() => {});
    onclose?.();
  }

  onDestroy(() => abort?.abort());
</script>

<!-- While the profiles are being switched for reading, Escape has to wait. -->
<dialog
  bind:this={dialogEl}
  class="svelte"
  oncancel={(e) => step === "reading" && e.preventDefault()}
  onclose={onDialogClose}
>
  <h3>{$i18n.t("shareTuneTitle")}</h3>

  {#if step === "reading"}
    <p class="text">{$i18n.t("shareTuneReading")}</p>
  {:else if step === "failed"}
    <ErrorNote>{error}</ErrorNote>
    <div class="buttons">
      <button class="btn" onclick={() => dialogEl.close()}>
        {$i18n.t("close")}
      </button>
    </div>
  {:else if step === "done"}
    <p class="text">
      {$i18n.t(result.existing ? "shareTuneExisting" : "shareTuneDone")}
      {#if result.existing && listed && !result.listed}
        {$i18n.t("shareTuneExistingUnlisted")}
      {:else if result.existing && !listed && result.listed}
        {$i18n.t("shareTuneExistingListed")}
      {/if}
    </p>
    <div class="link">
      <input
        type="text"
        readonly
        value={result.url}
        aria-label={$i18n.t("shareTuneLink")}
        onfocus={(e) => e.currentTarget.select()}
      />
      <button class="btn primary" onclick={onCopy}>
        {$i18n.t(copied ? "shareTuneCopied" : "shareTuneCopy")}
      </button>
      <button class="btn" onclick={() => openUrl(result.url)}>
        {$i18n.t("shareTuneOpen")}
      </button>
    </div>
    {#if error}
      <ErrorNote>{error}</ErrorNote>
    {/if}
    {@render sharedList()}
    <div class="buttons">
      <button class="btn" onclick={() => dialogEl.close()}>
        {$i18n.t("close")}
      </button>
    </div>
  {:else}
    <p class="note">{$i18n.t("shareTuneNote")}</p>
    <form onsubmit={onShare}>
      <fieldset disabled={step === "sharing"}>
        <div class="fields">
          <label for="share-model">{$i18n.t("shareTuneModel")}</label>
          <input
            id="share-model"
            type="text"
            maxlength="60"
            required
            bind:value={form.model}
          />
          <label for="share-pilot">
            {$i18n.t("shareTunePilot")}
            <span class="optional">{$i18n.t("shareTuneOptional")}</span>
          </label>
          <input
            id="share-pilot"
            type="text"
            maxlength="40"
            bind:value={form.pilot}
          />
        </div>

        <div class="profiles">
          <div role="group" aria-labelledby="share-pids">
            <h4 id="share-pids">{$i18n.t("shareTunePidProfiles")}</h4>
            {#each tune.pidProfiles as { index, governor } (index)}
              <label class="check">
                <input type="checkbox" value={index} bind:group={chosenPids} />
                {$i18n.t(`profilesSubTab${index}`)}
                {#if governor}
                  <span class="optional">{governor.headspeed} rpm</span>
                {/if}
              </label>
            {/each}
          </div>
          <div role="group" aria-labelledby="share-rates">
            <h4 id="share-rates">{$i18n.t("shareTuneRateProfiles")}</h4>
            {#each tune.rateProfiles as { index, rates_type } (index)}
              <label class="check">
                <input type="checkbox" value={index} bind:group={chosenRates} />
                {$i18n.t("shareTuneRateProfile", { 1: index })}
                <span class="optional">{ratesTypes[rates_type]}</span>
              </label>
            {/each}
          </div>
        </div>

        <h4>
          {$i18n.t("shareTuneEquipment")}
          <span class="optional">{$i18n.t("shareTuneOptional")}</span>
        </h4>
        <div class="fields">
          {#each PARTS as { key, label } (key)}
            <label for={`share-${key}`}>{$i18n.t(label)}</label>
            <input
              id={`share-${key}`}
              type="text"
              maxlength="60"
              bind:value={
                () => form.equipment[key] ?? "",
                (v) => (form.equipment[key] = v)
              }
            />
          {/each}
          <label for="share-notes">{$i18n.t("shareTuneNotes")}</label>
          <textarea
            id="share-notes"
            rows="3"
            maxlength="600"
            placeholder={$i18n.t("shareTuneNotesHint")}
            bind:value={form.notes}></textarea>
        </div>

        <label class="check listed">
          <input type="checkbox" bind:checked={listed} />
          {$i18n.t("shareTuneListed")}
        </label>
        <p class="text">
          {$i18n.t(listed ? "shareTuneListedHelp" : "shareTuneUnlistedHelp")}
        </p>
      </fieldset>

      {#if error}
        <div class="error" role="alert"><ErrorNote>{error}</ErrorNote></div>
      {/if}
      {#if virtual}
        <p class="note">{$i18n.t("shareTuneVirtual")}</p>
      {/if}
      {@render sharedList()}
      <div class="buttons">
        <button type="button" class="btn" onclick={() => dialogEl.close()}>
          {$i18n.t("cancel")}
        </button>
        <button class="btn primary" disabled={!ready || step === "sharing"}>
          {$i18n.t(step === "sharing" ? "shareTuneSharing" : "shareTuneSubmit")}
        </button>
      </div>
    </form>
  {/if}
</dialog>

{#snippet sharedList()}
  {#if shared.length > 0}
    <details>
      <summary>{$i18n.t("shareTuneMine", { 1: shared.length })}</summary>
      <ul>
        {#each shared as entry (entry.id)}
          <li>
            <button
              type="button"
              class="shared-link"
              title={entry.url}
              onclick={() => openUrl(entry.url)}>{entry.model}</button
            >
            <span class="optional">
              {new Date(entry.createdAt).toLocaleDateString()}
            </span>
            <button
              type="button"
              class="btn"
              disabled={deleting !== null}
              aria-label={`${$i18n.t("shareTuneDelete")}: ${entry.model}`}
              onclick={() => onDelete(entry)}
            >
              {$i18n.t("shareTuneDelete")}
            </button>
          </li>
        {/each}
      </ul>
    </details>
  {/if}
{/snippet}

<style lang="scss">
  dialog {
    width: min(40rem, 94vw);
    max-height: 92vh;
    overflow-y: auto;
    font-size: 0.8rem;
  }

  h3 {
    margin: 0 0 6px;
  }

  h4 {
    margin: 16px 0 6px;
    font-weight: 600;
  }

  .text {
    margin: 0 0 12px;
    color: var(--color-text-soft);
    line-height: 1.5;
  }

  .error {
    margin-top: 12px;
  }

  .optional {
    font-weight: 400;
    color: var(--color-text-muted);
  }

  fieldset {
    margin: 0;
    padding: 0;
    border: none;
  }

  .fields {
    display: grid;
    grid-template-columns: minmax(7rem, auto) minmax(0, 1fr);
    align-items: center;
    gap: 6px 12px;

    input,
    textarea {
      width: 100%;
    }

    label[for="share-notes"] {
      align-self: start;
    }
  }

  textarea {
    padding: 4px 8px;
    font: inherit;
    line-height: 1.5;
    resize: vertical;
    color: var(--color-text);
    background-color: var(--color-input-bg);
    border: 1px solid var(--color-border-soft);
    border-radius: var(--radius-sm);

    &:focus {
      outline: none;
      border-color: var(--color-border-accent);
      box-shadow: 0 0 0 3px var(--color-focus-ring);
    }
  }

  .profiles {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(13rem, 1fr));
    gap: 0 24px;
  }

  .check {
    display: flex;
    align-items: center;
    gap: 8px;
    min-height: 1.6rem;

    input {
      flex: none;
      width: 14px;
      height: 14px;
      accent-color: var(--color-accent-500);
    }
  }

  .listed {
    margin-top: 14px;
  }

  .link {
    display: flex;
    flex-wrap: wrap;
    gap: 8px;
    margin-bottom: 12px;

    input {
      flex: 1 1 16rem;
    }
  }

  details {
    margin-top: 14px;
  }

  summary {
    cursor: pointer;
  }

  ul {
    margin: 6px 0 0;
    padding: 0;
    list-style: none;
  }

  li {
    display: flex;
    align-items: center;
    gap: 10px;
    padding: 4px 0;
  }

  .shared-link {
    padding: 0;
    font: inherit;
    text-align: left;
    overflow-wrap: anywhere;
    color: var(--color-accent-500);
    background: none;
    border: none;
    cursor: pointer;

    &:hover {
      text-decoration: underline;
    }
  }

  li .btn {
    margin-left: auto;
  }

  .buttons {
    display: flex;
    justify-content: flex-end;
    gap: 8px;
    margin-top: 16px;
  }

  .btn {
    @extend %button;
  }

  .primary {
    @extend %button-primary;
  }
</style>
