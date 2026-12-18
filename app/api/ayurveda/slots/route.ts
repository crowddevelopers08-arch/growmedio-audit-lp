export const runtime = "nodejs";
export const dynamic = "force-dynamic";

import { NextResponse } from "next/server";
import { CONSULT_MINUTES, candidateSlots, istDateKey, overlaps, slotEnd } from "@/lib/ayurveda/slots";
import { busyIntervals, calendarConfigured } from "@/lib/googleCalendar";

/**
 * Step 3 of 3 on /ayurveda: the consultation slots still free in Soma's
 * Google Calendar over the next 14 days, grouped by India date. Days with no
 * free slot are left out.
 */

export async function GET() {
  if (!calendarConfigured()) {
    console.error("[ayurveda slots] Google Calendar env vars are not set");
    return NextResponse.json({ error: "Online booking is unavailable right now." }, { status: 503 });
  }

  const candidates = candidateSlots();
  if (!candidates.length) return NextResponse.json({ durationMinutes: CONSULT_MINUTES, days: [] });

  try {
    const busy = await busyIntervals(candidates[0], slotEnd(candidates[candidates.length - 1]));
    const days = new Map<string, string[]>();
    for (const start of candidates) {
      const slot = { start, end: slotEnd(start) };
      if (busy.some((b) => overlaps(slot, b))) continue;
      const key = istDateKey(start);
      days.set(key, [...(days.get(key) ?? []), start.toISOString()]);
    }
    return NextResponse.json(
      { durationMinutes: CONSULT_MINUTES, days: [...days].map(([date, slots]) => ({ date, slots })) },
      { headers: { "Cache-Control": "no-store" } }
    );
  } catch (err) {
    console.error("[ayurveda slots] Error:", err instanceof Error ? err.message : err);
    return NextResponse.json({ error: "Couldn't load available times. Please try again." }, { status: 502 });
  }
}
