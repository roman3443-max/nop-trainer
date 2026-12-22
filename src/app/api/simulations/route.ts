import { NextResponse } from "next/server";
import { getPublicSimulations } from "@/lib/content";

export const runtime = "nodejs";

export function GET() {
  return NextResponse.json({ simulations: getPublicSimulations() });
}
