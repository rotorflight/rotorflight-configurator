// The rate profile's collective curve: evenly spaced points from full negative
// to full positive stick, in percent (firmware pg/rates.h, collective_curve).
export const DEFAULT_COLLECTIVE_CURVE = [
  -100, -75, -50, -25, 0, 25, 50, 75, 100,
];

/** Curve output for a stick position, both -1..1, as the firmware does it. */
export function applyCollectiveCurve(curve, stick) {
  const bins = curve.length - 1;
  const x = ((Math.min(Math.max(stick, -1), 1) + 1) * bins) / 2;
  const i = Math.min(Math.floor(x), bins - 1);
  return (curve[i] + (x - i) * (curve[i + 1] - curve[i])) / 100;
}

/** Straight lines from both ends to the centre point. */
export function straightenCollectiveCurve(curve) {
  const mid = (curve.length - 1) / 2;
  const [low, centre, high] = [curve[0], curve[mid], curve.at(-1)];
  return curve.map((_, i) =>
    Math.round(
      i < mid
        ? low + ((centre - low) * i) / mid
        : centre + ((high - centre) * (i - mid)) / mid,
    ),
  );
}
