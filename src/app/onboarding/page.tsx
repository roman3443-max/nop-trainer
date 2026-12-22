import { ownerTraining } from "@/lib/owner-training";
import { redirect } from "next/navigation";
import { OnboardingClient } from "@/app/onboarding/onboarding-client";
import { getCharacters, getLegend } from "@/lib/content";
import { getCurrentStudentFromCookies } from "@/lib/current-student";

export default async function OnboardingPage({ searchParams }: { searchParams: Promise<{ revisit?: string }> }) {
  const student = await getCurrentStudentFromCookies();
  if (!student) redirect("/login");
  const { revisit } = await searchParams;
  if (student.onboardingSeenAt && revisit !== "1") redirect("/");
  return (
    <OnboardingClient manualPaid={ownerTraining()}
      characters={getCharacters()}
      legend={getLegend()}
      finishHref={process.env.TRAINING_MODE === "1" ? "/training" : "/"}
    />
  );
}
