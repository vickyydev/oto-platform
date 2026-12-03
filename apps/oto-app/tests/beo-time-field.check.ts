// seed: none: no database, no server, no browser. Not a Playwright file.
//
// SCRUM-1136: the record's time field, pure (client/src/components/beo/record/windows/timeFieldModel.ts,
// read by windows/TimeField.tsx):
//
//   1. the picker is always 24-hour: hours 00 to 23 and minutes in 5-minute steps 00 to 55, made as two
//      digits here, never the device's own time words (a 12-hour language changes nothing); a choice
//      gives the time as typing it would ("16:05");
//   2. what is marked for the box's value: a typed "1445" or "14.45" marks 14 and 45 as the windows read
//      it; a typed minute that is no 5-minute step (14:47) marks its hour and no minute; no time marks
//      nothing;
//   3. an empty box opens at the hour it is given (the party's start, a stored "14:00:00" too), else at
//      12; a value opens at its own hour;
//   4. a column scrolls its item to the middle as the panel opens, and just into view as the keyboard
//      moves;
//   5. leaving a box with no rule of its own writes a typed time as HH:MM and leaves anything else as it
//      was typed (Food & Drinks' boxes, as before);
//   6. the field reads no device language: no Intl, no toLocale* in it or its model.
//
// Run from apps/oto-app: npx tsx tests/beo-time-field.check.ts
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const { PICKER_HOURS, PICKER_MINUTES, PICKER_NOON, clockOfPick, pickerStartOf, scrollTopFor, tidyOnLeave, twoDigits } = await import("../client/src/components/beo/record/windows/timeFieldModel");

let checks = 0;
const failed: string[] = [];
const check = async (title: string, fn: () => void | Promise<void>) => {
  try {
    await fn();
    checks += 1;
    console.log(`  ok  ${title}`);
  } catch (error) {
    failed.push(title);
    console.log(`  FAIL ${title}\n${error instanceof Error ? error.message : String(error)}`);
  }
};

await check("1. always 24-hour: hours 00 to 23, minutes 00 to 55 in 5-minute steps, as two digits; a choice reads as typing it", () => {
  assert.deepEqual(PICKER_HOURS.map(twoDigits), ["00", "01", "02", "03", "04", "05", "06", "07", "08", "09", "10", "11", "12", "13", "14", "15", "16", "17", "18", "19", "20", "21", "22", "23"]);
  assert.deepEqual(PICKER_MINUTES.map(twoDigits), ["00", "05", "10", "15", "20", "25", "30", "35", "40", "45", "50", "55"]);
  assert.equal(clockOfPick(16, 5), "16:05");
  assert.equal(clockOfPick(0, 0), "00:00");
  assert.equal(clockOfPick(23, 55), "23:55");
  // The device set to a 12-hour language changes nothing: the words are made here, not by the device.
  const before = process.env.LANG;
  process.env.LANG = "en_US.UTF-8";
  try {
    assert.equal(PICKER_HOURS.map(twoDigits).some((h) => /AM|PM|a\.m\.|p\.m\./i.test(h)), false);
    assert.equal(twoDigits(13), "13");
  } finally {
    if (before === undefined) delete process.env.LANG;
    else process.env.LANG = before;
  }
});

await check("2. marked for the value: 14:45 marks 14 and 45; typed 1445 or 14.45 the same; 14:47 marks 14 and no minute; no time marks nothing", () => {
  assert.deepEqual(pickerStartOf("14:45"), { clock: "14:45", hour: 14, minute: 45, openHour: 14, openMinute: 45 });
  assert.deepEqual(pickerStartOf("1445"), pickerStartOf("14:45"));
  assert.deepEqual(pickerStartOf("14.45"), pickerStartOf("14:45"));
  assert.deepEqual(pickerStartOf("14:47"), { clock: "14:47", hour: 14, minute: null, openHour: 14, openMinute: 45 }, "kept: its hour marked, no minute, the keyboard near it");
  assert.deepEqual(pickerStartOf("9:30"), { clock: "09:30", hour: 9, minute: 30, openHour: 9, openMinute: 30 });
  assert.deepEqual(pickerStartOf("00:00"), { clock: "00:00", hour: 0, minute: 0, openHour: 0, openMinute: 0 });
  for (const nothing of ["25:00", "abc", "14", " "]) {
    const s = pickerStartOf(nothing);
    assert.equal(s.clock, null, nothing);
    assert.equal(s.hour, null, nothing);
    assert.equal(s.minute, null, nothing);
  }
});

await check("3. an empty box opens at the party's start (a stored 14:00:00 too) or its window's hour, else at 12; a value at its own hour", () => {
  assert.equal(pickerStartOf("", "14:00").openHour, 14);
  assert.equal(pickerStartOf("", "14:00:00").openHour, 14, "a stored start with seconds");
  assert.equal(pickerStartOf("", "0930").openHour, 9);
  assert.equal(pickerStartOf("", null).openHour, PICKER_NOON);
  assert.equal(pickerStartOf("", "").openHour, 12);
  assert.equal(pickerStartOf("", "not a time").openHour, 12);
  assert.equal(pickerStartOf("").openMinute, 0);
  assert.equal(pickerStartOf("16:20", "14:00").openHour, 16, "a value opens at its own hour, not the party's start");
});

await check("4. a column scrolls its item to the middle as the panel opens, just into view as the keyboard moves", () => {
  // 40-high items in a 200-high column: 14 sits at 14 * 42 = 588.
  assert.equal(scrollTopFor({ top: 588, height: 40 }, { scrollTop: 0, height: 200 }, true), 508);
  assert.equal(scrollTopFor({ top: 0, height: 40 }, { scrollTop: 300, height: 200 }, true), 0, "never above the top");
  assert.equal(scrollTopFor({ top: 588, height: 40 }, { scrollTop: 500, height: 200 }, false), 500, "in view: it stays");
  assert.equal(scrollTopFor({ top: 700, height: 40 }, { scrollTop: 500, height: 200 }, false), 540, "below: just into view");
  assert.equal(scrollTopFor({ top: 420, height: 40 }, { scrollTop: 500, height: 200 }, false), 420, "above: just into view");
});

await check("5. leaving a box with no rule of its own writes a typed time as HH:MM, anything else as typed", () => {
  const seen: string[] = [];
  const leave = tidyOnLeave((text) => seen.push(text));
  leave("1445");
  leave("14.45");
  leave("14:45");
  leave("");
  leave("25:00");
  leave("abc");
  assert.deepEqual(seen, ["14:45", "14:45"], "only a time typed otherwise than HH:MM is written again");
});

await check("6. the field reads no device language: no Intl and no toLocale* in it or its model", () => {
  for (const file of ["timeFieldModel.ts", "TimeField.tsx"]) {
    const source = readFileSync(fileURLToPath(new URL(`../client/src/components/beo/record/windows/${file}`, import.meta.url)), "utf8");
    assert.equal(/\bIntl\b|toLocale(Time|Date)?String|hour12|hourCycle/.test(source), false, file);
  }
});

if (failed.length > 0) {
  console.log(`\nbeo-time-field.check: ${failed.length} failed: ${failed.join("; ")}`);
  process.exit(1);
}
console.log(`\nbeo-time-field.check: ${checks} checks passed`);
