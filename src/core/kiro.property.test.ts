import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { tasksMdArb } from "./hauntings.arbitraries";
import { countTasks } from "./kiro";

// repo-ingestion task 4.3.
const anyText = fc.oneof(
  fc.string({ maxLength: 400 }),
  fc.fullUnicodeString({ maxLength: 200 }),
  tasksMdArb,
  // Markdown-ish noise: checkboxes, fences and line endings in random order.
  fc
    .array(fc.constantFrom("- [x] a", "- [ ] b", "* [X] c", "```", "~~~", "````md", "  + [ ] d", "\r", "\n", "\r\n", "-[x]", "- [x]"), { maxLength: 40 })
    .map((parts) => parts.join("")),
);

describe("countTasks", () => {
  it("never throws and keeps 0 <= done <= total, open = total - done (Property 14)", () => {
    // Feature: repo-ingestion, Property 14: Task counts are always non-negative and internally consistent
    // Validates: Requirements 5.7, 5.8
    fc.assert(
      fc.property(anyText, (text) => {
        const c = countTasks(text);
        expect(Number.isInteger(c.done) && Number.isInteger(c.open) && Number.isInteger(c.total)).toBe(true);
        expect(c.done).toBeGreaterThanOrEqual(0);
        expect(c.done).toBeLessThanOrEqual(c.total);
        expect(c.open).toBe(c.total - c.done);
      }),
      { numRuns: 500 },
    );
  });

  it("tolerates non-string input without throwing", () => {
    for (const bad of [undefined, null, 42, {}, []]) {
      const c = countTasks(bad as unknown as string);
      expect(c.done).toBeLessThanOrEqual(c.total);
    }
  });
});
