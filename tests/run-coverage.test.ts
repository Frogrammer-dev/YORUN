import { describe, expect, it } from "vitest";
import { RouteTracker } from "@/lib/run/tracker";

const M = 1 / 111_195, X = M / Math.cos((35 * Math.PI) / 180);
/** (동쪽 m, 북쪽 m) → 좌표 */
const at = (x: number, y: number): [number, number] => [35 + y * M, 129 + x * X];
const walk = (corners: [number, number][], step = 6, noise = 0) => {
  const out: { lat: number; lon: number }[] = [];
  for (let i = 1; i < corners.length; i++) {
    const [a, b] = [corners[i - 1], corners[i]], d = Math.hypot(b[0] - a[0], b[1] - a[1]);
    for (let s = 0; s < d; s += step) {
      const [lat, lon] = at(a[0] + ((b[0] - a[0]) * s) / d + Math.sin(out.length) * noise, a[1] + ((b[1] - a[1]) * s) / d + Math.cos(out.length * 2) * noise);
      out.push({ lat, lon });
    }
  }
  return out;
};
const SQUARE: [number, number][] = [[0, 0], [500, 0], [500, 500], [0, 500], [0, 0]];
const square = () => new RouteTracker(SQUARE.map(([x, y]) => at(x, y)));

describe("코스 진행률", () => {
  it("코스를 벗어나 달린 거리는 세지 않는다", () => {
    expect(square().coverage([walk([[200, 200], [200, 300]])])).toBe(0);
  });
  it("코스 중간에서 시작하면 앞 구간을 지난 것으로 치지 않는다", () => {
    const pct = square().coverage([walk([[500, 400], [500, 500]])]);
    expect(pct).toBeGreaterThan(3);
    expect(pct).toBeLessThan(8);
  });
  it("GPS가 흔들려도 한 바퀴는 100%, 반 바퀴는 약 50%이고 방향은 상관없다", () => {
    expect(square().coverage([walk(SQUARE, 6, 8)])).toBe(100);
    expect(square().coverage([walk([...SQUARE].reverse(), 6, 8)])).toBe(100);
    expect(Math.abs(square().coverage([walk(SQUARE.slice(0, 3), 6, 8)]) - 50)).toBeLessThanOrEqual(4);
  });
  it("같은 구간을 오가도 한 번만 센다", () => {
    expect(square().coverage([walk([[0, 0], [250, 0], [0, 0], [250, 0]])])).toBeLessThan(16);
  });
  it("왕복 코스는 갈 때와 올 때를 따로 센다", () => {
    const line: [number, number][] = [[0, 0], [600, 0], [0, 0]];
    const tracker = () => new RouteTracker(line.map(([x, y]) => at(x, y)));
    expect(tracker().coverage([walk(line)])).toBe(100);
    expect(Math.abs(tracker().coverage([walk(line.slice(0, 2))]) - 50)).toBeLessThanOrEqual(5);
  });
  it("지점이 하나씩 들어와도, 새로고침 뒤 한꺼번에 세도 결과가 같다", () => {
    const points = walk(SQUARE.slice(0, 4), 9, 6), segments = [points.slice(0, 60), points.slice(60)];
    const live = square();
    let pct = 0;
    for (let i = 1; i <= 60; i++) pct = live.coverage([points.slice(0, i)]);
    for (let i = 0; i <= points.length - 60; i++) pct = live.coverage([segments[0], points.slice(60, 60 + i)]);
    expect(square().coverage(segments)).toBe(pct);
  });
  it("출발점 방향을 북쪽 기준으로 알려 준다", () => {
    const [lat, lon] = at(0, -100), [lat2, lon2] = at(-100, 0);
    expect(square().bearingToStart(lat, lon)).toBeCloseTo(0, 0);
    expect(square().bearingToStart(lat2, lon2)).toBeCloseTo(90, 0);
  });
});
