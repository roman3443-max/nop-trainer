import { createHash, timingSafeEqual } from "node:crypto";

function digest(value: string) {
  return createHash("sha256").update(value).digest();
}

export function isAdminAuthorized(headerValue: string | null | undefined, password: string | undefined) {
  if (!password || !headerValue?.startsWith("Basic ")) {
    return false;
  }
  let decoded: string;
  try {
    decoded = Buffer.from(headerValue.slice("Basic ".length), "base64").toString("utf8");
  } catch {
    return false;
  }
  const separator = decoded.indexOf(":");
  if (separator < 0) {
    return false;
  }
  const supplied = decoded.slice(separator + 1);
  return timingSafeEqual(digest(supplied), digest(password));
}
