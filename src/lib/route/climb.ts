// 오르막을 예상 시간과 러닝 코스 순위에 반영한다 (고도는 코스를 찾은 뒤에 받으므로 길 계산과 나눠 둔다)
import type { RouteCandidate } from "./fit";

/** 1km당 오르막이 이만큼이면 가파른 코스로 알린다 (m) */
export const STEEP_PER_KM = 20;
const PACE_MIN_PER_KM = 6.5;
/** 오르막 1m는 평지 8m를 달리는 것과 비슷하다 (Scarf의 산악 달리기 환산) */
const FLAT_METERS_PER_CLIMB = 8;

export const estimatedMinutes = (meters: number, ascent = 0) => Math.round(((meters + ascent * FLAT_METERS_PER_CLIMB) / 1000) * PACE_MIN_PER_KM);

export const isSteep = (c: Pick<RouteCandidate, "lengthMeters">, ascent: number) => c.lengthMeters > 0 && (ascent * 1000) / c.lengthMeters >= STEEP_PER_KM;

/** 오르막이 쾌적도를 낮추는 정도 (0~0.4). 1km당 8m까지는 평지로 보고, 40m부터는 가장 크게 깎는다 */
export function climbPenalty(meters: number, ascent: number): number {
  const perKm = meters > 0 ? (ascent * 1000) / meters : 0;
  return 0.4 * Math.max(0, Math.min(1, (perKm - 8) / 32));
}

/** 러닝 코스를 오르막까지 넣어 다시 줄 세운다. 고도를 못 받은 코스는 원래 점수를 쓴다 */
export function rankByClimb(candidates: RouteCandidate[], ascentOf: (c: RouteCandidate) => number | null): RouteCandidate[] {
  return candidates
    .map((c) => {
      const ascent = ascentOf(c);
      const penalty = ascent === null ? 0 : climbPenalty(c.lengthMeters, ascent);
      return { c: { ...c, cost: c.cost + penalty, similarity: Math.max(0, Math.round(c.similarity - penalty * 100)) }, rank: c.cost + penalty };
    })
    .sort((a, b) => a.rank - b.rank)
    .map((x) => x.c);
}
