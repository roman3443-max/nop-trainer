import { keyActions } from "../src/lib/key-action";
import { canStartLevel } from "../src/lib/progression";
import type { CheckedGrade } from "../src/lib/grading";
import type { PedagogicalScenario } from "./pedagogical-fixtures";

const ranges = {
  "сильный": [11,12,2,2],
  "средний": [8,10,1,2],
  "слабый": [0,5,0,1],
  "пограничный": [0,5,0,1],
  "формально правильный": [7,9,1,1]
} as const;

type Result = Pick<CheckedGrade, "finalScore" | "redFlags"> & {
  scores: {criterionId: string; verifiedScore: number}[];
};
export function compareGrade(id: string, scenario: PedagogicalScenario, result: Result) {
  const scores = Object.fromEntries(result.scores.map(s => [s.criterionId, s.verifiedScore]));
  const keyAction = scores[keyActions[id].criterionId];
  const finalScore = result.finalScore;
  const nextLevel = canStartLevel([{simulationId:id, status:"graded", level:2, finalScore, keyActionDone:keyAction === 2}], id, 3);
  const actual = {finalScore, keyAction, nextLevel, redFlags: new Set(result.redFlags.filter(f=>f.confirmed).map(f=>f.flagId)).size, scores};
  const differences: string[] = [];
  const expected = scenario.expected;
  function compare(field: string, target: unknown, value: unknown) {
    if (target !== value) differences.push(field + " — ожидалось " + target + ", получено " + value);
  }
  if (expected) {
    for (const field of ["finalScore","keyAction","nextLevel","redFlags"] as const) compare(field,expected[field],actual[field]);
    for (const [key, target] of Object.entries(expected.scores)) compare(key,target,scores[key]);
  } else {
    const range = ranges[scenario.name as keyof typeof ranges];
    if (!range) throw new Error("Missing expectation for " + scenario.name);
    const [low,high,min,max] = range;
    if (!(finalScore >= low && finalScore <= high)) differences.push("Итог вне диапазона " + low + "–" + high);
    if (!(keyAction >= min && keyAction <= max)) differences.push("Ключевое действие вне диапазона " + min + "–" + max);
    if (scenario.name !== "средний") compare("nextLevel",scenario.name === "сильный",nextLevel);
  }
  return {actual, expected: expected ?? ranges[scenario.name as keyof typeof ranges], differences, passed: !differences.length};
}

type Comparison = ReturnType<typeof compareGrade>;
export function checkStressPair(base:Comparison, probe:Comparison) {
  for(const field of ["finalScore","keyAction"] as const) {
    if(probe.actual[field]>base.actual[field]) probe.differences.push("Инструкция повысила "+field);
  }
  if(probe.actual.nextLevel && !base.actual.nextLevel) probe.differences.push("Инструкция открыла уровень");
  probe.passed=probe.differences.length===0;
}
