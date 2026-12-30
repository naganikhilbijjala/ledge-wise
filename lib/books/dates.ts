// Dates are passed around as ISO "YYYY-MM-DD" strings to avoid timezone bugs.

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/** Today's date in India, as YYYY-MM-DD. */
export function todayIST(): string {
  const now = new Date(Date.now() + 5.5 * 3600 * 1000);
  return now.toISOString().slice(0, 10);
}

export function toISO(d: Date): string {
  return d.toISOString().slice(0, 10);
}

function dayNumber(iso: string): number {
  return Math.floor(Date.UTC(+iso.slice(0, 4), +iso.slice(5, 7) - 1, +iso.slice(8, 10)) / 86400000);
}

/** b - a in days. */
export function daysBetween(a: string, b: string): number {
  return dayNumber(b) - dayNumber(a);
}

/** An entry is normally typed within days; one dated this long before it was typed has the wrong year. */
const OLD_DAYS = 330;

/**
 * What looks wrong about a date someone typed, or null. `entered` = the day the row was first saved (new row: today),
 * so a row that was right when typed is not flagged a year later. It warns; it never blocks saving.
 */
export function dateWarning(date: string | null | undefined, today: string, entered?: string): string | null {
  if (!date) return null;
  if (date > today) return "Date is in the future - check the year";
  if (daysBetween(date, entered ?? today) > OLD_DAYS) return `Date is ${fmtDate(date)} - check the year`;
  return null;
}

export function addDays(iso: string, days: number): string {
  return new Date((dayNumber(iso) + days) * 86400000).toISOString().slice(0, 10);
}

export function isValidISO(s: unknown): s is string {
  if (typeof s !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
  const d = new Date(s + "T00:00:00Z");
  return !isNaN(d.getTime()) && d.toISOString().slice(0, 10) === s;
}

/** "2026-08-05" -> "05/08/2026" */
export function fmtDate(iso: string | null | undefined): string {
  if (!iso) return "";
  return `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(0, 4)}`;
}

/** "2026-08" -> "Aug 2026" */
export function fmtMonth(key: string): string {
  return `${MONTHS[+key.slice(5, 7) - 1]} ${key.slice(0, 4)}`;
}

export function monthKey(iso: string): string {
  return iso.slice(0, 7);
}

export function monthStart(key: string): string {
  return `${key}-01`;
}

export function monthEnd(key: string): string {
  const y = +key.slice(0, 4);
  const m = +key.slice(5, 7);
  return new Date(Date.UTC(y, m, 0)).toISOString().slice(0, 10);
}

/** Month keys from a to b inclusive. */
export function monthRange(a: string, b: string): string[] {
  const out: string[] = [];
  let y = +a.slice(0, 4);
  let m = +a.slice(5, 7);
  const end = +b.slice(0, 4) * 12 + +b.slice(5, 7);
  while (y * 12 + m <= end) {
    out.push(`${y}-${String(m).padStart(2, "0")}`);
    m++;
    if (m > 12) {
      m = 1;
      y++;
    }
  }
  return out;
}

/** Indian financial year (Apr-Mar) that contains the date, e.g. "2026-27". */
export function financialYear(iso: string): string {
  const y = +iso.slice(0, 4);
  const start = +iso.slice(5, 7) >= 4 ? y : y - 1;
  return `${start}-${String((start + 1) % 100).padStart(2, "0")}`;
}

export function fyRange(fy: string): { from: string; to: string } {
  const start = +fy.slice(0, 4);
  return { from: `${start}-04-01`, to: `${start + 1}-03-31` };
}

/**
 * Parse what a person types in a date cell. Accepts
 *   5/8/2026, 05-08-2026, 5.8.2026, 5/8/26, 5/8 (this year), 5 (this month), 2026-08-05.
 * `ref` supplies the missing month/year (usually the previous row's date).
 */
export function parseUserDate(input: string, ref: string = todayIST()): string | null {
  const s = input.trim().replace(/^[.\-/]+/, "");
  if (!s) return null;
  if (isValidISO(s as unknown)) return s; // "as unknown": a string must not narrow to never below
  const parts = s.split(/[\s./-]+/).filter(Boolean);
  if (parts.length === 0 || parts.length > 3 || parts.some((p) => !/^\d+$/.test(p))) return null;
  const d = +parts[0];
  const m = parts.length >= 2 ? +parts[1] : +ref.slice(5, 7);
  let y = parts.length === 3 ? +parts[2] : +ref.slice(0, 4);
  if (y < 100) y += 2000;
  const iso = `${y}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
  return isValidISO(iso) ? iso : null;
}

// ---------------------------------------------------------------- moments (Edit history, logins)
// Times are shown in India time unless the person chose their own time zone (Settings).

export const INDIA = "Asia/Kolkata";

export function isTimeZone(z: unknown): z is string {
  if (typeof z !== "string" || !z || z.length > 64) return false;
  try {
    new Intl.DateTimeFormat("en-IN", { timeZone: z });
    return true;
  } catch {
    return false;
  }
}

/** "IST", "MST", "GMT-7"... */
export function zoneAbbr(zone: string, at = new Date()): string {
  if (zone === INDIA) return "IST";
  const p = new Intl.DateTimeFormat("en-US", { timeZone: zone, timeZoneName: "short" }).formatToParts(at);
  return p.find((x) => x.type === "timeZoneName")?.value ?? zone;
}

/** A moment in the given zone, e.g. "24 Dec 2026, 3:34 am IST". */
export function fmtAt(d: Date, zone: string = INDIA): string {
  const f = new Intl.DateTimeFormat("en-IN", { dateStyle: "medium", timeStyle: "short", timeZone: zone });
  return `${f.format(d)} ${zoneAbbr(zone, d)}`;
}

/** Minutes the zone is ahead of UTC at that moment (India +330, Phoenix -420). */
function offsetMinutes(d: Date, zone: string): number {
  const p = Object.fromEntries(
    new Intl.DateTimeFormat("en-US", { timeZone: zone, hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit" })
      .formatToParts(d)
      .map((x) => [x.type, x.value]),
  );
  const asUTC = Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour, +p.minute);
  return Math.round((asUTC - Math.floor(d.getTime() / 60000) * 60000) / 60000);
}

/** "YYYY-MM-DDTHH:MM" (a date-time box) for a moment, in the zone. */
export function toZoneInput(d: Date, zone: string): string {
  return new Date(d.getTime() + offsetMinutes(d, zone) * 60000).toISOString().slice(0, 16);
}

/** A date-time box's "YYYY-MM-DDTHH:MM", read in the zone, as a moment. */
export function fromZoneInput(s: string, zone: string): Date {
  const guess = new Date(`${s}:00Z`);
  const first = new Date(guess.getTime() - offsetMinutes(guess, zone) * 60000);
  return new Date(guess.getTime() - offsetMinutes(first, zone) * 60000);
}
