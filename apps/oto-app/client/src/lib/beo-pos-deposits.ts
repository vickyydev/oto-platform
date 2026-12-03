import { useQuery } from "@tanstack/react-query";
import { posTakesDepositsIn, type BeoPosDepositsAnswer } from "@shared/beoPosDeposits";

/**
 * SCRUM-1137: where the POS takes a party's deposit (shared/beoPosDeposits.ts),
 * read as the BEO record switch is (client/src/lib/beo-record-view.ts): once a
 * minute at most, every park of the reader's park group in one read.
 *
 * A screen asks about the party's own park:
 *   - `typed(park)`: the park's POS does not take deposits (off, every park's
 *     default): a manager types the deposit there as before SCRUM-1100 part 2;
 *   - `atThePos(park)`: it does (on): nothing types it, the words say where it
 *     is taken;
 *   - neither while the read has not answered: the deposit is shown, with no
 *     field and no words, so a park that is on never flashes a field.
 * A read that fails reads as off everywhere (the default): the screen offers
 * the field, and the server, which reads the setting itself on every door,
 * keeps and says a typed figure where the park is on.
 */
export const beoPosDepositsKey = ["/api/beo/pos-deposits"] as const;

export interface BeoPosDepositsReading {
  /** The read has answered (or failed): a screen may decide now. */
  ready: boolean;
  /** The parks where the POS takes a party's deposit. */
  parks: readonly string[];
  /** Whether a manager types the deposit of a party of this park (off). */
  typed: (branchId: string | null | undefined) => boolean;
  /** Whether the POS takes the deposit of a party of this park (on). */
  atThePos: (branchId: string | null | undefined) => boolean;
}

export function useBeoPosDeposits(enabled = true): BeoPosDepositsReading {
  const read = useQuery<BeoPosDepositsAnswer>({
    queryKey: beoPosDepositsKey,
    enabled,
    staleTime: 60_000,
    retry: false,
  });
  const ready = enabled && (read.isSuccess || read.isError);
  const parks = Array.isArray(read.data?.parks) ? read.data.parks : [];
  return {
    ready,
    parks,
    typed: (branchId) => ready && !posTakesDepositsIn(parks, branchId),
    atThePos: (branchId) => ready && posTakesDepositsIn(parks, branchId),
  };
}
