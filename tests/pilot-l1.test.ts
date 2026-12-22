import { expect, test } from "vitest";
import { pilotEvent } from "@/lib/pilot-l1";
import { pilotBudget } from "@/lib/pilot-budget";

test("C3 defers to Olga, survives reload and never fires on STOP", () => {
  const olga = "Ольга Белова";
  expect(pilotEvent("c3",4,"Наталья Ермакова",[],false)).toBeNull();
  expect(pilotEvent("c3",5,olga,[],true)).toBeNull();
  const event = pilotEvent("c3",5,olga,[],false)!;
  expect(event.text).toContain("10:15");
  expect(pilotEvent("c3",6,olga,[{role:"character", speaker:olga,content:event.text}],false)).toBeNull();
});
test("C2.2 L1 excludes event three", () => {
  expect([1,2,3,4,5,6].map(n=>pilotEvent("c2-2",n,null,[],false)?.key)).toEqual([undefined,undefined,"1","2","4",undefined]);
});
test("Pilot budget includes all calls after the anchor and reserves the finish", () => {
  const state = {requests:1,spentMicroRub:"10",unresolvedMicroRub:"0",inFlight:false,stoppedReason:null,
    entries:[{id:"anchor",actualMicroRub:"10",status:"completed",usageSource:"provider"}]};
  const auth = JSON.stringify({base:1,baseId:"anchor",baseSpent:10,maxCalls:3,maxMicroRub:5,expires:Date.now()+60000});
  expect(()=>pilotBudget(state,undefined,1n,2n,3)).toThrow();
  expect(()=>pilotBudget(state,auth,4n,2n,3)).toThrow(/money/);
  pilotBudget(state,auth,3n,2n,3);
  state.entries.push({...state.entries[0],id:"other",actualMicroRub:"1"});
  state.requests++; state.spentMicroRub="11";
  expect(()=>pilotBudget(state,auth,1n,2n,3)).toThrow(/calls/);
});
