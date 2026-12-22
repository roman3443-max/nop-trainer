import "server-only";
import { PHASE47_EVENT_VERSION, PHASE47_VERSION, phase47BasePrompt } from "./phase47";
import { TRAINING_FEEDBACK_VERSION, buildTrainingFeedbackInstructions } from "./training-feedback";

import { createHash } from "node:crypto";
import { evidenceInstructions } from "@/lib/evidence";
import { getGraderPrompt } from "@/lib/content";
import { describeGraderSchema, GRADER_JSON_CONTRACT_VERSION } from "@/lib/grader-schema";
import { ROLE_EVENTS_VERSION, roleEventRulesFingerprint, ROLE_STOP_VERSION } from "@/lib/role-events";
import { ROLE_RESPONSE_VALIDATION_VERSION } from "@/lib/role-response-validation";
import { C51_CONTRACT_VERSION, describeC51GraderSchema } from "@/lib/grading/c51-schema";
import { GRADER_TRANSCRIPT_VERSION } from "@/lib/grading/transcript";
import { ROLE_SERVICE_BLOCK, CHARACTER_CONDUCT_RULE } from "@/lib/prompt-safety";
import { roleSimulationGuard } from "@/lib/role-simulation-guards";
import { calibrateRolePrompt, ROLE_CALIBRATION_VERSION } from "@/lib/role-prompt-calibration";
import type { Simulation } from "@/lib/types";

export type PromptVersionOverrides = {
  roleEventsVersion?: string;
  roleStopVersion?: string;
  roleResponseValidationVersion?: string;
  graderJsonContractVersion?: string;
  graderTranscriptVersion?: string;
  c51ContractVersion?: string;
  rolePrompt?: string;
  graderRubric?: string;
  firstLine?: string;
  graderPrompt?: string;
  roleServiceBlock?: string;
  characterConductRule?: string;
  roleLevel?: number;
};

/**
 * Stable fingerprint of the content and server-side rules that define role
 * and grading behaviour. It is calculated only when a new attempt is created;
 * existing attempts keep the promptVersion they were created with.
 *
 * Never include API keys, personal data, current time or mutable dialogue
 * state. Dynamic event instructions are represented by an explicit stable
 * version plus the event-rule snapshot, not by the current transcript.
 */
export function promptVersionFor(simulation: Simulation, overrides: PromptVersionOverrides = {}) {
  const level = overrides.roleLevel;
  const trainingLevel = level === 1 || level === 2 || level === 3 ? level : null;
  const graderPrompt = overrides.graderPrompt ?? getGraderPrompt();
  const input = {
    ...(process.env.TRAINING_MODE === "1" ? {
      feedbackVersion: TRAINING_FEEDBACK_VERSION,
      feedbackInstructions: buildTrainingFeedbackInstructions(simulation),
      ...(trainingLevel ? {
        phase47Version: PHASE47_VERSION,
        phase47EventVersion: PHASE47_EVENT_VERSION,
        phase47Prompt: phase47BasePrompt(simulation, trainingLevel)
      } : {})
    } : {}),
    // The training fingerprint should be stable across LF and Windows CRLF checkouts.
    graderPrompt: process.env.TRAINING_MODE === "1" ? graderPrompt.replace(/\r\n/g, "\n") : graderPrompt,
    evidenceInstructions: evidenceInstructions(simulation.id),
    graderRubric: overrides.graderRubric ?? simulation.graderRubric,
    roleCalibrationVersion: ROLE_CALIBRATION_VERSION,
    rolePrompt: overrides.rolePrompt ?? calibrateRolePrompt(simulation.rolePrompt, simulation.id),
    roleLevel: overrides.roleLevel ?? 0,
    firstLine: overrides.firstLine ?? simulation.firstLine,
    roleServiceBlock: overrides.roleServiceBlock ?? ROLE_SERVICE_BLOCK,
    characterConductRule: overrides.characterConductRule ?? CHARACTER_CONDUCT_RULE,
    roleSimulationGuard: roleSimulationGuard(simulation.id),
    roleEventsVersion: overrides.roleEventsVersion ?? ROLE_EVENTS_VERSION,
    roleEventRules: roleEventRulesFingerprint(overrides.roleEventsVersion),
    roleStopVersion: overrides.roleStopVersion ?? ROLE_STOP_VERSION,
    roleResponseValidationVersion: overrides.roleResponseValidationVersion ?? ROLE_RESPONSE_VALIDATION_VERSION,
    graderJsonContractVersion: overrides.graderJsonContractVersion ?? GRADER_JSON_CONTRACT_VERSION,
    graderTranscriptVersion: overrides.graderTranscriptVersion ?? GRADER_TRANSCRIPT_VERSION,
    ...(simulation.id === "c5-1" ? { c51ContractVersion: overrides.c51ContractVersion ?? C51_CONTRACT_VERSION, c51Contract: "c51-actions-v2" } : {}),
    graderJsonContract: simulation.id === "c5-1" ? describeC51GraderSchema(simulation) : describeGraderSchema(simulation)
  };
  return createHash("sha256")
    .update(JSON.stringify(input))
    .digest("hex")
    .slice(0, 16);
}
