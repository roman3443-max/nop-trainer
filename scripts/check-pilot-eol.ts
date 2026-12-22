import assert from "node:assert/strict";
import {getGraderPrompt,getSimulationIndex,getSimulation} from "@/lib/content";
import {promptVersionFor} from "@/lib/prompt-version";
process.env.TRAINING_MODE="1";
// Phase 4.7 replaces the layered L1 pilot text with the unified phase47 card builder.
// The nine expected values below are re-baselined for that reviewed change only;
// LF/CRLF normalization remains mandatory and is asserted on every scene.
const expected:Record<string,string>={c0:"74b126a4f9c85ab2",c1:"050f901aa722d20e",c2:"0fb66360803be01b","c2-2":"3694c7d64a6082d6",c3:"ce9777cd2dc21903","c4-1":"e3026fef9d4e7d64","c4-2":"7656b3b3fb7ed46e","c5-1":"a2f56bbd21b1f92a","c5-2":"fa84f05877486ae8"};
const lf=getGraderPrompt().replace(/\r\n/g,"\n");
const scenes=getSimulationIndex();
assert.deepEqual(scenes.map(x=>x.id).sort(), Object.keys(expected).sort());
for(const {id} of scenes){
  const version=(graderPrompt?:string)=>promptVersionFor(getSimulation(id),{roleLevel:1,graderPrompt});
  assert.equal(version(),expected[id],id);
  assert.equal(version(lf),expected[id],id);
  assert.equal(version(lf.replace(/\n/g,"\r\n")),expected[id],id);
  assert.notEqual(version(lf+"!"),expected[id],id);
  console.log(id,version(),"OK");
}
