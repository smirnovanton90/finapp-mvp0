/**
 * Равномерно прореживает точки ряда до maxPoints (первая и последняя сохраняются).
 * Для графиков cost-history: годы дневных точек → ≤180 без потери формы.
 */
export function downsamplePoints<T>(points: T[], maxPoints: number): T[] {
  if (maxPoints < 2 || points.length <= maxPoints) return points;
  const last = points.length - 1;
  const picked = new Set<number>([0, last]);
  const inner = maxPoints - 2;
  for (let i = 1; i <= inner; i += 1) {
    const idx = Math.round((i * last) / (inner + 1));
    picked.add(Math.min(last, Math.max(0, idx)));
  }
  return [...picked].sort((a, b) => a - b).map((i) => points[i]!);
}
