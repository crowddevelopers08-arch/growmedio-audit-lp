import "server-only";
import type { AyurvedaLeadStage, Prisma } from "@/generated/prisma/client";
import { prisma } from "@/lib/prisma";

/**
 * Ayurveda funnel leads (the `AyurvedaLead` model, table `ayurveda_leads`).
 * Shared by app/api/ayurveda-lead, /dashboard/ayurveda and its CSV export.
 */

export type { AyurvedaLead, AyurvedaLeadStage } from "@/generated/prisma/client";

/** Dashboard filter tabs: how far the lead got through the form. */
export const STAGE_FILTERS = [
  { key: "all", label: "All leads" },
  { key: "booked", label: "Call booked" },
  { key: "qualified", label: "Answered questions" },
  { key: "contact", label: "Contact only" },
] as const;

export type StageFilter = (typeof STAGE_FILTERS)[number]["key"];

export const parseStageFilter = (value: string): StageFilter =>
  STAGE_FILTERS.find((f) => f.key === value)?.key ?? "all";

function where(q: string, stage: StageFilter = "all"): Prisma.AyurvedaLeadWhereInput {
  const byStage: Prisma.AyurvedaLeadWhereInput = stage === "all" ? {} : { stage: stage as AyurvedaLeadStage };
  if (!q) return byStage;
  const digits = q.replace(/\D/g, "");
  return {
    ...byStage,
    OR: [
      { name: { contains: q, mode: "insensitive" } },
      { email: { contains: q, mode: "insensitive" } },
      { clinic: { contains: q, mode: "insensitive" } },
      { occupation: { contains: q, mode: "insensitive" } },
      { designation: { contains: q, mode: "insensitive" } },
      { website: { contains: q, mode: "insensitive" } },
      { clinicLocation: { contains: q, mode: "insensitive" } },
      { pageUrl: { contains: q, mode: "insensitive" } },
      ...(digits ? [{ phone: { contains: digits } }] : []),
    ],
  };
}

export function listAyurvedaLeads(opts: { q: string; stage?: StageFilter; take: number; skip: number }) {
  return prisma.ayurvedaLead.findMany({
    where: where(opts.q, opts.stage),
    orderBy: { createdAt: "desc" },
    take: opts.take,
    skip: opts.skip,
  });
}

export function countAyurvedaLeads(q: string, stage: StageFilter = "all") {
  return prisma.ayurvedaLead.count({ where: where(q, stage) });
}

/** Midnight in India, `daysAgo` days back, as a UTC instant. */
function startOfDayIST(daysAgo = 0) {
  const IST_OFFSET_MS = 5.5 * 60 * 60 * 1000;
  const ist = new Date(Date.now() + IST_OFFSET_MS);
  ist.setUTCHours(0, 0, 0, 0);
  return new Date(ist.getTime() - IST_OFFSET_MS - daysAgo * 86_400_000);
}

/** Headline numbers for the dashboard tab. */
export async function ayurvedaLeadStats() {
  const [total, today, last7, stages] = await Promise.all([
    prisma.ayurvedaLead.count(),
    prisma.ayurvedaLead.count({ where: { createdAt: { gte: startOfDayIST() } } }),
    prisma.ayurvedaLead.count({ where: { createdAt: { gte: startOfDayIST(6) } } }),
    prisma.ayurvedaLead.groupBy({ by: ["stage"], _count: { _all: true } }),
  ]);
  const byStage: Record<StageFilter, number> = { all: total, booked: 0, qualified: 0, contact: 0 };
  for (const s of stages) byStage[s.stage] = s._count._all;
  return { total, today, last7, booked: byStage.booked, byStage };
}
