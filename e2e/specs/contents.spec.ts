// 작품방 메뉴와 커뮤니티 입구: 서버 없이 도는 흐름을 확인한다.
import { expect, test } from "@playwright/test";

test("@mobile 작품방 탭: GPX 불러오기로 가고, 부스 체험 입구는 없다", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByRole("link", { name: /부스 체험/ })).toHaveCount(0);
  await page.goto("/room");
  await page.getByRole("link", { name: /GPX 불러오기/ }).click();
  await page.waitForURL("**/contents");
  await expect(page.getByText("지원 파일과 개인정보 안내")).toBeVisible();
});

test("@mobile 이전 게임 주소는 커뮤니티로 이동한다", async ({ page }) => {
  for (const path of ["/duel", "/derby"]) {
    await page.goto(path);
    await expect(page).toHaveURL(/\/community$/);
    await expect(page.getByRole("heading", { name: "러닝 커뮤니티" })).toBeVisible();
  }
});
