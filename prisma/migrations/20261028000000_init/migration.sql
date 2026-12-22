CREATE TYPE "AttemptStatus" AS ENUM ('active', 'finished', 'graded', 'grading_failed');
CREATE TYPE "MessageRole" AS ENUM ('student', 'character', 'system');
CREATE TYPE "LlmCallType" AS ENUM ('role', 'grader');

CREATE TABLE "Student" (
  "id" TEXT NOT NULL,
  "displayName" TEXT NOT NULL,
  "normalizedName" TEXT NOT NULL,
  "group" TEXT NOT NULL,
  "pinHash" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "Student_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "Session" (
  "id" TEXT NOT NULL,
  "tokenHash" TEXT NOT NULL,
  "studentId" TEXT NOT NULL,
  "expiresAt" TIMESTAMP(3) NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "Session_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "LoginFailure" (
  "id" TEXT NOT NULL,
  "studentId" TEXT,
  "normalizedName" TEXT NOT NULL,
  "group" TEXT NOT NULL,
  "ipHash" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "LoginFailure_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "Attempt" (
  "id" TEXT NOT NULL,
  "studentId" TEXT NOT NULL,
  "simulationId" TEXT NOT NULL,
  "sourceSimulationId" TEXT NOT NULL,
  "level" INTEGER NOT NULL,
  "status" "AttemptStatus" NOT NULL DEFAULT 'active',
  "isCertification" BOOLEAN NOT NULL DEFAULT false,
  "startedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "finishedAt" TIMESTAMP(3),
  "gradedAt" TIMESTAMP(3),
  "rawScore" INTEGER,
  "penalty" INTEGER,
  "finalScore" INTEGER,
  "band" TEXT,
  "promptVersion" TEXT,
  "roleModel" TEXT,
  "graderModel" TEXT,
  "inFlight" BOOLEAN NOT NULL DEFAULT false,
  CONSTRAINT "Attempt_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "Message" (
  "id" TEXT NOT NULL,
  "attemptId" TEXT NOT NULL,
  "role" "MessageRole" NOT NULL,
  "speaker" TEXT,
  "content" TEXT NOT NULL,
  "turn" INTEGER NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "Message_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "Grade" (
  "id" TEXT NOT NULL,
  "attemptId" TEXT NOT NULL,
  "rawJson" JSONB NOT NULL,
  "publicJson" JSONB NOT NULL,
  "modelJson" JSONB,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "Grade_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "LlmCall" (
  "id" TEXT NOT NULL,
  "attemptId" TEXT,
  "type" "LlmCallType" NOT NULL,
  "model" TEXT NOT NULL,
  "promptTokens" INTEGER,
  "outputTokens" INTEGER,
  "totalTokens" INTEGER,
  "durationMs" INTEGER NOT NULL,
  "error" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "LlmCall_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "StudentBadge" (
  "id" TEXT NOT NULL,
  "studentId" TEXT NOT NULL,
  "badgeId" TEXT NOT NULL,
  "earnedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "StudentBadge_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "RateCounter" (
  "id" TEXT NOT NULL,
  "scope" TEXT NOT NULL,
  "key" TEXT NOT NULL,
  "windowAt" TIMESTAMP(3) NOT NULL,
  "count" INTEGER NOT NULL DEFAULT 0,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "RateCounter_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "Student_normalizedName_group_key" ON "Student"("normalizedName", "group");
CREATE INDEX "Student_group_idx" ON "Student"("group");
CREATE UNIQUE INDEX "Session_tokenHash_key" ON "Session"("tokenHash");
CREATE INDEX "LoginFailure_normalizedName_group_createdAt_idx" ON "LoginFailure"("normalizedName", "group", "createdAt");
CREATE INDEX "LoginFailure_ipHash_createdAt_idx" ON "LoginFailure"("ipHash", "createdAt");
CREATE INDEX "Attempt_studentId_simulationId_level_idx" ON "Attempt"("studentId", "simulationId", "level");
CREATE INDEX "Attempt_status_idx" ON "Attempt"("status");
CREATE INDEX "Message_attemptId_turn_idx" ON "Message"("attemptId", "turn");
CREATE UNIQUE INDEX "Grade_attemptId_key" ON "Grade"("attemptId");
CREATE INDEX "LlmCall_createdAt_idx" ON "LlmCall"("createdAt");
CREATE UNIQUE INDEX "StudentBadge_studentId_badgeId_key" ON "StudentBadge"("studentId", "badgeId");
CREATE UNIQUE INDEX "RateCounter_scope_key_windowAt_key" ON "RateCounter"("scope", "key", "windowAt");

ALTER TABLE "Session" ADD CONSTRAINT "Session_studentId_fkey" FOREIGN KEY ("studentId") REFERENCES "Student"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "LoginFailure" ADD CONSTRAINT "LoginFailure_studentId_fkey" FOREIGN KEY ("studentId") REFERENCES "Student"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "Attempt" ADD CONSTRAINT "Attempt_studentId_fkey" FOREIGN KEY ("studentId") REFERENCES "Student"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "Message" ADD CONSTRAINT "Message_attemptId_fkey" FOREIGN KEY ("attemptId") REFERENCES "Attempt"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "Grade" ADD CONSTRAINT "Grade_attemptId_fkey" FOREIGN KEY ("attemptId") REFERENCES "Attempt"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "LlmCall" ADD CONSTRAINT "LlmCall_attemptId_fkey" FOREIGN KEY ("attemptId") REFERENCES "Attempt"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "StudentBadge" ADD CONSTRAINT "StudentBadge_studentId_fkey" FOREIGN KEY ("studentId") REFERENCES "Student"("id") ON DELETE CASCADE ON UPDATE CASCADE;
