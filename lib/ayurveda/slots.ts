/**
 * Consultation slots for step 3 of the /ayurveda form.
 *
 * Edit the constants below to change Soma's bookable hours. The slots API
 * (app/api/ayurveda/slots) offers every slot here that doesn't overlap a busy
 * time in Soma's Google Calendar, and the booking API only accepts a start
 * time this file would generate, so the browser can't pick an off-hours time.
 *
 * All times are India time. India has no daylight saving, so IST is a fixed
 * UTC+05:30 and no time zone library is needed.
 */

export const TIME_ZONE = "Asia/Kolkata";

/** Length of the call. */
export const CONSULT_MINUTES = 45;
/** A slot starts every hour, leaving 15 minutes between back-to-back calls. */
export const SLOT_STEP_MINUTES = 60;
/** First slot starts at, in IST (hour, minute). */
export const DAY_START = { h: 10, m: 0 };
/** The last call must END by, in IST. */
export const DAY_END = { h: 19, m: 0 };
/** Bookable weekdays, 0 = Sunday … 6 = Saturday. */
export const WORK_DAYS = [1, 2, 3, 4, 5, 6];
/** Soonest bookable start, counted from now. */
export const MIN_NOTICE_MINUTES = 120;
/** Today plus the next 13 days. */
export const BOOKING_WINDOW_DAYS = 14;

const IST_OFFSET_MS = 330 * 60_000;
const MINUTE = 60_000;

export interface Interval {
  start: Date;
  end: Date;
}

/** Every slot start in the booking window, busy or not, oldest first. */
export function candidateSlots(now = new Date()): Date[] {
  const earliest = now.getTime() + MIN_NOTICE_MINUTES * MINUTE;
  // Midnight IST today, as a UTC instant.
  const istNow = new Date(now.getTime() + IST_OFFSET_MS);
  const todayIST = Date.UTC(istNow.getUTCFullYear(), istNow.getUTCMonth(), istNow.getUTCDate()) - IST_OFFSET_MS;

  const out: Date[] = [];
  for (let d = 0; d < BOOKING_WINDOW_DAYS; d++) {
    const dayStart = todayIST + d * 86_400_000;
    const weekday = new Date(dayStart + IST_OFFSET_MS).getUTCDay();
    if (!WORK_DAYS.includes(weekday)) continue;

    const first = dayStart + (DAY_START.h * 60 + DAY_START.m) * MINUTE;
    const lastEnd = dayStart + (DAY_END.h * 60 + DAY_END.m) * MINUTE;
    for (let t = first; t + CONSULT_MINUTES * MINUTE <= lastEnd; t += SLOT_STEP_MINUTES * MINUTE) {
      if (t >= earliest) out.push(new Date(t));
    }
  }
  return out;
}

export const slotEnd = (start: Date) => new Date(start.getTime() + CONSULT_MINUTES * MINUTE);

export const overlaps = (a: Interval, b: Interval) => a.start < b.end && a.end > b.start;

/** "2026-12-19": the slot's date in India. */
export const istDateKey = (d: Date) => new Date(d.getTime() + IST_OFFSET_MS).toISOString().slice(0, 10);

/** "Sat, 19 Dec 2026, 11:00 am IST". */
export function formatSlot(d: Date) {
  return `${d.toLocaleString("en-IN", {
    timeZone: TIME_ZONE,
    weekday: "short",
    day: "numeric",
    month: "short",
    year: "numeric",
    hour: "numeric",
    minute: "2-digit",
    hour12: true,
  })} IST`;
}
