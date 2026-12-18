export const runtime = "nodejs";
export const dynamic = "force-dynamic";

import { NextRequest, NextResponse, after } from "next/server";
import { validateContact } from "@/lib/ayurveda/funnel";
import { crmNewLead, settleAll } from "@/lib/ayurvedaFunnel";
import { appendAyurvedaLeadToSheet } from "@/lib/googleSheets";
import { sendLeadToMeta } from "@/lib/meta";
import { prisma } from "@/lib/prisma";
import { postToTeleCRM } from "@/lib/telecrm";

/**
 * Step 1 of 3 on /ayurveda: name, email, phone. The lead is captured here,
 * whether or not the visitor finishes steps 2 and 3: saved to Neon
 * (/dashboard/ayurveda) before answering, then sent to TeleCRM, the
 * "Ayurveda Leads" sheet tab and the Meta Conversions API after the response.
 * The returned leadId ties steps 2 and 3 to this lead.
 */

export async function POST(req: NextRequest) {
  const body = await req.json().catch(() => null);
  if (!body || typeof body !== "object") return NextResponse.json({ error: "Invalid request body." }, { status: 400 });

  const contact = validateContact(body);
  if (!contact.ok) {
    return NextResponse.json({ error: Object.values(contact.errors)[0], fields: contact.errors }, { status: 400 });
  }
  const c = contact.value;
  const str = (k: string, max: number) => (typeof body[k] === "string" ? (body[k] as string).trim().slice(0, max) : "");
  const pageUrl = str("pageUrl", 500) || undefined;
  // The browser pixel's Lead eventID, so the server event below is deduplicated against it.
  const eventId = /^[\w-]{8,80}$/.test(str("eventId", 80)) ? str("eventId", 80) : `ay_lead_${crypto.randomUUID()}`;

  // A database hiccup must never lose the lead: TeleCRM and the sheet below still get it.
  let leadId: string | null = null;
  try {
    const saved = await prisma.ayurvedaLead.create({
      data: { name: c.name, phone: c.phone, email: c.email, pageUrl: pageUrl ?? null },
      select: { id: true },
    });
    leadId = saved.id;
  } catch (err) {
    console.error("[ayurveda lead DB] Error:", err instanceof Error ? err.message : err);
  }

  const clientIp = req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || undefined;
  const userAgent = req.headers.get("user-agent") || undefined;

  after(() =>
    settleAll("lead", [
      ["TeleCRM", postToTeleCRM(crmNewLead(c, pageUrl))],
      ["Google Sheets", appendAyurvedaLeadToSheet({ leadId, ...c, stage: "contact", pageUrl })],
      [
        "Meta CAPI",
        sendLeadToMeta({
          eventId,
          contentName: "Ayurveda Free Strategy Session",
          name: c.name,
          phone: c.phone,
          email: c.email,
          country: "in",
          sourceUrl: pageUrl,
          clientIp,
          userAgent,
        }),
      ],
    ])
  );

  return NextResponse.json({ success: true, leadId, eventId }, { status: 201 });
}
