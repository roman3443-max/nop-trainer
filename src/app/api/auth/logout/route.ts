import { NextResponse, type NextRequest } from "next/server";
import { clearSessionCookie, deleteSession } from "@/lib/auth";

export const runtime = "nodejs";

export async function POST(request: NextRequest) {
  await deleteSession(request);
  const response = NextResponse.json({ ok: true });
  clearSessionCookie(response);
  return response;
}
