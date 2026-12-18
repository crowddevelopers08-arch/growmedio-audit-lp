/**
 * The three-step form on /ayurveda: its answer options and validation.
 *
 * Shared by the browser (components/ayurveda/LeadModal) and the server
 * (app/api/ayurveda/*), so both accept exactly the same answers. Answers are
 * stored as the option label itself, so the dashboard, the sheet and TeleCRM
 * stay readable without a lookup table. Renaming an option here therefore does
 * not rename answers already saved.
 */

export const OCCUPATIONS = [
  "Hospital Owner",
  "Clinic Owner",
  "Founder",
  "Ayurveda Doctor",
  "Hospital Administrator",
  "Marketing Head",
  "Others",
];

export const AD_BUDGETS = ["₹1–2L", "₹2–3L", "₹3–5L", "₹5–10L", "Above ₹10L"];

/** Ran ads before → which platforms. */
export const PLATFORMS_USED = ["Meta", "Google", "YouTube", "LinkedIn", "Others"];
/** Hasn't run ads → which platforms to focus on. */
export const PLATFORMS_PLANNED = ["Meta", "Google", "YouTube", "LinkedIn", "Open to Expert Recommendations"];

export const AD_CHALLENGES = [
  "Poor Lead Quality",
  "High CPL",
  "Low Patient Conversion",
  "Low OP Consultations",
  "Low IP Admissions",
  "Difficulty Scaling",
  "Others",
];

export const SCALE_IF_RAN = [
  "Yes, Ready to Scale",
  "Yes, Based on Performance and ROI",
  "Already Spending ₹5L or Above",
  "Not at the Moment",
];
export const SCALE_IF_NEW = ["Yes, Ready to Scale", "Yes, Based on Performance and ROI", "Prefer a Fixed Budget"];

export const LAUNCH_TIMELINES = ["Immediately", "Within 15 Days", "Within 30 Days", "Within 3 Months", "Just Exploring"];

export const GROWTH_OBJECTIVES = [
  "Increase OP Consultations",
  "Increase IP Admissions",
  "Increase Therapy Bookings",
  "Increase Patient Enquiries",
  "Promote Specialised Treatments",
  "Expand to Multiple Locations",
];

export const MONTHLY_REVENUES = ["Below ₹10L", "₹10–25L", "₹25–50L", "₹50L–1Cr", "Above ₹1Cr", "Prefer Not to Disclose"];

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
  clinicLocation: string;
  occupation: string;
  ranAdsBefore: boolean;
  adPlatforms: string[];
  adBudget: string;
  /** Only when they have run ads. */
  adChallenges: string[];
  /** Only when they haven't. */
  launchTimeline: string | null;
  scaleWillingness: string;
  growthObjectives: string[];
  monthlyRevenue: string;
}

export type QualificationField = keyof Qualification;

/** The form's own state: the ads answer is still unset until they pick one. */
export type QualificationDraft = Omit<Qualification, "ranAdsBefore" | "launchTimeline"> & {
  ranAdsBefore: boolean | null;
  launchTimeline: string;
};

export const EMPTY_QUALIFICATION: QualificationDraft = {
  clinic: "",
  clinicLocation: "",
  occupation: "",
  ranAdsBefore: null,
  adPlatforms: [],
  adBudget: "",
  adChallenges: [],
  launchTimeline: "",
  scaleWillingness: "",
  growthObjectives: [],
  monthlyRevenue: "",
};

/** The options each question offers, which depend on the "run paid ads before?" answer. */
export function optionsFor(ranAdsBefore: boolean) {
  return {
    platforms: ranAdsBefore ? PLATFORMS_USED : PLATFORMS_PLANNED,
    scale: ranAdsBefore ? SCALE_IF_RAN : SCALE_IF_NEW,
  };
}

export function validateQualification(raw: unknown): Result<Qualification, QualificationField> {
  const r = (raw ?? {}) as Record<string, unknown>;
  const errors: Partial<Record<QualificationField, string>> = {};

  const one = (key: QualificationField, options: string[], err: string) => {
    const v = text(r[key]);
    if (!options.includes(v)) errors[key] = err;
    return v;
  };
  const many = (key: QualificationField, options: string[], err: string) => {
    const list = Array.isArray(r[key]) ? (r[key] as unknown[]).map((v) => text(v)) : [];
    const picked = options.filter((o) => list.includes(o)); // option order, no duplicates
    if (!picked.length || picked.length !== new Set(list).size) errors[key] = err;
    return picked;
  };

  const clinic = text(r.clinic);
  const clinicLocation = text(r.clinicLocation);
  if (clinic.length < 2) errors.clinic = "Please enter your hospital or clinic name.";
  if (clinicLocation.length < 2) errors.clinicLocation = "Please enter your city or area.";
  const occupation = one("occupation", OCCUPATIONS, "Please choose your role.");

  const ranAdsBefore = typeof r.ranAdsBefore === "boolean" ? r.ranAdsBefore : null;
  if (ranAdsBefore === null) errors.ranAdsBefore = "Please choose Yes or No.";

  let adPlatforms: string[] = [];
  let adBudget = "";
  let adChallenges: string[] = [];
  let launchTimeline: string | null = null;
  let scaleWillingness = "";
  if (ranAdsBefore !== null) {
    const opts = optionsFor(ranAdsBefore);
    adPlatforms = many("adPlatforms", opts.platforms, "Choose at least one platform.");
    adBudget = one("adBudget", AD_BUDGETS, "Please choose a budget.");
    scaleWillingness = one("scaleWillingness", opts.scale, "Please choose an option.");
    if (ranAdsBefore) adChallenges = many("adChallenges", AD_CHALLENGES, "Choose at least one challenge.");
    else launchTimeline = one("launchTimeline", LAUNCH_TIMELINES, "Please choose when you plan to start.");
  }

  const growthObjectives = many("growthObjectives", GROWTH_OBJECTIVES, "Choose at least one objective.");
  const monthlyRevenue = one("monthlyRevenue", MONTHLY_REVENUES, "Please choose an option.");

  if (Object.keys(errors).length || ranAdsBefore === null) return { ok: false, errors };
  return {
    ok: true,
    value: {
      clinic,
      clinicLocation,
      occupation,
      ranAdsBefore,
      adPlatforms,
      adBudget,
      adChallenges,
      launchTimeline,
      scaleWillingness,
      growthObjectives,
      monthlyRevenue,
    },
  };
}

/** Anything shaped like the step-2 answers: a validated value or a saved AyurvedaLead row. */
export type Answers = {
  [K in QualificationField]?: K extends "adPlatforms" | "adChallenges" | "growthObjectives"
    ? string[]
    : K extends "ranAdsBefore"
      ? boolean | null
      : string | null;
};

/**
 * The step-2 answers as [question, answer] pairs, worded for the branch the
 * lead took. Used by the TeleCRM notes, the calendar invite and the dashboard.
 */
export function answerRows(a: Answers): [string, string][] {
  const ran = a.ranAdsBefore;
  const list = (v?: string[]) => (v?.length ? v.join(", ") : "");
  const rows: [string, string | null | undefined][] = [
    ["Clinic / Hospital", a.clinic],
    ["Location", a.clinicLocation],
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
