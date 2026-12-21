export const runtime = "nodejs";
export const dynamic = "force-dynamic";

import { NextRequest } from "next/server";
import { formatSlot } from "@/lib/ayurveda/slots";
import { listAyurvedaLeads, parseStageFilter } from "@/lib/ayurvedaLeads";
import { formatIST, sourceOf } from "@/lib/leads";

/** CSV of the Ayurveda leads tab's current search and stage filter. */

const cell = (v: unknown) => {
  let s = v == null ? "" : String(v);
  // Stop spreadsheet apps executing a value as a formula.
  if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`;
  return `"${s.replace(/"/g, '""')}"`;
};

export async function GET(req: NextRequest) {
  const q = (req.nextUrl.searchParams.get("q") || "").trim().slice(0, 100);
  const stage = parseStageFilter(req.nextUrl.searchParams.get("stage") || "");
  const leads = await listAyurvedaLeads({ q, stage, take: 50000, skip: 0 });

  const header = [
    "Submitted (IST)",
    "Stage",
    "Name",
    "Phone",
    "Email",
    "Clinic / Hospital",
    "Designation",
    "Annual Turnover",
    "Monthly Ad Spend",
    "Branches",
    "Website",
    "Location",
    "Occupation",
    "Ran Ads Before",
    "Ad Platforms",
    "Ad Budget",
    "Ad Challenges",
    "Launch Timeline",
    "Scale to ₹5L+",
    "Growth Objectives",
    "Monthly Revenue",
    "Consultation (IST)",
    "Meet Link",
    "Source",
    "Page URL",
  ];
  const rows = leads.map((l) => [
    formatIST(l.createdAt),
    l.stage,
    l.name,
    l.phone,
    l.email,
    l.clinic,
    l.designation,
    l.annualTurnover,
    l.monthlyAdSpend,
    l.branches,
    l.website,
    l.clinicLocation,
    l.occupation,
    l.ranAdsBefore == null ? "" : l.ranAdsBefore ? "Yes" : "No",
    l.adPlatforms.join(", "),
    l.adBudget,
    l.adChallenges.join(", "),
    l.launchTimeline,
    l.scaleWillingness,
    l.growthObjectives.join(", "),
    l.monthlyRevenue,
    l.consultationAt ? formatSlot(l.consultationAt) : "",
    l.meetLink,
    sourceOf(l.pageUrl),
    l.pageUrl,
  ]);

  const csv = [header, ...rows].map((r) => r.map(cell).join(",")).join("\r\n");
  const date = new Date().toISOString().slice(0, 10);

  return new Response(`﻿${csv}`, {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="growmedico-ayurveda-leads-${date}.csv"`,
      "Cache-Control": "no-store",
    },
  });
}
