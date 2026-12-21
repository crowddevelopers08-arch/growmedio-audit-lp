-- Step 2 of the Ayurveda form now asks: clinic name, designation, annual
-- turnover, monthly ad spend, number of branches, website and location.
-- The previous step-2 columns stay, so older leads keep their answers.

-- AlterTable
ALTER TABLE "ayurveda_leads"
    ADD COLUMN "designation" TEXT,
    ADD COLUMN "annual_turnover" TEXT,
    ADD COLUMN "monthly_ad_spend" TEXT,
    ADD COLUMN "branches" TEXT,
    ADD COLUMN "website" TEXT;
