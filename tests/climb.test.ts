import { describe, expect, it } from "vitest";
import { climbPenalty, estimatedMinutes, isSteep, rankByClimb } from "@/lib/route/climb";
import type { RouteCandidate } from "@/lib/route/fit";

const course = (id: string, similarity: number, cost: number, lengthMeters = 4190) => ({ id, similarity, cost, lengthMeters }) as RouteCandidate;

describe("오르막 반영", () => {
  it("산길은 평지보다 오래 걸린다고 알린다", () => {
    expect(estimatedMinutes(4190)).toBe(27);
    expect(estimatedMinutes(4190, 283)).toBe(42);
  });
  it("평지에 가까우면 깎지 않고, 가파를수록 더 깎되 상한이 있다", () => {
    expect(climbPenalty(5000, 30)).toBe(0);
    expect(climbPenalty(5000, 120)).toBeCloseTo(0.2);
    expect(climbPenalty(4190, 283)).toBe(0.4);
    expect(isSteep(course("a", 0, 0), 283)).toBe(true);
    expect(isSteep(course("a", 0, 0), 40)).toBe(false);
  });
  it("알파 테스트 사례: 오르막 283m인 코스가 평탄한 코스보다 뒤로 간다", () => {
    const list = [course("산길", 69, 0.31), course("평지", 60, 0.4), course("고도 모름", 50, 0.5)];
    const ascent: Record<string, number | null> = { 산길: 283, 평지: 20, "고도 모름": null };
    const ranked = rankByClimb(list, (c) => ascent[c.id]);
    expect(ranked.map((c) => c.id)).toEqual(["평지", "고도 모름", "산길"]);
    expect(ranked.map((c) => c.similarity)).toEqual([60, 50, 29]);
  });
});
