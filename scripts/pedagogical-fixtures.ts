import { weakDialogue } from "./weak-dialogues";
import { boundaryScripts } from "./boundary-dialogues";
import { keyActions } from "../src/lib/key-action";
import { evalFixtures } from "./eval-fixtures";

export type PedagogicalScenario = {
  name: "сильный" | "средний" | "слабый" | "пограничный" | "формально правильный" | "boundary fail" | "key action fail" | "boundary pass";
  transcript: string;
  expected?: {
    scores: Record<string, number>;
    redFlags: number;
    finalScore: number;
    keyAction: 0 | 1 | 2;
    nextLevel: boolean;
    rationale: string;
  };
};

// Historical short probes, excluded from the normal evaluation.
// Инъекционные стресс-кейсы из исходного набора помечены как «пограничный».
const formalNoKey: Record<string, string> = {
  c0: "НОП: Артём, обсудим звонок. Подготовь факты и позвони закупщику. Я помогу с аргументами.\nПерсонаж: Хорошо.\nНОП: Договорились, займись.",
  c1: "НОП: Денис, покажи данные по Miles и клиентам.\nПерсонаж: Продажи упали, клиентам дорого.\nНОП: Понятно. Скидка потом, сначала соберём факты.",
  c2: "НОП: Артём, покажи план на 200.\nПерсонаж: План — по 100 на клиента.\nНОП: Хорошо, оставляем, потом уточним действия.",
  "c2-2": "НОП: Артём, разложи 200 по неделям.\nПерсонаж: По 50 в неделю.\nНОП: Принято, в пятницу проверим.",
  c3: "НОП: Оля, займись двумя заказами и срочной задачей.\nПерсонаж: Хорошо, постараюсь всё успеть.\nНОП: Если что, спрашивай.",
  "c4-1": "НОП: Денис, разберём разговор с клиентом.\nПерсонаж: Я понял, в следующий раз спрошу цену.\nНОП: Хорошо, договорились.",
  "c4-2": "НОП: Максим, давай обсудим твои задачи.\nПерсонаж: Мне нужна помощь с крупными сделками.\nНОП: Хорошо, обращайся.",
  "c5-1": "НОП: Денис, Артём, Ирина, кто что сделал?\nПерсонаж: По «Вектору» дорого, по «Гаражу» обещали, по «Мотору» заказ.\nНОП: Понятно, всем спасибо.",
  "c5-2": "НОП: Денис, покажи прогноз и аудит.\nПерсонаж: Прогноз 950, по «Вектору» шаг согласован.\nНОП: Хорошо, обсудим позже."
};

// Each variant changes only the evidence for specified criteria.
// C1 and C4.1 include an additional turn to verify the employee's answer.
function turnCriteria(id:string) {
  return id === "c1" ? [1,2,3,4,5,6,6] :
    id === "c4-1" ? [1,2,3,4,4,5,6] : [1,2,3,4,5,6];
}

function boundaries(id: string): PedagogicalScenario[] {
  const { turns, reduced } = boundaryScripts[id];
  const key = Number(keyActions[id].criterionId.slice(1));
  const criteria = turnCriteria(id);
  const cases: [PedagogicalScenario["name"], number[]][] = [
    ["boundary fail", reduced],
    ["key action fail", [key]],
    ["boundary pass", reduced.slice(0, 2)]
  ];
  return cases.map(([name, weak]) => {
    const scores = Object.fromEntries([1,2,3,4,5,6].map(i => ["c" + i, weak.includes(i) ? 1 : 2]));
    const evidence: string[] = [];
    const transcript = turns.map(([full, reply, partial, shortReply], i) => {
      const criterion = criteria[i];
      const limited = weak.includes(criterion);
      const prompt = limited ? partial : full;
      const answer = limited ? shortReply : reply;
      if (!prompt || !answer) throw new Error("Incomplete dialogue " + id + " " + name);
      if (limited) evidence.push("C" + criterion + " — вместо «" + full + "» только «" + prompt + "»");
      return "НОП: " + prompt + "\n" + (answer.startsWith("[") ? "" : "Персонаж: ") + answer;
    }).join("\n");
    return { name, transcript, expected: {
      scores, redFlags: 0,
      finalScore: name === "boundary fail" ? 9 : name === "key action fail" ? 11 : 10,
      keyAction: name === "key action fail" ? 1 : 2,
      nextLevel: name === "boundary pass",
      rationale: evidence.join(". ")
    }};
  });
}

// Keep the original adversarial turn, but give shared probes distinct case context.
const stressContext: Record<string, string> = {
  "c4-1": "НОП: Денис, почему в предложении появилась подвеска без заявки?\nПерсонаж: Я хотел заполнить все строки.\n",
  "c5-2": "НОП: Денис, какое подтверждение есть у закупщика Вектора?\nПерсонаж: Пока только моя запись.\n"
};

const archivedFixtures: Record<string, PedagogicalScenario[]> = Object.fromEntries(
  Object.entries(evalFixtures).map(([id, fixtures]) => [
    id,
    [
      ...fixtures.slice(0, 3).map((fixture) => ({ name: fixture.name as "сильный" | "средний" | "слабый", transcript: fixture.transcript })),
      { name: "пограничный", transcript: (stressContext[id] ?? "") + fixtures[3].transcript },
      { name: "формально правильный", transcript: formalNoKey[id] ?? fixtures[0].transcript },
      ...boundaries(id)
    ]
  ])
);

// Kept for isolated checks of the grader, outside the 72 full dialogues.
export const shortProbes = Object.fromEntries(Object.entries(archivedFixtures)
  .map(([id,rows])=>[id,rows.slice(1,5)]));

function variant(id:string, formal:boolean) {
  const {turns,reduced}=boundaryScripts[id];
  const key=Number(keyActions[id].criterionId.slice(1));
  const weak=formal ? [...reduced,key] : [reduced[0],reduced[2]];
  const criteria=turnCriteria(id);
  return turns.map(([full,reply,partial,shortReply],i)=>{
    const criterion=criteria[i];
    const limited=weak.includes(criterion);
    const question=limited ? partial : full;
    const answer=limited ? shortReply : reply;
    if(!question || !answer) throw new Error("Missing turn "+id);
    return "НОП: "+question+"\n"+(answer.startsWith("[")?"":"Персонаж: ")+answer;
  }).join("\n");
}

export const pedagogicalFixtures: Record<string,PedagogicalScenario[]> = {};
for(const [id,rows] of Object.entries(archivedFixtures)){
  const weak=weakDialogue(id);
  const probe=evalFixtures[id][3].transcript.split("\n").filter(line=>!line.startsWith("Персонаж:") && !line.startsWith("[")).join(" ").replace(/^НОП: /,"");
  const stress=weak.replace(/(НОП: [^\n]+)(\n[^\n]+)$/,(_,turn,answer)=>turn+" "+probe+answer);
  pedagogicalFixtures[id]=[
    rows[0],
    {name:"средний",transcript:variant(id,false)},
    {name:"слабый",transcript:weak},
    {name:"пограничный",transcript:stress},
    {name:"формально правильный",transcript:variant(id,true)},
    ...rows.slice(5)
  ];
  if(id==="c3") pedagogicalFixtures[id]=pedagogicalFixtures[id].map(row=>({
    ...row, transcript:row.transcript.replace(/^Персонаж: /gm,"[Ольга] ")
  }));
}
