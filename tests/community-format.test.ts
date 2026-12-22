import { expect, it } from "vitest";
import { ago, failure, kstInput, meetTime } from "@/lib/community";

it("게시 시각은 가까우면 상대 시간, 일주일이 지나면 날짜로 적는다", () => {
  const now = Date.parse("2026-12-22T03:00:00Z");
  const before = (minutes: number) => ago(new Date(now - minutes * 60000).toISOString(), now);
  expect([0, 5, 180, 2880].map(before)).toEqual(["방금", "5분 전", "3시간 전", "2일 전"]);
  expect(before(20160)).toBe("2026년 12월 8일");
});

it("모임 날짜와 남은 날은 기기 시간대와 관계없이 한국 날짜로 센다", () => {
  // UTC로는 같은 날이지만 한국에서는 22일 23시와 23일 0시 30분이다
  const now = Date.parse("2026-12-22T14:00:00Z");
  expect(meetTime("2026-12-22T15:30:00Z", now)).toMatchObject({ month: "12월", day: 23, weekday: "수요일", left: "내일" });
  expect(meetTime("2026-12-22T14:30:00Z", now)).toMatchObject({ day: 22, left: "오늘" });
  expect(meetTime("2026-12-31T15:00:00Z", now)).toMatchObject({ month: "1월", day: 1, left: "10일 뒤" });
  expect(kstInput(now)).toBe("2026-12-22T23:00");
});

it("실패 안내는 서버가 쓴 문장만 그대로 보여 준다", () => {
  expect(failure(new Error("모집이 마감됐어요."))).toEqual({ bad: true, text: "모집이 마감됐어요." });
  expect(failure(new TypeError("Failed to fetch")).text).toBe("연결을 확인하고 다시 시도해 주세요.");
  expect(failure(new Error("login")).login).toBe(true);
});
