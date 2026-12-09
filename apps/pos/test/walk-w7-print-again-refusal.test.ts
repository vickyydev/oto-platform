import { describe, expect, it } from 'vitest';
import { ApiError, NetworkError } from '@/api/client';
import {
  NOTHING_PRINTED_BOX_NOT_SET_UP,
  NOTHING_PRINTED_NO_BOX,
  NOTHING_PRINTED_NO_PRINTER,
  NOTHING_PRINTED_OFFLINE,
  printAgainRefusal,
} from '@/lib/printAgainRefusal';

/**
 * "PRINT AGAIN" AT A STATION THAT CANNOT PRINT says plainly that nothing was
 * printed and why, never the platform's technical words; any other refusal
 * keeps the platform's own words.
 */
describe('W7 — Print again refused, in plain words', () => {
  it('a box that never registered', () => {
    const err = new ApiError(409, 'BOX_UNCLAIMED', 'This box has never registered — issue a claim code and let it come online first');
    const text = printAgainRefusal(err);
    expect(text).toBe(NOTHING_PRINTED_BOX_NOT_SET_UP);
    expect(text).toMatch(/^Nothing was printed/);
    expect(text).not.toContain('claim code');
  });

  it('a station with no box, and a printout that had no printer', () => {
    expect(printAgainRefusal(new ApiError(409, 'STATION_HAS_NO_BOX', 'ZZ TEST is not attached to a box'))).toBe(NOTHING_PRINTED_NO_BOX);
    expect(printAgainRefusal(new ApiError(400, 'COMMAND_PAYLOAD_INVALID', 'A test print names the device to print on'))).toBe(NOTHING_PRINTED_NO_PRINTER);
  });

  it('no connection', () => {
    expect(printAgainRefusal(new NetworkError('fetch failed'))).toBe(NOTHING_PRINTED_OFFLINE);
  });

  it('any other refusal keeps the platform words, and a fallback when there are none', () => {
    expect(printAgainRefusal(new ApiError(409, 'SALE_NOT_FINALISED', 'Only a finalised sale has anything to reprint'))).toBe(
      'Only a finalised sale has anything to reprint',
    );
    expect(printAgainRefusal('odd', 'It could not be sent again.')).toBe('It could not be sent again.');
  });
});
