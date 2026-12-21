export const runtime = "nodejs";
export const dynamic = "force-dynamic";

import { NextRequest, NextResponse, after } from "next/server";
import { answerRows, validateContact, validateQualification } from "@/lib/ayurveda/funnel";
import { crmUpdate, findLead, settleAll, sheetQualification } from "@/lib/ayurvedaFunnel";
import { updateAyurvedaLeadInSheet } from "@/lib/googleSheets";
import { isLeadId } from "@/lib/leads";
import { prisma } from "@/lib/prisma";
import { postToTeleCRM } from "@/lib/telecrm";

/**
 * Step 2 of 3 on /ayurveda: clinic name, designation, turnover, ad spend, branches, website, location.
 * Body: { leadId, contact: { name, email, phone }, answers: Qualification }.
 * Saved on the step-1 lead in Neon, TeleCRM and the sheet.
 */

export async function POST(req: NextRequest) {
  const body = await req.json().catch(() => null);
  if (!body || typeof body !== "object") return NextResponse.json({ error: "Invalid request body." }, { status: 400 });

  const contact = validateContact(body.contact);
  if (!contact.ok) return NextResponse.json({ error: "Please go back and check your contact details." }, { status: 400 });
  const answers = validateQualification(body.answers);
  if (!answers.ok) {
    return NextResponse.json({ error: Object.values(answers.errors)[0], fields: answers.errors }, { status: 400 });
  }
  const c = contact.value;
  const q = answers.value;

  const lead = await findLead(body.leadId, c.phone);
  if (lead) {
    try {
      await prisma.ayurvedaLead.update({
        where: { id: lead.id },
        // A lead that already booked stays "booked" if they somehow resend step 2.
        data: { ...q, stage: lead.stage === "booked" ? "booked" : "qualified", qualifiedAt: new Date() },
      });
    } catch (err) {
      console.error("[ayurveda qualify DB] Error:", err instanceof Error ? err.message : err);
    }
  }

  const sheetFields = sheetQualification(q);
  if (lead?.stage === "booked") delete sheetFields.Stage;

  after(() =>
    settleAll("qualify", [
      ["TeleCRM", postToTeleCRM(crmUpdate(c, "Ayurveda form step 2 of 3: clinic details", answerRows(q)))],
      [
        "Google Sheets",
        updateAyurvedaLeadInSheet({ leadId: isLeadId(body.leadId) ? body.leadId : null, ...c, fields: sheetFields }),
      ],
    ])
  );

  return NextResponse.json({ success: true });
}
