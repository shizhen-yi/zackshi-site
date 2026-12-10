/** Add the replay mark as a real child so localization can preserve it. */
export function withInterfaceIcons(markup: string): string {
  return markup.replace(
    '<button class="control" id="replay" aria-label="Replay the journey">REPLAY ↗</button>',
    '<button class="control" id="replay" data-label="REPLAY" aria-label="Replay the journey">REPLAY <svg class="hud-icon" viewBox="0 0 16 16" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1"><path d="M3 13 13 3M7 3h6v6"/><path d="M13 9v4H3V3h4" opacity=".42"/></svg></button>',
  );
}
