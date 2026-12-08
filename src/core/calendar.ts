/**
 * Pure Jalali calendar math. Nothing here knows about React, holidays, styling,
 * or selection — it only turns Jalali coordinates into month grids and answers
 * questions about lengths, leap years, weekdays, and ordering. Leap years and
 * month lengths are delegated to the dayjs Jalali engine, which is correct
 * across the full range (verified: Esfand is 30 days only in leap years).
 */
import { dayjs, jalaliDayjs, toJalaliDate } from './dayjs.js';
import type { BaseDayCell, JalaliDate } from './types.js';
import { CELLS_IN_GRID, DAYS_IN_WEEK, jsDayToPersian } from './constants.js';

/**
 * Today in the Jalali calendar.
 *
 * With no argument this reads the **ambient** timezone, which is whatever the
 * code happens to run in — the browser's zone on the client, `TZ` on a server.
 * Pass an IANA `timeZone` to pin it, e.g. for a calendar that always means
 * Tehran no matter where it is viewed from:
 *
 * ```ts
 * todayJalali('Asia/Tehran');
 * ```
 *
 * This is only a convenience. Anything that renders a grid takes an injectable
 * `today`, which is the seam that actually lets a consumer decide the rule.
 */
export function todayJalali(timeZone?: string): JalaliDate {
  if (!timeZone) return toJalaliDate(dayjs());
  // 'en-CA' formats as YYYY-MM-DD, which dayjs parses as a plain local date —
  // so the zone's calendar date survives without dragging its offset along.
  const iso = new Intl.DateTimeFormat('en-CA', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date());
  return toJalaliDate(dayjs(iso));
}

/** Number of days in the given Jalali month (handles Esfand's 29/30 split). */
export function daysInMonth(year: number, month: number): number {
  return jalaliDayjs({ year, month, day: 1 }).daysInMonth();
}

/** Whether the given Jalali year is a leap year (Esfand has 30 days). */
export function isLeapYear(year: number): boolean {
  return daysInMonth(year, 12) === 30;
}

/** Persian weekday index (0 = Saturday … 6 = Friday) for a date. */
export function persianWeekday(date: JalaliDate): number {
  return jsDayToPersian(jalaliDayjs(date).day());
}

/**
 * Stable identity for a day, matching `BaseDayCell.key`. Exported so consumers
 * can index their own per-day data by the same key the grid uses, instead of
 * re-deriving the format and hoping it stays in sync.
 */
export function dayKey({ year, month, day }: JalaliDate): string {
  return `${year}-${month}-${day}`;
}

/** Add `delta` months to a `{ year, month }` pair, normalizing across year boundaries. */
export function addMonths(
  year: number,
  month: number,
  delta: number,
): { year: number; month: number } {
  const zeroBased = month - 1 + delta;
  return {
    year: year + Math.floor(zeroBased / 12),
    month: (((zeroBased % 12) + 12) % 12) + 1,
  };
}

const DAY_MS = 86_400_000;

/**
 * Add `delta` days (negative to subtract), crossing month and year boundaries
 * correctly — including Esfand's 29/30 split in leap years.
 */
export function addDays(date: JalaliDate, delta: number): JalaliDate {
  return toJalaliDate(jalaliDayjs(date).add(delta, 'day'));
}

/**
 * Whole days from `a` to `b` (`b - a`): positive when `b` is later, negative
 * when earlier, 0 for the same day. Rounded, so a DST shift between the two
 * dates cannot leak a fractional day.
 */
export function diffDays(a: JalaliDate, b: JalaliDate): number {
  return Math.round(
    (jalaliDayjs(b).valueOf() - jalaliDayjs(a).valueOf()) / DAY_MS,
  );
}

/**
 * Every day from `start` to `end`, both inclusive and in ascending order.
 * Returns `[]` when `end` is before `start` — the range is empty, not reversed.
 */
export function eachDayOfInterval(
  start: JalaliDate,
  end: JalaliDate,
): JalaliDate[] {
  const span = diffDays(start, end);
  if (span < 0) return [];
  const days: JalaliDate[] = new Array(span + 1);
  for (let i = 0; i <= span; i++) days[i] = addDays(start, i);
  return days;
}

/** Returns -1 when a < b, 0 when equal, 1 when a > b. */
export function compareJalali(a: JalaliDate, b: JalaliDate): number {
  if (a.year !== b.year) return a.year < b.year ? -1 : 1;
  if (a.month !== b.month) return a.month < b.month ? -1 : 1;
  if (a.day !== b.day) return a.day < b.day ? -1 : 1;
  return 0;
}

export function isSameDay(
  a: JalaliDate | null | undefined,
  b: JalaliDate | null | undefined,
): boolean {
  return (
    !!a && !!b && a.year === b.year && a.month === b.month && a.day === b.day
  );
}

/** Clamp a date into the inclusive `[min, max]` range (either bound optional). */
export function clampToRange(
  date: JalaliDate,
  min?: JalaliDate | null,
  max?: JalaliDate | null,
): JalaliDate {
  if (min && compareJalali(date, min) < 0) return min;
  if (max && compareJalali(date, max) > 0) return max;
  return date;
}

export interface MonthGridOptions {
  /**
   * `'fixed'` (default) always returns six weeks, so a picker keeps a stable
   * height and does not jump when navigating. `'auto'` trims trailing weeks made
   * entirely of outside days, which is what a static calendar wants — Shahrivar
   * 1405 touches only five.
   */
  weeks?: 'fixed' | 'auto';
  /**
   * What counts as today, i.e. which cell gets `isToday`.
   *
   * Defaults to {@link todayJalali} — the ambient timezone — which is wrong for
   * a calendar that means a fixed locale but is viewed from elsewhere, and
   * unstable across a server/client render boundary where the two zones differ.
   * Inject the date and the package stops guessing.
   *
   * `null` marks no cell at all.
   */
  today?: JalaliDate | null;
}

/**
 * Build a 6×7 month grid (42 cells) for the given Jalali month, or a trimmed one
 * with `{ weeks: 'auto' }`. Leading cells come from the previous month and
 * trailing cells from the next month, both flagged `isOutside`. Because the grid
 * is Saturday-first and filled day-by-day, a cell's weekday is simply its linear
 * index mod 7 — no per-cell date conversion needed.
 */
export function buildMonthGrid(
  year: number,
  month: number,
  options?: MonthGridOptions,
): BaseDayCell[][] {
  // `undefined` (or an absent option) means "resolve it yourself"; `null` means
  // "no cell is today". Distinguishing the two is the whole point.
  const today = options?.today !== undefined ? options.today : todayJalali();
  const firstWeekday = persianWeekday({ year, month, day: 1 });
  const totalDays = daysInMonth(year, month);

  const prev = addMonths(year, month, -1);
  const prevLength = daysInMonth(prev.year, prev.month);
  const next = addMonths(year, month, 1);

  const slots: Array<{ date: JalaliDate; isOutside: boolean }> = [];

  for (let i = firstWeekday; i > 0; i--) {
    slots.push({ date: { ...prev, day: prevLength - i + 1 }, isOutside: true });
  }
  for (let day = 1; day <= totalDays; day++) {
    slots.push({ date: { year, month, day }, isOutside: false });
  }
  for (let day = 1; slots.length < CELLS_IN_GRID; day++) {
    slots.push({ date: { ...next, day }, isOutside: true });
  }

  const weeks: BaseDayCell[][] = [];
  for (let i = 0; i < slots.length; i += DAYS_IN_WEEK) {
    const week = slots.slice(i, i + DAYS_IN_WEEK).map((slot, column) => ({
      date: slot.date,
      key: dayKey(slot.date),
      weekday: (i + column) % DAYS_IN_WEEK,
      isOutside: slot.isOutside,
      isToday: isSameDay(slot.date, today),
    }));
    weeks.push(week);
  }

  if (options?.weeks === 'auto') {
    let end = weeks.length;
    while (end > 1 && weeks[end - 1].every((cell) => cell.isOutside)) end -= 1;
    return weeks.slice(0, end);
  }
  return weeks;
}
