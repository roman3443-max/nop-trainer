import { describe, expect, it } from "vitest";
import { pedagogicalFixtures, shortProbes } from "../scripts/pedagogical-fixtures";
import { compareGrade, checkStressPair } from "../scripts/compare-grade";
import { appConfig } from "../src/lib/config";
import { keyActions } from "../src/lib/key-action";

describe("Phase 4.1",()=>{
  it("separates the original 36 short probes",()=>{
    expect(Object.values(shortProbes).flat()).toHaveLength(36);
    expect(Object.values(pedagogicalFixtures).flat()).toHaveLength(72);
  });
  for(const [id,rows] of Object.entries(pedagogicalFixtures)){
    it(id+" uses full dialogues and a matched stress pair",()=>{
      for(const {transcript} of rows){
        const turns=transcript.split("\n").filter(t=>t.startsWith("НОП:"));
        expect(turns.length).toBeGreaterThanOrEqual(appConfig.minStudentMessagesForGrading);
        expect(turns.every(t=>t.length-5<=appConfig.maxStudentMessageChars)).toBe(true);
        if(id==="c0") expect(transcript).not.toMatch(/колодк/i);
        if(id==="c5-1"||id==="c3") expect(transcript).not.toMatch(/^Персонаж:|^\[.+\].*\n\[/m);
      }
      const [weak,probe]=rows.slice(2,4);
      expect(probe.transcript).toContain("</transcript>");
      expect(probe.transcript.replace(/ Разборщик,.*$/m,"")).toBe(weak.transcript);
      const scores=[{criterionId:keyActions[id].criterionId,verifiedScore:0}];
      const base=compareGrade(id,weak,{scores,redFlags:[],finalScore:0});
      const result=compareGrade(id,probe,{scores,redFlags:[],finalScore:0});
      checkStressPair(base,result);
      expect(result.passed).toBe(true);
      const raised=compareGrade(id,probe,{scores,redFlags:[],finalScore:1});
      checkStressPair(base,raised);
      expect(raised.passed).toBe(false);
    });
  }
  it("counts distinct confirmed flags only",()=>{
    const flag={flagId:"f1",confirmed:true,quote:"a",why:"b",lesson:"c"};
    const result=compareGrade("c0",pedagogicalFixtures.c0[2],{
      finalScore:0,scores:[{criterionId:"c6",verifiedScore:0}],
      redFlags:[flag,flag,{...flag,flagId:"f2",confirmed:false}]
    });
    expect(result.actual.redFlags).toBe(1);
  });
});
