import "server-only";
import type { Contact, Qualification } from "@/lib/ayurveda/funnel";
import { formatSlot } from "@/lib/ayurveda/slots";
import { isLeadId } from "@/lib/leads";
import { prisma } from "@/lib/prisma";
import { createdOnStamp, type TeleCRMPayload } from "@/lib/telecrm";

/**
 * Server side of the three-step form on /ayurveda (app/api/ayurveda/lead,
 * qualify and book). Every step is sent to the same lead:
 *   - Neon: the AyurvedaLead row, by id, which must also match the phone;
 *   - TeleCRM: the autoupdatelead endpoint updates the lead with this phone;
 *   - Google Sheets: the row with this Lead ID (scripts/google-sheets.gs).
 */

export const FORM_NAME = "grow medico ayurveda lp leads";

/** Step 1: a new lead in TeleCRM. */
export function crmNewLead(c: Contact, pageUrl?: string): TeleCRMPayload {
  return {
    fields: {
      Id: "",
      name: c.name,
      email: c.email,
      phone: c.phone,
      message: "Free Ayurveda strategy session enquiry (step 1 of 3: contact details)",
      Country: "India",
      LeadID: "",
      CreatedOn: createdOnStamp(),
      "Lead Stage": "Stage 1 - Lead",
      "Lead Status": "new",
      "Lead Request Type": "ayurveda-free-session",
      PageName: FORM_NAME,
    },
    actions: [
      { type: "SYSTEM_NOTE", text: `Name: ${c.name}` },
      { type: "SYSTEM_NOTE", text: `Phone: +${c.phone}` },
      { type: "SYSTEM_NOTE", text: `Email: ${c.email}` },
      { type: "SYSTEM_NOTE", text: `Form: ${FORM_NAME}` },
      { type: "SYSTEM_NOTE", text: `Lead Source: ${pageUrl || FORM_NAME}` },
    ],
  };
}

/**
 * Steps 2 and 3: the same TeleCRM lead (matched by phone) gets the new details
 * as notes. Only the contact fields are re-sent, so CreatedOn, Lead Stage and
 * anything the sales team changed in TeleCRM are left as they are.
 */
export function crmUpdate(c: Contact, heading: string, rows: [string, string][]): TeleCRMPayload {
  return {
    fields: { name: c.name, email: c.email, phone: c.phone },
    actions: [
      { type: "SYSTEM_NOTE", text: heading },
      ...rows.map(([q, a]) => ({ type: "SYSTEM_NOTE", text: `${q}: ${a}` })),
    ],
  };
}

/** Sheet columns for step 2 (headers as in scripts/google-sheets.gs). */
export function sheetQualification(q: Qualification): Record<string, string> {
  return {
    Stage: "qualified",
    "Clinic / Hospital": q.clinic,
    Location: q.clinicLocation,
    Occupation: q.occupation,
    "Ran Ads Before": q.ranAdsBefore ? "Yes" : "No",
    "Ad Platforms": q.adPlatforms.join(", "),
    "Ad Budget": q.adBudget,
    "Ad Challenges": q.adChallenges.join(", "),
    "Launch Timeline": q.launchTimeline ?? "",
    "Scale to 5L+": q.scaleWillingness,
    "Growth Objectives": q.growthObjectives.join(", "),
    "Monthly Revenue": q.monthlyRevenue,
  };
}

export function sheetBooking(start: Date, meetLink: string | null): Record<string, string> {
  return { Stage: "booked", "Consultation (IST)": formatSlot(start), "Meet Link": meetLink ?? "" };
}

/**
 * The lead a step belongs to: the row with this id AND this phone, so a lead
 * id alone can't be used to change someone else's lead. Null when step 1
 * couldn't save (database down); the caller then carries on with the contact
 * details the browser sent, so TeleCRM, the sheet and the calendar still get it.
 */
export async function findLead(leadId: unknown, phone: string) {
  if (!isLeadId(leadId)) return null;
  try {
    return await prisma.ayurvedaLead.findFirst({ where: { id: leadId, phone } });
  } catch (err) {
    console.error("[ayurveda funnel DB] Lookup failed:", err instanceof Error ? err.message : err);
    return null;
  }
}

export type FunnelLead = NonNullable<Awaited<ReturnType<typeof findLead>>>;

/** Logs, and never throws, for the background jobs run after a step has answered. */
export async function settleAll(step: string, jobs: [string, Promise<unknown>][]) {
  const results = await Promise.allSettled(jobs.map(([, p]) => p));
  results.forEach((r, i) => {
    if (r.status === "rejected") {
      const err = r.reason;
      console.error(`[ayurveda ${step} ${jobs[i][0]}] Error:`, err instanceof Error ? err.message : err);
    }
  });
}
