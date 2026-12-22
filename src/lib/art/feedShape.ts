// 피드에 올릴 그림: 위치와 시각을 뺀 상대 모양. 0~1000 정수 좌표라 원래 위경도로 되돌릴 수 없다.
import { normalizeSegments, renderLines } from "./normalize";
import { rdpIndices } from "./rdp";

/** 선마다 [x, y] 목록 (y는 아래로) */
export type FeedShape = [number, number][][];
export const FEED_SHAPE = { lines: 20, points: 300, max: 1000 } as const;

/** 그림을 만들 수 없으면(너무 짧거나 끊긴 구간이 너무 많음) undefined. 일부 구간만 골라 보여 주지는 않는다. */
export function feedShape(segments: { lat: number; lon: number }[][]): FeedShape | undefined {
  try {
    const geometry = normalizeSegments(segments.filter((s) => s.length > 0).map((s) => s.map(({ lat, lon }) => ({ lat, lon }))));
    const lines = renderLines(geometry).map((l) => l.map(([u, v]) => [((u - 0.05) / 0.9) * FEED_SHAPE.max, ((v - 0.05) / 0.9) * FEED_SHAPE.max] as [number, number]));
    for (let tolerance = 1; tolerance <= 32; tolerance *= 2) {
      const shape = lines
        .map((l) => rdpIndices(l, tolerance).map((i) => l[i].map((n) => Math.min(FEED_SHAPE.max, Math.max(0, Math.round(n)))) as [number, number]))
        .filter((l) => l.some(([x, y]) => x !== l[0][0] || y !== l[0][1]));
      if (!shape.length || shape.length > FEED_SHAPE.lines) return undefined;
      if (shape.reduce((n, l) => n + l.length, 0) <= FEED_SHAPE.points) return shape;
    }
  } catch {
    // 모든 점이 같은 자리이거나 범위를 벗어난 기록
  }
  return undefined;
}
