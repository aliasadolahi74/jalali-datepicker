/**
 * Jalali Date Picker — public API.
 *
 * Self-contained, RTL-first Persian (Jalali) calendar. This barrel is the only
 * intended import surface; nothing here depends on the host application, so the
 * `jalali-datepicker` folder can be lifted into a standalone npm package as-is.
 */

// ----- Styled component -----
export { JalaliDatePicker } from './components/JalaliDatePicker.js';
export type { JalaliDatePickerProps } from './components/JalaliDatePicker.js';
export type { DayClickInfo } from './components/dayClick.js';

// ----- Presentational month grid (read-only calendars) -----
export { JalaliMonthGrid } from './components/JalaliMonthGrid.js';
export type { JalaliMonthGridProps } from './components/JalaliMonthGrid.js';

// ----- Headless hook (build your own UI on top) -----
export { useJalaliCalendar } from './react/useJalaliCalendar.js';
export type {
  UseJalaliCalendarOptions,
  UseJalaliCalendarResult,
  EnrichedDayCell,
  MonthOption,
  YearOption,
  SelectionKind,
  CommitMode,
  JalaliSelection,
} from './react/useJalaliCalendar.js';

// ----- Output adapters: convert a selection to timestamp / Gregorian / Jalali -----
export {
  toDate,
  toTimestamp,
  toGregorian,
  toJalali,
  fromDate,
  fromTimestamp,
  fromGregorian,
} from './format/convert.js';
export type {
  TimestampOptions,
  JalaliFormatOptions,
} from './format/convert.js';
export { toPersianDigits, toLatinDigits } from './format/digits.js';
export { parseJalali, isValidJalali } from './format/parse.js';

// ----- Core calendar math (for custom UIs) -----
export {
  todayJalali,
  daysInMonth,
  isLeapYear,
  persianWeekday,
  addMonths,
  compareJalali,
  isSameDay,
  clampToRange,
  buildMonthGrid,
  dayKey,
  addDays,
  diffDays,
  eachDayOfInterval,
} from './core/calendar.js';
export {
  JALALI_MONTHS,
  PERSIAN_WEEKDAYS_LONG,
  PERSIAN_WEEKDAYS_SHORT,
  WEEKDAY,
  IRAN_WEEKEND,
} from './core/constants.js';
export type {
  JalaliDate,
  JalaliRange,
  CalendarView,
  BaseDayCell,
} from './core/types.js';
export type { MonthGridOptions } from './core/calendar.js';

// ----- Holidays / days off (injectable config) -----
export { resolveDayMeta } from './holidays/resolve.js';
export { IRAN_HOLIDAYS } from './holidays/iran.holidays.js';
export type {
  HolidayConfig,
  HolidayRule,
  RecurringHolidayRule,
  SpecificHolidayRule,
  RangeHolidayRule,
  DayMeta,
} from './holidays/types.js';

// ----- Event badges (per-day markers, independent of the holiday config) -----
export { groupEventsByDay } from './events/group.js';
export type { DayEvent } from './events/types.js';
