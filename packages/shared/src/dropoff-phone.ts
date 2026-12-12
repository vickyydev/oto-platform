import { getCountries, getCountryCallingCode } from 'libphonenumber-js';

const callingCodes = [...new Set(getCountries().map(country => getCountryCallingCode(country)))].sort((a, b) => b.length - a.length);

/** National digit counts from the approved drop-off form. */
const lengths: Record<string, [number, number?]> = {
  '1': [10], '44': [10], '7': [10], '86': [11], '91': [10], '65': [8],
  '60': [9, 10], '61': [9], '852': [8], '81': [10], '82': [9, 10],
  '33': [9], '49': [10, 11], '32': [9], '971': [9],
};
export function dropoffDigitCount(code: string, national: string) {
  const length = national.length;
  const thai = !length || national.startsWith('0') ? 10 : 9;
  const [min, max = min] = code === '66' ? [thai] : lengths[code] ?? [Math.max(5, 8 - code.length), 15 - code.length];
  return { length, target: min === max ? String(min) : `${min}–${max}`, valid: length >= min && length <= max };
}

/** The registration keeps the international number. Only the national digit count is checked. */
export function validateDropoffPhone(raw: string): { ok: true; e164: string } | { ok: false; problem: 'empty' | 'not_valid' } {
  if (!raw.trim()) return { ok: false, problem: 'empty' };
  const digits = raw.replace(/\D/g, '');
  const international = raw.trimStart().startsWith('+');
  const code = international ? callingCodes.find(candidate => digits.startsWith(candidate)) : '66';
  if (!code) return { ok: false, problem: 'not_valid' };
  const national = international ? digits.slice(code.length) : digits;
  if (!dropoffDigitCount(code, national).valid) return { ok: false, problem: 'not_valid' };
  // Keep the original count for two initial zeros so reopening the saved number passes the same rule.
  const subscriber = code === '66' && /^0[1-9]/.test(national) ? national.slice(1) : national;
  return { ok: true, e164: '+' + code + subscriber };
}
