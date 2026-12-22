import {test,expect,vi} from "vitest";
import {ownerTraining} from "@/lib/owner-training";
test("manual mode requires all gates",()=>{
 const env={TRAINING_MODE:"1",TRAINING_LLM_MODE:"live",TRAINING_LIVE_APPROVED:"1",NOP_OWNER_TRAINING:"manual-paid",TRAINING_COOKIE_NAME:"nop_private_session",TRAINING_DB_NAME:"pilot_l1_test",LLM_PROVIDER:"chat"};
 try{
  for(const [k,v] of Object.entries(env))vi.stubEnv(k,v);
  expect(ownerTraining()).toBe(true);
  for(const [k,v] of Object.entries(env)){vi.stubEnv(k,"");expect(ownerTraining()).toBe(false);vi.stubEnv(k,v)}
  vi.stubEnv("TRAINING_LLM_MODE","mock");expect(ownerTraining()).toBe(false);
 }finally{vi.unstubAllEnvs()}
});
