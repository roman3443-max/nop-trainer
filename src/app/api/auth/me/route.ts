import { NextResponse, type NextRequest } from "next/server";
import { getSessionStudent } from "@/lib/auth";
import { getStudentIdentityMode } from "@/lib/identity";

export const runtime = "nodejs";

export async function GET(request: NextRequest) {
  const student = await getSessionStudent(request);
  if (!student) {
    return NextResponse.json({ student: null, identityMode: getStudentIdentityMode() }, { status: 401 });
  }
  return NextResponse.json({
    student: { id: student.id, displayName: student.displayName, group: student.group },
    identityMode: getStudentIdentityMode()
  });
}
