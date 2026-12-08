const IST_OFFSET_MS = 330 * 60 * 1000;

export function toIstDateParts(date) {
  const ist = new Date(date.getTime() + IST_OFFSET_MS);
  return {
    year: ist.getUTCFullYear(),
    month: ist.getUTCMonth(),
    day: ist.getUTCDate(),
    hour: ist.getUTCHours(),
    dayOfWeek: ist.getUTCDay(),
  };
}

export function istMidnightUtc(year, month, day) {
  return new Date(Date.UTC(year, month, day) - IST_OFFSET_MS);
}

export function formatIstDayKey(date) {
  const { year, month, day } = toIstDateParts(date);
  return `${year}-${String(month + 1).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
}

export function isIstDayKey(value) {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const [year, month, day] = value.split("-").map(Number);
  return year >= 1900 && formatIstDayKey(istMidnightUtc(year, month - 1, day)) === value;
}
