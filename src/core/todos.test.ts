import { describe, expect, it } from "vitest";
import { scanTodos } from "./todos";

describe("scanTodos examples", () => {
  it("does not match TODOS or FIXMEs (not whole word)", () => {
    expect(scanTodos("// TODOS: later\n// FIXMES here", "a.ts")).toEqual([]);
  });

  it("does not match lowercase todo or fixme", () => {
    expect(scanTodos("// todo: later\n// fixme\n// Todo", "a.ts")).toEqual([]);
  });

  it("reports correct 1-based lines for mixed \\n, \\r\\n and \\r endings", () => {
    const text = "one\nTODO two\r\nthree\rFIXME four\r\n\nTODO six";
    const result = scanTodos(text, "src/a.ts");
    expect(result.map((m) => [m.kind, m.line])).toEqual([
      ["TODO", 2],
      ["FIXME", 4],
      ["TODO", 6],
    ]);
    expect(result.every((m) => m.path === "src/a.ts")).toBe(true);
    expect(result.map((m) => m.text)).toEqual(["TODO two", "FIXME four", "TODO six"]);
  });

  it("trims the line and truncates text to 200 characters", () => {
    const long = "TODO " + "x".repeat(300);
    const [marker] = scanTodos(`   \t${long}   `, "a.ts");
    expect(marker.line).toBe(1);
    expect(marker.text).toHaveLength(200);
    expect(marker.text).toBe(long.slice(0, 200));
  });

  it("trims whitespace for short lines", () => {
    const [marker] = scanTodos("   FIXME: pad  \t", "a.ts");
    expect(marker.text).toBe("FIXME: pad");
  });
});
