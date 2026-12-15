/**
 * New Zealand public holidays for the workshop calendar (Auckland region).
 * Dates are plain "yyyy-MM-dd" keys so they never shift with time zones.
 */

/** Matariki observance dates set by Te Kāhui o Matariki Public Holiday Act 2022. */
const MATARIKI: Record<number, string> = {
  2022: "06-24", 2023: "07-14", 2024: "06-28", 2025: "06-20", 2026: "07-10",
  2027: "06-25", 2028: "07-14", 2029: "07-06", 2030: "06-21", 2031: "07-11",
  2032: "07-02", 2033: "06-24", 2034: "07-07", 2035: "06-29", 2036: "07-18",
  2037: "07-10", 2038: "06-25", 2039: "07-15", 2040: "07-06", 2041: "07-19",
  2042: "07-11", 2043: "07-03", 2044: "06-24", 2045: "07-07", 2046: "06-29",
  2047: "07-19", 2048: "07-03", 2049: "06-25", 2050: "07-15", 2051: "06-30",
  2052: "06-21",
};

const DAY_MS = 86_400_000;

function utc(year: number, month: number, day: number) {
  return new Date(Date.UTC(year, month - 1, day));
}

function key(d: Date) {
  return d.toISOString().slice(0, 10);
}

function plusDays(d: Date, days: number) {
  return new Date(d.getTime() + days * DAY_MS);
}

/** Nth Monday (1-based) of a month. */
function nthMonday(year: number, month: number, n: number) {
  const first = utc(year, month, 1);
  const offset = (8 - first.getUTCDay()) % 7;
  return plusDays(first, offset + (n - 1) * 7);
}

/** Easter Sunday (Gregorian, anonymous algorithm). */
function easterSunday(year: number) {
  const a = year % 19;
  const b = Math.floor(year / 100);
  const c = year % 100;
  const d = Math.floor(b / 4);
  const e = b % 4;
  const f = Math.floor((b + 8) / 25);
  const g = Math.floor((b - f + 1) / 3);
  const h = (19 * a + b - d - g + 15) % 30;
  const i = Math.floor(c / 4);
  const k = c % 4;
  const l = (32 + 2 * e + 2 * i - h - k) % 7;
  const m = Math.floor((a + 11 * h + 22 * l) / 451);
  const month = Math.floor((h + l - 7 * m + 114) / 31);
  const day = ((h + l - 7 * m + 114) % 31) + 1;
  return utc(year, month, day);
}

/** Auckland Anniversary: the Monday closest to 29 January. */
function aucklandAnniversary(year: number) {
  const base = utc(year, 1, 29);
  const dow = base.getUTCDay();
  const shift = dow === 0 ? 1 : dow <= 4 ? 1 - dow : 8 - dow;
  return plusDays(base, shift);
}

function buildYear(year: number): Map<string, string> {
  const out = new Map<string, string>();
  const add = (d: Date, name: string) => {
    const k = key(d);
    if (!out.has(k)) out.set(k, name);
  };
  const isWeekend = (d: Date) => d.getUTCDay() === 0 || d.getUTCDay() === 6;

  // Fixed dates that move to a weekday when they land on a weekend. The actual
  // date stays marked too, because the workshop opens on Saturdays.
  const paired: Array<[Date, string]> = [
    [utc(year, 1, 1), "New Year's Day"],
    [utc(year, 1, 2), "Day after New Year's Day"],
    [utc(year, 12, 25), "Christmas Day"],
    [utc(year, 12, 26), "Boxing Day"],
  ];
  for (const [d, name] of paired) {
    add(d, name);
    if (isWeekend(d)) add(plusDays(d, 2), `${name} (observed)`);
  }

  const mondayised: Array<[Date, string]> = [
    [utc(year, 2, 6), "Waitangi Day"],
    [utc(year, 4, 25), "Anzac Day"],
  ];
  for (const [d, name] of mondayised) {
    add(d, name);
    if (isWeekend(d)) add(plusDays(d, d.getUTCDay() === 6 ? 2 : 1), `${name} (observed)`);
  }

  const easter = easterSunday(year);
  add(plusDays(easter, -2), "Good Friday");
  add(plusDays(easter, 1), "Easter Monday");
  add(aucklandAnniversary(year), "Auckland Anniversary Day");
  add(nthMonday(year, 6, 1), "King's Birthday");
  add(nthMonday(year, 10, 4), "Labour Day");
  const matariki = MATARIKI[year];
  if (matariki) out.set(`${year}-${matariki}`, "Matariki");

  return out;
}

const cache = new Map<number, Map<string, string>>();

/** All public holidays of a year, keyed by "yyyy-MM-dd". */
export function nzHolidaysForYear(year: number): Map<string, string> {
  let found = cache.get(year);
  if (!found) {
    found = buildYear(year);
    cache.set(year, found);
  }
  return found;
}

/** Holiday name for a "yyyy-MM-dd" date, or null on a normal day. */
export function nzPublicHoliday(dateKey: string | null | undefined): string | null {
  if (!dateKey || !/^\d{4}-\d{2}-\d{2}/.test(dateKey)) return null;
  const year = Number(dateKey.slice(0, 4));
  return nzHolidaysForYear(year).get(dateKey.slice(0, 10)) ?? null;
}

export type HolidayBookingRule = "open" | "admin_confirm" | "blocked";

/**
 * Booking rule for public holidays: the workshop is closed, so staff cannot
 * schedule there and an administrator must confirm the exception.
 */
export function holidayBookingRule(
  dateKey: string | null | undefined,
  isAdmin: boolean,
): HolidayBookingRule {
  if (!nzPublicHoliday(dateKey)) return "open";
  return isAdmin ? "admin_confirm" : "blocked";
}

/** Applies the rule in the browser. Returns true when the book-in may go ahead. */
export function allowHolidayBooking(
  dateKey: string | null | undefined,
  isAdmin: boolean,
  ui: { ask: (message: string) => boolean; deny: (message: string) => void },
): boolean {
  const rule = holidayBookingRule(dateKey, isAdmin);
  if (rule === "open") return true;
  const holiday = nzPublicHoliday(dateKey);
  if (rule === "blocked") {
    ui.deny(`${dateKey} is a public holiday (${holiday}). Only an admin can book in on this day.`);
    return false;
  }
  return ui.ask(`${dateKey} is a public holiday (${holiday}).\n\nThe workshop is closed. Book in anyway?`);
}
