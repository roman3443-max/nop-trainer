// Private loopback training process only. Never set this in acceptance runners.
export function ownerTraining() {
  return process.env.NOP_OWNER_TRAINING === "manual-paid" &&
    process.env.TRAINING_MODE === "1" && process.env.TRAINING_LLM_MODE === "live" &&
    process.env.TRAINING_LIVE_APPROVED === "1" && process.env.TRAINING_DB_NAME === "pilot_l1_test" &&
    process.env.LLM_PROVIDER === "chat" && process.env.TRAINING_COOKIE_NAME === "nop_private_session";
}
