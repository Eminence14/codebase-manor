import fc from "fast-check";
import { describe, expect, it } from "vitest";
import {
  DPR_FLOOR,
  FrameWindow,
  GOVERNOR_COOLDOWN_MS,
  QUALITY,
  SLOW_FRAME_MS,
  TIERS,
  classifyRenderer,
  detectTier,
  governorStart,
  governorStep,
  initialTier,
  parseQualityParam,
  type DeviceInfo,
} from "./quality";

/** Any value a browser (or a broken one) might put in a navigator field. */
const junk = fc.oneof(
  fc.constant(undefined),
  fc.constant(null),
  fc.integer({ min: -8, max: 128 }),
  fc.double(),
  fc.constantFrom(Number.NaN, Infinity, -Infinity, 0),
  fc.string({ maxLength: 40 }),
  fc.boolean(),
  fc.constant({}),
  fc.constant([]),
);

const rendererArb = fc.oneof(
  junk,
  fc.constantFrom(
    "ANGLE (Intel, Intel(R) UHD Graphics 620 Direct3D11 vs_5_0 ps_5_0, D3D11)",
    "ANGLE (Intel, Intel(R) Iris(R) Xe Graphics (0x000046A8) Direct3D11 vs_5_0 ps_5_0, D3D11)",
    "ANGLE (Intel, Intel(R) Arc(TM) A770 Graphics Direct3D11 vs_5_0 ps_5_0, D3D11)",
    "ANGLE (Google, Vulkan 1.3.0 (SwiftShader Device (Subzero) (0x0000C0DE)), SwiftShader driver)",
    "ANGLE (NVIDIA, NVIDIA GeForce RTX 3060 Direct3D11 vs_5_0 ps_5_0, D3D11)",
    "ANGLE (AMD, AMD Radeon(TM) Graphics Direct3D11 vs_5_0 ps_5_0, D3D11)",
    "ANGLE (AMD, AMD Radeon RX 6700 XT Direct3D11 vs_5_0 ps_5_0, D3D11)",
    "Apple M2",
    "Apple GPU",
    "Adreno (TM) 730",
    "Mali-G78",
    "llvmpipe (LLVM 15.0.7, 256 bits)",
    "WebKit WebGL",
  ),
);

const deviceArb: fc.Arbitrary<DeviceInfo> = fc.record(
  {
    hardwareConcurrency: junk,
    deviceMemory: fc.oneof(junk, fc.constantFrom(0.25, 0.5, 1, 2, 4, 8)),
    renderer: rendererArb,
    userAgent: fc.oneof(junk, fc.constantFrom("Mozilla/5.0 (Windows NT 10.0; Win64; x64)", "Mozilla/5.0 (iPhone; CPU iPhone OS 17_0)", "Mozilla/5.0 (Linux; Android 14) Mobile")),
  },
  { requiredKeys: [] },
);

describe("quality tier selection", () => {
  it("is total and never throws, even with missing or junk navigator fields", () => {
    fc.assert(
      fc.property(fc.oneof(deviceArb, fc.constant(undefined), fc.constant(null), fc.constant({} as DeviceInfo)), (info) => {
        const tier = detectTier(info as DeviceInfo);
        expect(TIERS).toContain(tier);
      }),
      { numRuns: 1000 },
    );
  });

  it("is deterministic: the same device always gets the same tier", () => {
    fc.assert(
      fc.property(deviceArb, (info) => {
        expect(detectTier({ ...info })).toBe(detectTier(info));
        expect(classifyRenderer(info.renderer, info.userAgent)).toBe(classifyRenderer(info.renderer, info.userAgent));
      }),
      { numRuns: 500 },
    );
  });

  it("starts software, mobile and Intel integrated GPUs on low, whatever the CPU and memory say", () => {
    fc.assert(
      fc.property(
        deviceArb,
        fc.constantFrom(
          "ANGLE (Intel, Intel(R) UHD Graphics 620 Direct3D11 vs_5_0 ps_5_0, D3D11)",
          "ANGLE (Google, Vulkan 1.3.0 (SwiftShader Device (Subzero)), SwiftShader driver)",
          "Adreno (TM) 730",
          "Apple GPU",
        ),
        (info, renderer) => {
          expect(detectTier({ ...info, renderer })).toBe("low");
        },
      ),
    );
  });

  it("never rises when memory or cores fall (monotonic in the hardware)", () => {
    const rank = { low: 0, medium: 1, high: 2 } as const;
    fc.assert(
      fc.property(rendererArb, fc.integer({ min: 1, max: 64 }), fc.integer({ min: 1, max: 64 }), fc.constantFrom(0.5, 1, 2, 4, 8), fc.constantFrom(0.5, 1, 2, 4, 8), (renderer, c1, c2, m1, m2) => {
        const lo = detectTier({ renderer, hardwareConcurrency: Math.min(c1, c2), deviceMemory: Math.min(m1, m2) });
        const hi = detectTier({ renderer, hardwareConcurrency: Math.max(c1, c2), deviceMemory: Math.max(m1, m2) });
        expect(rank[lo]).toBeLessThanOrEqual(rank[hi]);
      }),
    );
  });

  it("lets ?quality= and the stored choice override detection, and ignores junk", () => {
    fc.assert(
      fc.property(junk.filter((v) => !TIERS.includes(v as never)), junk.filter((v) => !TIERS.includes(v as never)), fc.constantFrom(...TIERS), (override, stored, detected) => {
        const t = initialTier({ override, stored, detected });
        expect(TIERS).toContain(t);
        expect(t).toBe(detected); // junk never wins
      }),
    );
    expect(initialTier({ override: "high", stored: "low", detected: "medium" })).toBe("high");
    expect(initialTier({ override: null, stored: "low", detected: "medium" })).toBe("low");
    expect(parseQualityParam("?quality=medium&debug=perf")).toBe("medium");
    expect(parseQualityParam("?quality=ultra")).toBeNull();
    expect(parseQualityParam(undefined)).toBeNull();
    fc.assert(
      fc.property(fc.string(), (s) => {
        expect([null, ...TIERS]).toContain(parseQualityParam(s));
      }),
    );
  });

  it("keeps the tier table ordered: higher tiers never use fewer lights, smaller shadows or a lower pixel ratio", () => {
    for (let i = 1; i < TIERS.length; i++) {
      const a = QUALITY[TIERS[i - 1]];
      const b = QUALITY[TIERS[i]];
      expect(b.pointLights).toBeGreaterThanOrEqual(a.pointLights);
      expect(b.shadowMapSize).toBeGreaterThanOrEqual(a.shadowMapSize);
      expect(b.dprMax).toBeGreaterThanOrEqual(a.dprMax);
      expect(a.msaa).toBe(0);
    }
    expect(QUALITY.low.pointLights).toBe(3);
    expect(QUALITY.medium.pointLights).toBe(5);
    expect(QUALITY.high.pointLights).toBe(8);
    expect(QUALITY.low.shadows).toBe("off");
    expect(QUALITY.medium.shadowMapSize).toBe(1024);
    expect(QUALITY.high.shadowMapSize).toBe(2048);
  });
});

describe("adaptive governor", () => {
  const frames = fc.array(fc.record({ ms: fc.double({ min: 0, max: 200, noNaN: true }), gap: fc.integer({ min: 0, max: 4000 }) }), { maxLength: 60 });

  it("only steps down, never faster than the cooldown, and never below the floors", () => {
    fc.assert(
      fc.property(fc.constantFrom(...TIERS), fc.double({ min: 0.5, max: 3, noNaN: true }), frames, (tier, dpr, seq) => {
        const settings = QUALITY[tier];
        let s = governorStart(settings, dpr);
        let now = 0;
        let lastChange = Number.NEGATIVE_INFINITY;
        for (const f of seq) {
          now += f.gap;
          const next = governorStep(s, f.ms, now, settings);
          if (next !== s) {
            expect(now - lastChange).toBeGreaterThanOrEqual(GOVERNOR_COOLDOWN_MS);
            expect(f.ms).toBeGreaterThan(SLOW_FRAME_MS);
            expect(next.dpr).toBeLessThanOrEqual(s.dpr);
            expect(next.activeLights).toBeLessThanOrEqual(s.activeLights);
            lastChange = now;
          }
          s = next;
          expect(s.dpr).toBeGreaterThanOrEqual(DPR_FLOOR - 1e-9);
          expect(s.activeLights).toBeGreaterThanOrEqual(QUALITY.low.pointLights);
          expect(s.activeLights).toBeLessThanOrEqual(settings.pointLights);
        }
      }),
    );
  });

  it("does nothing while frames are fast", () => {
    const s = governorStart(QUALITY.high, 2);
    expect(governorStep(s, SLOW_FRAME_MS, 10_000, QUALITY.high)).toBe(s);
    expect(governorStep(s, Number.NaN, 10_000, QUALITY.high)).toBe(s);
  });

  it("keeps a correct rolling mean without growing", () => {
    fc.assert(
      fc.property(fc.integer({ min: 1, max: 30 }), fc.array(fc.double({ min: 0, max: 500, noNaN: true }), { maxLength: 100 }), (size, xs) => {
        const w = new FrameWindow(size);
        xs.forEach((x) => w.push(x));
        const tail = xs.slice(-size);
        const expected = tail.length ? tail.reduce((a, b) => a + b, 0) / tail.length : 0;
        expect(w.mean).toBeCloseTo(expected, 6);
        expect(w.full).toBe(xs.length >= size);
      }),
    );
  });
});
