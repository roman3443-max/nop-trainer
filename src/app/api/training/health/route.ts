import { ownerTraining } from "@/lib/owner-training";
import { NextResponse } from "next/server";
import { assertTrainingDatabase, pilotOnly } from "@/lib/training-db";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const { database } = await assertTrainingDatabase();
    return NextResponse.json({
      ok: true,
      training: true,
      database,
      firstOnly: pilotOnly(),
      manualPaid: ownerTraining(),
      mock: process.env.TRAINING_LLM_MODE === "mock",
      model: {
        role: process.env.ROLE_MODEL || null,
        feedback: process.env.GRADER_MODEL || null
      }
    });
  } catch (error) {
    return NextResponse.json({
      ok: false,
      error: error instanceof Error ? error.message : "training_health_failed"
    }, { status: 503 });
  }
}
