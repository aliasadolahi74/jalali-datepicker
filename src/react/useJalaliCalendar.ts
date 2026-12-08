'use client';

/**
 * Headless calendar engine. Holds all picker state — selection (single or range,
 * controlled or uncontrolled), the visible month "cursor", the day/month/year
 * view, navigation, hover preview, and range/disable logic — and produces a fully
 * enriched grid. It renders nothing, so any UI (the bundled one, or a consumer's
 * own) can be built on top.
 */
import { useCallback, useMemo, useState } from 'react';

import {
  addMonths,
  buildMonthGrid,
  compareJalali,
  dayKey,
  daysInMonth,
  isSameDay,
  todayJalali,
} from '../core/calendar.js';
import { JALALI_MONTHS, PERSIAN_WEEKDAYS_SHORT } from '../core/constants.js';
import type {
  BaseDayCell,
  CalendarView,
  JalaliDate,
  JalaliRange,
} from '../core/types.js';
import { toPersianDigits } from '../format/digits.js';
import { resolveDayMeta } from '../holidays/resolve.js';
import type { HolidayConfig } from '../holidays/types.js';
import { IRAN_HOLIDAYS } from '../holidays/iran.holidays.js';
import { groupEventsByDay } from '../events/group.js';
import type { DayEvent } from '../events/types.js';

const NO_EVENTS: DayEvent[] = [];

const YEARS_PER_PAGE = 12;

/** `'single'` selects one date; `'range'` selects a start/end pair. */
export type SelectionKind = 'single' | 'range';

/** When the selection commits: `'instant'` on click, `'confirm'` on `confirm()`. */
export type CommitMode = 'instant' | 'confirm';

/** Whatever the calendar currently holds, depending on {@link SelectionKind}. */
export type JalaliSelection = JalaliDate | JalaliRange | null;

export interface UseJalaliCalendarOptions {
  /** Single date or a range. Default `'single'`. */
  selectionMode?: SelectionKind;
  /** Controlled selected value (a `JalaliDate` in single mode, a `JalaliRange` in range mode). */
  value?: JalaliSelection;
  /** Initial value when uncontrolled. */
  defaultValue?: JalaliSelection;
  /** Fired when a value is committed (immediately in `instant` mode, on `confirm()` in `confirm` mode). */
  onChange?: (value: JalaliDate | JalaliRange) => void;
  minDate?: JalaliDate | null;
  maxDate?: JalaliDate | null;
  /** Return `true` to disable a specific day. */
  disabledDate?: (date: JalaliDate) => boolean;
  /** Weekend + holiday configuration (defaults to {@link IRAN_HOLIDAYS}). */
  holidays?: HolidayConfig;
  /**
   * Events to mark on the grid. Each event a day holds becomes one badge under
   * that day's number. Hoist or memoize the array — a new identity on every
   * render re-enriches all 42 cells.
   */
  events?: readonly DayEvent[];
  /**
   * What counts as today: the `isToday` cell, the "current" month/year markers,
   * and where «امروز» jumps to. Defaults to {@link todayJalali}, the ambient
   * timezone — inject it for a calendar that means a fixed locale, or to keep a
   * server and client render agreeing.
   *
   * `null` marks no day as today; «امروز» then falls back to the ambient date,
   * since the shortcut still needs somewhere to go (pass `showToday={false}` to
   * drop it entirely).
   */
  today?: JalaliDate | null;
  /** `'instant'` commits on click; `'confirm'` stages a draft until `confirm()`. Default `'confirm'`. */
  mode?: CommitMode;
}

export interface EnrichedDayCell extends BaseDayCell {
  isSelected: boolean;
  isDisabled: boolean;
  isWeekend: boolean;
  isHoliday: boolean;
  isOff: boolean;
  holidayLabels: string[];
  /** Distinct `category` values of the holiday rules that matched this day. */
  holidayCategories: string[];
  /** Every event falling on this day, in the order they were passed. */
  events: DayEvent[];
  /** Range mode: this day is the (lower) start endpoint. */
  isRangeStart: boolean;
  /** Range mode: this day is the (upper) end endpoint. */
  isRangeEnd: boolean;
  /** Range mode: this day lies within the selected/previewed span (endpoints included). */
  isInRange: boolean;
}

export interface MonthOption {
  month: number;
  label: string;
  isSelected: boolean;
  isCurrent: boolean;
  isDisabled: boolean;
}

export interface YearOption {
  year: number;
  label: string;
  isSelected: boolean;
  isCurrent: boolean;
  isDisabled: boolean;
}

export interface UseJalaliCalendarResult {
  view: CalendarView;
  setView: (view: CalendarView) => void;
  cursor: { year: number; month: number };
  headerLabel: string;
  weekdayLabels: readonly string[];
  /** The resolved weekend indices (0 = Saturday … 6 = Friday), so a UI needn't hardcode Friday. */
  weekends: readonly number[];
  weeks: EnrichedDayCell[][];
  monthOptions: MonthOption[];
  yearOptions: YearOption[];
  goPrev: () => void;
  goNext: () => void;
  goToToday: () => void;
  canGoPrev: boolean;
  canGoNext: boolean;
  selectionMode: SelectionKind;
  selected: JalaliSelection;
  selectDay: (cell: BaseDayCell) => void;
  selectMonth: (month: number) => void;
  selectYear: (year: number) => void;
  /** Range mode only: set the hovered day to preview the in-progress span (pass `null` to clear). */
  hoverDay: (date: JalaliDate | null) => void;
  isConfirmMode: boolean;
  /** Commit the staged selection. Returns it (or null). */
  confirm: () => JalaliSelection;
  /** Revert the staged selection back to the committed value (used for "cancel"). */
  reset: () => void;
}

const pageStartFor = (year: number): number =>
  year - (((year % YEARS_PER_PAGE) + YEARS_PER_PAGE) % YEARS_PER_PAGE);

const isRange = (value: JalaliSelection): value is JalaliRange =>
  value !== null && 'start' in value;

/** The concrete dates a selection touches (0, 1, or 2). */
const selectionDates = (value: JalaliSelection): JalaliDate[] => {
  if (!value) return [];
  if (isRange(value))
    return value.end ? [value.start, value.end] : [value.start];
  return [value];
};

const selectionKey = (value: JalaliSelection): string =>
  selectionDates(value).map(dayKey).join('|') || 'none';

export function useJalaliCalendar(
  options: UseJalaliCalendarOptions = {},
): UseJalaliCalendarResult {
  const {
    selectionMode = 'single',
    value,
    defaultValue = null,
    onChange,
    minDate = null,
    maxDate = null,
    disabledDate,
    holidays = IRAN_HOLIDAYS,
    events,
    today: todayOption,
    mode = 'confirm',
  } = options;

  // Resolved once per render so every "today" question in this hook — the grid
  // cell, the current month/year markers, navigation fallbacks — answers the
  // same way. `null` stays null (nothing is today); only `undefined` resolves.
  const today = todayOption !== undefined ? todayOption : todayJalali();
  // Where «امروز» goes. It must land somewhere even when nothing is marked.
  const todayTarget = today ?? todayJalali();
  const todayKey = today ? dayKey(today) : 'none';

  const isControlled = value !== undefined;

  // Committed value for the uncontrolled case.
  const [internalCommitted, setInternalCommitted] =
    useState<JalaliSelection>(defaultValue);
  const committedValue = isControlled ? (value ?? null) : internalCommitted;

  // The staged selection (highlighted in the grid). Equal to the committed value
  // in instant mode; may differ from it in confirm mode until confirm()/reset().
  const [selected, setSelected] = useState<JalaliSelection>(committedValue);
  // Range mode: the day currently hovered while picking the second endpoint.
  const [hoverDate, setHoverDate] = useState<JalaliDate | null>(null);

  const firstSelectedDate = selectionDates(committedValue)[0] ?? null;
  const initialCursor = firstSelectedDate ?? todayTarget;
  const [cursor, setCursor] = useState<{ year: number; month: number }>({
    year: initialCursor.year,
    month: initialCursor.month,
  });
  const [view, setView] = useState<CalendarView>('day');

  // Keep the staged selection and cursor in sync when the committed value changes
  // (a controlled `value` update, or our own commit). This is the React-blessed
  // "adjust state during render" pattern — not an effect — so it stays cheap and
  // free of cascading-render warnings.
  const committedKey = selectionKey(committedValue);
  const [syncedKey, setSyncedKey] = useState(committedKey);
  if (syncedKey !== committedKey) {
    setSyncedKey(committedKey);
    setSelected(committedValue);
    const anchor = selectionDates(committedValue)[0];
    if (anchor) setCursor({ year: anchor.year, month: anchor.month });
  }

  const isDayDisabled = useCallback(
    (date: JalaliDate): boolean => {
      if (minDate && compareJalali(date, minDate) < 0) return true;
      if (maxDate && compareJalali(date, maxDate) > 0) return true;
      return disabledDate ? disabledDate(date) : false;
    },
    [minDate, maxDate, disabledDate],
  );

  const grid = useMemo(
    () => buildMonthGrid(cursor.year, cursor.month, { today }),
    // `todayKey` rather than `today`: a caller passing a fresh object literal
    // every render would otherwise rebuild all 42 cells each time.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [cursor.year, cursor.month, todayKey],
  );

  // Normalize the current selection (plus any hover preview) into ordered
  // lo/hi bounds used to flag range cells.
  const [rangeLo, rangeHi] = useMemo<
    [JalaliDate | null, JalaliDate | null]
  >(() => {
    if (selectionMode !== 'range' || !isRange(selected)) return [null, null];
    const start = selected.start;
    const end = selected.end ?? hoverDate;
    if (!end) return [start, null];
    return compareJalali(end, start) < 0 ? [end, start] : [start, end];
  }, [selectionMode, selected, hoverDate]);

  const singleSelected =
    selectionMode === 'single' && !isRange(selected) ? selected : null;

  // Indexed once per `events` identity, not once per cell.
  const eventsByDay = useMemo(
    () => (events?.length ? groupEventsByDay(events) : null),
    [events],
  );

  const weeks = useMemo<EnrichedDayCell[][]>(
    () =>
      grid.map((week) =>
        week.map((cell) => {
          const meta = resolveDayMeta(cell.date, cell.weekday, holidays);
          const isRangeStart = rangeLo ? isSameDay(cell.date, rangeLo) : false;
          const isRangeEnd = rangeHi ? isSameDay(cell.date, rangeHi) : false;
          const isInRange =
            rangeLo && rangeHi
              ? compareJalali(cell.date, rangeLo) >= 0 &&
                compareJalali(cell.date, rangeHi) <= 0
              : isRangeStart;
          return {
            ...cell,
            isSelected:
              selectionMode === 'range'
                ? isRangeStart || isRangeEnd
                : isSameDay(cell.date, singleSelected),
            isDisabled: isDayDisabled(cell.date),
            isWeekend: meta.isWeekend,
            isHoliday: meta.isHoliday,
            isOff: meta.isOff,
            holidayLabels: meta.labels,
            holidayCategories: meta.categories,
            events: eventsByDay?.get(cell.key) ?? NO_EVENTS,
            isRangeStart,
            isRangeEnd,
            isInRange,
          };
        }),
      ),
    [
      grid,
      selectionMode,
      singleSelected,
      rangeLo,
      rangeHi,
      isDayDisabled,
      holidays,
      eventsByDay,
    ],
  );

  const commit = useCallback(
    (next: JalaliDate | JalaliRange) => {
      if (!isControlled) setInternalCommitted(next);
      onChange?.(next);
    },
    [isControlled, onChange],
  );

  const moveCursorToCell = useCallback(
    (cell: BaseDayCell) => {
      if (cell.date.month !== cursor.month || cell.date.year !== cursor.year) {
        setCursor({ year: cell.date.year, month: cell.date.month });
      }
    },
    [cursor.month, cursor.year],
  );

  const selectDay = useCallback(
    (cell: BaseDayCell) => {
      if (isDayDisabled(cell.date)) return;

      if (selectionMode === 'range') {
        const current = isRange(selected) ? selected : null;
        let next: JalaliRange;
        if (!current || current.end != null) {
          next = { start: cell.date, end: null }; // begin a new range
        } else if (compareJalali(cell.date, current.start) < 0) {
          next = { start: cell.date, end: current.start }; // clicked before start → swap
        } else {
          next = { start: current.start, end: cell.date }; // complete the range
        }
        setSelected(next);
        setHoverDate(null);
        moveCursorToCell(cell);
        if (mode === 'instant' && next.end != null) commit(next);
        return;
      }

      setSelected(cell.date);
      moveCursorToCell(cell);
      if (mode === 'instant') commit(cell.date);
    },
    [isDayDisabled, selectionMode, selected, moveCursorToCell, mode, commit],
  );

  const hoverDay = useCallback(
    (date: JalaliDate | null) => {
      if (selectionMode !== 'range') return;
      setHoverDate(date);
    },
    [selectionMode],
  );

  const selectMonth = useCallback((month: number) => {
    setCursor((current) => ({ ...current, month }));
    setView('day');
  }, []);

  const selectYear = useCallback((year: number) => {
    setCursor((current) => ({ ...current, year }));
    setView('month');
  }, []);

  const goToToday = useCallback(
    () => {
      const today = todayTarget;
      setCursor({ year: today.year, month: today.month });
      setView('day');
      // In single mode the shortcut also selects today; in range mode it only
      // navigates (selecting an endpoint there would be ambiguous).
      if (selectionMode === 'single' && !isDayDisabled(today)) {
        setSelected(today);
        if (mode === 'instant') commit(today);
      }
    },
    // `todayKey` stands in for `today`/`todayTarget`: both are plain per-render
    // values, so keying on the date *string* keeps this stable while the day
    // does not change, whoever supplied it.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [selectionMode, isDayDisabled, mode, commit, todayKey],
  );

  const step = useCallback(
    (direction: 1 | -1) => {
      setCursor((current) => {
        if (view === 'day')
          return addMonths(current.year, current.month, direction);
        if (view === 'month')
          return { ...current, year: current.year + direction };
        return { ...current, year: current.year + direction * YEARS_PER_PAGE };
      });
    },
    [view],
  );

  const goPrev = useCallback(() => step(-1), [step]);
  const goNext = useCallback(() => step(1), [step]);

  const { canGoPrev, canGoNext } = useMemo(() => {
    if (view === 'day') {
      const prev = addMonths(cursor.year, cursor.month, -1);
      const next = addMonths(cursor.year, cursor.month, 1);
      return {
        canGoPrev:
          !minDate ||
          compareJalali(
            { ...prev, day: daysInMonth(prev.year, prev.month) },
            minDate,
          ) >= 0,
        canGoNext: !maxDate || compareJalali({ ...next, day: 1 }, maxDate) <= 0,
      };
    }
    const span = view === 'year' ? YEARS_PER_PAGE : 1;
    const lowEdge = view === 'year' ? pageStartFor(cursor.year) : cursor.year;
    return {
      canGoPrev: !minDate || lowEdge - 1 >= minDate.year,
      canGoNext: !maxDate || lowEdge + span <= maxDate.year,
    };
  }, [view, cursor.year, cursor.month, minDate, maxDate]);

  const selectedDates = selectionDates(selected);

  const monthOptions = useMemo<MonthOption[]>(
    () => {
      return JALALI_MONTHS.map((label, index) => {
        const month = index + 1;
        const lastDay = daysInMonth(cursor.year, month);
        const before =
          minDate &&
          compareJalali({ year: cursor.year, month, day: lastDay }, minDate) <
            0;
        const after =
          maxDate &&
          compareJalali({ year: cursor.year, month, day: 1 }, maxDate) > 0;
        return {
          month,
          label,
          isSelected: selectedDates.some(
            (d) => d.year === cursor.year && d.month === month,
          ),
          isCurrent: today?.year === cursor.year && today?.month === month,
          isDisabled: Boolean(before || after),
        };
      });
    },
    // `todayKey` stands in for `today`/`todayTarget`: both are plain per-render
    // values, so keying on the date *string* keeps this stable while the day
    // does not change, whoever supplied it.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [cursor.year, selectedDates, minDate, maxDate, todayKey],
  );

  const yearOptions = useMemo<YearOption[]>(
    () => {
      const start = pageStartFor(cursor.year);
      return Array.from({ length: YEARS_PER_PAGE }, (_, index) => {
        const year = start + index;
        return {
          year,
          label: toPersianDigits(year),
          isSelected: selectedDates.some((d) => d.year === year),
          isCurrent: today?.year === year,
          isDisabled: Boolean(
            (minDate && year < minDate.year) ||
            (maxDate && year > maxDate.year),
          ),
        };
      });
    },
    // `todayKey` stands in for `today`/`todayTarget`: both are plain per-render
    // values, so keying on the date *string* keeps this stable while the day
    // does not change, whoever supplied it.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [cursor.year, selectedDates, minDate, maxDate, todayKey],
  );

  const headerLabel = useMemo(() => {
    if (view === 'year') {
      const start = pageStartFor(cursor.year);
      return `${toPersianDigits(start)} – ${toPersianDigits(start + YEARS_PER_PAGE - 1)}`;
    }
    if (view === 'month') return toPersianDigits(cursor.year);
    return `${JALALI_MONTHS[cursor.month - 1]} ${toPersianDigits(cursor.year)}`;
  }, [view, cursor.year, cursor.month]);

  const confirm = useCallback((): JalaliSelection => {
    let result = selected;
    // A range with only a start commits as a single-day range.
    if (selectionMode === 'range' && isRange(result) && result.end == null) {
      result = { start: result.start, end: result.start };
      setSelected(result);
    }
    if (result) commit(result);
    return result;
  }, [selected, selectionMode, commit]);

  const reset = useCallback(
    () => {
      setSelected(committedValue);
      setHoverDate(null);
      const anchor = selectionDates(committedValue)[0] ?? todayTarget;
      setCursor({ year: anchor.year, month: anchor.month });
      setView('day');
    },
    // `todayKey` stands in for `today`/`todayTarget`: both are plain per-render
    // values, so keying on the date *string* keeps this stable while the day
    // does not change, whoever supplied it.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [committedValue, todayKey],
  );

  return {
    view,
    setView,
    cursor,
    headerLabel,
    weekdayLabels: PERSIAN_WEEKDAYS_SHORT,
    weekends: holidays.weekends,
    weeks,
    monthOptions,
    yearOptions,
    goPrev,
    goNext,
    goToToday,
    canGoPrev,
    canGoNext,
    selectionMode,
    selected,
    selectDay,
    selectMonth,
    selectYear,
    hoverDay,
    isConfirmMode: mode === 'confirm',
    confirm,
    reset,
  };
}
