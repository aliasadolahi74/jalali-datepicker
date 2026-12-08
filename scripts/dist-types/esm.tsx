import { JalaliDatePicker, toJalali } from '@aliasadollahi/jalali-datepicker';

// @ts-expect-error toJalali is a function.
export const invalidAssignment: symbol = toJalali;

// @ts-expect-error selectionMode accepts only "single" or "range".
export const invalidPicker = <JalaliDatePicker selectionMode="invalid" />;

export const picker = (
  <JalaliDatePicker
    selectionMode="single"
    onDayClick={(info) => info.events.map((event) => event.label)}
  />
);
