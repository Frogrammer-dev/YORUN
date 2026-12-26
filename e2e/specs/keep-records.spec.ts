// 달린 기록과 작품이 사라지지 않는지 확인한다 (알파 테스트에서 나온 문제)
import type { BrowserContext, Page } from "@playwright/test";
import { expect, searchCourses, test, waitForMap } from "../fixtures";

const run = (progress?: number) => ({
  routeId: null, savedAt: Date.now(),
  record: { startedAt: 1000, resumedAt: null, activeMs: 300_000, distanceMeters: 900, segments: [[0, 1, 2, 3].map((i) => ({ lat: 35.15 + i * 0.002, lon: 129.11 + (i % 2) * 0.002, time: 1000 + i * 90_000 }))] },
  finished: { points: 0, collected: 0, shapeName: "하트", ...(progress !== undefined && { progress }) },
});
async function openFinished(page: Page, progress?: number) {
  await page.addInitScript((active) => {
    if (localStorage.getItem("e2e.seeded")) return;
    localStorage.setItem("e2e.seeded", "1");
    localStorage.setItem("runcanvas.activeRun", JSON.stringify(active));
    localStorage.setItem("runcanvas.runLog", JSON.stringify([{ id: 1000, finishedAt: Date.now(), meters: 900, activeMs: 300_000, onCourse: true }]));
  }, run(progress));
  await page.goto("/run");
  await expect(page.getByRole("heading", { name: "달리기 완료" })).toBeVisible();
}
const runs = (page: Page) => page.evaluate(() => JSON.parse(localStorage.getItem("runcanvas.runLog") ?? "[]").length);

test("@mobile 연결이 끊긴 채 작품방에 걸어도 그림을 잃지 않는다", async ({ page, context, allowedErrors }) => {
  // 연결을 끊으면 바탕 지도 쪽 요청은 실패하는 것이 정상이다
  allowedErrors.push(/Worker failed to load|Failed to load resource|ERR_INTERNET_DISCONNECTED|Failed to fetch/);
  await openFinished(page);
  await context.setOffline(true);
  await page.getByRole("button", { name: /작품방에 걸기/ }).click();
  await expect(page.getByText(/인터넷 연결이 끊겨 작품방을 열 수 없어요/)).toBeVisible();
  await expect(page.getByRole("heading", { name: "달리기 완료" })).toBeVisible();
  await page.screenshot({ path: test.info().outputPath("offline.png") });
  await context.setOffline(false);
  await page.getByRole("button", { name: /작품방에 걸기/ }).click();
  await page.waitForURL("**/room");
  await expect(page.locator(".scene-item")).toHaveCount(1);
  await expect.poll(() => page.evaluate(() => localStorage.getItem("runcanvas.pendingArt"))).toBeNull();
  await page.reload();
  await expect(page.locator(".scene-item")).toHaveCount(1);
});

test("작품방이 열리기 전에 앱이 꺼져도 다음에 작품이 걸린다", async ({ page }) => {
  await openFinished(page);
  await page.evaluate(() => {
    // 화면 이동이 끝나지 않는 상황: 작품을 넘긴 직후 다른 곳에서 다시 연다
    const set = Storage.prototype.setItem;
    Storage.prototype.setItem = function (k, v) { set.call(this, k, v); if (k === "runcanvas.pendingArt") setTimeout(() => location.replace("/contents"), 0); };
  });
  await page.getByRole("button", { name: /작품방에 걸기/ }).click();
  await page.waitForTimeout(1500);
  await page.goto("/room");
  await expect(page.locator(".scene-item")).toHaveCount(1);
});

test("@mobile 새로 달리기는 확인을 받고 통계를 남기며, 기록 버리기만 모두 지운다", async ({ page }) => {
  await openFinished(page, 97);
  await expect(page.getByText("97%")).toBeVisible();
  await expect(page.getByText("그림 완성")).toBeVisible();
  page.once("dialog", (d) => d.dismiss());
  await page.getByRole("button", { name: "새로 달리기" }).click();
  await expect(page.getByRole("heading", { name: "달리기 완료" })).toBeVisible();
  page.once("dialog", (d) => d.accept());
  await page.getByRole("button", { name: "새로 달리기" }).click();
  await expect(page.getByRole("button", { name: "시작", exact: true })).toBeVisible();
  expect(await runs(page)).toBe(1);
  await page.evaluate((active) => localStorage.setItem("runcanvas.activeRun", JSON.stringify(active)), run());
  await page.reload();
  page.once("dialog", (d) => d.accept());
  await page.getByRole("button", { name: "기록 버리기" }).click();
  await expect(page.getByRole("button", { name: "시작", exact: true })).toBeVisible();
  expect(await runs(page)).toBe(0);
});

test("작품을 편집하고 바로 새로고침해도 편집이 남는다", async ({ page }) => {
  await openFinished(page);
  await page.getByRole("button", { name: /작품방에 걸기/ }).click();
  const item = page.locator(".scene-item").first();
  await expect(item).toBeVisible();
  await item.focus();
  await page.keyboard.press("Enter");
  await page.getByRole("button", { name: "작게" }).click();
  await page.getByRole("radio", { name: "빨강" }).click();
  await page.getByRole("button", { name: "닫기" }).first().click();
  await page.reload();
  await expect.poll(() => item.innerHTML()).toMatch(/#E6155F/i);
});

const go = async (context: BrowserContext, page: Page, lat: number, lon: number) => {
  await context.setGeolocation({ latitude: lat, longitude: lon, accuracy: 8 });
  await page.waitForTimeout(1600);
};
test("@mobile 출발점에서 멀리 시작하면 출발점을 안내하고, 진행률을 올리지 않으며, 뒤로 가기는 확인을 받는다", async ({ page, context }) => {
  await context.setGeolocation({ latitude: 35.146, longitude: 129.112, accuracy: 8 });
  await page.addInitScript(() => {
    const latlngs = [[35.15, 129.11], [35.15, 129.116], [35.155, 129.116], [35.155, 129.11], [35.15, 129.11]];
    localStorage.setItem("runcanvas.route", JSON.stringify({ id: "far", shapeId: "square", shapeName: "네모", latlngs, outline: latlngs, lengthMeters: 2200, similarity: 90, dataTimestamp: null }));
  });
  await page.goto("/running");
  await page.goto("/run");
  await page.locator(".leaflet-container").waitFor();
  await expect(page.getByText(/GPS 양호/)).toBeVisible();
  await page.getByRole("button", { name: "시작", exact: true }).click();
  for (let i = 1; i <= 5; i++) await go(context, page, 35.146 + i * 0.0001, 129.112);
  await expect(page.locator(".to-start")).toContainText(/출발점까지 \d+m/);
  await expect(page.locator(".alert-warn, .next-turn")).toHaveCount(0);
  expect(parseInt(await page.locator("[data-stat=progress]").innerText())).toBe(0);
  await page.screenshot({ path: test.info().outputPath("to-start.png") });

  page.once("dialog", (d) => { expect(d.message()).toContain("기록이 멈춰요"); void d.dismiss(); });
  await page.evaluate(() => history.back());
  await page.waitForTimeout(500);
  await expect(page).toHaveURL(/\/run$/);
  await expect(page.getByRole("button", { name: /일시정지/ })).toBeVisible();
  page.once("dialog", (d) => d.accept());
  await page.evaluate(() => history.back());
  await expect(page).toHaveURL(/\/running$/);
});

test("@mobile 다른 지역을 검색하면 이전 지역 코스로 달리지 않고 다시 찾게 한다", async ({ page }) => {
  await page.route("**/api/places**", (r) => r.fulfill({ json: { places: [{ name: "서울숲", address: "서울 성동구", lat: 37.5444, lon: 127.0374 }] } }));
  await page.goto("/routes");
  await waitForMap(page);
  await page.getByRole("radio", { name: "네모" }).click();
  await searchCourses(page);
  await expect(page.getByRole("button", { name: "이 코스로 달리기" })).toBeVisible();
  await page.getByLabel("장소 검색").fill("서울숲");
  await page.keyboard.press("Enter");
  await page.locator(".place-search").getByText("서울숲").first().click();
  await expect(page.getByText(/다른 지역에서 찾은 코스예요/)).toBeVisible();
  await expect(page.getByRole("button", { name: "이 코스로 달리기" })).toHaveCount(0);
  await page.screenshot({ path: test.info().outputPath("away.png") });
  await page.getByRole("button", { name: "코스 위치로" }).click();
  await expect(page.getByRole("button", { name: "이 코스로 달리기" })).toBeVisible();
});
