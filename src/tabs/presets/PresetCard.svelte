<script>
  import { i18n } from "@/js/i18n.js";

  import StatusBadge from "./StatusBadge.svelte";
  import { boardFit } from "./search.js";

  /**
   * preset: PresetData, source: Source, tracker: ReactivePresetTracker,
   * boardName: the FC's board ("" when unknown), showSource: name the
   * source (when presets come from more than one).
   */
  let {
    preset,
    source,
    tracker,
    boardName = "",
    picked = false,
    showSource = false,
    onclick,
  } = $props();

  const viewLink = $derived(source.metadata.viewUrl + preset.fullPath);
  const tracked = $derived(tracker.find(viewLink));
  const starred = $derived(!!tracked?.starred);
  const fit = $derived(boardFit(preset, boardName));
  const firmware = $derived(preset.firmware_version?.join(", ") ?? "");

  function onStarClick(e) {
    e.stopPropagation();
    tracker.toggleStar(viewLink);
  }

  function onStarKey(e) {
    if (e.key === "Enter" || e.key === " ") {
      e.preventDefault();
      onStarClick(e);
    }
  }
</script>

<div
  class="card"
  class:picked
  role="button"
  tabindex="0"
  {onclick}
  onkeydown={(e) => (e.key === "Enter" || e.key === " ") && onclick?.(e)}
>
  <div class="top">
    {#if preset.category}
      <span class="category"
        >{$i18n.exists(`presetsCategory_${preset.category}`)
          ? $i18n.t(`presetsCategory_${preset.category}`)
          : preset.category}</span
      >
    {/if}
    <StatusBadge status={preset.status} hideCommunity />
    {#if picked}
      <span class="in-list"
        ><span class="fas fa-check"></span>{$i18n.t("presetsInList")}</span
      >
    {/if}
    <span class="grow"></span>
    <span
      class="star {starred ? 'fas' : 'far'} fa-star"
      class:starred
      role="button"
      tabindex="0"
      title={$i18n.t(starred ? "presetsUnstar" : "presetsStar")}
      aria-label={$i18n.t(starred ? "presetsUnstar" : "presetsStar")}
      aria-pressed={starred}
      onclick={onStarClick}
      onkeydown={onStarKey}
    ></span>
  </div>

  <h4 class="title" title={preset.title}>{preset.title}</h4>

  <div class="meta">
    {#if preset.author}<span>{preset.author}</span>{/if}
    {#if firmware}<span
        >{$i18n.t("presetsFirmwareShort", { versions: firmware })}</span
      >{/if}
    {#if showSource}<span>{source.metadata.name}</span>{/if}
  </div>

  {#if preset.keywords?.length}
    <div class="tags">
      {#each preset.keywords as keyword (keyword)}
        <span class="tag">{keyword}</span>
      {/each}
    </div>
  {/if}

  <div class="footer">
    {#if fit === "board"}
      <span class="fit board"
        ><span class="fas fa-microchip"></span>{$i18n.t("presetsFitsBoard", {
          board: boardName,
        })}</span
      >
    {:else if fit === "other" && !boardName}
      <span class="fit" title={preset.board_name.join(", ")}
        ><span class="fas fa-microchip"></span>{$i18n.t("presetBoards")}
        {preset.board_name.join(", ")}</span
      >
    {:else if fit === "other"}
      <span class="fit other" title={preset.board_name.join(", ")}
        ><span class="fas fa-microchip"></span>{$i18n.t("presetsForBoards", {
          boards: preset.board_name.join(", "),
        })}</span
      >
    {:else}
      <span class="fit">{$i18n.t("presetsAnyBoard")}</span>
    {/if}
    {#if tracked?.lastPickDate}
      <span
        class="applied"
        title={new Date(tracked.lastPickDate).toLocaleString()}
        ><span class="fas fa-history"></span>{$i18n.t("presetsApplied")}</span
      >
    {/if}
  </div>
</div>

<style lang="scss">
  .card {
    display: flex;
    flex-direction: column;
    gap: 6px;
    min-width: 0;
    padding: 10px 12px;
    color: var(--color-text);
    border: 1px solid var(--color-border-soft);
    border-radius: var(--radius-md);
    background-color: var(--color-surface);
    box-shadow: var(--shadow-xs);
    cursor: pointer;
    transition:
      border-color var(--animation-speed),
      box-shadow var(--animation-speed);

    @media (hover: hover) {
      &:hover {
        border-color: var(--color-border-accent);
        box-shadow: var(--shadow-md);
      }
    }

    &:focus-visible {
      outline: none;
      box-shadow: 0 0 0 3px var(--color-focus-ring);
    }
  }

  .picked {
    border-color: var(--color-success);
    box-shadow: 0 0 0 1px var(--color-success);
  }

  .top {
    display: flex;
    align-items: center;
    gap: 6px;
    min-height: 1.3rem;
  }

  .grow {
    flex-grow: 1;
  }

  .category {
    font-size: 0.68rem;
    font-weight: 700;
    letter-spacing: 0.05em;
    text-transform: uppercase;
    color: var(--color-text-muted);
  }

  .in-list {
    display: inline-flex;
    align-items: center;
    gap: 4px;
    font-size: 0.7rem;
    font-weight: 600;
    color: var(--color-success);
  }

  .star {
    padding: 2px;
    font-size: 0.95rem;
    color: var(--color-text-muted);
    border-radius: var(--radius-sm);

    &.starred {
      color: var(--color-signal);
    }

    @media (hover: hover) {
      &:hover {
        color: var(--color-signal);
      }
    }

    &:focus-visible {
      outline: none;
      box-shadow: 0 0 0 3px var(--color-focus-ring);
    }
  }

  .title {
    display: -webkit-box;
    margin: 0;
    overflow: hidden;
    font-size: 0.92rem;
    font-weight: 600;
    line-height: 1.3;
    -webkit-line-clamp: 2;
    line-clamp: 2;
    -webkit-box-orient: vertical;
  }

  .meta {
    display: flex;
    flex-wrap: wrap;
    gap: 2px 10px;
    font-size: 0.75rem;
    color: var(--color-text-muted);

    span + span::before {
      content: "·";
      margin-right: 10px;
    }
  }

  .tags {
    display: flex;
    flex-wrap: wrap;
    gap: 4px;
  }

  .tag {
    padding: 1px 7px;
    font-size: 0.7rem;
    color: var(--color-text-soft);
    border-radius: 999px;
    background-color: var(--color-input-bg-hover);
  }

  .footer {
    display: flex;
    align-items: center;
    gap: 10px;
    margin-top: auto;
    padding-top: 6px;
    font-size: 0.72rem;
    color: var(--color-text-muted);
    border-top: 1px solid var(--color-border-soft);
  }

  .fit,
  .applied {
    display: inline-flex;
    align-items: center;
    gap: 5px;
    min-width: 0;
    overflow: hidden;
    white-space: nowrap;
    text-overflow: ellipsis;
  }

  .fit {
    flex-grow: 1;

    &.board {
      font-weight: 600;
      color: var(--color-success);
    }

    &.other {
      color: var(--color-warning);
    }
  }
</style>
