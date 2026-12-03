import { recordViewOn, recordViewParksOf, recordViewValueWith } from "./beoRecordView";

/**
 * SCRUM-1137: THE SETTING `beo_pos_deposits`, "The POS takes deposits here".
 *
 * Story H part 2 (SCRUM-1100, H5) closed every screen and door of this app
 * that typed a party's deposit, because the POS takes it ("Take a deposit").
 * A park where the POS does not take deposits yet keeps the typed deposit:
 * this switch says, park by park, which state a party of that park is in.
 *
 *   - off (the default, every park until someone turns it on): a manager
 *     types a birthday's or a private event's deposit and its day in the BEO
 *     (the record's Money part, the older form's Party Details and Billing
 *     section) and its Total Value, prepayment and payment method on the
 *     Events page, as before SCRUM-1100 part 2, under SCRUM-840's rule and
 *     SCRUM-1034's;
 *   - on: nothing types them; a deposit is taken at the POS with "Take a
 *     deposit" or paid by payment link, and the BEO only shows it.
 *
 * In both states a deposit taken at the POS or paid by link is a fact every
 * home shows, and a typed figure never goes below it. A school group, a camp
 * or a workshop is not a party and keeps its own rule in both.
 *
 * Kept exactly as `beo_record_view` is (shared/beoRecordView.ts): one row of
 * the park group's settings, key `beo_pos_deposits`, its value JSON naming
 * the parks whose switch is on, `{"parks":["<branch id>", …]}`. No row, an
 * empty list or a value that cannot be read: off everywhere. Every screen and
 * every door reads the setting of the party's own park; a party moved to
 * another park follows its new park.
 *
 * No Express, database or React import: the server's routes and doors, the
 * client's hook and the checks read the same words from here.
 */

/** The settings key. */
export const BEO_POS_DEPOSITS_KEY = "beo_pos_deposits";

/** What `GET /api/beo/pos-deposits` answers and `PUT` answers after a change. */
export interface BeoPosDepositsAnswer {
  /** The parks (branch ids) of the reader's park group where the POS takes a party's deposit. */
  parks: string[];
}

/** The parks a stored value names, each once, in the order stored; [] for anything unreadable. */
export const posDepositsParksOf = (value: unknown): string[] => recordViewParksOf(value);

/** The stored value after one park's switch is set on or off; the other parks are kept as they were. */
export const posDepositsValueWith = (stored: unknown, branchId: string, on: boolean): string => recordViewValueWith(stored, branchId, on);

/** Whether the POS takes the deposits of this park's parties. A party with no park: never (off). */
export const posTakesDepositsIn = (parks: readonly string[] | null | undefined, branchId: string | null | undefined): boolean => recordViewOn(parks, branchId);

/** The words of the switch in Event Settings, and its refusals. */
export const POS_DEPOSITS_SWITCH_LABEL = "The POS takes deposits here";
export const POS_DEPOSITS_SWITCH_HINT =
  "Off: a manager types a party's deposit and its date in the BEO, and its total value and payment method on the Events page. On: nobody types them: the deposit is taken at the POS with “Take a deposit” or paid by payment link, and the BEO only shows it. Turn it on when the park's POS takes deposits.";
export const POS_DEPOSITS_ADMINS_ONLY = "Only an administrator can change where the POS takes deposits.";
export const POS_DEPOSITS_PARK_NOT_FOUND = "The park was not found.";
/**
 * The general settings form's refusal: the setting is changed only through its own route, by an
 * administrator, park by park, each change in the Activity Logbook.
 */
export const POS_DEPOSITS_OWN_SWITCH =
  "Where the POS takes deposits is changed in Event Settings (BEO record), park by park. Nothing was saved.";
