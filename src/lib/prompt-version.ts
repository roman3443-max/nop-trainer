import "server-only";

import { createHash } from "node:crypto";
import { getGraderPrompt } from "@/lib/content";
import type { Simulation } from "@/lib/types";

/**
 * Stable fingerprint of the content that defines role and grading behaviour.
 * Stored with every attempt so old grades can be traced back to their prompts.
 */
export function promptVersionFor(simulation: Simulation) {
  return createHash("sha256")
    .update(getGraderPrompt())
    .update(simulation.graderRubric)
    .update(simulation.rolePrompt)
    .update(simulation.firstLine)
    .digest("hex")
    .slice(0, 16);
}
