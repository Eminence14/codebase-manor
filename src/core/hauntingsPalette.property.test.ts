import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { buildHauntingModel } from "./hauntings";
import { snapshotArb } from "./hauntings.arbitraries";

// haunting-rules task 7.13.

const SIGNALS = new Set(["#d2412f", "#f2c46b", "#8fa173"]);
const HEX = /^#[0-9a-f]{3,8}$/i;

/**
 * Walks every value in the model. A colour-bearing field (any key containing
 * "colour" or "color") must hold a signal colour or null, and no other string
 * anywhere may look like a hex colour, so a new colour field cannot slip in
 * under another name.
 */
function checkPalette(value: unknown, path: string, problems: string[]): void {
  if (Array.isArray(value)) {
    value.forEach((v, i) => checkPalette(v, `${path}[${i}]`, problems));
    return;
  }
  if (value && typeof value === "object") {
    for (const [k, v] of Object.entries(value)) {
      const p = `${path}.${k}`;
      if (/colou?r/i.test(k) && !(v === null || (typeof v === "string" && SIGNALS.has(v)))) {
        problems.push(`${p} = ${JSON.stringify(v)}`);
      }
      checkPalette(v, p, problems);
    }
    return;
  }
  // Markers and file names are free text, so only exact hex-looking values count.
  if (typeof value === "string" && HEX.test(value) && !SIGNALS.has(value.toLowerCase()) && !/\.(text|subject|path|label|title|specName|fileName|hookName|firstMarkerText|taskText|rules\[\d+\])$/.test(path)) {
    problems.push(`${path} = ${value}`);
  }
}

describe("palette closure", () => {
  it("never lets a fourth colour appear in the HauntingModel (Property 32)", () => {
    // Feature: haunting-rules, Property 32: Palette closure: no fourth colour ever appears
    // Validates: Requirements 11.4
    fc.assert(
      fc.property(snapshotArb, (snap) => {
        const problems: string[] = [];
        checkPalette(buildHauntingModel(snap), "model", problems);
        expect(problems).toEqual([]);
      }),
      { numRuns: 300 },
    );
  });
});
