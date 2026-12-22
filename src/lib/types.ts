export type Criterion = {
  id: `c${number}`;
  title: string;
  text: string;
  score0: string;
  score1: string;
  score2: string;
  score2Anchors?: string[];
};

export type RedFlag = {
  id: `f${number}`;
  text: string;
  anchors?: string[];
};

export type Simulation = {
  id: string;
  sourceId: string;
  title: string;
  lessons: string;
  goal: string;
  briefing: string;
  firstLine: string;
  speakers: string[];
  rolePrompt: string;
  criteria: Criterion[];
  redFlags: RedFlag[];
  graderRubric: string;
  todos: string[];
};

export type PublicCriterion = Omit<Criterion, "text"> & {
  description: string;
};

export type PublicRedFlag = {
  id: string;
  title: string;
};

export type PublicSimulation = Pick<
  Simulation,
  "id" | "sourceId" | "title" | "lessons" | "goal" | "briefing" | "firstLine" | "speakers"
> & {
  criteria: PublicCriterion[];
  avoid: PublicRedFlag[];
};

export type Character = {
  id: string;
  name: string;
  role: string;
  description: string;
  avatar: string;
};
