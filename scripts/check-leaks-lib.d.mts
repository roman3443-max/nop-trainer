export const forbiddenMarkers: string[];
export function scanDirectory(
  dir: string,
  options?: { strict?: boolean }
): { skipped: boolean; files: number; hits: string[] };
