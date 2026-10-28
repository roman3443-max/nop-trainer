import { readFileSync } from "node:fs";
import { resolve } from "node:path";

const baseUrl = (process.env.SMOKE_URL || "http://localhost:3001").replace(/\/$/, "");
const index = JSON.parse(readFileSync(resolve("content/simulations/index.json"), "utf8"));

async function request(path) {
  const response = await fetch(`${baseUrl}${path}`, { redirect: "manual" });
  if (!response.ok) throw new Error(`${path}: HTTP ${response.status}`);
  return response;
}

try {
  await request("/");
  const simulationsResponse = await request("/api/simulations");
  const payload = await simulationsResponse.json();
  if (!Array.isArray(payload.simulations) || payload.simulations.length !== index.length) {
    throw new Error("API каталога вернул неполный набор симуляций.");
  }
  const first = payload.simulations[0];
  if (JSON.stringify(first).includes("rolePrompt") || JSON.stringify(first).includes("СКРЫТО")) {
    throw new Error("Публичный API раскрыл скрытый контент.");
  }
  await request(`/simulations/${first.id}`);
  await request("/login");
  console.log(`Smoke OK: ${payload.simulations.length} simulations, public API and core pages reachable at ${baseUrl}`);
} catch (error) {
  console.error(`Smoke failed: ${error instanceof Error ? error.message : String(error)}`);
  process.exitCode = 1;
}
