<script>
  import DOMPurify from "dompurify";
  import { marked } from "marked";

  import InfoNote from "@/components/notes/InfoNote.svelte";

  import { FC } from "@/js/fc.svelte.js";
  import { i18n } from "@/js/i18n.js";
  import { i18n as legacyI18n } from "@/js/localization.js";

  import StatusBadge from "./StatusBadge.svelte";
  import { boardFit } from "./search.js";

  const GROUP_DELIMITER = ":";

  /**
   * tracker: ReactivePresetTracker, showSource: name the preset's source.
   */
  let { tracker, showSource = false } = $props();

  let dialog;
  let resolveShow;

  let source = $state(null);
  /** @type {?import("@/js/presets/source/preset_instance.js").default} */
  let instance = $state.raw(null);
  /** Shown from the list of picked presets: only "Done", no apply. */
  let editing = $state(false);
  let loading = $state(true);
  let error = $state("");
  let view = $state("description");
  let result = null;

  let optionValues = $state([]);
  let cliText = $state("");

  const preset = $derived(instance?.presetData);
  const viewLink = $derived(
    source && preset ? source.metadata.viewUrl + preset.fullPath : "",
  );
  const starred = $derived(viewLink ? tracker.isStarred(viewLink) : false);
  const fit = $derived(preset ? boardFit(preset, FC.CONFIG.boardName) : "any");
  const versionOk = $derived(
    !preset?.firmware_version?.length ||
      preset.firmware_version.some((fw) =>
        FC.CONFIG.flightControllerVersion?.startsWith(fw),
      ),
  );

  const description = $derived.by(() => {
    const text = preset?.description?.join("\n") ?? "";
    if (preset?.parser === "MARKED") {
      const html = DOMPurify.sanitize(marked.parse(text));
      return {
        html: html.replaceAll(
          "<a ",
          '<a target="_blank" rel="noopener noreferrer" ',
        ),
      };
    }
    return { text };
  });

  const hasDescription = $derived(
    description.html !== undefined
      ? description.html.trim() !== ""
      : description.text.trim() !== "",
  );

  function defaultOptionValues() {
    const values = [];
    for (const option of preset.options ?? []) {
      if (option.options) {
        for (const o of option.options) {
          if (o.checked) values.push(option.name + GROUP_DELIMITER + o.name);
        }
      } else if (option.checked) {
        values.push(option.name);
      }
    }
    return values;
  }

  function render() {
    instance.optionsValues = optionValues;
    instance.renderedCliArr = source.retriever.parser.renderPreset(
      instance.cliStringsArr,
      optionValues,
    );
    cliText = instance.renderedCliArr
      .filter((line) => line.trim() !== "")
      .join("\n");
  }

  function setOption(value, on) {
    optionValues = on
      ? [...optionValues.filter((v) => v !== value), value]
      : optionValues.filter((v) => v !== value);
    render();
  }

  /** Selects `value` and clears the other options of its exclusive group. */
  function setExclusive(group, value) {
    const prefix = group.name + GROUP_DELIMITER;
    optionValues = [
      ...optionValues.filter((v) => !v.startsWith(prefix)),
      value,
    ];
    render();
  }

  /**
   * Shows the preset. Resolves with "add" (add it to the list), "apply"
   * (apply it now) or null (closed).
   * @returns {Promise<?string>}
   */
  export function show(presetSource, presetInstance, { edit = false } = {}) {
    source = presetSource;
    instance = presetInstance;
    editing = edit;
    loading = true;
    error = "";
    view = "description";
    result = null;
    dialog.showModal();

    source.retriever
      .loadPreset(instance)
      .then(() => {
        optionValues = instance.optionsValues ?? defaultOptionValues();
        render();
        if (!hasDescription) view = "cli";
        loading = false;
      })
      .catch((err) => {
        console.error(err);
        error = $i18n.t("presetsLoadError");
      });

    return new Promise((resolve) => (resolveShow = resolve));
  }

  function confirmPick() {
    if (instance.completeWarning && !confirm(instance.completeWarning)) {
      return false;
    }
    if (
      !versionOk &&
      !confirm(
        legacyI18n.getMessage("presetsWarningWrongVersionConfirmation", [
          preset.firmware_version,
          FC.CONFIG.flightControllerVersion,
        ]),
      )
    ) {
      return false;
    }
    return true;
  }

  function finish(action) {
    if (action !== "done" && !confirmPick()) return;
    result = action;
    dialog.close();
  }

  function onClose() {
    resolveShow?.(result);
    resolveShow = null;
  }
</script>

<dialog class="preset-dialog" bind:this={dialog} onclose={onClose}>
  {#if instance}
    <header>
      <div class="badges">
        <StatusBadge status={preset.status} />
        {#if preset.category}<span class="category">{preset.category}</span
          >{/if}
        <span class="grow"></span>
        <button
          class="star {starred ? 'fas' : 'far'} fa-star"
          class:starred
          title={$i18n.t(starred ? "presetsUnstar" : "presetsStar")}
          aria-label={$i18n.t(starred ? "presetsUnstar" : "presetsStar")}
          aria-pressed={starred}
          onclick={() => tracker.toggleStar(viewLink)}
        ></button>
      </div>
      <h3>{preset.title}</h3>
      <dl>
        {#if preset.author}
          <dt>{$i18n.t("presetAuthor")}</dt>
          <dd>{preset.author}</dd>
        {/if}
        {#if preset.firmware_version?.length}
          <dt>{$i18n.t("presetVersions")}</dt>
          <dd class:mismatch={!versionOk}>
            {preset.firmware_version.join(", ")}
            {#if !versionOk}
              <span class="fas fa-exclamation-triangle"></span>
              {$i18n.t("presetsYourFirmware", {
                version: FC.CONFIG.flightControllerVersion,
              })}
            {/if}
          </dd>
        {/if}
        {#if preset.board_name?.length}
          <dt>{$i18n.t("presetBoards")}</dt>
          <dd class:mismatch={fit === "other" && !!FC.CONFIG.boardName}>
            {preset.board_name.join(", ")}
          </dd>
        {/if}
        {#if preset.keywords?.length}
          <dt>{$i18n.t("presetKeywords")}</dt>
          <dd>{preset.keywords.join(", ")}</dd>
        {/if}
        {#if showSource}
          <dt>{$i18n.t("presetSource")}</dt>
          <dd>{source.metadata.name}</dd>
        {/if}
      </dl>
    </header>

    <div class="body">
      {#if error}
        <p class="error">{error}</p>
      {:else if loading}
        <div class="spinner"></div>
      {:else}
        {#if preset.options?.length}
          <section class="options" class:review={preset.force_options_review}>
            <h4>{$i18n.t("presetOptions")}</h4>
            {#if preset.force_options_review}
              <InfoNote message="presetsReviewOptionsWarning" />
            {/if}
            {#each preset.options as option (option.name)}
              {#if option.options}
                <fieldset>
                  <legend>{option.name}</legend>
                  {#each option.options as o (o.name)}
                    {@const value = option.name + GROUP_DELIMITER + o.name}
                    <label>
                      {#if option.isExclusive}
                        <input
                          type="radio"
                          name={option.name}
                          checked={optionValues.includes(value)}
                          onchange={() => setExclusive(option, value)}
                        />
                      {:else}
                        <input
                          type="checkbox"
                          checked={optionValues.includes(value)}
                          onchange={(e) => setOption(value, e.target.checked)}
                        />
                      {/if}
                      {o.name}
                    </label>
                  {/each}
                </fieldset>
              {:else}
                <label>
                  <input
                    type="checkbox"
                    checked={optionValues.includes(option.name)}
                    onchange={(e) => setOption(option.name, e.target.checked)}
                  />
                  {option.name}
                </label>
              {/if}
            {/each}
          </section>
        {/if}

        <div class="view-switch" role="tablist">
          <button
            role="tab"
            aria-selected={view === "description"}
            class:active={view === "description"}
            disabled={!hasDescription}
            onclick={() => (view = "description")}
          >
            {$i18n.t("presetsDescription")}
          </button>
          <button
            role="tab"
            aria-selected={view === "cli"}
            class:active={view === "cli"}
            onclick={() => (view = "cli")}
          >
            {$i18n.t("presetsCliCommands")}
          </button>
        </div>

        <div class="text">
          {#if view === "cli"}
            <pre class="cli">{cliText}</pre>
          {:else if description.html !== undefined}
            <div class="markdown">
              <!-- eslint-disable-next-line svelte/no-at-html-tags -->
              {@html description.html}
            </div>
          {:else}
            <pre class="plain">{description.text}</pre>
          {/if}
        </div>
      {/if}
    </div>

    <div class="buttons">
      <a
        class="btn link"
        href={instance.viewLink}
        target="_blank"
        rel="noopener noreferrer"
        ><span class="fas fa-external-link-alt"></span>
        {$i18n.t("presetsViewOnline")}</a
      >
      {#if preset.discussion}
        <a
          class="btn link"
          href={preset.discussion}
          target="_blank"
          rel="noopener noreferrer"
          ><span class="fas fa-comments"></span>
          {$i18n.t("presetsOpenDiscussion")}</a
        >
      {/if}
      <span class="grow"></span>
      {#if editing}
        <button class="btn primary" onclick={() => finish("done")}>
          {$i18n.t("presetsDone")}
        </button>
      {:else}
        <button class="btn" onclick={() => dialog.close()}>
          {$i18n.t("close")}
        </button>
        <button
          class="btn"
          disabled={loading || !!error}
          onclick={() => finish("add")}
        >
          {$i18n.t("presetsAddToList")}
        </button>
        <button
          class="btn primary"
          disabled={loading || !!error}
          onclick={() => finish("apply")}
        >
          {$i18n.t("presetsApplyNow")}
        </button>
      {/if}
    </div>
  {/if}
</dialog>

<style lang="scss">
  .preset-dialog {
    width: min(56rem, 92vw);
    max-height: 90vh;
    padding: 0;
    overflow: hidden;

    &[open] {
      display: flex;
      flex-direction: column;
    }
  }

  header {
    padding: 14px 18px 12px;
    border-bottom: 1px solid var(--color-border-soft);

    h3 {
      margin: 6px 0 8px;
      font-size: 1.1rem;
      font-weight: 600;
    }
  }

  .badges {
    display: flex;
    align-items: center;
    gap: 8px;
  }

  .category {
    font-size: 0.7rem;
    font-weight: 600;
    letter-spacing: 0.04em;
    color: var(--color-text-muted);
  }

  .grow {
    flex-grow: 1;
  }

  .star {
    padding: 2px 4px;
    font-size: 1rem;
    color: var(--color-text-muted);
    border: none;
    border-radius: var(--radius-sm);
    background: none;
    cursor: pointer;

    &.starred {
      color: var(--color-signal);
    }

    &:focus-visible {
      outline: none;
      box-shadow: 0 0 0 3px var(--color-focus-ring);
    }
  }

  dl {
    display: grid;
    grid-template-columns: auto 1fr;
    gap: 2px 12px;
    margin: 0;
    font-size: 0.78rem;
  }

  dt {
    color: var(--color-text-muted);
  }

  dd {
    margin: 0;
  }

  .mismatch {
    color: var(--color-warning);
    font-weight: 600;
  }

  .body {
    display: flex;
    flex-direction: column;
    gap: 12px;
    min-height: 0;
    padding: 14px 18px;
    overflow-y: auto;
  }

  .options {
    display: flex;
    flex-direction: column;
    gap: 8px;
    padding: 10px 12px;
    border: 1px solid var(--color-border-soft);
    border-radius: var(--radius-md);

    &.review {
      border-color: var(--color-info);
    }

    h4 {
      margin: 0;
      font-size: 0.85rem;
      font-weight: 600;
    }

    fieldset {
      display: flex;
      flex-wrap: wrap;
      gap: 4px 16px;
      margin: 0;
      padding: 0;
      border: none;
    }

    legend {
      width: 100%;
      margin-bottom: 4px;
      padding: 0;
      font-size: 0.75rem;
      font-weight: 600;
      color: var(--color-text-muted);
    }

    label {
      display: inline-flex;
      align-items: center;
      gap: 6px;
      font-size: 0.82rem;
      cursor: pointer;
    }
  }

  .view-switch {
    display: flex;
    gap: 2px;
    border-bottom: 1px solid var(--color-border-soft);

    button {
      padding: 6px 12px;
      font: inherit;
      font-size: 0.8rem;
      font-weight: 600;
      color: var(--color-text-muted);
      border: none;
      border-bottom: 2px solid transparent;
      background: none;
      cursor: pointer;

      &.active {
        color: var(--color-accent-text);
        border-bottom-color: var(--color-accent-500);
      }

      &:disabled {
        cursor: default;
        opacity: 0.5;
      }
    }
  }

  .text {
    font-size: 0.82rem;
    line-height: 1.5;
  }

  pre {
    margin: 0;
    white-space: pre-wrap;
    word-break: break-word;
    font-family: inherit;
  }

  .cli {
    padding: 10px 12px;
    font-family: var(--font-mono);
    font-size: 0.75rem;
    border-radius: var(--radius-sm);
    background-color: var(--color-neutral-100);
  }

  :global(html[data-theme="dark"]) .cli {
    background-color: var(--color-neutral-800);
  }

  .markdown :global(img) {
    max-width: 100%;
  }

  .error {
    color: var(--color-danger);
    font-weight: 600;
  }

  .spinner {
    height: 64px;
    background: url("/images/loading-spin.svg") no-repeat center;
  }

  .buttons {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 8px;
    padding: 10px 18px;
    border-top: 1px solid var(--color-border-soft);
  }

  .btn {
    @extend %button;
    text-decoration: none;
  }

  .link {
    display: inline-flex;
    align-items: center;
    gap: 6px;
  }

  .primary {
    @extend %button-primary;
  }
</style>
