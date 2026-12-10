/**
 * SCRUM-1219 — A DATE ON THE TILL IS NEVER IN THE DEVICE'S CALENDAR.
 *
 * The counter's iPads are set to the Buddhist calendar, so a date formatted
 * with the device's own locale ("no locale", `undefined`, `[]`) came out as
 * "10 Dec 2569 BE", and so does any date formatted in Thai, whose calendar is
 * Buddhist by default. The park, its records and every other screen count
 * years as the Gregorian calendar does.
 *
 * `gregorian(options)` is the options a call already passed with
 * `calendar: 'gregory'` added: the locale, the words and their order are the
 * ones the call showed before, and only the year is counted in the Gregorian
 * calendar. `GREGORIAN` is the same for a call that passed no options; adding
 * it changes nothing else, because `calendar` is not one of the fields that
 * decide what a date or time shows.
 */
export const GREGORIAN: Intl.DateTimeFormatOptions = { calendar: 'gregory' };

export function gregorian(options: Intl.DateTimeFormatOptions = {}): Intl.DateTimeFormatOptions {
  return { ...options, calendar: 'gregory' };
}
