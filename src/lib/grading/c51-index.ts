export type C51IndexedMessage = {
  index: number;
  role: string;
  speaker: string | null;
  content: string;
  nopTurn: number | null;
  afterStop: boolean;
};

export type C51MessageIndex = {
  messages: C51IndexedMessage[];
  stopIndex: number;
  students: Array<{ turn: number; index: number; message: C51IndexedMessage }>;
  characters: Array<{ index: number; speaker: string | null; message: C51IndexedMessage; nopTurn: number | null }>;
};

export function buildC51MessageIndex(messages: Array<{ role: string; speaker: string | null; content: string }>): C51MessageIndex {
  const stopIndex = messages.findIndex((message) => message.role === "system" && message.content.trim().toUpperCase() === "СТОП");
  const indexed: C51IndexedMessage[] = [];
  let nopTurn = 0;
  let stopped = false;
  for (let index = 0; index < messages.length; index += 1) {
    const message = messages[index];
    const afterStop = stopped;
    let assignedNopTurn: number | null = null;
    if (message.role === "student" && !stopped) {
      nopTurn += 1;
      assignedNopTurn = nopTurn;
    } else if (message.role === "character" && !stopped && nopTurn > 0) {
      assignedNopTurn = nopTurn;
    }
    indexed.push({
      index,
      role: message.role,
      speaker: message.speaker,
      content: message.content,
      nopTurn: assignedNopTurn,
      afterStop
    });
    if (message.role === "system" && message.content.trim().toUpperCase() === "СТОП") stopped = true;
  }
  return {
    messages: indexed,
    stopIndex,
    students: indexed
      .filter((message) => message.role === "student" && message.nopTurn !== null)
      .map((message) => ({ turn: message.nopTurn as number, index: message.index, message })),
    characters: indexed
      .filter((message) => message.role === "character")
      .map((message) => ({ index: message.index, speaker: message.speaker, message, nopTurn: message.nopTurn }))
  };
}
