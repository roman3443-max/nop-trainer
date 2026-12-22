import { spawnSync } from "node:child_process";
import { createHash, randomUUID } from "node:crypto";
import { NextRequest } from "next/server";
import { afterAll, describe, expect, it } from "vitest";
import { prisma } from "../../src/lib/db";
import { middleware } from "../../src/middleware";
import { GET as getAttempt } from "../../src/app/api/attempts/[attemptId]/route";
import { POST as sendMessage } from "../../src/app/api/attempts/[attemptId]/messages/route";
import { toPublicSimulation } from "../../src/lib/public-simulation";
import { getAllSimulations } from "../../src/lib/content";
import { listStudentHistory } from "../../src/lib/student-history";

const createdStudents = new Set<string>();
const hashToken = (token: string) => createHash("sha256").update(token).digest("hex");

async function studentWithSession(name: string) {
  const student = await prisma.student.create({
    data: { displayName: name, normalizedName: name.toLowerCase(), group: "security-test", pinHash: "not-used" }
  });
  const token = randomUUID();
  await prisma.session.create({
    data: { tokenHash: hashToken(token), studentId: student.id, expiresAt: new Date(Date.now() + 60_000) }
  });
  createdStudents.add(student.id);
  return { student, token };
}

async function attemptFor(studentId: string, status = "active") {
  const simulation = getAllSimulations()[0];
  return prisma.attempt.create({
    data: {
      studentId,
      simulationId: simulation.id,
      sourceSimulationId: simulation.sourceId,
      level: 1,
      status: status as "active" | "finished",
      promptVersion: "security-test",
      rulesVersion: 2
    }
  });
}

const req = (url: string, token?: string, body?: unknown) =>
  new NextRequest(url, {
    method: body === undefined ? "GET" : "POST",
    headers: {
      ...(body === undefined ? {} : { "content-type": "application/json" }),
      ...(token ? { cookie: `nop_session=${token}` } : {})
    },
    ...(body === undefined ? {} : { body: JSON.stringify(body) })
  });

afterAll(async () => {
  await prisma.$disconnect();
});

describe("S01–S10 user isolation", () => {
  it("S01/S02 student sees own attempt and cannot read another student's attempt", async () => {
    const first = await studentWithSession("Security One");
    const second = await studentWithSession("Security Two");
    const own = await attemptFor(first.student.id);
    const foreign = await attemptFor(second.student.id);
    const ownResponse = await getAttempt(req(`http://localhost/api/attempts/${own.id}`, first.token), { params: Promise.resolve({ attemptId: own.id }) });
    const foreignResponse = await getAttempt(req(`http://localhost/api/attempts/${foreign.id}`, first.token), { params: Promise.resolve({ attemptId: foreign.id }) });
    const history = await listStudentHistory(first.student.id);
    expect(ownResponse.status).toBe(200);
    expect(foreignResponse.status).toBe(404);
    expect(history.map((attempt) => attempt.id)).toContain(own.id);
    expect(history.map((attempt) => attempt.id)).not.toContain(foreign.id);
  });

  it("S03/S04 cannot continue or finish another student's dialog", async () => {
    const first = await studentWithSession("Security Three");
    const second = await studentWithSession("Security Four");
    const foreign = await attemptFor(second.student.id);
    const response = await sendMessage(req(`http://localhost/api/messages`, first.token, { content: "Привет" }), { params: Promise.resolve({ attemptId: foreign.id }) });
    const stopResponse = await sendMessage(req(`http://localhost/api/messages`, first.token, { content: "СТОП" }), { params: Promise.resolve({ attemptId: foreign.id }) });
    expect(response.status).toBe(404);
    expect(stopResponse.status).toBe(404);
    expect(await prisma.message.count({ where: { attemptId: foreign.id } })).toBe(0);
  });

  it("S05 finished session no longer accepts messages", async () => {
    const { student, token } = await studentWithSession("Security Five");
    const attempt = await attemptFor(student.id, "finished");
    const response = await sendMessage(req(`http://localhost/api/messages`, token, { content: "Привет" }), { params: Promise.resolve({ attemptId: attempt.id }) });
    expect(response.status).toBe(409);
    expect(await prisma.message.count({ where: { attemptId: attempt.id } })).toBe(0);
  });

  it("S06 PIN reset terminates active sessions", async () => {
    const { student } = await studentWithSession("Reset Session");
    const script = spawnSync(process.execPath, ["scripts/reset-pin.mjs", "Reset Session", "security-test", "4321"], {
      cwd: process.cwd(),
      env: { ...process.env, DATABASE_URL: process.env.TEST_DATABASE_URL, DIRECT_URL: process.env.TEST_DATABASE_URL },
      encoding: "utf8"
    });
    expect(script.status).toBe(0);
    expect(await prisma.session.count({ where: { studentId: student.id } })).toBe(0);
  });

  it("S07/S08 admin requires auth and is closed without ADMIN_PASSWORD", async () => {
    const old = process.env.ADMIN_PASSWORD;
    try {
      process.env.ADMIN_PASSWORD = "admin-test";
      const noAuth = middleware(req("http://localhost/admin"));
      const wrong = middleware(new NextRequest("http://localhost/admin", { headers: { authorization: `Basic ${Buffer.from("admin:wrong").toString("base64")}` } }));
      const good = middleware(new NextRequest("http://localhost/admin", { headers: { authorization: `Basic ${Buffer.from("admin:admin-test").toString("base64")}` } }));
      expect(noAuth.status).toBe(401);
      expect(wrong.status).toBe(401);
      expect(good.status).toBe(200);
      process.env.ADMIN_PASSWORD = "";
      expect(middleware(req("http://localhost/admin")).status).toBe(404);
    } finally {
      if (old === undefined) delete process.env.ADMIN_PASSWORD;
      else process.env.ADMIN_PASSWORD = old;
    }
  });

  it("S10 provider errors and user messages do not expose API keys", async () => {
    const { getLlmErrorCode, getLlmUserMessage } = await import("../../src/lib/llm-errors");
    const error = Object.assign(new Error("Authorization: Bearer sk-secret-key"), { status: 401 });
    expect(getLlmErrorCode(error, "grading_failed")).not.toContain("sk-secret-key");
    expect(getLlmUserMessage(error, "fallback")).not.toContain("sk-secret-key");
  });

  it("S09 public DTO contains no hidden scenario fields", () => {
    for (const simulation of getAllSimulations()) {
      const dto = toPublicSimulation(simulation);
      const serialized = JSON.stringify(dto);
      expect(serialized).not.toContain("rolePrompt");
      expect(serialized).not.toContain("graderRubric");
      expect(serialized).not.toContain("hiddenFactors");
    }
  });
});
