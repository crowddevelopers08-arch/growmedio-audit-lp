-- Three-step Ayurveda form: step 1 saves only name/email/phone, so clinic and
-- occupation become optional; steps 2 and 3 fill in the rest of the row.

-- CreateEnum
CREATE TYPE "AyurvedaLeadStage" AS ENUM ('contact', 'qualified', 'booked');

-- AlterTable
ALTER TABLE "ayurveda_leads"
    ALTER COLUMN "clinic" DROP NOT NULL,
    ALTER COLUMN "occupation" DROP NOT NULL,
    ADD COLUMN "stage" "AyurvedaLeadStage" NOT NULL DEFAULT 'contact',
    ADD COLUMN "clinic_location" TEXT,
    ADD COLUMN "ran_ads_before" BOOLEAN,
    ADD COLUMN "ad_platforms" TEXT[] DEFAULT ARRAY[]::TEXT[],
    ADD COLUMN "ad_budget" TEXT,
    ADD COLUMN "ad_challenges" TEXT[] DEFAULT ARRAY[]::TEXT[],
    ADD COLUMN "launch_timeline" TEXT,
    ADD COLUMN "scale_willingness" TEXT,
    ADD COLUMN "growth_objectives" TEXT[] DEFAULT ARRAY[]::TEXT[],
    ADD COLUMN "monthly_revenue" TEXT,
    ADD COLUMN "qualified_at" TIMESTAMP(3),
    ADD COLUMN "consultation_at" TIMESTAMP(3),
    ADD COLUMN "calendar_event_id" TEXT,
    ADD COLUMN "meet_link" TEXT,
    ADD COLUMN "booked_at" TIMESTAMP(3);

-- CreateIndex
CREATE INDEX "ayurveda_leads_consultation_at_idx" ON "ayurveda_leads"("consultation_at");
