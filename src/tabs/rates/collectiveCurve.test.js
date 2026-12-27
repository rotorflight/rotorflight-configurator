import { describe, expect, it } from "vitest";

import {
  DEFAULT_COLLECTIVE_CURVE,
  applyCollectiveCurve,
  straightenCollectiveCurve,
} from "./collectiveCurve.js";

const CURVE = [-83, -60, -40, -20, 10, 30, 50, 75, 100];

describe("collective curve", () => {
  it("passes the stick through by default", () => {
    for (const stick of [-1, -0.9, -0.3, 0, 0.1, 0.6, 1]) {
      expect(applyCollectiveCurve(DEFAULT_COLLECTIVE_CURVE, stick)).toBeCloseTo(
        stick,
      );
    }
  });

  // Same values as the firmware's setpoint_unittest.cc
  it("interpolates between the points", () => {
    expect(applyCollectiveCurve(CURVE, -1)).toBeCloseTo(-0.83);
    expect(applyCollectiveCurve(CURVE, -0.75)).toBeCloseTo(-0.6);
    expect(applyCollectiveCurve(CURVE, -0.125)).toBeCloseTo(-0.05);
    expect(applyCollectiveCurve(CURVE, 0)).toBeCloseTo(0.1);
    expect(applyCollectiveCurve(CURVE, 1)).toBeCloseTo(1);
  });

  it("limits the stick to full travel", () => {
    expect(applyCollectiveCurve(CURVE, -1.5)).toBeCloseTo(-0.83);
    expect(applyCollectiveCurve(CURVE, 1.5)).toBeCloseTo(1);
  });

  it("straightens between the ends and the centre, keeping all three", () => {
    expect(straightenCollectiveCurve([-80, 0, 0, 0, 20, 0, 0, 0, 100])).toEqual(
      [-80, -55, -30, -5, 20, 40, 60, 80, 100],
    );
    expect(straightenCollectiveCurve(DEFAULT_COLLECTIVE_CURVE)).toEqual(
      DEFAULT_COLLECTIVE_CURVE,
    );
  });
});
