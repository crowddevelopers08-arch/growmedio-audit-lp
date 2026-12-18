import "server-only";

/**
 * Google Sheets client (via the Apps Script web app in scripts/google-sheets.gs).
 *
 * A copy of every booking-form lead — name, number and whether they paid —
 * for the team, next to TeleCRM and the Neon dashboard. The booking form
 * (app/api/lead) adds the row as "Not Paid"; the Razorpay verify route and
 * webhook flip it to "Paid", matched by phone number.
 */

/** "7 Oct 2026, 3:13 pm" in India time. */
function istStamp() {
  return new Date().toLocaleString("en-IN", {
    timeZone: "Asia/Kolkata",
    day: "numeric",
    month: "short",
    year: "numeric",
    hour: "numeric",
    minute: "2-digit",
    hour12: true,
  });
}

async function postToSheet(body: Record<string, unknown>) {
  const endpoint = process.env.GOOGLE_SHEETS_WEBHOOK_URL;
  if (!endpoint) throw new Error("GOOGLE_SHEETS_WEBHOOK_URL is not set");

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 15000);

  try {
    // Apps Script answers with a 302 to googleusercontent.com; fetch follows it.
    const res = await fetch(endpoint, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ ...body, timestamp: istStamp() }),
      signal: controller.signal,
      cache: "no-store",
    });

    clearTimeout(timeout);

    const text = await res.text();
    // A deployment that isn't public ("Anyone") returns Google's sign-in page.
    if (text.trim().startsWith("<")) {
      throw new Error("Google Sheets returned HTML — check the web app's access is 'Anyone'");
    }

    const json = text ? JSON.parse(text) : {};
    if (!res.ok || json.error) throw new Error(json.error || `Google Sheets HTTP ${res.status}`);
    return json;
  } catch (err) {
    clearTimeout(timeout);
    throw err instanceof Error ? err : new Error(String(err));
  }
}

export function appendLeadToSheet(lead: { name: string; phone: string }) {
  return postToSheet({ action: "lead", name: lead.name, phone: lead.phone });
}

/**
 * Ayurveda funnel form: a new row in its own "Ayurveda Leads" tab. Step 1 on
 * /ayurveda (app/api/ayurveda/lead) sends only the contact details;
 * /ayurveda-copy (app/api/ayurveda-lead) also sends clinic and occupation.
 */
export function appendAyurvedaLeadToSheet(lead: {
  leadId?: string | null;
  name: string;
  phone: string;
  email: string;
  clinic?: string;
  occupation?: string;
  stage?: string;
  pageUrl?: string;
}) {
  return postToSheet({ action: "ayurveda_lead", ...lead, leadId: lead.leadId || "", pageUrl: lead.pageUrl || "" });
}

/**
 * Steps 2 and 3 on /ayurveda: fills in the lead's existing row, found by Lead
 * ID, or by phone if the row has no ID. `fields` is keyed by the tab's column
 * headers (see AYURVEDA_HEADERS in scripts/google-sheets.gs).
 */
export function updateAyurvedaLeadInSheet(lead: {
  leadId?: string | null;
  name: string;
  phone: string;
  email: string;
  fields: Record<string, string>;
}) {
  return postToSheet({ action: "ayurveda_update", ...lead, leadId: lead.leadId || "" });
}

/** Marks the lead with this number as Paid (adds a row if none matches). */
export function markPaidInSheet(payer: { name?: string; phone: string }) {
  return postToSheet({ action: "paid", name: payer.name || "", phone: payer.phone });
}
