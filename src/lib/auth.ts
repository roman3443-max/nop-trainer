import "server-only";

import { createHash, createHmac, randomBytes } from "node:crypto";
import bcrypt from "bcryptjs";
import type { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { resolveClientIp } from "@/lib/client-ip";

export const sessionCookieName =
  process.env.TRAINING_MODE === "1"
    ? process.env.TRAINING_COOKIE_NAME?.trim() || "nop_training_session"
    : "nop_session";
const sessionDays = 30;

export function hashOpaqueValue(value: string) {
  return createHash("sha256").update(value).digest("hex");
}

export function getClientIp(request: NextRequest) {
  return resolveClientIp(request.headers, process.env.TRUST_PROXY === "true");
}

let warnedMissingIpSalt = false;

export function hashIp(ip: string) {
  const salt = process.env.IP_HASH_SALT?.trim();
  if (!salt && process.env.NODE_ENV === "production" && !warnedMissingIpSalt) {
    warnedMissingIpSalt = true;
    console.warn("IP_HASH_SALT is not set; using an unsalted IP hash fallback.");
  }
  return createHmac("sha256", salt || "unsalted-ip-hash").update(ip).digest("hex");
}

export async function clearLoginFailures(input: { normalizedName: string; group: string }) {
  await prisma.loginFailure.deleteMany({
    where: { normalizedName: input.normalizedName, group: input.group }
  });
}

export async function hashPin(pin: string) {
  return bcrypt.hash(pin, 12);
}

export async function verifyPin(pin: string, pinHash: string) {
  return bcrypt.compare(pin, pinHash);
}

export async function createSession(studentId: string) {
  const token = randomBytes(32).toString("base64url");
  const expiresAt = new Date(Date.now() + sessionDays * 24 * 60 * 60 * 1000);
  await prisma.session.create({
    data: {
      tokenHash: hashOpaqueValue(token),
      studentId,
      expiresAt
    }
  });
  return { token, expiresAt };
}

function sessionSameSite(): "lax" | "none" {
  return process.env.COOKIE_SAME_SITE === "none" ? "none" : "lax";
}

function sessionSecure() {
  const explicit = process.env.COOKIE_SECURE?.trim().toLowerCase();
  if (explicit === "true") return true;
  if (explicit === "false") return false;
  // The training pilot is deliberately local HTTP on 127.0.0.1. A Secure
  // cookie can be accepted in-memory by Chromium yet not survive a browser
  // restart on this origin, which looked like a spontaneous logout.
  return process.env.NODE_ENV === "production" && process.env.TRAINING_MODE !== "1";
}

export function setSessionCookie(response: NextResponse, token: string, expiresAt: Date) {
  response.cookies.set(sessionCookieName, token, {
    httpOnly: true,
    secure: sessionSecure(),
    sameSite: sessionSameSite(),
    path: "/",
    expires: expiresAt
  });
}

export function clearSessionCookie(response: NextResponse) {
  response.cookies.set(sessionCookieName, "", {
    httpOnly: true,
    secure: sessionSecure(),
    sameSite: sessionSameSite(),
    path: "/",
    maxAge: 0
  });
}

export async function getSessionStudent(request: NextRequest) {
  const token = request.cookies.get(sessionCookieName)?.value;
  if (!token) {
    return null;
  }
  const session = await prisma.session.findUnique({
    where: { tokenHash: hashOpaqueValue(token) },
    include: { student: true }
  });
  if (!session || session.expiresAt <= new Date()) {
    return null;
  }
  return session.student;
}

export async function deleteSession(request: NextRequest) {
  const token = request.cookies.get(sessionCookieName)?.value;
  if (!token) {
    return;
  }
  await prisma.session.deleteMany({ where: { tokenHash: hashOpaqueValue(token) } });
}

export async function tooManyLoginFailures(input: { normalizedName: string; group: string; ipHash: string }) {
  const since = new Date(Date.now() - 15 * 60 * 1000);
  const [nameFailures, ipFailures] = await Promise.all([
    prisma.loginFailure.count({
      where: {
        normalizedName: input.normalizedName,
        group: input.group,
        createdAt: { gte: since }
      }
    }),
    prisma.loginFailure.count({
      where: {
        ipHash: input.ipHash,
        createdAt: { gte: since }
      }
    })
  ]);
  return nameFailures >= 10 || ipFailures >= 10;
}

export async function tooManyIpFailures(ipHash: string) {
  const since = new Date(Date.now() - 15 * 60 * 1000);
  const failures = await prisma.loginFailure.count({
    where: { ipHash, createdAt: { gte: since } }
  });
  return failures >= 10;
}

export async function recordLoginFailure(input: {
  studentId?: string;
  normalizedName: string;
  group: string;
  ipHash: string;
}) {
  await prisma.loginFailure.create({ data: input });
}
