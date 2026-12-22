import { NextRequest } from "next/server";
import { afterEach, describe, expect, it } from "vitest";
import { middleware } from "../src/middleware";

const oldTraining = process.env.TRAINING_MODE;
const oldAdmin = process.env.ADMIN_PASSWORD;
afterEach(() => {
  if (oldTraining === undefined) delete process.env.TRAINING_MODE;
  else process.env.TRAINING_MODE = oldTraining;
  if (oldAdmin === undefined) delete process.env.ADMIN_PASSWORD;
  else process.env.ADMIN_PASSWORD = oldAdmin;
});

describe("Phase 4.6 — isolated training process routing", () => {
  it("blocks exam start and grading, allows the narrow role-message route", () => {
    process.env.TRAINING_MODE = "1";
    expect(middleware(new NextRequest("http://localhost/api/attempts", { method: "POST" })).status).toBe(404);
    expect(middleware(new NextRequest("http://localhost/api/attempts/x/grade", { method: "POST" })).status).toBe(404);
    expect(middleware(new NextRequest("http://localhost/api/attempts/x/messages", { method: "POST" })).status).toBe(200);
    expect(middleware(new NextRequest("http://localhost/training")).status).toBe(200);
    const root = middleware(new NextRequest("http://127.0.0.1:3110/", { headers: { host: "127.0.0.1:3110" } }));
    expect(root.status).toBe(200);
    expect(root.headers.get("x-middleware-rewrite")).toContain("/training");
  });

  it("keeps admin auth unchanged in the exam app and removes admin from the training process", async () => {
    process.env.TRAINING_MODE = "1";
    process.env.ADMIN_PASSWORD = "admin-test";
    expect(middleware(new NextRequest("http://localhost/admin")).status).toBe(307);
    delete process.env.TRAINING_MODE;
    expect(middleware(new NextRequest("http://localhost/admin")).status).toBe(401);
    const good = middleware(new NextRequest("http://localhost/admin", {
      headers: { authorization: `Basic ${Buffer.from("admin:admin-test").toString("base64")}` }
    }));
    expect(good.status).toBe(200);
  });
});
