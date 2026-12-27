const DAY_NAMES = [
  'Sunday',
  'Monday',
  'Tuesday',
  'Wednesday',
  'Thursday',
  'Friday',
  'Saturday',
];

const MONTH_SHORT = [
  'Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun',
  'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec',
];

export function getTodayIso(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function isValidIsoDate(iso: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(iso)) return false;
  const [y, m, d] = iso.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  return (
    dt.getUTCFullYear() === y &&
    dt.getUTCMonth() === m - 1 &&
    dt.getUTCDate() === d
  );
}

export function parseIsoToUtc(iso: string): Date {
  const [y, m, d] = iso.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d));
}

export function formatUtcToIso(date: Date): string {
  const y = date.getUTCFullYear();
  const m = String(date.getUTCMonth() + 1).padStart(2, '0');
  const d = String(date.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function shiftIsoDate(iso: string, deltaDays: number): string {
  const dt = parseIsoToUtc(iso);
  dt.setUTCDate(dt.getUTCDate() + deltaDays);
  return formatUtcToIso(dt);
}

export function getDayName(iso: string): string {
  if (!isValidIsoDate(iso)) return '';
  return DAY_NAMES[parseIsoToUtc(iso).getUTCDay()];
}

export function getDayShort(iso: string): string {
  return getDayName(iso).slice(0, 3);
}

export function getDayUpper(iso: string): string {
  return getDayName(iso).toUpperCase();
}

export function formatDDMMYYYY(iso: string): string {
  if (!isValidIsoDate(iso)) return iso;
  const [y, m, d] = iso.split('-');
  return `${d}-${m}-${y}`;
}

export function formatShortDate(iso: string): string {
  if (!isValidIsoDate(iso)) return iso;
  const [, m, d] = iso.split('-').map(Number);
  return `${String(d).padStart(2, '0')} ${MONTH_SHORT[m - 1]}`;
}

export function formatMediumDate(iso: string): string {
  if (!isValidIsoDate(iso)) return iso;
  const [y, m, d] = iso.split('-').map(Number);
  return `${String(d).padStart(2, '0')} ${MONTH_SHORT[m - 1]} ${y}`;
}

/**
 * Returns the Friday YYYY-MM-DD starting the Friday-Thursday weekly cycle
 * that contains the given ISO date.
 */
export function getCycleStartFriday(iso: string): string {
  const dt = parseIsoToUtc(iso);
  const dow = dt.getUTCDay(); // 0=Sun..5=Fri, 6=Sat
  const daysSinceFriday = (dow - 5 + 7) % 7;
  dt.setUTCDate(dt.getUTCDate() - daysSinceFriday);
  return formatUtcToIso(dt);
}

export function getCycleEndThursday(fridayIso: string): string {
  return shiftIsoDate(fridayIso, 6);
}

export function getCycleRangeForDate(iso: string): { start: string; end: string } {
  const start = getCycleStartFriday(iso);
  return { start, end: getCycleEndThursday(start) };
}

export function getCurrentMonthRange(referenceIso = getTodayIso()): { start: string; end: string } {
  const [y, m] = referenceIso.split('-').map(Number);
  const start = `${y}-${String(m).padStart(2, '0')}-01`;
  const lastDay = new Date(Date.UTC(y, m, 0)).getUTCDate();
  const end = `${y}-${String(m).padStart(2, '0')}-${String(lastDay).padStart(2, '0')}`;
  return { start, end };
}

export function getMonthKey(iso: string): string {
  return iso.slice(0, 7);
}

export function formatMonthLabel(monthKey: string): string {
  const [y, m] = monthKey.split('-').map(Number);
  if (!y || !m) return monthKey;
  return `${MONTH_SHORT[m - 1]} ${y}`;
}

export function daysBetweenInclusive(startIso: string, endIso: string): number {
  const s = parseIsoToUtc(startIso).getTime();
  const e = parseIsoToUtc(endIso).getTime();
  return Math.floor((e - s) / 86400000) + 1;
}

export function formatIndianNumber(value: number, maxDecimals = 0): string {
  if (!Number.isFinite(value)) return '0';
  return value.toLocaleString('en-IN', {
    minimumFractionDigits: 0,
    maximumFractionDigits: maxDecimals,
  });
}

export function formatCurrency(amount: number, symbol = '₹'): string {
  if (!Number.isFinite(amount)) return `${symbol}0`;
  const rounded = Math.round(amount * 100) / 100;
  const hasDecimals = Math.abs(rounded % 1) > 0.001;
  return `${symbol}${rounded.toLocaleString('en-IN', {
    minimumFractionDigits: hasDecimals ? 2 : 0,
    maximumFractionDigits: 2,
  })}`;
}

export function formatPlainInt(value: number | null | undefined): string {
  if (value === null || value === undefined || !Number.isFinite(value)) return '';
  return String(Math.round(value));
}

export function formatTimestampCompact(iso: string): string {
  if (!iso) return 'Never';
  const dt = new Date(iso);
  if (Number.isNaN(dt.getTime())) return 'Never';
  const d = String(dt.getDate()).padStart(2, '0');
  const m = MONTH_SHORT[dt.getMonth()];
  const hh = String(dt.getHours()).padStart(2, '0');
  const mm = String(dt.getMinutes()).padStart(2, '0');
  return `${d} ${m}, ${hh}:${mm}`;
}
