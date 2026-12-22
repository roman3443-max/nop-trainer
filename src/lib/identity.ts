export type StudentIdentityMode = "fullname" | "nickname";

export type CourseAccessCode = {
  group: string;
  code: string;
};

export function getStudentIdentityMode(value = process.env.STUDENT_IDENTITY): StudentIdentityMode {
  return value === "nickname" ? "nickname" : "fullname";
}

export function normalizeStudentName(value: string) {
  return value
    .toLocaleLowerCase("ru-RU")
    .replace(/ё/g, "е")
    .replace(/\s+/g, " ")
    .trim();
}

export function normalizeDisplayName(value: string) {
  return value.replace(/\s+/g, " ").trim();
}

export function parseCourseAccessCodes(value = process.env.COURSE_ACCESS_CODES || ""): CourseAccessCode[] {
  return value
    .split(",")
    .map((part) => part.trim())
    .filter(Boolean)
    .map((part) => {
      const separator = part.indexOf(":");
      if (separator === -1) {
        return undefined;
      }
      const group = part.slice(0, separator).trim();
      const code = part.slice(separator + 1).trim();
      if (!group || !code) {
        return undefined;
      }
      return { group, code };
    })
    .filter((item): item is CourseAccessCode => Boolean(item));
}

export function resolveGroupByAccessCode(accessCode: string, configuredCodes = parseCourseAccessCodes()) {
  const normalized = accessCode.trim();
  return configuredCodes.find((item) => item.code === normalized)?.group ?? null;
}

export function isValidPin(pin: string) {
  return /^\d{4}$/.test(pin);
}

export function loginLabelForMode(mode: StudentIdentityMode) {
  return mode === "nickname" ? "Ник" : "Имя и фамилия";
}
