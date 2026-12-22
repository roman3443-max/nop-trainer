import { randomUUID } from "node:crypto";
import { describe, expect, it } from "vitest";
import { getSimulation } from "../../src/lib/content";
import { prisma } from "../../src/lib/db";
import { promptVersionFor } from "../../src/lib/prompt-version";
import { C51_CONTRACT_VERSION } from "../../src/lib/grading/c51-schema";

describe("prompt fingerprint", () => {
  const simulation = getSimulation("c5-1");

  it("is stable for identical instructions and versioned rules", () => {
    expect(promptVersionFor(simulation)).toBe(promptVersionFor(simulation));
    expect(promptVersionFor(simulation, { roleLevel: 1 })).not.toBe(promptVersionFor(simulation, { roleLevel: 2 }));
  });

  it("changes when the role, rubric, first line, shared instruction or grader prompt changes", () => {
    const base = promptVersionFor(simulation);
    expect(promptVersionFor(simulation, { rolePrompt: `${simulation.rolePrompt}\nИзменение.` })).not.toBe(base);
    expect(promptVersionFor(simulation, { graderRubric: `${simulation.graderRubric}\nИзменение.` })).not.toBe(base);
    expect(promptVersionFor(simulation, { firstLine: `${simulation.firstLine}\nИзменение.` })).not.toBe(base);
    expect(promptVersionFor(simulation, { graderPrompt: "Другой промпт оценщика" })).not.toBe(base);
    expect(promptVersionFor(simulation, { roleServiceBlock: "Другой сервисный блок" })).not.toBe(base);
    expect(promptVersionFor(simulation, { characterConductRule: "Другое правило поведения" })).not.toBe(base);
  });

  it("includes the C5.1 contract version and changes the fingerprint when it changes", () => {
    expect(C51_CONTRACT_VERSION).toBe("phase-4.5");
    expect(promptVersionFor(simulation, { c51ContractVersion: "test-c51-contract" })).not.toBe(promptVersionFor(simulation));
  });

  it("changes when the event or validation rule version changes", () => {
    expect(promptVersionFor(simulation, { roleEventsVersion: "test-events-2" })).not.toBe(promptVersionFor(simulation));
    expect(promptVersionFor(simulation, { roleResponseValidationVersion: "test-validation-2" })).not.toBe(promptVersionFor(simulation));
    expect(promptVersionFor(simulation, { roleStopVersion: "test-stop-2" })).not.toBe(promptVersionFor(simulation));
    expect(promptVersionFor(simulation, { graderJsonContractVersion: "test-contract-2" })).not.toBe(promptVersionFor(simulation));
    expect(promptVersionFor(simulation, { graderTranscriptVersion: "test-transcript-2" })).not.toBe(promptVersionFor(simulation));
  });

  it("does not recalculate the stored version of a historical attempt", async () => {
    const student = await prisma.student.create({
      data: { displayName: `Historical ${randomUUID()}`, normalizedName: `historical-${randomUUID()}`, group: "integration", pinHash: "not-used" }
    });
    const attempt = await prisma.attempt.create({
      data: {
        studentId: student.id, simulationId: "c5-1", sourceSimulationId: "C5.1", level: 1,
        status: "active", promptVersion: "historical-4.3.2", rulesVersion: 2
      }
    });
    await promptVersionFor(simulation, { rolePrompt: "Новая версия" });
    const saved = await prisma.attempt.findUniqueOrThrow({ where: { id: attempt.id } });
    expect(saved.promptVersion).toBe("historical-4.3.2");
  });
});
