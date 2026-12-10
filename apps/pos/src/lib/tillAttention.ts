import type { LinkState } from '@/station/link';

/**
 * SCRUM-1213 — THE RED COUNT ON THE SETTINGS BUTTON.
 *
 * The till's main screen is quiet when all is well. What used to sit there as
 * permanent strips (the station link, a printer fault, out of stock) is in the
 * Settings window's "Needs attention" section, and the Settings button carries
 * a red count while any of it is there:
 *
 *   1 if the station link needs attention,
 *   + 1 for each printer that needs attention,
 *   + 1 if anything is out of stock.
 *
 * Low stock alone shows in Settings without adding to the count. Messages that
 * appear at the moment of use (a band not printed, Pay held while offline)
 * are not counted here: they stay where they are.
 */
export interface AttentionInputs {
  /** The station link strip had something to say (any state but fine or unknown). */
  linkNeedsAttention: boolean;
  /** Printers of this station in a fault (`printerFaultOf` not null). */
  printersNeedingAttention: number;
  /** Sellable lines out of stock. Low stock does not count. */
  outOfStock: number;
}

export function attentionCount(inputs: AttentionInputs): number {
  return (
    (inputs.linkNeedsAttention ? 1 : 0) +
    Math.max(0, inputs.printersNeedingAttention) +
    (inputs.outOfStock > 0 ? 1 : 0)
  );
}

/** The station link strip showed for every state but these two. */
export function linkNeedsAttention(state: LinkState): boolean {
  return state !== 'fine' && state !== 'unknown';
}

/** "1 needs attention", "3 need attention". */
export function needAttentionWords(count: number): string {
  return `${count} ${count === 1 ? 'needs' : 'need'} attention`;
}

/** The Settings button's accessible name: it says the number when there is one. */
export function settingsButtonName(count: number): string {
  return count > 0 ? `Settings, ${needAttentionWords(count)}` : 'Settings';
}
