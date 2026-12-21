/**
 * The three-step form on /ayurveda: its answer options and validation.
 *
 * Shared by the browser (components/ayurveda/LeadModal) and the server
 * (app/api/ayurveda/*), so both accept exactly the same answers. Answers are
 * stored as the option label itself, so the dashboard, the sheet and TeleCRM
 * stay readable without a lookup table. Renaming an option here therefore does
 * not rename answers already saved.
 */

/** Designation, and whether they own the clinic. */
export const DESIGNATIONS = [
  "Owner / Founder",
  "Co-Owner / Partner",
  "Managing Director / CEO",
  "Doctor (Owner)",
  "Doctor (Not Owner)",
  "Hospital Administrator / Manager",
  "Marketing Head",
  "Others",
];

export const ANNUAL_TURNOVERS = [
  "Below ₹50 Lakhs",
  "₹50 Lakhs – ₹1 Cr",
  "₹1 – 3 Cr",
  "₹3 – 5 Cr",
  "₹5 – 10 Cr",
  "₹10 – 25 Cr",
  "Above ₹25 Cr",
  "Prefer Not to Disclose",
];

export const MONTHLY_AD_SPENDS = [
  "Not Running Ads Yet",
  "Below ₹50,000",
  "₹50,000 – ₹1 Lakh",
  "₹1 – 2 Lakhs",
  "₹2 – 5 Lakhs",
  "₹5 – 10 Lakhs",
  "Above ₹10 Lakhs",
];

export const BRANCH_COUNTS = ["1", "2 – 3", "4 – 5", "6 – 10", "More than 10"];

// ── Step 1 ───────────────────────────────────────────────────────────────────

export interface Contact {
  name: string;
  /** "91XXXXXXXXXX" once validated. */
  phone: string;
  email: string;
}

export type ContactField = keyof Contact;

export const isEmail = (v: string) => /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(v.trim());

/** Indian mobile → "91XXXXXXXXXX", or null if it isn't one. */
export function indianMobile(raw: string) {
  let d = raw.replace(/\D/g, "");
  if (d.length === 12 && d.startsWith("91")) d = d.slice(2);
  if (d.length === 11 && d.startsWith("0")) d = d.slice(1);
  return /^[6-9]\d{9}$/.test(d) ? `91${d}` : null;
}

export const CONTACT_ERRORS: Record<ContactField, string> = {
  name: "Please enter your name.",
  email: "Enter a valid email address.",
  phone: "Enter a valid 10-digit phone number.",
};

const text = (v: unknown, max = 200) => (typeof v === "string" ? v.trim().slice(0, max) : "");

type Result<T, F extends string> = { ok: true; value: T } | { ok: false; errors: Partial<Record<F, string>> };

export function validateContact(raw: unknown): Result<Contact, ContactField> {
  const r = (raw ?? {}) as Record<string, unknown>;
  const name = text(r.name);
  const email = text(r.email);
  const phone = indianMobile(text(r.phone, 30));
  const errors: Partial<Record<ContactField, string>> = {};
  if (name.length < 2) errors.name = CONTACT_ERRORS.name;
  if (!isEmail(email)) errors.email = CONTACT_ERRORS.email;
  if (!phone) errors.phone = CONTACT_ERRORS.phone;
  if (Object.keys(errors).length || !phone) return { ok: false, errors };
  return { ok: true, value: { name, email, phone } };
}

// ── Step 2 ───────────────────────────────────────────────────────────────────

/** Named like the AyurvedaLead columns, so a validated value can be saved as it is. */
export interface Qualification {
  clinic: string;
  designation: string;
  annualTurnover: string;
  monthlyAdSpend: string;
  branches: string;
  /** Optional: "" when they have none. */
  website: string;
  clinicLocation: string;
}

export type QualificationField = keyof Qualification;

/** The form's own state. */
export type QualificationDraft = Qualification;

export const EMPTY_QUALIFICATION: QualificationDraft = {
  clinic: "",
  designation: "",
  annualTurnover: "",
  monthlyAdSpend: "",
  branches: "",
  website: "",
  clinicLocation: "",
};

/** "clinic.com", "www.clinic.com/x" or "https://…" → a URL with a scheme; null if it isn't one. */
export function normalizeWebsite(raw: string): string | null {
  const v = raw.trim();
  if (!v) return "";
  const withScheme = /^https?:\/\//i.test(v) ? v : `https://${v}`;
  try {
    const u = new URL(withScheme);
    if (!/^[a-z0-9-]+(\.[a-z0-9-]+)*\.[a-z]{2,}$/i.test(u.hostname)) return null;
    return withScheme;
  } catch {
    return null;
  }
}

export function validateQualification(raw: unknown): Result<Qualification, QualificationField> {
  const r = (raw ?? {}) as Record<string, unknown>;
  const errors: Partial<Record<QualificationField, string>> = {};

  const one = (key: QualificationField, options: string[], err: string) => {
    const v = text(r[key]);
    if (!options.includes(v)) errors[key] = err;
    return v;
  };

  const clinic = text(r.clinic);
  if (clinic.length < 2) errors.clinic = "Please enter your hospital or clinic name.";
  const designation = one("designation", DESIGNATIONS, "Please choose your designation.");
  const annualTurnover = one("annualTurnover", ANNUAL_TURNOVERS, "Please choose your annual turnover.");
  const monthlyAdSpend = one("monthlyAdSpend", MONTHLY_AD_SPENDS, "Please choose your monthly ad spend.");
  const branches = one("branches", BRANCH_COUNTS, "Please choose the number of branches.");
  const website = normalizeWebsite(text(r.website, 300));
  if (website === null) errors.website = "Enter a valid website, e.g. yourclinic.com (or leave it blank).";
  const clinicLocation = text(r.clinicLocation);
  if (clinicLocation.length < 2) errors.clinicLocation = "Please enter your city or area.";

  if (Object.keys(errors).length || website === null) return { ok: false, errors };
  return {
    ok: true,
    value: { clinic, designation, annualTurnover, monthlyAdSpend, branches, website, clinicLocation },
  };
}

/**
 * Anything shaped like the step-2 answers: a validated value or a saved
 * AyurvedaLead row. Rows saved before the current questions also carry the
 * old answers (occupation, the paid-ads branch, objectives, revenue).
 */
export type Answers = { [K in QualificationField]?: string | null } & {
  occupation?: string | null;
  ranAdsBefore?: boolean | null;
  launchTimeline?: string | null;
  adPlatforms?: string[];
  adBudget?: string | null;
  adChallenges?: string[];
  scaleWillingness?: string | null;
  growthObjectives?: string[];
  monthlyRevenue?: string | null;
};

/**
 * The step-2 answers as [question, answer] pairs. Used by the TeleCRM notes,
 * the calendar invite and the dashboard. Older leads' answers to the previous
 * questions are listed after the current ones, so nothing saved is hidden.
 */
export function answerRows(a: Answers): [string, string][] {
  const ran = a.ranAdsBefore;
  const list = (v?: string[]) => (v?.length ? v.join(", ") : "");
  const rows: [string, string | null | undefined][] = [
    ["Clinic / Hospital", a.clinic],
    ["Designation", a.designation],
    ["Annual turnover", a.annualTurnover],
    ["Monthly ad spend", a.monthlyAdSpend],
    ["Number of branches", a.branches],
    ["Website", a.website],
    ["Location", a.clinicLocation],
    // previous version of the form
    ["Occupation", a.occupation],
    ["Run paid ads before", ran == null ? "" : ran ? "Yes" : "No"],
    ["Planning to launch ads", ran === false ? a.launchTimeline : ""],
    [ran === false ? "Platforms to focus on" : "Platforms used", list(a.adPlatforms)],
    [ran === false ? "Preferred monthly ad budget" : "Current monthly ad budget", a.adBudget],
    ["Ad challenges", ran ? list(a.adChallenges) : ""],
    ["Willing to scale to ₹5L+/month", a.scaleWillingness],
    ["Growth objectives", list(a.growthObjectives)],
    ["Monthly revenue", a.monthlyRevenue],
  ];
  return rows.filter((r): r is [string, string] => !!r[1]);
}
