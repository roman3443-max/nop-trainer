export function resolveClientIp(
  headers: { get(name: string): string | null },
  trustProxy: boolean
) {
  if (trustProxy) {
    const forwarded = headers.get("x-forwarded-for");
    if (forwarded) {
      const values = forwarded.split(",").map((value) => value.trim()).filter(Boolean);
      return values.at(-1) || "unknown";
    }
  }
  return headers.get("x-real-ip")?.trim() || "unknown";
}
