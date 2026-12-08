import { toJalali } from '@aliasadollahi/jalali-datepicker';

export const formattedDate: string = toJalali({
  year: 1404,
  month: 1,
  day: 13,
});

// @ts-expect-error toJalali is a function.
export const invalidAssignment: symbol = toJalali;
