-- Version 1: attempts created before key-action gating (legacy).
-- Version 2: attempts created with the explicit per-scenario key action.
ALTER TABLE "Attempt" ADD COLUMN "rulesVersion" INTEGER NOT NULL DEFAULT 1;
