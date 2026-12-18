import "server-only";
import type { Interval } from "@/lib/ayurveda/slots";

/**
 * Google Calendar client for Soma's calendar (Ayurveda consultation booking).
 *
 * Signs in as Soma with an OAuth refresh token. Get one with
 * `node scripts/google-calendar-token.mjs`; the steps are at the top of that
 * file. Plain REST calls, so no Google SDK dependency.
 *
 * Env:
 *   GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET   OAuth client (type "Desktop app")
 *   GOOGLE_REFRESH_TOKEN                    Soma's token, from the script above
 *   GOOGLE_CALENDAR_ID                      optional, defaults to "primary"
 *
 * Events are created with sendUpdates=all, so Google emails the prospect the
 * invitation (date, time, Meet link, add-to-calendar buttons). That email is
 * the booking confirmation.
 */

const API = "https://www.googleapis.com/calendar/v3";

const calendarId = () => process.env.GOOGLE_CALENDAR_ID || "primary";

export const calendarConfigured = () =>
  !!(process.env.GOOGLE_CLIENT_ID && process.env.GOOGLE_CLIENT_SECRET && process.env.GOOGLE_REFRESH_TOKEN);

let cachedToken: { value: string; expiresAt: number } | null = null;

async function accessToken() {
  if (cachedToken && cachedToken.expiresAt > Date.now()) return cachedToken.value;
  if (!calendarConfigured()) throw new Error("Google Calendar is not configured (GOOGLE_CLIENT_ID / SECRET / REFRESH_TOKEN)");

  const res = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      client_id: process.env.GOOGLE_CLIENT_ID!,
      client_secret: process.env.GOOGLE_CLIENT_SECRET!,
      refresh_token: process.env.GOOGLE_REFRESH_TOKEN!,
      grant_type: "refresh_token",
    }),
    cache: "no-store",
    signal: AbortSignal.timeout(15000),
  });
  const json = await res.json().catch(() => ({}));
  if (!res.ok || !json.access_token) {
    // "invalid_grant" = the refresh token was revoked or expired: run the token script again.
    throw new Error(`Google sign-in failed: ${json.error_description || json.error || `HTTP ${res.status}`}`);
  }
  cachedToken = { value: json.access_token, expiresAt: Date.now() + (Number(json.expires_in) - 60) * 1000 };
  return cachedToken.value;
}

class GoogleApiError extends Error {
  constructor(message: string, readonly status: number) {
    super(message);
  }
}

async function call<T>(path: string, init: { method?: string; body?: unknown } = {}): Promise<T> {
  const res = await fetch(`${API}${path}`, {
    method: init.method ?? "GET",
    headers: {
      Authorization: `Bearer ${await accessToken()}`,
      "Content-Type": "application/json",
    },
    body: init.body === undefined ? undefined : JSON.stringify(init.body),
    cache: "no-store",
    signal: AbortSignal.timeout(15000),
  });
  const json = await res.json().catch(() => ({}));
  if (!res.ok) throw new GoogleApiError(json?.error?.message || `Google Calendar HTTP ${res.status}`, res.status);
  return json as T;
}

/** Busy times in Soma's calendar between the two instants. */
export async function busyIntervals(from: Date, to: Date): Promise<Interval[]> {
  const id = calendarId();
  const json = await call<{
    calendars: Record<string, { busy?: { start: string; end: string }[]; errors?: { reason: string }[] }>;
  }>("/freeBusy", {
    method: "POST",
    body: { timeMin: from.toISOString(), timeMax: to.toISOString(), items: [{ id }] },
  });
  const cal = json.calendars?.[id];
  // An unreadable calendar comes back as "errors", not as an HTTP error. Never treat it as "all free".
  if (!cal || cal.errors?.length) throw new Error(`Calendar "${id}" unavailable: ${cal?.errors?.[0]?.reason ?? "not found"}`);
  return (cal.busy ?? []).map((b) => ({ start: new Date(b.start), end: new Date(b.end) }));
}

interface CalendarEvent {
  id: string;
  status?: string;
  htmlLink?: string;
  hangoutLink?: string;
  conferenceData?: {
    createRequest?: { status?: { statusCode?: string } };
    entryPoints?: { entryPointType: string; uri: string }[];
  };
}

const meetLinkOf = (e: CalendarEvent) =>
  e.hangoutLink || e.conferenceData?.entryPoints?.find((p) => p.entryPointType === "video")?.uri || null;

export interface ConsultationEvent {
  /** Calendar event id. Give the same id for the same lead, so a retry can't make a second event. */
  id: string;
  start: Date;
  end: Date;
  summary: string;
  description: string;
  guest: { email: string; name: string };
}

/**
 * Creates the consultation in Soma's calendar with a Google Meet link and
 * emails the invitation to the guest. If an event with this id already exists,
 * for example a retry or a booking Soma cancelled, it is moved to the new time
 * and confirmed again instead.
 */
export async function createConsultation(ev: ConsultationEvent) {
  const cal = encodeURIComponent(calendarId());
  const body = {
    summary: ev.summary,
    description: ev.description,
    start: { dateTime: ev.start.toISOString(), timeZone: "Asia/Kolkata" },
    end: { dateTime: ev.end.toISOString(), timeZone: "Asia/Kolkata" },
    attendees: [{ email: ev.guest.email, displayName: ev.guest.name }],
    status: "confirmed",
    reminders: { useDefault: true },
    conferenceData: {
      createRequest: { requestId: ev.id, conferenceSolutionKey: { type: "hangoutsMeet" } },
    },
  };
  const qs = "conferenceDataVersion=1&sendUpdates=all";

  let event: CalendarEvent;
  try {
    event = await call<CalendarEvent>(`/calendars/${cal}/events?${qs}`, { method: "POST", body: { id: ev.id, ...body } });
  } catch (err) {
    if (!(err instanceof GoogleApiError && err.status === 409)) throw err;
    event = await call<CalendarEvent>(`/calendars/${cal}/events/${ev.id}?${qs}`, { method: "PATCH", body });
  }

  // Google usually returns the Meet link at once; if it is still being made, ask again briefly.
  for (let i = 0; i < 3 && !meetLinkOf(event); i++) {
    await new Promise((r) => setTimeout(r, 1000));
    event = await call<CalendarEvent>(`/calendars/${cal}/events/${ev.id}`);
  }

  return { eventId: event.id, meetLink: meetLinkOf(event), htmlLink: event.htmlLink ?? null };
}

/**
 * A calendar event id for a lead: Google allows only the letters a–v and the
 * digits, so the lead UUID's hex digits qualify as they are.
 */
export const eventIdFor = (leadId: string) => `gmlead${leadId.replace(/-/g, "").toLowerCase()}`;
