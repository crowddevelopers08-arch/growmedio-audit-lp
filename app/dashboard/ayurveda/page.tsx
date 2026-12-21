import type { Metadata } from "next";
import Link from "next/link";
import type { ReactNode } from "react";
import { DashboardShell } from "@/components/dashboard/DashboardShell";
import { ctaClass } from "@/components/ui/CtaButton";
import { answerRows } from "@/lib/ayurveda/funnel";
import { CONSULT_MINUTES, formatSlot } from "@/lib/ayurveda/slots";
import {
  ayurvedaLeadStats,
  countAyurvedaLeads,
  listAyurvedaLeads,
  parseStageFilter,
  STAGE_FILTERS,
  type AyurvedaLead,
  type StageFilter,
} from "@/lib/ayurvedaLeads";
import { formatIST, sourceOf } from "@/lib/leads";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Ayurveda Leads — Grow Medico",
  robots: { index: false, follow: false },
};

const PAGE_SIZE = 50;

type SearchParams = Record<string, string | string[] | undefined>;

const first = (value: string | string[] | undefined) => (Array.isArray(value) ? value[0] : value) ?? "";

function pageHref({ q, stage, page }: { q: string; stage: StageFilter; page?: number }) {
  const params = new URLSearchParams();
  if (q) params.set("q", q);
  if (stage !== "all") params.set("stage", stage);
  if (page && page > 1) params.set("page", String(page));
  const qs = params.toString();
  return qs ? `/dashboard/ayurveda?${qs}` : "/dashboard/ayurveda";
}

async function load(q: string, stage: StageFilter, page: number) {
  const [leads, matching, stats] = await Promise.all([
    listAyurvedaLeads({ q, stage, take: PAGE_SIZE, skip: (page - 1) * PAGE_SIZE }),
    countAyurvedaLeads(q, stage),
    ayurvedaLeadStats(),
  ]);
  return { leads, matching, stats };
}

export default async function AyurvedaDashboardPage({ searchParams }: { searchParams: Promise<SearchParams> }) {
  const sp = await searchParams;
  const q = first(sp.q).trim().slice(0, 100);
  const stage = parseStageFilter(first(sp.stage));
  const page = Math.max(1, Number.parseInt(first(sp.page), 10) || 1);

  const data = await load(q, stage, page).catch((err) => {
    console.error("[dashboard/ayurveda] Query failed:", err instanceof Error ? err.message : err);
    return null;
  });

  if (!data) {
    return (
      <Shell>
        <div className="rounded-[18px] border border-[rgba(255,107,107,0.3)] bg-danger-wash p-6 text-[0.95rem] text-danger">
          Couldn&apos;t load Ayurveda leads from the database. Check that <code className="font-mono">DATABASE_URL</code> is
          set and the table exists (<code className="font-mono">npm run db:deploy</code>).
        </div>
      </Shell>
    );
  }

  const { leads, matching, stats } = data;
  const pages = Math.max(1, Math.ceil(matching / PAGE_SIZE));
  const from = matching ? (page - 1) * PAGE_SIZE + 1 : 0;
  const to = Math.min(page * PAGE_SIZE, matching);
  const exportParams = new URLSearchParams({ ...(q ? { q } : {}), ...(stage !== "all" ? { stage } : {}) }).toString();

  return (
    <Shell>
      <div className="grid grid-cols-4 gap-3 max-[760px]:grid-cols-2">
        <Stat label="Total leads" value={stats.total} accent />
        <Stat label="Today" value={stats.today} />
        <Stat label="Last 7 days" value={stats.last7} />
        <Stat label="Consultations booked" value={stats.booked} />
      </div>

      <div className="mt-8 flex flex-wrap items-center justify-between gap-3">
        <nav aria-label="Filter by stage" className="flex flex-wrap gap-2">
          {STAGE_FILTERS.map((f) => {
            const active = f.key === stage;
            return (
              <Link
                key={f.key}
                href={pageHref({ q, stage: f.key })}
                aria-current={active ? "page" : undefined}
                className={`inline-flex items-center gap-2 rounded-full border px-3.5 py-1.5 text-[0.84rem] font-medium transition-colors ${
                  active ? "border-brand bg-brand/10 text-ink" : "border-line text-dim hover:border-line-strong hover:text-ink"
                }`}
              >
                {f.label}
                <span className={`tabular-nums ${active ? "text-brand" : "text-faint"}`}>
                  {stats.byStage[f.key].toLocaleString("en-IN")}
                </span>
              </Link>
            );
          })}
        </nav>

        <div className="flex min-w-0 flex-1 flex-wrap justify-end gap-2 min-[900px]:flex-none">
          <form method="get" className="flex min-w-0 flex-1 gap-2 min-[900px]:flex-none">
            {stage !== "all" && <input type="hidden" name="stage" value={stage} />}
            <input
              type="search"
              name="q"
              defaultValue={q}
              placeholder="Search name, phone, email, clinic…"
              className="min-w-0 flex-1 rounded-full border border-line-strong bg-bg px-4 py-2 text-[0.88rem] text-ink outline-none placeholder:text-faint focus:border-brand min-[900px]:w-[280px]"
            />
            <button type="submit" className={ctaClass({ size: "sm" })}>
              Search
            </button>
          </form>
          <a
            href={`/dashboard/ayurveda/export${exportParams ? `?${exportParams}` : ""}`}
            className={ctaClass({ variant: "ghost", size: "sm" })}
          >
            Export CSV
          </a>
        </div>
      </div>

      {leads.length === 0 ? (
        <p className="mt-4 rounded-[18px] border border-line bg-surface px-4 py-14 text-center text-dim">
          {q || stage !== "all"
            ? "No leads match this filter."
            : "No leads yet — they appear here as soon as someone submits the Ayurveda page form."}
        </p>
      ) : (
        <div className="mt-4 grid gap-3">
          {leads.map((lead) => (
            <LeadCard key={lead.id} lead={lead} />
          ))}
        </div>
      )}

      <div className="mt-4 flex flex-wrap items-center justify-between gap-3 text-[0.85rem] text-dim">
        <span>{matching ? `Showing ${from}–${to} of ${matching.toLocaleString("en-IN")}` : "No results"}</span>
        {pages > 1 && (
          <div className="flex items-center gap-2">
            {page > 1 && (
              <Link href={pageHref({ q, stage, page: page - 1 })} className={ctaClass({ variant: "ghost", size: "sm" })}>
                ← Previous
              </Link>
            )}
            <span className="px-2">
              Page {page} of {pages}
            </span>
            {page < pages && (
              <Link href={pageHref({ q, stage, page: page + 1 })} className={ctaClass({ variant: "ghost", size: "sm" })}>
                Next →
              </Link>
            )}
          </div>
        )}
      </div>
    </Shell>
  );
}

function Shell({ children }: { children: ReactNode }) {
  return (
    <DashboardShell
      tab="ayurveda"
      title="Ayurveda leads"
      description="Leads from the Ayurveda page form. Each lead appears after step 1 (contact details) and is filled in as they answer the questions and book a call."
      siteHref="/ayurveda"
    >
      {children}
    </DashboardShell>
  );
}

/** One lead: who, how to reach them, their clinic, the call, and every answer they gave. */
function LeadCard({ lead }: { lead: AyurvedaLead }) {
  // Clinic, location and role already have their own places on the card.
  const role = lead.designation || lead.occupation;
  const answers = answerRows(lead).filter(([q]) => !["Clinic / Hospital", "Location", "Designation", "Occupation"].includes(q));

  return (
    <article className="rounded-[18px] border border-line bg-surface">
      <header className="flex flex-wrap items-start justify-between gap-x-6 gap-y-2 border-b border-line px-5 py-4">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2.5">
            <h2 className="font-display text-[1.05rem] font-semibold text-ink">{lead.name}</h2>
            <StageBadge lead={lead} />
          </div>
          {role && <p className="mt-0.5 text-[0.84rem] text-dim">{role}</p>}
        </div>
        <div className="text-right text-[0.8rem] text-faint max-[560px]:text-left">
          Submitted
          <div className="whitespace-nowrap text-[0.86rem] text-dim">{formatIST(lead.createdAt)} IST</div>
        </div>
      </header>

      <div className="grid grid-cols-4 gap-x-6 gap-y-4 px-5 py-4 text-[0.88rem] max-[1100px]:grid-cols-2 max-[560px]:grid-cols-1">
        <Cell label="Contact">
          <a href={`tel:+${lead.phone}`} className="whitespace-nowrap font-medium text-ink hover:text-brand">
            {formatPhone(lead.phone)}
          </a>
          <a href={`mailto:${lead.email}`} className="mt-0.5 block text-ink [overflow-wrap:anywhere] hover:text-brand">
            {lead.email}
          </a>
          <a
            href={`https://wa.me/${lead.phone}`}
            target="_blank"
            rel="noopener noreferrer"
            className="mt-1 inline-block text-[0.8rem] text-brand hover:underline"
          >
            Open WhatsApp
          </a>
        </Cell>

        <Cell label="Clinic / Hospital">
          {lead.clinic ? (
            <>
              <div className="font-medium">{lead.clinic}</div>
              {lead.clinicLocation && <div className="mt-0.5 text-dim">{lead.clinicLocation}</div>}
            </>
          ) : (
            <Empty>Not answered yet</Empty>
          )}
        </Cell>

        <Cell label="Consultation">
          {lead.consultationAt ? (
            <>
              <div className="font-medium">{formatSlot(lead.consultationAt)}</div>
              <div className="mt-0.5 text-dim">{CONSULT_MINUTES} min</div>
              {lead.meetLink && (
                <a href={lead.meetLink} target="_blank" rel="noopener noreferrer" className="mt-1 inline-block text-[0.8rem] text-brand hover:underline">
                  Join Google Meet
                </a>
              )}
            </>
          ) : (
            <Empty>Not booked</Empty>
          )}
        </Cell>

        <Cell label="Source">
          {sourceOf(lead.pageUrl) ? (
            <span className="[overflow-wrap:anywhere]" title={lead.pageUrl ?? undefined}>
              {sourceOf(lead.pageUrl)}
            </span>
          ) : (
            <Empty>Unknown</Empty>
          )}
        </Cell>
      </div>

      {answers.length > 0 && (
        <dl className="m-0 grid grid-cols-3 gap-x-6 gap-y-3 border-t border-line bg-bg/40 px-5 py-4 text-[0.84rem] max-[1100px]:grid-cols-2 max-[560px]:grid-cols-1">
          {answers.map(([q, a]) => (
            <div key={q} className="min-w-0">
              <dt className="text-[0.72rem] tracking-[0.04em] text-faint uppercase">{q}</dt>
              <dd className="m-0 mt-0.5 leading-snug text-ink">{a}</dd>
            </div>
          ))}
        </dl>
      )}
    </article>
  );
}

const STAGES = {
  contact: { label: "Contact only", cls: "border-line-strong text-dim" },
  qualified: { label: "Answered questions", cls: "border-[rgba(242,184,75,0.5)] text-[#e0a43a]" },
  booked: { label: "Call booked", cls: "border-brand/60 bg-brand/10 text-brand" },
} as const;

function StageBadge({ lead }: { lead: AyurvedaLead }) {
  const s = STAGES[lead.stage];
  return (
    <span className={`inline-block whitespace-nowrap rounded-full border px-2.5 py-0.5 text-[0.72rem] font-medium ${s.cls}`}>
      {s.label}
    </span>
  );
}

/** "919876543210" → "+91 98765 43210". */
function formatPhone(phone: string) {
  const m = /^91(\d{5})(\d{5})$/.exec(phone);
  return m ? `+91 ${m[1]} ${m[2]}` : `+${phone}`;
}

function Empty({ children }: { children: ReactNode }) {
  return <span className="text-faint">{children}</span>;
}

function Cell({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="min-w-0">
      <div className="mb-1 text-[0.72rem] tracking-[0.04em] text-faint uppercase">{label}</div>
      <div className="leading-snug text-ink">{children}</div>
    </div>
  );
}

function Stat({ label, value, accent = false }: { label: string; value: number; accent?: boolean }) {
  return (
    <div className="rounded-[16px] border border-line bg-surface px-5 py-4">
      <div className={`font-display text-[1.5rem] font-bold tabular-nums ${accent ? "text-brand" : "text-ink"}`}>
        {value.toLocaleString("en-IN")}
      </div>
      <div className="mt-0.5 text-[0.8rem] text-faint">{label}</div>
    </div>
  );
}
