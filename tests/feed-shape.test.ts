import { expect, it } from "vitest";
import { FEED_SHAPE, feedShape } from "@/lib/art/feedShape";
import { upsertRunLog, type RunLogEntry } from "@/lib/run/history";

const circle = (n: number, lat = 35.15, lon = 129.11) =>
  Array.from({ length: n }, (_, i) => ({ lat: lat + 0.01 * Math.sin((i / n) * 2 * Math.PI), lon: lon + 0.01 * Math.cos((i / n) * 2 * Math.PI), time: i }));

it("위치가 달라도 모양이 같으면 같은 값이고, 0~1000 정수만 남는다", () => {
  // 꼭짓점이 뚜렷한 모양 (대칭인 원은 단순화할 때 고르는 점이 반올림에 따라 달라진다)
  const at = (lon: number) => [[0, 0], [9, 2], [6, 7], [3, 4], [1, 8]].map(([x, y]) => ({ lat: 35.15 + y / 1000, lon: lon + x / 1000 }));
  const shape = feedShape([at(129.11)])!;
  const moved = feedShape([at(127)])!;
  expect(shape[0]).toHaveLength(5);
  moved.flat(2).forEach((n, i) => expect(Math.abs(n - shape.flat(2)[i])).toBeLessThanOrEqual(1));
  for (const n of shape.flat(2)) expect(Number.isInteger(n) && n >= 0 && n <= 1000).toBe(true);
});

it("점이 많은 기록도 한도 안으로 줄인다", () => {
  const zigzag = Array.from({ length: 1500 }, (_, i) => ({ lat: 35.15 + (i % 2) * 0.0006 + i * 1e-5, lon: 129.11 + i * 1e-5 }));
  const shape = feedShape([zigzag])!;
  expect(shape.flat().length).toBeLessThanOrEqual(FEED_SHAPE.points);
});

it("끊긴 구간은 나눠 두고, 그릴 수 없는 기록은 비운다", () => {
  const half = circle(100);
  expect(feedShape([half.slice(0, 40), [], half.slice(50)])).toHaveLength(2);
  expect(feedShape([])).toBeUndefined();
  expect(feedShape([[{ lat: 35, lon: 129 }, { lat: 35, lon: 129 }]])).toBeUndefined();
  expect(feedShape(Array.from({ length: 21 }, (_, i) => circle(20, 35.15 + i * 0.01)))).toBeUndefined();
});

it("그림은 최근 기록 100개에만 남기고 통계는 지우지 않는다", () => {
  let log: RunLogEntry[] = [];
  for (let id = 1; id <= 101; id++) log = upsertRunLog(log, { id, finishedAt: id, meters: 1000, activeMs: 1000, onCourse: true, shape: [[[0, 0], [1, 1]]] });
  expect(log).toHaveLength(101);
  expect(log[0].shape).toBeUndefined();
  expect(log[1].shape).toBeTruthy();
});
