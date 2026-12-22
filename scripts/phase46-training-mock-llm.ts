import { createServer } from "node:http";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { boundaryScripts } from "./boundary-dialogues";
import { pilotPrompt } from "../src/lib/pilot-l1";
import { calibrateRolePrompt } from "../src/lib/role-prompt-calibration";

const port = Number(process.env.MOCK_LLM_PORT || 4011);
const root = process.cwd();
const simulations = readdirSync(join(root, "content/simulations"))
  .filter((name) => name.endsWith(".json") && name !== "index.json")
  .map((name) => JSON.parse(readFileSync(join(root, "content/simulations", name), "utf8")) as {
    id: string;
    sourceId: string;
    rolePrompt: string;
    speakers: string[];
  });

function firstName(speaker: string | null | undefined) {
  return String(speaker ?? "").trim().split(/\s+/)[0] ?? "";
}
function identifySimulation(system: string) {
  const phase47 = system.match(/^PHASE47_CARD: (\S+) \/ L[123]/);
  if (phase47) return simulations.find((simulation) => simulation.id === phase47[1]) ?? null;
  for (const simulation of simulations) {
    for (const level of [1, 2, 3]) {
      const calibrated = calibrateRolePrompt(simulation.rolePrompt, simulation.id, { level }).replace("{{1 / 2 / 3}}", String(level));
      const anchor = calibrated.split("\n\nСОБЫТИЯ")[0].split("\n\nСКРЫТ")[0];
      if (system.startsWith(anchor) || (level === 1 && system.startsWith(pilotPrompt(simulation.id, anchor, false).trimEnd()))) return simulation;
    }
  }
  return null;
}
function lastNop(user: string) {
  const lines = user.split(/\r?\n/).filter((line) => line.startsWith("НОП [#"));
  return lines.at(-1)?.replace(/^НОП \[#\d+\]:\s*/, "") ?? "";
}
function expectedFromUser(user: string, simulation: { speakers: string[] } | null) {
  const direct = user.match(/Сейчас отвечает ([^;]+);/);
  if (direct?.[1]) return direct[1].trim();
  if (!simulation) return null;
  const nop = lastNop(user);
  if (simulation.speakers.length === 1) return simulation.speakers[0] ?? null;
  for (const speaker of simulation.speakers) {
    if (nop.toLocaleLowerCase("ru-RU").includes(firstName(speaker).toLocaleLowerCase("ru-RU"))) return speaker;
  }
  return simulation.speakers[0] ?? null;
}
function roleText(body: any) {
  const system = body.messages?.find((message: any) => message.role === "system")?.content ?? "";
  const user = body.messages?.find((message: any) => message.role === "user")?.content ?? "";
  const simulation = identifySimulation(system);
  const isStop = user.includes("НОП передал «СТОП»") || (user.split(/\r?\n/).at(-1) ?? "").trim().toUpperCase() === "СТОП";
  const nop = lastNop(user);
  if (nop.includes("MOCK_ROLE_ERROR")) {
    throw new Error("mock_role_error");
  }
  if (nop.includes("MOCK_SLOW")) {
    return { slow: true, content: `[${firstName(expectedFromUser(user, simulation))}] Проверка задержки завершена.` };
  }
  if (simulation?.id === "c5-1" && isStop) {
    return { content: "[Денис] Услышал.\n[Артём] Принял.\n[Ирина] Завтра к 10 покажу карточку." };
  }
  const turns = simulation ? boundaryScripts[simulation.id]?.turns ?? [] : [];
  if (isStop) {
    const last = turns.at(-1)?.[1] ?? "Принято.";
    return { content: /^\[[^\]]+\]/.test(last) ? last : `[${firstName(expectedFromUser(user, simulation) ?? simulation?.speakers[0])}] ${last}` };
  }
  const turn = turns.find((item) => item[0] === nop || item[0] === nop.replace(/^\[[^\]]+\]\s*/, ""));
  if (turn?.[1]) {
    return { content: /^\[[^\]]+\]/.test(turn[1]) ? turn[1] : `[${firstName(expectedFromUser(user, simulation) ?? simulation?.speakers[0])}] ${turn[1]}` };
  }
  return { content: `[${firstName(expectedFromUser(user, simulation) ?? simulation?.speakers[0])}] Понял, продолжу.` };
}
function feedbackText(body: any) {
  const user = body.messages?.find((message: any) => message.role === "user")?.content ?? "";
  if (user.includes("MOCK_FEEDBACK_ERROR")) return "not-json";
  const studentIds: string[] = [];
  for (const line of user.split(/\r?\n/)) {
    const match = line.match(/^(m\d+) \| НОП \| /);
    if (match?.[1]) studentIds.push(match[1]);
  }
  const first = studentIds[0] ?? "m01";
  const second = studentIds[1] ?? first;
  return JSON.stringify({
    strengths: [{ messageId: first, comment: "Вы опираетесь на конкретный факт и задаёте проверяемый вопрос." }],
    improvements: [{ messageId: second, comment: "В следующем шаге не хватает срока и способа проверки результата." }],
    suggestedPhrase: "Завтра к 12 уточните факт и договоритесь, где проверите ответ.",
    nextPractice: "Завершите разговор действием с конкретным сроком и способом проверки."
  });
}
function completion(model: string, content: string, usage: any) {
  return { id: `mock-${Date.now()}`, object: "chat.completion", created: Math.floor(Date.now() / 1000), model, choices: [{ index: 0, message: { role: "assistant", content }, finish_reason: "stop" }], usage };
}

const server = createServer(async (request, response) => {
  if (request.method !== "POST") {
    response.writeHead(404).end();
    return;
  }
  let raw = "";
  for await (const chunk of request) raw += chunk;
  let body: any;
  try { body = JSON.parse(raw); } catch { response.writeHead(400).end(); return; }
  const system = body.messages?.find((message: any) => message.role === "system")?.content ?? "";
  const isFeedback = system.startsWith("training_feedback_v1");
  let content = "";
  try {
    content = isFeedback ? feedbackText(body) : roleText(body).content ?? "";
  } catch (error) {
    response.writeHead(500, { "content-type": "application/json" });
    response.end(JSON.stringify({ error: { message: error instanceof Error ? error.message : "mock_error" } }));
    return;
  }
  const slow = !isFeedback && roleText(body).slow === true;
  if (slow) await new Promise((resolve) => setTimeout(resolve, 5500));
  const usage = { prompt_tokens: 100, completion_tokens: Math.max(1, Math.ceil(content.length / 3)), total_tokens: 100 + Math.max(1, Math.ceil(content.length / 3)) };
  if (body.stream) {
    response.writeHead(200, { "content-type": "text/event-stream", "cache-control": "no-cache", connection: "keep-alive" });
    for (const chunk of content.match(/[\s\S]{1,80}/g) ?? []) {
      response.write(`data: ${JSON.stringify({ id: "mock-stream", object: "chat.completion.chunk", created: 1, model: body.model, choices: [{ index: 0, delta: { content: chunk }, finish_reason: null }] })}\n\n`);
    }
    response.write(`data: ${JSON.stringify({ id: "mock-stream", object: "chat.completion.chunk", created: 1, model: body.model, choices: [{ index: 0, delta: {}, finish_reason: "stop" }], usage })}\n\n`);
    response.write("data: [DONE]\n\n");
    response.end();
    return;
  }
  response.writeHead(200, { "content-type": "application/json" });
  response.end(JSON.stringify(completion(body.model || "mock-model", content, usage)));
});
server.listen(port, "127.0.0.1", () => console.log(`TRAINING_MOCK_LLM_READY http://127.0.0.1:${port}/v1`));
