import {readFileSync} from "node:fs";
import {describe, expect, it} from "vitest";
import {pedagogicalFixtures} from "../scripts/pedagogical-fixtures";
import {gradeConversation} from "../src/lib/evidence";
import {checkAndScoreGrade} from "../src/lib/grading";
import type {Simulation} from "../src/lib/types";

function sample(id:string, index=7) {
  const sim:Simulation=JSON.parse(readFileSync("content/simulations/"+id+".json","utf8"));
  const row=pedagogicalFixtures[id][index];
  const messages=row.transcript.split("\n").map((line,i)=>({
    role:i%2?"character":"student", content:line.replace(/^(НОП:|Персонаж:|\[.*?\]) /,"")
  }));
  const turns=messages.filter(m=>m.role==="student").map(m=>m.content);
  const prompt=({c1:5,c2:2,c3:2,"c4-1":3,"c4-2":5} as Record<string,number>)[id] ?? 0;
  const expected=row.expected!;
  const grade={
    scores:sim.criteria.map(({id:criterionId,title},i)=>({
      criterionId, score:expected.scores[criterionId] as 1|2,
      quote:turns[id==="c4-1" && i>=4 ? i+1 : i].slice(0,180),comment:title
    })),
    keyPrompt:turns[prompt].slice(0,160),keyReply:messages[2*prompt+1].content.slice(0,160),
    redFlags:[],strengths:[],growth:[],rewrittenLine:{original:"",improved:""},
    hiddenFactors:{revealed:[],missed:[]},recommendationNote:""
  };
  return {sim,messages,turns,grade,expected};
}

describe("4.2 evidence gate",()=>{
  for(const id of Object.keys(pedagogicalFixtures)) for(const index of [5,6,7]){
    it(id+" "+index+" blocks copied first quote and preserves distinct evidence",()=>{
      const {sim,messages,turns,grade,expected}=sample(id,index);
      const replay={...grade,scores:grade.scores.map(s=>({...s,quote:turns[0].slice(0,180)}))};
      expect(checkAndScoreGrade(sim,replay,turns).finalScore).toBe(expected.finalScore);
      expect(()=>gradeConversation(sim,replay,messages,2)).toThrow("repeated_score_evidence");
      const {checked,audit}=gradeConversation(sim,grade,messages,2);
      expect(checked.finalScore).toBe(expected.finalScore);
      expect(checked.recommendation==="next_level").toBe(expected.nextLevel);
      expect(Object.keys(audit.studentTurns)).toHaveLength(6);
      expect(checked).not.toHaveProperty("keyReply");
    });
  }
  it("allows two actions in one utterance, avoids level four",()=>{
    const {sim,messages,grade}=sample("c0");
    grade.scores[0].quote=grade.scores[1].quote;
    const {audit,checked}=gradeConversation(sim,grade,messages,3);
    expect(audit.studentTurns.c1).toEqual([2]);
    expect(checked.recommendation).toBe("same_level");
  });
  for(const id of ["c1","c2","c3","c4-1","c4-2"]){
    it(id+" needs an adjacent employee reply, not the student's words",()=>{
      const {sim,messages,grade}=sample(id);
      for(const keyReply of ["","Хорошо",grade.keyPrompt,messages[1].content]){
        expect(()=>gradeConversation(sim,{...grade,keyReply},messages,2)).toThrow("missing_employee_evidence");
      }
    });
  }
  it("rejects invented quotes, role reversal and stitched evidence",()=>{
    const {sim,messages,grade,turns}=sample("c2");
    for(const quote of ["Я придумал эту цитату",messages[1].content,turns[0].slice(0,18)+"..."+turns[0].slice(-18)]){
      grade.scores[0].quote=quote;
      expect(()=>gradeConversation(sim,grade,messages,2)).toThrow("invalid_score_evidence");
    }
  });
});
