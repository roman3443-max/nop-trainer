import { describe, expect, it } from "vitest";
import { compareGrade } from "../scripts/compare-grade";
import { pedagogicalFixtures } from "../scripts/pedagogical-fixtures";
import { passingAttempt } from "../src/lib/progression";
import { keyActions } from "../src/lib/key-action";

describe("Phase 3.2", () => {
  it("requires a single qualifying attempt for the route", () => {
    const a = {simulationId:"c2",level:1,status:"graded",finalScore:10,keyActionDone:false};
    expect(passingAttempt([a,{...a,finalScore:9,keyActionDone:true}],"c2",1)).toBe(false);
    expect(passingAttempt([{...a,keyActionDone:true}],"c2",1)).toBe(true);
  });
  it("has 72 different normalized dialogues", () => {
    const texts = Object.values(pedagogicalFixtures).flat().map(x=>x.transcript.toLowerCase().replace(/\s+/g," ").trim());
    expect(new Set(texts).size).toBe(72);
  });
  for (const [id,cases] of Object.entries(pedagogicalFixtures)) {
    it(id + " checks scores, promotion and deliberate mismatches", () => {
      for(const scenario of cases.slice(5)){
        const e = scenario.expected!;
        expect(scenario.transcript.match(/^НОП:/gm)!.length).toBeGreaterThanOrEqual(6);
        expect(Object.values(e.scores).reduce((a,b)=>a+b,0)).toBe(e.finalScore);
        expect(e.scores[keyActions[id].criterionId]).toBe(e.keyAction);
        const result = {finalScore:e.finalScore, redFlags:[], scores:Object.entries(e.scores).map(([criterionId,verifiedScore])=>({criterionId,verifiedScore}))};
        expect(compareGrade(id,scenario,result).passed).toBe(true);
        expect(compareGrade(id,scenario,{...result,finalScore:6}).passed).toBe(false);
        expect(compareGrade(id,scenario,{...result,scores:[]}).passed).toBe(false);
      }
    });
  }
});
