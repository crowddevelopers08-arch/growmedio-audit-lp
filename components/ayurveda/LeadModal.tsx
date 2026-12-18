"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { useLanding } from "./LandingProvider";
import { Button } from "./ui/Button";
import { LeafIcon, TickIcon } from "./ui/Icons";
import { rememberAyurvedaLead } from "@/lib/ayurveda/handover";
import {
  AD_BUDGETS,
  AD_CHALLENGES,
  EMPTY_QUALIFICATION,
  GROWTH_OBJECTIVES,
  LAUNCH_TIMELINES,
  MONTHLY_REVENUES,
  OCCUPATIONS,
  optionsFor,
  validateContact,
  validateQualification,
  type Contact,
  type ContactField,
  type QualificationDraft,
  type QualificationField,
} from "@/lib/ayurveda/funnel";
import { CONSULT_MINUTES, TIME_ZONE } from "@/lib/ayurveda/slots";
import { trackLead, trackSchedule } from "@/lib/pixel";

/**
 * The three-step form on /ayurveda:
 *   1. name, email, phone      → app/api/ayurveda/lead    (the lead is captured here)
 *   2. clinic + ads questions  → app/api/ayurveda/qualify (same lead)
 *   3. consultation slot       → app/api/ayurveda/book    (Google Calendar + Meet, then /ayurveda/thank-you)
 * Closing the modal keeps the progress: opening it again resumes at the same step.
 */

type Step = 1 | 2 | 3;
type Days = { date: string; slots: string[] }[];
type SlotState = { status: "idle" | "loading" | "ready" | "error"; days: Days; error: string };

const CONTACT_FIELDS: {
  id: ContactField;
  label: string;
  type: string;
  autoComplete: string;
  placeholder: string;
  inputMode?: "tel" | "email";
}[] = [
  { id: "name", label: "Name", type: "text", autoComplete: "name", placeholder: "Dr. Your name" },
  { id: "email", label: "Email ID", type: "email", autoComplete: "email", placeholder: "you@clinic.com", inputMode: "email" },
  { id: "phone", label: "Phone number", type: "tel", autoComplete: "tel-national", placeholder: "98765 43210", inputMode: "tel" },
];

/** Step-2 fields in the order they appear, for moving focus to the first missing answer. */
const ANSWER_ORDER: QualificationField[] = [
  "clinic",
  "clinicLocation",
  "occupation",
  "ranAdsBefore",
  "launchTimeline",
  "adPlatforms",
  "adBudget",
  "adChallenges",
  "scaleWillingness",
  "growthObjectives",
  "monthlyRevenue",
];

const STEPS: Record<Step, { title: string; sub: string }> = {
  1: { title: "Reserve My Free Session", sub: "Fill out the short form. Join your one-on-one session." },
  2: { title: "Tell us about your clinic", sub: "A few quick questions, so we can prepare for your session." },
  3: { title: "Book your consultation", sub: "When would you like to have a consultation call with us?" },
};

const ERR = "mt-1.5 text-[14.5px] font-medium text-[#FF6B6B]";

const inputCls = (bad: boolean, radius = "rounded-xl") =>
  `w-full border border-solid bg-ay-bg px-4 py-[11px] text-[16px] font-medium leading-[1.2] text-ay-fg transition-[border-color,box-shadow] duration-200 placeholder:text-ay-muted focus:shadow-[0_0_0_3px_rgba(22,212,146,.14)] focus:outline-none ${radius} ${
    bad ? "border-[#FF6B6B] shadow-[0_0_0_3px_rgba(255,107,107,.15)] focus:border-[#FF6B6B]" : "border-ay-line-2 focus:border-ay-brand"
  }`;

const dayParts = (date: string) => {
  const d = new Date(`${date}T12:00:00+05:30`);
  const part = (o: Intl.DateTimeFormatOptions) => d.toLocaleDateString("en-IN", { timeZone: TIME_ZONE, ...o });
  return { weekday: part({ weekday: "short" }), day: part({ day: "numeric" }), month: part({ month: "short" }) };
};

const timeLabel = (iso: string) =>
  new Date(iso).toLocaleTimeString("en-IN", { timeZone: TIME_ZONE, hour: "numeric", minute: "2-digit", hour12: true });

const firstNameOf = (name: string) => name.replace(/^dr\.?\s+/i, "").split(/\s+/)[0];

/** POST JSON; throws the server's error message (or a network one). */
async function post<T>(url: string, body: unknown): Promise<T & { retry?: boolean }> {
  let res: Response;
  try {
    res = await fetch(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  } catch {
    throw new Error("Network error. Please try again.");
  }
  const json = await res.json().catch(() => ({}));
  if (!res.ok) throw Object.assign(new Error(json.error || "Something went wrong. Please try again."), { retry: !!json.retry });
  return json;
}

export function LeadModal() {
  const { modalOpen, closeModal } = useLanding();
  const router = useRouter();
  const modalRef = useRef<HTMLDivElement>(null);
  const nameRef = useRef<HTMLInputElement>(null);
  const titleRef = useRef<HTMLHeadingElement>(null);
  const lastFocus = useRef<Element | null>(null);

  const [step, setStep] = useState<Step>(1);
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState("");

  // step 1
  const [contact, setContact] = useState<Record<ContactField, string>>({ name: "", email: "", phone: "" });
  const [contactErr, setContactErr] = useState<Partial<Record<ContactField, string>>>({});
  /** Set once step 1 is saved; steps 2 and 3 are sent against it. */
  const [lead, setLead] = useState<{ leadId: string | null; eventId: string; contact: Contact } | null>(null);

  // step 2
  const [answers, setAnswers] = useState<QualificationDraft>(EMPTY_QUALIFICATION);
  const [answerErr, setAnswerErr] = useState<Partial<Record<QualificationField, string>>>({});

  // step 3
  const [slots, setSlots] = useState<SlotState>({ status: "idle", days: [], error: "" });
  const [day, setDay] = useState("");
  const [slot, setSlot] = useState("");

  // open / close side effects: lock scroll, move focus, restore focus
  useEffect(() => {
    if (!modalOpen) return;
    lastFocus.current = document.activeElement;
    document.body.style.overflow = "hidden";
    const t = setTimeout(() => (step === 1 ? nameRef.current : titleRef.current)?.focus(), 380);
    return () => {
      clearTimeout(t);
      document.body.style.overflow = "";
      (lastFocus.current as HTMLElement | null)?.focus?.();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- only on open/close, not on every step change
  }, [modalOpen]);

  // Escape closes; Tab is trapped inside the dialog
  useEffect(() => {
    if (!modalOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") closeModal();
      if (e.key === "Tab") {
        const f = Array.from(modalRef.current!.querySelectorAll<HTMLElement>("a[href], button, input, select, textarea")).filter(
          (x) => x.offsetParent !== null && !(x as HTMLButtonElement).disabled
        );
        if (!f.length) return;
        const first = f[0], last = f[f.length - 1];
        if (e.shiftKey && document.activeElement === first) {
          e.preventDefault();
          last.focus();
        } else if (!e.shiftKey && document.activeElement === last) {
          e.preventDefault();
          first.focus();
        }
      }
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [modalOpen, closeModal]);

  const goTo = (next: Step) => {
    setStep(next);
    setSubmitError("");
    // new step: back to the top of the dialog, and announce its heading
    requestAnimationFrame(() => {
      modalRef.current?.scrollTo({ top: 0 });
      titleRef.current?.focus();
    });
  };

  const loadSlots = useCallback(async () => {
    setSlots((s) => ({ ...s, status: "loading", error: "" }));
    try {
      const res = await fetch("/api/ayurveda/slots", { cache: "no-store" });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.error || "Couldn't load available times.");
      const days: Days = json.days ?? [];
      setSlots({ status: "ready", days, error: "" });
      setDay((d) => (days.some((x) => x.date === d) ? d : days[0]?.date ?? ""));
      setSlot((s) => (days.some((x) => x.slots.includes(s)) ? s : ""));
    } catch (err) {
      setSlots({ status: "error", days: [], error: err instanceof Error && err.message !== "Failed to fetch" ? err.message : "Network error." });
    }
  }, []);

  // ── step 1 ──
  const submitContact = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submitting) return;
    const v = validateContact(contact);
    if (!v.ok) {
      setContactErr(v.errors);
      const firstBad = CONTACT_FIELDS.find((f) => v.errors[f.id]);
      if (firstBad) document.getElementById(`f-${firstBad.id}`)?.focus();
      return;
    }
    // Back on step 1 with the same details (modal reopened): don't create the lead twice.
    if (lead && lead.contact.phone === v.value.phone && lead.contact.email === v.value.email && lead.contact.name === v.value.name) {
      goTo(2);
      return;
    }
    setSubmitting(true);
    setSubmitError("");
    // shared by the browser pixel and the server's Conversions API event, so Meta counts one lead
    const eventId = `ay_lead_${typeof crypto.randomUUID === "function" ? crypto.randomUUID() : Date.now().toString(36) + Math.random().toString(36).slice(2)}`;
    try {
      const res = await post<{ leadId: string | null }>("/api/ayurveda/lead", {
        ...v.value,
        pageUrl: window.location.href,
        eventId,
      });
      trackLead(eventId);
      rememberAyurvedaLead({ firstName: firstNameOf(v.value.name), eventId });
      setLead({ leadId: res.leadId, eventId, contact: v.value });
      goTo(2);
    } catch (err) {
      setSubmitError(err instanceof Error ? err.message : "Something went wrong. Please try again.");
    } finally {
      setSubmitting(false);
    }
  };

  // ── step 2 ──
  const setAnswer = <K extends keyof QualificationDraft>(key: K, value: QualificationDraft[K]) => {
    setAnswers((a) => {
      const next = { ...a, [key]: value };
      // The YES and NO branches offer different options, so a switch clears their answers.
      if (key === "ranAdsBefore" && a.ranAdsBefore !== value) {
        Object.assign(next, { adPlatforms: [], adChallenges: [], launchTimeline: "", scaleWillingness: "" });
      }
      return next;
    });
    setAnswerErr((e) => {
      if (!e[key]) return e;
      const rest = { ...e };
      delete rest[key];
      return rest;
    });
  };

  const submitAnswers = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submitting || !lead) return;
    const v = validateQualification(answers);
    if (!v.ok) {
      setAnswerErr(v.errors);
      const firstBad = ANSWER_ORDER.find((f) => v.errors[f]);
      const el = firstBad && document.getElementById(`q-${firstBad}`);
      if (el) {
        el.scrollIntoView({ block: "center", behavior: "smooth" });
        (el.matches("input") ? el : el.querySelector<HTMLElement>("input"))?.focus({ preventScroll: true });
      }
      return;
    }
    setSubmitting(true);
    setSubmitError("");
    try {
      await post("/api/ayurveda/qualify", { leadId: lead.leadId, contact: lead.contact, answers: v.value });
      goTo(3);
      if (slots.status !== "ready") loadSlots();
    } catch (err) {
      setSubmitError(err instanceof Error ? err.message : "Something went wrong. Please try again.");
    } finally {
      setSubmitting(false);
    }
  };

  // ── step 3 ──
  const submitBooking = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submitting || !lead) return;
    if (!slot) {
      setSubmitError("Please select a time slot.");
      return;
    }
    setSubmitting(true);
    setSubmitError("");
    try {
      const res = await post<{ start: string; meetLink: string | null }>("/api/ayurveda/book", {
        leadId: lead.leadId,
        contact: lead.contact,
        start: slot,
      });
      trackSchedule();
      rememberAyurvedaLead({
        firstName: firstNameOf(lead.contact.name),
        eventId: lead.eventId,
        consultation: { start: res.start, meetLink: res.meetLink },
      });
      // the button stays in its "Confirming…" state until the thank-you page loads
      router.push("/ayurveda/thank-you");
    } catch (err) {
      setSubmitError(err instanceof Error ? err.message : "Something went wrong. Please try again.");
      setSubmitting(false);
      // slot taken or no longer offered: refresh the list
      if ((err as { retry?: boolean }).retry) {
        setSlot("");
        loadSlots();
      }
    }
  };

  /** No online booking (calendar down): the lead is already captured, so the team calls them. */
  const skipBooking = () => {
    setSubmitting(true);
    router.push("/ayurveda/thank-you");
  };

  const ranAds = answers.ranAdsBefore;
  const branch = ranAds === null ? null : optionsFor(ranAds);
  const dayObj = slots.days.find((d) => d.date === day);

  return (
    <div
      ref={modalRef}
      aria-hidden={!modalOpen}
      onClick={(e) => {
        if (e.target === modalRef.current) closeModal();
      }}
      className={`fixed inset-0 z-[100] grid place-items-center overflow-y-auto bg-[rgba(0,0,0,.7)] p-[max(16px,env(safe-area-inset-top,0px))_max(16px,env(safe-area-inset-right,0px))_max(16px,env(safe-area-inset-bottom,0px))_max(16px,env(safe-area-inset-left,0px))] backdrop-blur-[8px] [transition:opacity_.35s_ease,visibility_.35s] ${
        modalOpen ? "visible opacity-100" : "invisible opacity-0"
      }`}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="m-title"
        className={`relative my-auto grid w-full max-w-[900px] grid-cols-[minmax(0,.85fr)_minmax(0,1.15fr)] overflow-hidden rounded-3xl border border-ay-brand/40 bg-ay-panel shadow-[0_30px_80px_-30px_rgba(0,0,0,.45)] [transition:transform_.45s_cubic-bezier(.2,.8,.2,1)] max-[760px]:grid-cols-[minmax(0,1fr)] ${
          modalOpen ? "[transform:none]" : "[transform:translateY(24px)_scale(.97)]"
        }`}
      >
        <button
          type="button"
          aria-label="Close form"
          onClick={closeModal}
          className="absolute right-[14px] top-[14px] z-[2] grid h-9 w-9 cursor-pointer place-items-center rounded-full border border-ay-line-2 bg-ay-panel-2 text-[20px] leading-none text-ay-fg hover:border-ay-brand"
        >
          &times;
        </button>

        <aside className="relative flex flex-col gap-[18px] overflow-hidden border-r border-ay-line px-[34px] py-8 bg-ay-bg max-[760px]:hidden">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/gm-logo-dark.png" alt="Grow Medico" className="block h-[46px] w-auto self-start" />
          <h2 className="text-balance text-[28px] font-semibold leading-[1.15] tracking-[-0.025em]">
            One-on-one strategy. Your clinic.
          </h2>
          <ul className="m-0 grid list-none gap-3 p-0 text-[15px] font-medium text-ay-fg">
            {[
              "We review your real numbers: Ad account, leads, bookings.",
              "We find the leaks: Where the money goes and why.",
              "We build your plan live: Clear steps to fix and scale your revenue.",
            ].map((t) => (
              <li key={t} className="relative pl-[26px]">
                <LeafIcon className="absolute left-0 top-[.45em] h-[14px] w-[14px] fill-ay-muted" />
                {t}
              </li>
            ))}
          </ul>
          <div className="mt-auto border-t border-ay-line pt-[18px] text-[15px] font-medium text-ay-muted">
            <b className="block text-[30px] tracking-[-.03em] text-ay-brand">30 &rarr; 600+</b>
            consultations per month within 8 months at Ayush Ortho
          </div>
        </aside>

        <div className="px-[38px] pb-7 pt-8 max-[760px]:px-[22px] max-[760px]:pb-[22px] max-[760px]:pt-12">
          <Progress step={step} />
          <h3
            id="m-title"
            ref={titleRef}
            tabIndex={-1}
            className="mt-4 text-balance text-[24px] font-semibold tracking-[-0.025em] focus:outline-none"
          >
            {STEPS[step].title}
          </h3>
          <p className="mt-1.5 text-[15px] font-medium text-ay-muted">{STEPS[step].sub}</p>

          {step === 1 && (
            <form noValidate onSubmit={submitContact}>
              <div className="mt-5 grid gap-3">
                {CONTACT_FIELDS.map((f) => {
                  const err = contactErr[f.id];
                  const input = (
                    <input
                      ref={f.id === "name" ? nameRef : undefined}
                      id={`f-${f.id}`}
                      name={f.id}
                      type={f.type}
                      autoComplete={f.autoComplete}
                      inputMode={f.inputMode}
                      placeholder={f.placeholder}
                      value={contact[f.id]}
                      aria-invalid={!!err}
                      onChange={(e) => {
                        const v = e.target.value;
                        setContact((s) => ({ ...s, [f.id]: v }));
                        if (err) setContactErr((x) => ({ ...x, [f.id]: undefined }));
                      }}
                      className={inputCls(!!err, f.id === "phone" ? "rounded-r-xl rounded-l-none" : "rounded-xl")}
                    />
                  );
                  return (
                    <div key={f.id}>
                      <Label htmlFor={`f-${f.id}`}>{f.label}</Label>
                      {f.id === "phone" ? (
                        <div className="grid grid-cols-[auto_minmax(0,1fr)]">
                          <span className="grid place-items-center rounded-l-xl border border-r-0 border-ay-line-2 bg-ay-panel-2 px-[14px] font-semibold text-ay-muted">
                            +91
                          </span>
                          {input}
                        </div>
                      ) : (
                        input
                      )}
                      {err && <div className={ERR}>{err}</div>}
                    </div>
                  );
                })}
              </div>
              <SubmitError message={submitError} />
              <Button type="submit" size="block" arrow={!submitting} disabled={submitting} className={`mt-[18px] py-4! ${submitting ? "cursor-wait opacity-70" : ""}`}>
                {submitting ? "Saving…" : "Continue"}
              </Button>
              <p className="mt-3 text-center text-[14px] font-medium text-ay-muted">Yes. No fee, no hidden charges.</p>
            </form>
          )}

          {step === 2 && (
            <form noValidate onSubmit={submitAnswers}>
              <div className="mt-5 grid gap-5">
                <div className="grid gap-3">
                  <div>
                    <Label htmlFor="q-clinic">Hospital / Clinic name</Label>
                    <input
                      id="q-clinic"
                      name="clinic"
                      autoComplete="organization"
                      placeholder="Your hospital or clinic"
                      value={answers.clinic}
                      aria-invalid={!!answerErr.clinic}
                      onChange={(e) => setAnswer("clinic", e.target.value)}
                      className={inputCls(!!answerErr.clinic)}
                    />
                    {answerErr.clinic && <div className={ERR}>{answerErr.clinic}</div>}
                  </div>
                  <div>
                    <Label htmlFor="q-clinicLocation">Hospital / Clinic location</Label>
                    <input
                      id="q-clinicLocation"
                      name="clinicLocation"
                      autoComplete="address-level2"
                      placeholder="City, area"
                      value={answers.clinicLocation}
                      aria-invalid={!!answerErr.clinicLocation}
                      onChange={(e) => setAnswer("clinicLocation", e.target.value)}
                      className={inputCls(!!answerErr.clinicLocation)}
                    />
                    {answerErr.clinicLocation && <div className={ERR}>{answerErr.clinicLocation}</div>}
                  </div>
                </div>

                <Choices
                  id="occupation"
                  legend="Occupation"
                  options={OCCUPATIONS}
                  value={answers.occupation}
                  onChange={(v) => setAnswer("occupation", v)}
                  error={answerErr.occupation}
                />
                <Choices
                  id="ranAdsBefore"
                  legend="Have you run paid ads before?"
                  options={["Yes", "No"]}
                  value={ranAds === null ? "" : ranAds ? "Yes" : "No"}
                  onChange={(v) => setAnswer("ranAdsBefore", v === "Yes")}
                  error={answerErr.ranAdsBefore}
                />

                {branch && ranAds !== null && (
                  <div className="grid gap-5 rounded-2xl border border-ay-line bg-ay-panel-2 p-4 max-[560px]:p-3.5">
                    {!ranAds && (
                      <Choices
                        id="launchTimeline"
                        legend="When are you planning to launch paid ads?"
                        options={LAUNCH_TIMELINES}
                        value={answers.launchTimeline}
                        onChange={(v) => setAnswer("launchTimeline", v)}
                        error={answerErr.launchTimeline}
                      />
                    )}
                    <Choices
                      id="adPlatforms"
                      multi
                      legend={ranAds ? "Which platforms have you run ads on?" : "Which platforms would you like to focus on?"}
                      options={branch.platforms}
                      value={answers.adPlatforms}
                      onChange={(v) => setAnswer("adPlatforms", v)}
                      error={answerErr.adPlatforms}
                    />
                    <Choices
                      id="adBudget"
                      legend={ranAds ? "What is your current monthly advertising budget?" : "Choose your preferred monthly advertising budget."}
                      options={AD_BUDGETS}
                      value={answers.adBudget}
                      onChange={(v) => setAnswer("adBudget", v)}
                      error={answerErr.adBudget}
                    />
                    {ranAds && (
                      <Choices
                        id="adChallenges"
                        multi
                        legend="What challenges are you facing with your current advertising campaigns?"
                        options={AD_CHALLENGES}
                        value={answers.adChallenges}
                        onChange={(v) => setAnswer("adChallenges", v)}
                        error={answerErr.adChallenges}
                      />
                    )}
                    <Choices
                      id="scaleWillingness"
                      legend="Are you willing to scale your monthly advertising budget to ₹5 Lakhs or above?"
                      options={branch.scale}
                      value={answers.scaleWillingness}
                      onChange={(v) => setAnswer("scaleWillingness", v)}
                      error={answerErr.scaleWillingness}
                    />
                  </div>
                )}

                <Choices
                  id="growthObjectives"
                  multi
                  legend="What is your primary business growth objective?"
                  options={GROWTH_OBJECTIVES}
                  value={answers.growthObjectives}
                  onChange={(v) => setAnswer("growthObjectives", v)}
                  error={answerErr.growthObjectives}
                />
                <Choices
                  id="monthlyRevenue"
                  legend="What is your current average monthly business revenue?"
                  options={MONTHLY_REVENUES}
                  value={answers.monthlyRevenue}
                  onChange={(v) => setAnswer("monthlyRevenue", v)}
                  error={answerErr.monthlyRevenue}
                />
              </div>
              <SubmitError message={submitError} />
              <Button type="submit" size="block" arrow={!submitting} disabled={submitting} className={`mt-[22px] py-4! ${submitting ? "cursor-wait opacity-70" : ""}`}>
                {submitting ? "Saving…" : "Proceed to Consultation Booking"}
              </Button>
            </form>
          )}

          {step === 3 && (
            <form noValidate onSubmit={submitBooking}>
              <p className="mt-3 text-[14px] font-medium text-ay-muted">
                {CONSULT_MINUTES}-minute Google Meet call · times shown in IST (India)
              </p>

              {(slots.status === "idle" || slots.status === "loading") && (
                <p role="status" className="mt-6 rounded-2xl border border-ay-line px-4 py-10 text-center text-[15px] font-medium text-ay-muted">
                  Loading available times…
                </p>
              )}

              {slots.status === "error" && (
                <div role="alert" className="mt-6 rounded-2xl border border-ay-line px-4 py-6 text-center">
                  <p className="text-[15px] font-medium text-[#FF6B6B]">{slots.error}</p>
                  <div className="mt-4 flex flex-wrap justify-center gap-2">
                    <Button variant="ghost" onClick={loadSlots}>
                      Try again
                    </Button>
                    <Button variant="ghost" onClick={skipBooking} disabled={submitting}>
                      Have the team call me instead
                    </Button>
                  </div>
                </div>
              )}

              {slots.status === "ready" && slots.days.length === 0 && (
                <div className="mt-6 rounded-2xl border border-ay-line px-4 py-6 text-center">
                  <p className="text-[15px] font-medium text-ay-muted">
                    All slots for the next 14 days are taken. Our team will call you to find a time.
                  </p>
                  <Button className="mt-4" onClick={skipBooking} disabled={submitting} arrow>
                    Finish
                  </Button>
                </div>
              )}

              {slots.status === "ready" && slots.days.length > 0 && (
                <>
                  <fieldset className="m-0 mt-5 min-w-0 border-0 p-0">
                    <legend className="mb-2 block text-[14px] font-bold uppercase tracking-[.1em] text-ay-muted">
                      Select your preferred date
                    </legend>
                    <div className="-mx-1 flex gap-2 overflow-x-auto px-1 pb-2 [scrollbar-width:thin]">
                      {slots.days.map((d) => {
                        const p = dayParts(d.date);
                        return (
                          <label key={d.date} className="shrink-0 cursor-pointer">
                            <input
                              type="radio"
                              name="day"
                              value={d.date}
                              checked={day === d.date}
                              onChange={() => {
                                setDay(d.date);
                                setSlot("");
                              }}
                              className="peer sr-only"
                            />
                            <span className="flex w-[70px] flex-col items-center rounded-xl border border-ay-line-2 px-2 py-2.5 text-ay-fg transition-colors hover:border-ay-brand peer-checked:border-ay-brand peer-checked:bg-ay-brand peer-checked:text-ay-ink peer-focus-visible:ring-2 peer-focus-visible:ring-ay-brand/40">
                              <span className="text-[12.5px] font-semibold uppercase tracking-[.06em] opacity-80">{p.weekday}</span>
                              <span className="text-[22px] font-bold leading-[1.15]">{p.day}</span>
                              <span className="text-[12.5px] font-medium opacity-80">{p.month}</span>
                            </span>
                          </label>
                        );
                      })}
                    </div>
                  </fieldset>

                  {dayObj && (
                    <fieldset className="m-0 mt-4 min-w-0 border-0 p-0">
                      <legend className="mb-2 block text-[14px] font-bold uppercase tracking-[.1em] text-ay-muted">
                        Select your preferred time slot
                      </legend>
                      <div className="grid grid-cols-3 gap-2 max-[420px]:grid-cols-2">
                        {dayObj.slots.map((s) => (
                          <label key={s} className="cursor-pointer">
                            <input
                              type="radio"
                              name="slot"
                              value={s}
                              checked={slot === s}
                              onChange={() => {
                                setSlot(s);
                                setSubmitError("");
                              }}
                              className="peer sr-only"
                            />
                            <span className="block rounded-xl border border-ay-line-2 px-2 py-[11px] text-center text-[15px] font-semibold text-ay-fg transition-colors hover:border-ay-brand peer-checked:border-ay-brand peer-checked:bg-ay-brand peer-checked:text-ay-ink peer-focus-visible:ring-2 peer-focus-visible:ring-ay-brand/40">
                              {timeLabel(s)}
                            </span>
                          </label>
                        ))}
                      </div>
                    </fieldset>
                  )}

                  <SubmitError message={submitError} />
                  <Button
                    type="submit"
                    size="block"
                    arrow={!submitting}
                    disabled={submitting}
                    className={`mt-[18px] py-4! ${submitting ? "cursor-wait opacity-70" : ""}`}
                  >
                    {submitting ? "Confirming…" : "Confirm Consultation"}
                  </Button>
                </>
              )}

              <button
                type="button"
                onClick={() => goTo(2)}
                disabled={submitting}
                className="mx-auto mt-3 block cursor-pointer border-0 bg-transparent text-[14px] font-medium text-ay-muted underline-offset-4 hover:text-ay-fg hover:underline"
              >
                &larr; Back to your answers
              </button>
            </form>
          )}
        </div>
      </div>
    </div>
  );
}

function Progress({ step }: { step: Step }) {
  return (
    <div className="pr-10">
      <div className="text-[13px] font-bold uppercase tracking-[.12em] text-ay-brand">Step {step} of 3</div>
      <div className="mt-2 grid grid-cols-3 gap-1.5" aria-hidden="true">
        {[1, 2, 3].map((n) => (
          <span key={n} className={`h-1 rounded-full transition-colors duration-300 ${n <= step ? "bg-ay-brand" : "bg-ay-line-2"}`} />
        ))}
      </div>
    </div>
  );
}

function Label({ htmlFor, children }: { htmlFor: string; children: React.ReactNode }) {
  return (
    <label htmlFor={htmlFor} className="mb-[5px] block text-[14px] font-bold uppercase tracking-[.1em] text-ay-muted">
      {children}
    </label>
  );
}

function SubmitError({ message }: { message: string }) {
  if (!message) return null;
  return (
    <div role="alert" className="mt-4 text-center text-[15px] font-medium text-[#FF6B6B]">
      {message}
    </div>
  );
}

type ChoicesProps = { id: QualificationField; legend: string; options: string[]; error?: string } & (
  | { multi?: false; value: string; onChange: (v: string) => void }
  | { multi: true; value: string[]; onChange: (v: string[]) => void }
);

/** A question answered with pills: radio buttons, or checkboxes when `multi`. */
function Choices(props: ChoicesProps) {
  const { id, legend, options, error } = props;
  return (
    <fieldset id={`q-${id}`} aria-invalid={!!error} className="m-0 min-w-0 border-0 p-0">
      <legend className="mb-2 text-[15.5px] font-semibold leading-snug text-ay-fg">
        {legend}
        {props.multi && <span className="ml-1.5 text-[13px] font-medium text-ay-muted">(choose all that apply)</span>}
      </legend>
      <div className="flex flex-wrap gap-2">
        {options.map((o) => {
          const checked = props.multi ? props.value.includes(o) : props.value === o;
          return (
            <label key={o} className="cursor-pointer">
              <input
                type={props.multi ? "checkbox" : "radio"}
                name={id}
                value={o}
                checked={checked}
                onChange={() => {
                  if (props.multi) props.onChange(checked ? props.value.filter((x) => x !== o) : [...props.value, o]);
                  else props.onChange(o);
                }}
                className="peer sr-only"
              />
              <span
                className={`inline-flex items-center gap-1.5 rounded-full border px-3.5 py-2 text-[14.5px] font-medium leading-tight transition-colors peer-focus-visible:ring-2 peer-focus-visible:ring-ay-brand/40 ${
                  checked
                    ? "border-ay-brand bg-ay-brand/10 text-ay-brand"
                    : `${error ? "border-[#FF6B6B]/60" : "border-ay-line-2"} text-ay-fg hover:border-ay-brand`
                }`}
              >
                {checked && <TickIcon className="h-3.5 w-3.5 shrink-0" />}
                {o}
              </span>
            </label>
          );
        })}
      </div>
      {error && <div className={ERR}>{error}</div>}
    </fieldset>
  );
}
