export const runtime = "nodejs";
export const dynamic = "force-dynamic";

import { NextRequest, NextResponse, after } from "next/server";
import { answerRows, validateContact, type Contact } from "@/lib/ayurveda/funnel";
import { candidateSlots, CONSULT_MINUTES, formatSlot, overlaps, slotEnd } from "@/lib/ayurveda/slots";
import { crmUpdate, findLead, settleAll, sheetBooking, type FunnelLead } from "@/lib/ayurvedaFunnel";
import { busyIntervals, calendarConfigured, createConsultation, eventIdFor } from "@/lib/googleCalendar";
import { updateAyurvedaLeadInSheet } from "@/lib/googleSheets";
import { isLeadId } from "@/lib/leads";
import { prisma } from "@/lib/prisma";
import { postToTeleCRM } from "@/lib/telecrm";

/**
 * Step 3 of 3 on /ayurveda: books the chosen slot. Creates a 45-minute event
 * with a Google Meet link in Soma's Google Calendar; Google emails the
 * invitation to the prospect, which is their booking confirmation. Then the
 * lead is marked "booked" in Neon, TeleCRM and the sheet.
 * Body: { leadId, contact: { name, email, phone }, start: ISO time }.
 */

const TAKEN = "Sorry, that time was just taken. Please pick another slot.";

export async function POST(req: NextRequest) {
  const body = await req.json().catch(() => null);
  if (!body || typeof body !== "object") return NextResponse.json({ error: "Invalid request body." }, { status: 400 });

  const contact = validateContact(body.contact);
  if (!contact.ok) return NextResponse.json({ error: "Please go back and check your contact details." }, { status: 400 });
  const c = contact.value;

  // Only a start time the slot rules would offer, so the browser can't book off-hours.
  const start = typeof body.start === "string" ? new Date(body.start) : null;
  if (!start || Number.isNaN(start.getTime()) || !candidateSlots().some((s) => s.getTime() === start.getTime())) {
    return NextResponse.json({ error: "Please choose one of the available times.", retry: true }, { status: 400 });
  }
  const end = slotEnd(start);

  if (!calendarConfigured()) {
    console.error("[ayurveda book] Google Calendar env vars are not set");
    return NextResponse.json({ error: "Online booking is unavailable right now." }, { status: 503 });
  }

  const lead = await findLead(body.leadId, c.phone);

  // Already booked (a double click, or the page reopened): show that booking again.
  if (lead?.stage === "booked" && lead.consultationAt) {
    return NextResponse.json({ success: true, start: lead.consultationAt.toISOString(), meetLink: lead.meetLink });
  }

  let booked: Awaited<ReturnType<typeof createConsultation>>;
  try {
    const slot = { start, end };
    const busy = await busyIntervals(start, end);
    if (busy.some((b) => overlaps(slot, b))) return NextResponse.json({ error: TAKEN, retry: true }, { status: 409 });

    booked = await createConsultation({
      id: lead ? eventIdFor(lead.id) : eventIdFor(crypto.randomUUID()),
      start,
      end,
      summary: `Grow Medico × ${lead?.clinic || c.name}: Ayurveda Growth Strategy Consultation`,
      description: description(c, lead),
      guest: { email: c.email, name: c.name },
    });
  } catch (err) {
    console.error("[ayurveda book Calendar] Error:", err instanceof Error ? err.message : err);
    return NextResponse.json({ error: "We couldn't book that time. Please try again." }, { status: 502 });
  }

  if (lead) {
    try {
      await prisma.ayurvedaLead.update({
        where: { id: lead.id },
        data: {
          stage: "booked",
          consultationAt: start,
          calendarEventId: booked.eventId,
          meetLink: booked.meetLink,
          bookedAt: new Date(),
        },
      });
    } catch (err) {
      console.error("[ayurveda book DB] Error:", err instanceof Error ? err.message : err);
    }
  }

  const when = formatSlot(start);
  after(() =>
    settleAll("book", [
      [
        "TeleCRM",
        postToTeleCRM(
          crmUpdate(c, "Ayurveda form step 3 of 3: consultation booked", [
            ["Consultation", `${when} (${CONSULT_MINUTES} min)`],
            ["Google Meet", booked.meetLink ?? "not created, see the calendar event"],
          ])
        ),
      ],
      [
        "Google Sheets",
        updateAyurvedaLeadInSheet({
          leadId: isLeadId(body.leadId) ? body.leadId : null,
          ...c,
          fields: sheetBooking(start, booked.meetLink),
        }),
      ],
    ])
  );

  return NextResponse.json({ success: true, start: start.toISOString(), meetLink: booked.meetLink });
}

/** The invite's description. The prospect sees it too, so it only holds what they told us. */
function description(c: Contact, lead: FunnelLead | null) {
  const rows: [string, string][] = [
    ["Name", c.name],
    ["Phone", `+${c.phone}`],
    ["Email", c.email],
    ...(lead ? answerRows(lead) : []),
  ];
  return [
    `Your ${CONSULT_MINUTES}-minute one-on-one growth strategy consultation with Grow Medico.`,
    "Join with the Google Meet link in this invitation.",
    "",
    "Details shared in the form:",
    ...rows.map(([q, a]) => `• ${q}: ${a}`),
  ].join("\n");
}
