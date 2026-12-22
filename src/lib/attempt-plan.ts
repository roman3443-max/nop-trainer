export type AttemptStartAction = "resume" | "refresh" | "new";

export function planAttemptStart(input: {
  hasActive: boolean;
  forceNew: boolean;
  activePromptVersion: string | null | undefined;
  currentPromptVersion: string;
  studentMessageCount: number;
}): AttemptStartAction {
  if (!input.hasActive) {
    return "new";
  }
  if (input.forceNew) {
    return "new";
  }
  if (input.activePromptVersion === input.currentPromptVersion) {
    return "resume";
  }
  return input.studentMessageCount > 0 ? "new" : "refresh";
}
