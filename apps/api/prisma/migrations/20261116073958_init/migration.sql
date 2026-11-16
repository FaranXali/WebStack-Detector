-- CreateEnum
CREATE TYPE "ScanType" AS ENUM ('WEBSITE', 'GITHUB');

-- CreateEnum
CREATE TYPE "ScanStatus" AS ENUM ('PENDING', 'PROCESSING', 'COMPLETED', 'FAILED');

-- CreateEnum
CREATE TYPE "ConfidenceLevel" AS ENUM ('HIGH', 'MEDIUM', 'LOW');

-- CreateEnum
CREATE TYPE "FingerprintType" AS ENUM ('HTTP_HEADER', 'HTML_PATTERN', 'JS_GLOBAL', 'SCRIPT_SOURCE', 'CSS_SOURCE', 'DEPENDENCY_MANIFEST', 'SOURCE_IMPORT', 'FRAMEWORK_CONFIG');

-- CreateEnum
CREATE TYPE "FingerprintSource" AS ENUM ('WEBSITE', 'GITHUB', 'BOTH');

-- CreateEnum
CREATE TYPE "EvidenceType" AS ENUM ('HTTP_HEADER', 'HTML_PATTERN', 'JS_GLOBAL', 'SCRIPT_SOURCE', 'CSS_SOURCE', 'DEPENDENCY_MANIFEST', 'SOURCE_IMPORT', 'FRAMEWORK_CONFIG');

-- CreateTable
CREATE TABLE "User" (
    "id" TEXT NOT NULL,
    "email" TEXT NOT NULL,
    "name" TEXT,
    "googleId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "User_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Scan" (
    "id" TEXT NOT NULL,
    "userId" TEXT,
    "guestId" TEXT,
    "target" TEXT NOT NULL,
    "scanType" "ScanType" NOT NULL,
    "status" "ScanStatus" NOT NULL DEFAULT 'PENDING',
    "startedAt" TIMESTAMP(3),
    "completedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Scan_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Technology" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "slug" TEXT NOT NULL,
    "description" TEXT,
    "website" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Technology_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Category" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "description" TEXT,

    CONSTRAINT "Category_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Subcategory" (
    "id" TEXT NOT NULL,
    "categoryId" TEXT NOT NULL,
    "name" TEXT NOT NULL,

    CONSTRAINT "Subcategory_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "TechnologyCategory" (
    "id" TEXT NOT NULL,
    "technologyId" TEXT NOT NULL,
    "categoryId" TEXT NOT NULL,
    "subcategoryId" TEXT,

    CONSTRAINT "TechnologyCategory_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Fingerprint" (
    "id" TEXT NOT NULL,
    "technologyId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "type" "FingerprintType" NOT NULL,
    "source" "FingerprintSource" NOT NULL,
    "configuration" JSONB NOT NULL,
    "enabled" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Fingerprint_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Detection" (
    "id" TEXT NOT NULL,
    "scanId" TEXT NOT NULL,
    "technologyId" TEXT NOT NULL,
    "detectedVersion" TEXT,
    "confidenceScore" INTEGER NOT NULL,
    "confidenceLevel" "ConfidenceLevel" NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Detection_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Evidence" (
    "id" TEXT NOT NULL,
    "detectionId" TEXT NOT NULL,
    "fingerprintId" TEXT,
    "evidenceType" "EvidenceType" NOT NULL,
    "source" TEXT NOT NULL,
    "description" TEXT NOT NULL,
    "matchedValue" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Evidence_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "User_email_key" ON "User"("email");

-- CreateIndex
CREATE UNIQUE INDEX "User_googleId_key" ON "User"("googleId");

-- CreateIndex
CREATE INDEX "Scan_userId_createdAt_idx" ON "Scan"("userId", "createdAt");

-- CreateIndex
CREATE INDEX "Scan_guestId_idx" ON "Scan"("guestId");

-- CreateIndex
CREATE INDEX "Scan_status_idx" ON "Scan"("status");

-- CreateIndex
CREATE INDEX "Scan_createdAt_idx" ON "Scan"("createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "Technology_slug_key" ON "Technology"("slug");

-- CreateIndex
CREATE INDEX "Technology_name_idx" ON "Technology"("name");

-- CreateIndex
CREATE UNIQUE INDEX "Category_name_key" ON "Category"("name");

-- CreateIndex
CREATE INDEX "Subcategory_categoryId_idx" ON "Subcategory"("categoryId");

-- CreateIndex
CREATE UNIQUE INDEX "Subcategory_categoryId_name_key" ON "Subcategory"("categoryId", "name");

-- CreateIndex
CREATE INDEX "TechnologyCategory_categoryId_idx" ON "TechnologyCategory"("categoryId");

-- CreateIndex
CREATE INDEX "TechnologyCategory_subcategoryId_idx" ON "TechnologyCategory"("subcategoryId");

-- CreateIndex
CREATE UNIQUE INDEX "TechnologyCategory_technologyId_categoryId_key" ON "TechnologyCategory"("technologyId", "categoryId");

-- CreateIndex
CREATE INDEX "Fingerprint_technologyId_idx" ON "Fingerprint"("technologyId");

-- CreateIndex
CREATE INDEX "Fingerprint_type_idx" ON "Fingerprint"("type");

-- CreateIndex
CREATE INDEX "Fingerprint_source_idx" ON "Fingerprint"("source");

-- CreateIndex
CREATE INDEX "Fingerprint_enabled_idx" ON "Fingerprint"("enabled");

-- CreateIndex
CREATE UNIQUE INDEX "Fingerprint_technologyId_name_key" ON "Fingerprint"("technologyId", "name");

-- CreateIndex
CREATE INDEX "Detection_scanId_idx" ON "Detection"("scanId");

-- CreateIndex
CREATE INDEX "Detection_technologyId_idx" ON "Detection"("technologyId");

-- CreateIndex
CREATE INDEX "Detection_confidenceLevel_idx" ON "Detection"("confidenceLevel");

-- CreateIndex
CREATE UNIQUE INDEX "Detection_scanId_technologyId_key" ON "Detection"("scanId", "technologyId");

-- CreateIndex
CREATE INDEX "Evidence_detectionId_idx" ON "Evidence"("detectionId");

-- CreateIndex
CREATE INDEX "Evidence_fingerprintId_idx" ON "Evidence"("fingerprintId");

-- AddForeignKey
ALTER TABLE "Scan" ADD CONSTRAINT "Scan_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Subcategory" ADD CONSTRAINT "Subcategory_categoryId_fkey" FOREIGN KEY ("categoryId") REFERENCES "Category"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TechnologyCategory" ADD CONSTRAINT "TechnologyCategory_technologyId_fkey" FOREIGN KEY ("technologyId") REFERENCES "Technology"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TechnologyCategory" ADD CONSTRAINT "TechnologyCategory_categoryId_fkey" FOREIGN KEY ("categoryId") REFERENCES "Category"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TechnologyCategory" ADD CONSTRAINT "TechnologyCategory_subcategoryId_fkey" FOREIGN KEY ("subcategoryId") REFERENCES "Subcategory"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Fingerprint" ADD CONSTRAINT "Fingerprint_technologyId_fkey" FOREIGN KEY ("technologyId") REFERENCES "Technology"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Detection" ADD CONSTRAINT "Detection_scanId_fkey" FOREIGN KEY ("scanId") REFERENCES "Scan"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Detection" ADD CONSTRAINT "Detection_technologyId_fkey" FOREIGN KEY ("technologyId") REFERENCES "Technology"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Evidence" ADD CONSTRAINT "Evidence_detectionId_fkey" FOREIGN KEY ("detectionId") REFERENCES "Detection"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Evidence" ADD CONSTRAINT "Evidence_fingerprintId_fkey" FOREIGN KEY ("fingerprintId") REFERENCES "Fingerprint"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- ---------------------------------------------------------------------------
-- Constraints Prisma cannot express in schema.prisma.
-- These are part of the migration, so they also hold for writes that bypass the
-- application (seeds, scripts, future workers).
-- ---------------------------------------------------------------------------

-- A scan belongs to exactly one owner: a registered user or a guest identifier,
-- never neither and never both.
ALTER TABLE "Scan"
    ADD CONSTRAINT "Scan_owner_exactly_one"
    CHECK (("userId" IS NULL) <> ("guestId" IS NULL));

-- Confidence is a 0-100 heuristic score. Values outside the range are bugs, not
-- data, so the database rejects them.
ALTER TABLE "Detection"
    ADD CONSTRAINT "Detection_confidence_score_range"
    CHECK ("confidenceScore" BETWEEN 0 AND 100);
