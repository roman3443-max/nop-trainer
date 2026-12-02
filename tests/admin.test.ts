import { describe, expect, it } from "vitest";
import { csvCell } from "../src/lib/csv";
import { isAdminAuthorized } from "../src/lib/admin-auth";

describe("csv cell escaping", () => {
  it("prefixes formula-like values", () => {
    expect(csvCell("=SUM(A1)")).toBe("\"'=SUM(A1)\"");
    expect(csvCell("+1")).toBe("\"'+1\"");
    expect(csvCell("-1")).toBe("\"'-1\"");
    expect(csvCell("@cmd")).toBe("\"'@cmd\"");
  });

  it("doubles quotes", () => {
    expect(csvCell('a"b')).toBe('"a""b"');
  });
});

describe("admin basic auth", () => {
  const header = (value: string) => `Basic ${Buffer.from(value).toString("base64")}`;

  it("accepts the configured password", () => {
    expect(isAdminAuthorized(header("admin:secret"), "secret")).toBe(true);
  });

  it("rejects wrong or missing credentials and an empty password", () => {
    expect(isAdminAuthorized(header("admin:wrong"), "secret")).toBe(false);
    expect(isAdminAuthorized(null, "secret")).toBe(false);
    expect(isAdminAuthorized(header("admin:secret"), "")).toBe(false);
  });
});
