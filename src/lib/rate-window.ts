export function utcWindowStart(window: "day" | "hour", now = new Date()) {
  const start = new Date(now);
  start.setUTCMinutes(0, 0, 0);
  if (window === "day") {
    start.setUTCHours(0);
  }
  return start;
}
