// 러닝 코스의 오르막 반영과, 내 위치를 쓸 수 없을 때의 안내
import { expect, test, waitForMap } from "../fixtures";

test("@mobile 가파른 러닝 코스는 1위로 추천하지 않고 가파르다고 알린다", async ({ page }) => {
  let asked = 0;
  // 길 계산이 1위로 뽑은 코스만 산길로 만든다
  await page.route(/api\.open-meteo\.com/, (route) => {
    const n = new URL(route.request().url()).searchParams.get("latitude")!.split(",").length;
    const steep = asked++ === 0;
    return route.fulfill({ json: { elevation: Array.from({ length: n }, (_, i) => (steep ? 200 * Math.sin((Math.PI * i) / (n - 1)) : 5)) } });
  });
  await page.goto("/routes");
  await waitForMap(page);
  await page.getByRole("radio", { name: "러닝 코스" }).or(page.getByRole("tab", { name: "러닝 코스" })).or(page.getByRole("button", { name: "러닝 코스", exact: true })).first().click();
  await page.getByRole("button", { name: "출발점에서 러닝 코스 찾기" }).click();
  const cards = page.locator(".cand");
  await cards.first().waitFor({ timeout: 90_000 });
  expect(await cards.count()).toBeGreaterThan(1);
  await expect(cards.first()).toContainText("오르막 0m");
  await expect(page.locator(".cand-steep")).toHaveCount(1);
  await expect(cards.filter({ has: page.locator(".cand-steep") })).toContainText(/가파름, 오르막 (199|200)m/);
  await page.screenshot({ path: test.info().outputPath("climb.png") });
});

test.describe("위치 권한 거부", () => {
  test.use({ permissions: [] });
  test("@mobile 왜 광안리가 나오는지 알리고 장소 검색으로 이끈다", async ({ page }) => {
    await page.goto("/routes");
    await page.locator(".leaflet-container").waitFor();
    const note = page.locator(".no-location");
    await expect(note).toContainText("위치 권한이 꺼져 있어 부산 광안리를 보여 드려요.");
    await page.screenshot({ path: test.info().outputPath("denied.png") });
    await note.getByRole("button", { name: "장소 검색" }).click();
    await expect(page.getByRole("searchbox", { name: "장소 검색" })).toBeFocused();
    await page.getByRole("button", { name: "내 위치로 이동" }).click();
    await expect(page.getByRole("alert").filter({ hasText: "위치 권한이 꺼져 있어요" })).toBeVisible();
    await expect(note).toHaveCount(0);
  });
});
