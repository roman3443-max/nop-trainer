import { createHash, randomUUID } from "node:crypto";
import { NextRequest } from "next/server";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { prisma } from "../../src/lib/db";
import { getSimulation } from "../../src/lib/content";
import { ROLE_STREAM_ERROR_PREFIX } from "../../src/lib/role-stream";

const mocks = vi.hoisted(() => ({ createRoleStream: vi.fn() }));

vi.mock("@/lib/llm", () => ({
  llmConfig: { provider: "chat", roleModel: "test-role", graderModel: "test-grader", chatJsonMode: "json_object" },
  hasLlmKey: () => true,
  getMissingLlmKeyMessage: () => "missing key",
  createRoleStream: mocks.createRoleStream,
  createChatGraderResponse: vi.fn(),
  getOpenAIClient: vi.fn(),
  getLlmErrorCode: (_error: unknown, fallback: string) => fallback,
  getLlmUserMessage: (_error: unknown, fallback: string) => fallback
}));

const { POST: sendMessage } = await import("../../src/app/api/attempts/[attemptId]/messages/route");

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
const tokenHash = (token: string) => createHash("sha256").update(token).digest("hex");

function stream(text: string) {
  return (async function* () {
    yield { type: "delta" as const, delta: text };
    yield { type: "completed" as const, usage: { input_tokens: 12, output_tokens: 8, total_tokens: 20 } };
  })();
}

async function session() {
  const student = await prisma.student.create({
    data: { displayName: `Role ${randomUUID()}`, normalizedName: `role-${randomUUID()}`, group: "integration", pinHash: "not-used" }
  });
  const token = randomUUID();
  await prisma.session.create({ data: { tokenHash: tokenHash(token), studentId: student.id, expiresAt: new Date(Date.now() + 60_000) } });
  return { student, token };
}

async function attempt(studentId: string, simulationId: string, level = 1, studentMessages = 0) {
  const simulation = getSimulation(simulationId);
  const created = await prisma.attempt.create({
    data: {
      studentId, simulationId: simulation.id, sourceSimulationId: simulation.sourceId, level, status: "active",
      promptVersion: "integration", rulesVersion: 2,
      messages: {
        create: Array.from({ length: studentMessages }, (_, index) => ({
          role: "student" as const, speaker: null, content: "Проверяю.", turn: index + 1
        }))
      }
    }
  });
  if (studentMessages) {
    await prisma.message.updateMany({ where: { attemptId: created.id }, data: { createdAt: new Date(Date.now() - 10_000) } });
  }
  return { attempt: created, simulation };
}

function request(attemptId: string, token: string, content: string) {
  return new NextRequest(`http://localhost/api/attempts/${attemptId}/messages`, {
    method: "POST", headers: { "content-type": "application/json", cookie: `nop_session=${token}` }, body: JSON.stringify({ content })
  });
}

async function send(attemptId: string, token: string, content: string) {
  const response = await sendMessage(request(attemptId, token, content), { params: Promise.resolve({ attemptId }) });
  return { response, body: await response.text() };
}

function promptOfLastCall() {
  const call = mocks.createRoleStream.mock.calls.at(-1)?.[0] as { instructions: string; prompt: string } | undefined;
  if (!call) throw new Error("LLM was not called");
  return call;
}

function firstTag(speakers: string[]) {
  return `[${speakers[0].split(" ")[0]}]`;
}

beforeAll(() => {
  mocks.createRoleStream.mockImplementation(async () => stream("Проверяю."));
});
afterAll(async () => { await prisma.$disconnect(); });

describe("R09–R11 addressing through the real route", () => {
  it("R09 routes a C3 mention without a tag to Olga", async () => {
    const { student, token } = await session();
    const { attempt: a, simulation } = await attempt(student.id, "c3");
    mocks.createRoleStream.mockClear().mockImplementation(async () => stream("[Ольга] Проверю факты."));
    const { response, body } = await send(a.id, token, "Наталья в курсе нашего процесса?");
    expect(response.status).toBe(200);
    expect(body).toContain("Проверю факты.");
    expect(promptOfLastCall().prompt).toContain("Сейчас отвечает Ольга Белова");
    void simulation;
  });

  it("R10 returns C3 to Olga after a tagged Natalia turn", async () => {
    const { student, token } = await session();
    const { attempt: a } = await attempt(student.id, "c3");
    mocks.createRoleStream.mockClear().mockImplementation(async () => stream("[Наталья] Приму запрос."));
    await send(a.id, token, "[Наталья] Прими запрос.");
    await prisma.message.updateMany({ where: { attemptId: a.id, role: "student" }, data: { createdAt: new Date(Date.now() - 10_000) } });
    mocks.createRoleStream.mockClear().mockImplementation(async () => stream("[Ольга] Продолжаю."));
    const { response, body } = await send(a.id, token, "Что дальше?");
    expect(response.status).toBe(200);
    expect(body).toContain("Продолжаю.");
    expect(promptOfLastCall().prompt).toContain("Сейчас отвечает Ольга Белова");
  });

  it("R11 resolves Denis even when Irina is mentioned later", async () => {
    const { student, token } = await session();
    const { attempt: a } = await attempt(student.id, "c5-1");
    mocks.createRoleStream.mockClear().mockImplementation(async () => stream("[Денис] Проверю."));
    const { response, body } = await send(a.id, token, "Денис, уточни, что Ирина сообщила");
    expect(response.status).toBe(200);
    expect(body).toContain("Проверю.");
    expect(promptOfLastCall().prompt).toContain("Сейчас отвечает Денис Орлов");
  });
});

describe("R12–R24 C5.1 response validation and failure handling", () => {
  for (const [name, raw] of [
    ["R12 two speakers", "[Денис] Проверю. [Ирина] И я проверю."],
    ["R13 unknown speaker", "[Сергей] Проверю."],
    ["R14 wrong known speaker", "[Ирина] Проверю."]
  ] as const) {
    it(`${name} is rejected without partial persistence`, async () => {
      const { student, token } = await session();
      const { attempt: a } = await attempt(student.id, "c5-1");
      mocks.createRoleStream.mockClear().mockImplementation(async () => stream(raw));
      const { response, body } = await send(a.id, token, "Денис, уточни срок");
      expect(response.status).toBe(200);
      expect(body.startsWith(ROLE_STREAM_ERROR_PREFIX)).toBe(true);
      expect(body).toContain("Не удалось получить корректный ответ сотрудника");
      expect(await prisma.message.count({ where: { attemptId: a.id } })).toBe(0);
      const current = await prisma.attempt.findUniqueOrThrow({ where: { id: a.id } });
      expect(current.status).toBe("active");
      expect(current.inFlight).toBe(false);
      expect(await prisma.grade.count({ where: { attemptId: a.id } })).toBe(0);
    });
  }

  it("R15 accepts a correct three-person STOP", async () => {
    const { student, token } = await session();
    const { attempt: a } = await attempt(student.id, "c5-1", 1, 6);
    mocks.createRoleStream.mockClear().mockImplementation(async () => stream(
      "[Денис] По «Вектору» проверю оплату.\n[Артём] По «Гаражу» уточню дату.\n[Ирина] По «Мотору» заказ подтверждён."
    ));
    const { response, body } = await send(a.id, token, "СТОП");
    expect(response.status).toBe(200);
    expect(body).toContain("По «Мотору» заказ подтверждён.");
    expect(await prisma.message.count({ where: { attemptId: a.id, role: "character" } })).toBe(3);
    expect(await prisma.message.count({ where: { attemptId: a.id, role: "student" } })).toBe(6);
    const current = await prisma.attempt.findUniqueOrThrow({ where: { id: a.id } });
    expect(current.status).toBe("finished");
    expect(current.inFlight).toBe(false);
  });

  for (const [name, raw] of [
    ["R16 two employees", "[Денис] Готово.\n[Ирина] Готово."],
    ["R17 duplicate employee", "[Денис] Готово.\n[Денис] Готово ещё раз.\n[Ирина] Готово."],
    ["R18 empty last reply", "[Денис] Готово.\n[Артём] Готово.\n[Ирина] "],
    ["R19 unknown employee", "[Денис] Готово.\n[Артём] Готово.\n[Сергей] Готово."]
  ] as const) {
    it(`${name} STOP is rejected and does not finish`, async () => {
      const { student, token } = await session();
      const { attempt: a } = await attempt(student.id, "c5-1", 1, 6);
      mocks.createRoleStream.mockClear().mockImplementation(async () => stream(raw));
      const { response, body } = await send(a.id, token, "СТОП");
      expect(response.status).toBe(200);
      expect(body.startsWith(ROLE_STREAM_ERROR_PREFIX)).toBe(true);
      expect(body).toContain("Не удалось завершить разговор");
      expect(await prisma.message.count({ where: { attemptId: a.id, role: "character" } })).toBe(0);
      expect(await prisma.message.count({ where: { attemptId: a.id, role: "student" } })).toBe(6);
      expect(await prisma.message.count({ where: { attemptId: a.id, role: "system" } })).toBe(0);
      expect((await prisma.attempt.findUniqueOrThrow({ where: { id: a.id } })).status).toBe("active");
      expect((await prisma.attempt.findUniqueOrThrow({ where: { id: a.id } })).inFlight).toBe(false);
    });
  }

  it("R20 retries a failed STOP successfully; R21 releases the lock; R22 has no partial replies; R23 accounts for both calls", async () => {
    const { student, token } = await session();
    const { attempt: a } = await attempt(student.id, "c5-1", 1, 6);
    mocks.createRoleStream.mockClear().mockImplementationOnce(async () => stream("[Денис] Готово.\n[Ирина] Готово."))
      .mockImplementation(async () => stream("[Денис] Готово.\n[Артём] Готово.\n[Ирина] Готово."));
    const first = await send(a.id, token, "СТОП");
    expect(first.body.startsWith(ROLE_STREAM_ERROR_PREFIX)).toBe(true);
    expect((await prisma.attempt.findUniqueOrThrow({ where: { id: a.id } })).inFlight).toBe(false);
    expect(await prisma.message.count({ where: { attemptId: a.id, role: "character" } })).toBe(0);
    const second = await send(a.id, token, "СТОП");
    expect(second.response.status).toBe(200);
    expect(second.body).toContain("Готово.");
    expect((await prisma.attempt.findUniqueOrThrow({ where: { id: a.id } })).status).toBe("finished");
    expect(await prisma.message.count({ where: { attemptId: a.id, role: "character" } })).toBe(3);
    const calls = await prisma.llmCall.findMany({ where: { attemptId: a.id } });
    expect(calls).toHaveLength(2);
    expect(calls.filter((call) => call.error === "role_response_invalid")).toHaveLength(1);
  });

  it("R24 does not delete a newer owner's state when the stale validation loses the lock", async () => {
    const { student, token } = await session();
    const { attempt: a } = await attempt(student.id, "c5-1");
    let releaseA: (() => void) | undefined;
    const pending = new Promise<void>((resolve) => { releaseA = resolve; });
    mocks.createRoleStream.mockClear()
      .mockImplementationOnce(async () => (async function* () {
        yield { type: "delta" as const, delta: "[Денис] Старый ответ. [Ирина] Лишнее." };
        await pending;
        yield { type: "completed" as const, usage: { input_tokens: 1, output_tokens: 1, total_tokens: 2 } };
      })())
      .mockImplementation(async () => stream("[Денис] Новый ответ."));
    const first = send(a.id, token, "Старая реплика");
    await new Promise((resolve) => setTimeout(resolve, 100));
    await prisma.message.updateMany({ where: { attemptId: a.id, role: "student" }, data: { createdAt: new Date(Date.now() - 10_000) } });
    await prisma.attempt.update({ where: { id: a.id }, data: { inFlightAt: new Date(Date.now() - 3 * 60 * 1000) } });
    const second = await send(a.id, token, "Новая реплика");
    expect(second.response.status).toBe(200);
    releaseA?.();
    await first.catch(() => undefined);
    const messages = await prisma.message.findMany({ where: { attemptId: a.id } });
    expect(messages.some((message) => message.content === "Новый ответ.")).toBe(true);
    expect(messages.some((message) => message.content === "Старый ответ.")).toBe(false);
  });
});

describe("R25–R28 deterministic event sequencing", () => {
  it("R25 restores C2.2 events from saved messages and R26 skips event 3 at level 1", async () => {
    const { student, token } = await session();
    const { attempt: level1, simulation } = await attempt(student.id, "c2-2", 1, 4);
    mocks.createRoleStream.mockClear().mockImplementation(async () => stream(`${firstTag(simulation.speakers)} Принято.`));
    const first = await send(level1.id, token, "Пятая реплика");
    expect(first.response.status).toBe(200);
    expect(promptOfLastCall().instructions).toContain("событие 4");
    expect(promptOfLastCall().instructions).not.toContain("событие 3");

    const { attempt: level2 } = await attempt(student.id, "c2-2", 2, 3);
    mocks.createRoleStream.mockClear().mockImplementation(async () => stream(`${firstTag(simulation.speakers)} Принято.`));
    await send(level2.id, token, "Четвёртая реплика");
    expect(promptOfLastCall().instructions).toContain("событие 2");
    await prisma.message.updateMany({ where: { attemptId: level2.id, role: "student" }, data: { createdAt: new Date(Date.now() - 10_000) } });
    mocks.createRoleStream.mockClear().mockImplementation(async () => stream(`${firstTag(simulation.speakers)} Принято.`));
    await send(level2.id, token, "Пятая реплика");
    expect(promptOfLastCall().instructions).toContain("событие 3");
  });

  it("R27 defers the C3 urgent event when Natalia is called on the fourth turn", async () => {
    const { student, token } = await session();
    const { attempt: a } = await attempt(student.id, "c3", 1, 3);
    mocks.createRoleStream.mockClear().mockImplementation(async () => stream("[Наталья] Приму запрос."));
    await send(a.id, token, "[Наталья] Прими запрос.");
    expect(promptOfLastCall().instructions).toContain("остаётся ожидающей");
    await prisma.message.updateMany({ where: { attemptId: a.id, role: "student" }, data: { createdAt: new Date(Date.now() - 10_000) } });
    mocks.createRoleStream.mockClear().mockImplementation(async () => stream("[Ольга] Сейчас сообщу о срочной задаче."));
    await send(a.id, token, "Что дальше?");
    expect(promptOfLastCall().instructions).toContain("введи её сейчас");
  });

  it("R28 does not repeat the C3 event after it was introduced", async () => {
    const { student, token } = await session();
    const { attempt: a } = await attempt(student.id, "c3", 1, 3);
    await prisma.message.create({
      data: { attemptId: a.id, role: "character", speaker: "Ольга Белова", content: "В 10:15 приходит срочная задача.", turn: 4 }
    });
    mocks.createRoleStream.mockClear().mockImplementation(async () => stream("[Ольга] Принято."));
    const { response } = await send(a.id, token, "Что дальше?");
    expect(response.status).toBe(200);
    expect(promptOfLastCall().instructions).toContain("уже введена");
  });

  it("C3 completion before an unintroduced urgent event still follows the existing finish rules", async () => {
    const { student, token } = await session();
    const { attempt: a } = await attempt(student.id, "c3", 1, 6);
    mocks.createRoleStream.mockClear().mockImplementation(async () => stream("[Ольга] Принято, завершаем."));
    const { response, body } = await send(a.id, token, "СТОП");
    expect(response.status).toBe(200);
    expect(body).toContain("завершаем");
    expect((await prisma.attempt.findUniqueOrThrow({ where: { id: a.id } })).status).toBe("finished");
    expect(await prisma.grade.count({ where: { attemptId: a.id } })).toBe(0);
  });
});
