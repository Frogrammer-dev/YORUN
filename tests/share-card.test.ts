import { afterEach, describe, expect, it, vi } from "vitest";
import { cardStroke, fitLines } from "@/lib/render/card";
import type { Pt } from "@/lib/contracts/types";
import { linkRunArtwork, loadRunLog, renameRunArtwork, saveRunLog } from "@/lib/run/storage";

const near = (a: Pt[], b: Pt[]) => a.forEach((p, i) => p.forEach((v, k) => expect(v).toBeCloseTo(b[i][k], 6)));

describe("공유 카드 그림", () => {
  const box = { x: 100, y: 200, width: 400, height: 400 };
  it("비율을 지키며 칸 가운데에 꽉 채운다", () => {
    near(fitLines([[[0.2, 0.4], [0.6, 0.6]]], 0, box)[0], [[100, 300], [500, 500]]);
  });
  it("방에서 돌린 각도를 살린다", () => {
    near(fitLines([[[0, 0], [1, 0]]], 90, box)[0].map(([, y]) => [0, y] as Pt), [[0, 200], [0, 600]]);
  });
  it("점 하나뿐이거나 비어 있어도 숫자가 깨지지 않는다", () => {
    near(fitLines([[[0.5, 0.5]]], 30, box)[0], [[300, 400]]);
    expect(fitLines([], 0, box)).toEqual([]);
  });
  it("배경에 묻히는 색만 바꾼다", () => {
    expect(cardStroke("#FFFFFF", "light")).toBe("#14171D");
    expect(cardStroke("#111318", "dark")).toBe("#FFFFFF");
    expect(cardStroke("#111318", "clear")).toBe("#FFFFFF");
    expect(cardStroke("#0A72D6", "light")).toBe("#0A72D6");
  });
});

describe("작품과 달리기 기록 연결", () => {
  afterEach(() => vi.unstubAllGlobals());
  it("그 달리기에만 잇고, 계정에 저장해 번호가 바뀌면 따라간다", () => {
    const store = new Map<string, string>();
    vi.stubGlobal("localStorage", {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => void store.set(k, v),
      removeItem: (k: string) => void store.delete(k),
    });
    for (const id of [1, 2]) saveRunLog({ id, finishedAt: id, meters: 1000, activeMs: 360_000, onCourse: true });
    linkRunArtwork(2, "local");
    renameRunArtwork("local", "server");
    expect(loadRunLog().map((e) => e.artworkId)).toEqual([undefined, "server"]);
  });
});
