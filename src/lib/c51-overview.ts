export type C51Agreement = {
  manager: string;
  client: string;
  agreement: string;
};

/**
 * C5.1 morning agreements are public facts. They are parsed from the generated
 * briefing so the first screen never duplicates scenario facts in JSX.
 */
export function getC51Agreements(briefing: string): C51Agreement[] {
  const matches = briefing.matchAll(/^\* \*\*([^*\n]+?) \/ «([^»\n]+)»:\*\*\s*(.+)$/gm);
  return [...matches].map((match) => ({
    manager: match[1].trim(),
    client: match[2].trim(),
    agreement: match[3].trim().replace(/[;.]$/, "")
  }));
}
