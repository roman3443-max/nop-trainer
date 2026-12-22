// Only for a dedicated acceptance server. Every physical training call shares
// the same contiguous ledger slice, independent of attempt, CLI and runId.
type Snapshot={ requests:number; spentMicroRub:string; unresolvedMicroRub:string; inFlight:boolean; stoppedReason:string|null;
  entries:Array<{id:string;actualMicroRub:string|null;status:string;usageSource:string|null}> };
export function pilotBudget(state:Snapshot, authorization:string|undefined, reserve:bigint, finish:bigint, calls:number) {
  if (!authorization) throw Error("pilot_authorization_missing");
  const {base,baseId,baseSpent,maxCalls,maxMicroRub,expires}=JSON.parse(authorization);
  const positive=(v:number)=>Number.isSafeInteger(v)&&v>0;
  if(!positive(base)||!positive(maxCalls)||!positive(maxMicroRub)||!positive(expires)||expires<=Date.now()
    || !positive(baseSpent)||typeof baseId!=="string"||!baseId||!positive(calls)||reserve<=0n||finish<0n)
    throw Error("pilot_authorization_invalid");
  if(state.inFlight||state.stoppedReason||state.unresolvedMicroRub!=="0"||state.requests!==state.entries.length||
    state.entries[base-1]?.id!==baseId)throw Error("pilot_ledger_invalid");
  const tail=state.entries.slice(base);
  if(tail.some(x=>x.status!=="completed"||x.usageSource!=="provider"||x.actualMicroRub===null))throw Error("pilot_reconcile");
  const spent=tail.reduce((s,x)=>s+BigInt(x.actualMicroRub!),0n);
  if(BigInt(baseSpent)+spent!==BigInt(state.spentMicroRub))throw Error("pilot_ledger_changed");
  if(tail.length+calls>maxCalls)throw Error("pilot_calls_exhausted");
  if(spent+reserve+finish>BigInt(maxMicroRub))throw Error("pilot_money_exhausted");
}
